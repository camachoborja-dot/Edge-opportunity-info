#!/usr/bin/env python3
"""Take a sanitized, date-aware snapshot of the public CDMX cultural calendar.

Only the endpoint used by the site's public /js/api.js is requested. The response
body stays in memory. A snapshot contains public event fields, provenance and
explicit review flags, never administrative/contact fields or image API keys.
"""

import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import tempfile
import time
import unicodedata
import urllib.error
from zoneinfo import ZoneInfo


ENDPOINT = 'https://carteleracultural.cdmx.gob.mx/api/events'
PAGE_URL = 'https://carteleracultural.cdmx.gob.mx/'
TIMEZONE = 'America/Mexico_City'
ZONE = ZoneInfo(TIMEZONE)
MAX_BYTES = 3_000_000
POSTER_FIELD = ('cartel_o_fotografia_subir_a_https_drive_google_com_drive_folders_'
                '1znhyznapo9rusfgghv2ldbfozx4v7q2u_usp_sharing_en_medidas_1080x1350_'
                'y_agregar_en_la_tabala_el_nombre_exacto_de_la_imagen')
# Explicit mapping: never copy a source object or an arbitrary source key.
PUBLIC_FIELDS = {
    'sourceRecordId': 'id',
    'title': 'titulo_de_la_actividad',
    'dateText': 'fecha',
    'timeText': 'hora',
    'weekdayText': 'dia_de_la_semana',
    'discipline': 'disciplina',
    'artistCredits': 'director_autor_moderado_ponente_compania_tallerista',
    'description': 'breve_descripcion_de_la_actividad',
    'venue': 'recinto_sede',
    'address': 'direccion_del_evento',
    'entryType': 'entrada',
    'priceText': 'costo',
    'discountText': 'descuentos_o_promociones',
    'audience': 'tipo_de_audiencia_del_evento',
    'minimumAge': 'edad_minima_para_ingresar_al_evento',
    'posterReference': POSTER_FIELD,
}
WEEKDAYS = ('lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo')


def now_iso():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')


def text(value):
    """Source fields must be scalars; nested objects are never serialized."""
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return ''
    return ' '.join(str(value).split())


def normalized(value):
    return ''.join(c for c in unicodedata.normalize('NFKD', text(value).casefold())
                   if not unicodedata.combining(c))


def issue(code, detail):
    return {'code': code, 'detail': detail}


def unique(values):
    return list(dict.fromkeys(v for v in values if v))


def parse_as_of(value=None):
    if value is None:
        return dt.datetime.now(ZONE), 'datetime'
    if re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        return dt.datetime.combine(dt.date.fromisoformat(value), dt.time(), ZONE), 'date'
    parsed = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=ZONE)
    return parsed.astimezone(ZONE), 'datetime'


def parse_dates(value):
    """Only explicit dates/lists; never infer a year or expand an unclear range."""
    raw = value.strip() if isinstance(value, str) else ''
    tokens = re.split(r'\s*(?:,|;|\n)\s*', raw)
    dates = []
    try:
        for token in tokens:
            if re.fullmatch(r'\d{1,2}/\d{1,2}/\d{4}', token):
                day, month, year = map(int, token.split('/'))
                dates.append(dt.date(year, month, day))
            elif re.fullmatch(r'\d{4}-\d{2}-\d{2}', token):
                dates.append(dt.date.fromisoformat(token))
            else:
                raise ValueError('Unsupported date expression')
    except ValueError:
        return [], [issue('date_unresolved', 'Fecha vacía, inválida o con un formato/rango no reconocido.')]
    return list(dict.fromkeys(dates)), []


def parse_times(value):
    raw = text(value)
    tokens = re.split(r'\s*(?:,|;|/|\by\b)\s*', raw, flags=re.I)
    times = []
    try:
        for token in tokens:
            match = re.fullmatch(r'(\d{1,2}):(\d{2})(?:\s*(?:h|hrs\.?|horas))?', token, re.I)
            if not match:
                raise ValueError('Unsupported time expression')
            hour, minute = map(int, match.groups())
            times.append(dt.time(hour, minute))
    except ValueError:
        return [None], [issue('time_unresolved', 'Horario vacío o ambiguo; no se infiere una hora ni la duración.')]
    return list(dict.fromkeys(times)), []


def validate_date(day, row, date_count):
    problems = []
    weekday = normalized(row['weekdayText']).strip('.')
    if weekday:
        if weekday not in WEEKDAYS:
            problems.append(issue('weekday_unrecognized', 'El día de la semana publicado requiere revisión.'))
        elif weekday != WEEKDAYS[day.weekday()]:
            problems.append(issue('weekday_mismatch',
                                  f"La fecha {day.isoformat()} cae en {WEEKDAYS[day.weekday()]}; "
                                  f"la fuente publica {row['weekdayText']}."))
    poster_years = sorted(set(int(y) for y in re.findall(r'(?<!\d)(20\d{2})(?!\d)', row['posterReference'])))
    if poster_years and day.year not in poster_years:
        problems.append(issue('poster_year_mismatch',
                              f'El cartel menciona {poster_years}; la fecha publicada corresponde a {day.year}.'))
    if date_count > 1 and weekday and weekday not in WEEKDAYS:
        problems.append(issue('weekday_list_unresolved', 'No se asocian automáticamente listas de días con listas de fechas.'))
    return problems


def event_key(row):
    # Credits prevent merging different productions with the same title/venue.
    return tuple(normalized(row[k]) for k in ('title', 'venue', 'artistCredits'))


def merge_occurrences(candidates):
    merged = {}
    duplicate_count = 0
    for candidate in candidates:
        row = candidate['row']
        key = (event_key(row), candidate['date'], candidate['time'])
        if key not in merged:
            merged[key] = {'rows': [], 'date': candidate['date'], 'time': candidate['time'],
                           'startsAt': candidate['startsAt'], 'issues': []}
        else:
            duplicate_count += 1
        merged[key]['rows'].append(row)
        merged[key]['issues'].extend(candidate['issues'])
    for occurrence in merged.values():
        rows = occurrence['rows']
        for field in ('entryType', 'priceText', 'discountText', 'minimumAge'):
            values = unique(normalized(r[field]) for r in rows)
            if len(values) > 1:
                occurrence['issues'].append(issue('duplicate_terms_conflict',
                    f'La misma función tiene valores distintos en {field}; se conservan todas las variantes.'))
        seen = set()
        occurrence['issues'] = [p for p in occurrence['issues']
                                if (p['code'], p['detail']) not in seen
                                and not seen.add((p['code'], p['detail']))]
    return list(merged.values()), duplicate_count


def group_events(occurrences, as_of):
    groups = {}
    for item in occurrences:
        row = item['rows'][0]
        key = event_key(row)
        if key not in groups:
            identity = json.dumps(key, ensure_ascii=False).encode('utf-8')
            groups[key] = {
                'id': 'cdmx-' + hashlib.sha256(identity).hexdigest()[:16],
                'title': row['title'], 'venue': row['venue'], 'city': 'Ciudad de México',
                'sourceUrl': ENDPOINT, 'pageUrl': PAGE_URL,
                'addresses': [], 'disciplines': [], 'artistCredits': [], 'descriptions': [],
                'occurrences': [], 'actionDeadline': None,
                'imageUrl': None, 'imageStatus': 'reference_only_no_external_image_api',
                'inventoryVerified': False, 'bookingVerified': False,
                'editorialReviewRequired': True, 'publishable': False,
            }
        group = groups[key]
        for dest, origin in (('addresses', 'address'), ('disciplines', 'discipline'),
                             ('artistCredits', 'artistCredits'), ('descriptions', 'description')):
            group[dest] = unique(group[dest] + [r[origin] for r in item['rows']])
        occurrence = {
            'date': item['date'], 'time': item['time'], 'startsAt': item['startsAt'],
            'sourceRecordIds': unique(r['sourceRecordId'] for r in item['rows']),
            'sourceDateTexts': unique(r['dateText'] for r in item['rows']),
            'sourceTimeTexts': unique(r['timeText'] for r in item['rows']),
            'sourceWeekdayTexts': unique(r['weekdayText'] for r in item['rows']),
            'entryTypes': unique(r['entryType'] for r in item['rows']),
            'priceTexts': unique(r['priceText'] for r in item['rows']),
            'discountTexts': unique(r['discountText'] for r in item['rows']),
            'audiences': unique(r['audience'] for r in item['rows']),
            'minimumAges': unique(r['minimumAge'] for r in item['rows']),
            'posterReferences': unique(r['posterReference'] for r in item['rows']),
            'reviewIssues': item['issues'],
        }
        group['occurrences'].append(occurrence)
    for group in groups.values():
        group['occurrences'].sort(key=lambda x: (x['date'] or '9999', x['time'] or '99:99'))
        days = sorted(o['date'] for o in group['occurrences'] if o['date'])
        group['startsOn'] = days[0] if days else None
        group['endsOn'] = days[-1] if days else None
        distance = (dt.date.fromisoformat(days[0]) - as_of.date()).days if days else None
        group['daysUntilFirstOccurrence'] = distance
        group['requiresDateReview'] = any(o['reviewIssues'] for o in group['occurrences'])
        # A contradictory date must not become a confirmed long-term opportunity.
        group['horizon'] = (None if group['requiresDateReview'] or distance is None else
                            'short' if distance <= 30 else 'medium' if distance <= 90 else 'long')
    return sorted(groups.values(), key=lambda x: (x['startsOn'] or '9999', normalized(x['title'])))


def parse_payload(payload, as_of):
    if not isinstance(payload, dict) or payload.get('success') is not True or not isinstance(payload.get('data'), list):
        raise ValueError('Expected a successful public calendar response with a data array')
    stats = {'sourceRows': len(payload['data']), 'nonObjectRows': 0, 'stateExcludedRows': 0,
             'pastOccurrencesExcluded': 0, 'duplicateOccurrencesMerged': 0}
    candidates = []
    for source in payload['data']:
        if not isinstance(source, dict):
            stats['nonObjectRows'] += 1
            continue
        # Only the explicitly approved public rows observed in this source.
        if normalized(source.get('estado')) != 'aprobado':
            stats['stateExcludedRows'] += 1
            continue
        row = {dest: text(source.get(origin)) for dest, origin in PUBLIC_FIELDS.items()}
        problems = []
        if not row['title'] or not row['venue']:
            problems.append(issue('identity_incomplete', 'Falta el título o el recinto; requiere revisión.'))
        dates, date_problems = parse_dates(source.get('fecha'))
        if date_problems:
            candidates.append({'row': row, 'date': None, 'time': None, 'startsAt': None,
                               'issues': problems + date_problems})
            continue
        times, time_problems = parse_times(row['timeText'])
        if len(dates) > 1 and len(times) > 1:
            time_problems.append(issue('date_time_pairing_unresolved',
                'Hay varias fechas y horas; no se confirma qué combinación corresponde a cada función.'))
        for day in dates:
            for clock in times:
                start = dt.datetime.combine(day, clock, ZONE) if clock is not None else None
                if day < as_of.date() or (start is not None and start < as_of):
                    stats['pastOccurrencesExcluded'] += 1
                    continue
                candidates.append({'row': row, 'date': day.isoformat(),
                    'time': clock.strftime('%H:%M') if clock is not None else None,
                    'startsAt': start.isoformat() if start else None,
                    'issues': problems + time_problems + validate_date(day, row, len(dates))})
    occurrences, duplicate_count = merge_occurrences(candidates)
    stats['duplicateOccurrencesMerged'] = duplicate_count
    events = group_events([o for o in occurrences if not o['issues']], as_of)
    review = group_events([o for o in occurrences if o['issues']], as_of)
    stats.update(eventGroups=len(events), eventOccurrences=sum(len(e['occurrences']) for e in events),
                 reviewGroups=len(review), reviewOccurrences=sum(len(e['occurrences']) for e in review))
    return {'counts': stats, 'events': events, 'review': review}


def read_limited(path):
    with Path(path).open('rb') as stream:
        body = stream.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise ValueError('Input exceeds the maximum response size')
    return body


def fetch_public(source, timeout):
    # Reuse the collector's HTTPS validation, platform proxy and redirect policy.
    helper_path = Path(__file__).with_name('edge-public-scan.py')
    spec = importlib.util.spec_from_file_location('edge_public_scan_cdmx', helper_path)
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    rule = helper.robots_rule(ENDPOINT)
    source['robots'] = rule
    if not rule['allowed']:
        raise ValueError('Robots disallows this endpoint or could not be checked')
    delay = max(1, rule['crawlDelay'])
    if delay > 60:
        raise ValueError('Robots crawl delay exceeds the snapshot run budget')
    # This also spaces the request after the robots.txt read on a fresh run.
    time.sleep(delay)
    body, status, headers, final_url = helper.fetch_bytes(ENDPOINT, timeout=timeout, max_bytes=MAX_BYTES)
    source.update(checkedAt=now_iso(), fetched=True, httpStatus=status,
                  etag=headers.get('etag'), sha256=hashlib.sha256(body).hexdigest(),
                  bytes=len(body), contentType=headers.get('content-type'), finalUrl=final_url)
    if 'json' not in (source.get('contentType') or '').lower():
        raise ValueError('The public endpoint did not return JSON; no HTML or login page will be parsed')
    return body


def offline_source(source, body, metadata_path):
    source.update(method='offline_snapshot', inputSha256=hashlib.sha256(body).hexdigest(), inputBytes=len(body))
    if metadata_path:
        metadata = json.loads(read_limited(metadata_path))
        if not isinstance(metadata, dict) or metadata.get('url') != ENDPOINT:
            raise ValueError('Offline provenance must identify the exact public endpoint')
        expected_hash = text(metadata.get('storedBodySha256')) or text(metadata.get('sha256'))
        if not re.fullmatch(r'[a-fA-F0-9]{64}', expected_hash) or expected_hash.lower() != source['inputSha256']:
            raise ValueError('Offline input does not match the SHA-256 in its supplied provenance')
        # Do not spread the metadata object: it may contain local paths or other fields.
        source.update(checkedAt=text(metadata.get('fetchedAt')) or None,
                      httpStatus=metadata.get('status') if isinstance(metadata.get('status'), int) else None,
                      etag=text(metadata.get('etag')) or None,
                      sha256=text(metadata.get('sha256')) or None,
                      bytes=metadata.get('bytes') if isinstance(metadata.get('bytes'), int) else None,
                      contentType=text(metadata.get('contentType')) or None,
                      provenance='Historical HTTP evidence supplied with the offline input; no new request.')


def save_json(path, value):
    output = Path(path)
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=output.parent,
                                         prefix=output.name + '.', suffix='.tmp', delete=False) as stream:
            temporary = Path(stream.name)
            json.dump(value, stream, ensure_ascii=False, indent=2)
            stream.write('\n')
        os.replace(temporary, output)
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    snapshot = commands.add_parser('snapshot', help='Write one public or offline snapshot; never publish it')
    snapshot.add_argument('--output', required=True, help='Destination JSON file')
    snapshot.add_argument('--as-of', help='Local ISO date or datetime; default is now in America/Mexico_City')
    snapshot.add_argument('--input', help='Parse a saved calendar JSON without any network request')
    snapshot.add_argument('--source-metadata', help='Optional HTTP provenance JSON for --input')
    snapshot.add_argument('--timeout', type=float, default=18, help='Event response timeout, 1–60 seconds (default 18)')
    args = parser.parse_args()
    if not 1 <= args.timeout <= 60:
        parser.error('--timeout must be between 1 and 60 seconds')
    if args.source_metadata and not args.input:
        parser.error('--source-metadata requires --input')
    try:
        as_of, precision = parse_as_of(args.as_of)
    except ValueError:
        parser.error('--as-of must be an ISO date or datetime')
    source = {'id': 'cartelera-cdmx', 'name': 'Cartelera Cultural — Secretaría de Cultura CDMX',
              'url': ENDPOINT, 'pageUrl': PAGE_URL, 'discoveredIn': PAGE_URL + 'js/api.js',
              'method': 'direct_public_json', 'checkedAt': None, 'fetched': False,
              'httpStatus': None, 'etag': None, 'sha256': None, 'rawResponseStored': False}
    result = {'schemaVersion': 1, 'source': source,
              'summary': {'processedAt': now_iso(), 'asOf': as_of.isoformat(), 'asOfPrecision': precision,
                          'timezone': TIMEZONE, 'status': 'pending', 'offersPublished': 0,
                          'notice': 'Published announcements only. Inventory, booking and image rights are not verified.'},
              'events': [], 'review': []}
    exit_code = 0
    try:
        if args.input:
            body = read_limited(args.input)
            offline_source(source, body, args.source_metadata)
        else:
            body = fetch_public(source, args.timeout)
        parsed = parse_payload(json.loads(body), as_of)
        result.update(events=parsed['events'], review=parsed['review'])
        result['summary'].update(status='extracted', counts=parsed['counts'])
    except urllib.error.HTTPError as error:
        source.update(checkedAt=now_iso(), httpStatus=error.code)
        result['summary'].update(status='access_restricted' if error.code in (401, 403, 429) else 'http_error',
                                 error=f'HTTP {error.code}; no authentication, bypass or retry attempted.')
        exit_code = 2
    except (ValueError, OSError, TypeError, KeyError) as error:
        result['summary'].update(status='snapshot_error', error=str(error)[:350])
        exit_code = 2
    save_json(args.output, result)
    print(json.dumps({'status': result['summary']['status'], 'counts': result['summary'].get('counts'),
                      'httpStatus': source['httpStatus'], 'offersPublished': 0}, ensure_ascii=False))
    return exit_code


if __name__ == '__main__':
    raise SystemExit(main())
