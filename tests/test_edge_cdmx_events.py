"""Date/privacy regressions for the public CDMX connector; no network access."""

import copy
import datetime as dt
import importlib.util
import json
from pathlib import Path
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'edge-cdmx-events.py'
SPEC = importlib.util.spec_from_file_location('edge_cdmx_events', SCRIPT)
CDMX = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CDMX)


def row(**changes):
    value = {
        'id': 'public-record-1', 'estado': 'aprobado',
        'titulo_de_la_actividad': 'Concierto de prueba',
        'recinto_sede': 'Teatro de prueba', 'fecha': '17/12/2026',
        'hora': '17:00', 'dia_de_la_semana': 'Jueves',
        'entrada': 'Gratuito', 'costo': 'Entrada libre / Cupo limitado',
        CDMX.POSTER_FIELD: 'CONCIERTO-2026.jpg',
    }
    value.update(changes)
    return value


def parse(rows, as_of='2026-12-13T22:49:07-06:00'):
    moment, _ = CDMX.parse_as_of(as_of)
    return CDMX.parse_payload({'success': True, 'data': rows}, moment)


class CalendarTests(unittest.TestCase):
    def test_clock_is_local_and_elapsed_starts_are_removed(self):
        data = row(fecha='13/12/2026', hora='18:00 y 23:00', dia_de_la_semana='Domingo')
        result = parse([data], '2026-12-14T04:49:07Z')
        occurrences = result['events'][0]['occurrences']
        self.assertEqual([o['time'] for o in occurrences], ['23:00'])
        self.assertEqual(occurrences[0]['startsAt'], '2026-12-13T23:00:00-06:00')
        self.assertEqual(result['counts']['pastOccurrencesExcluded'], 1)

    def test_public_field_allowlist_never_serializes_admin_or_nested_fields(self):
        data = row(creadorEmail='PRIVATE_EMAIL_SENTINEL', creadorNombre='PRIVATE_NAME_SENTINEL',
                   revisadoPor='PRIVATE_REVIEWER_SENTINEL',
                   breve_descripcion_de_la_actividad={'secret': 'NESTED_SENTINEL'},
                   unknownField='UNKNOWN_SENTINEL')
        serialized = json.dumps(parse([data]))
        for value in ('PRIVATE_EMAIL_SENTINEL', 'PRIVATE_NAME_SENTINEL',
                      'PRIVATE_REVIEWER_SENTINEL', 'NESTED_SENTINEL', 'UNKNOWN_SENTINEL'):
            self.assertNotIn(value, serialized)

    def test_duplicates_merge_but_distinct_function_prices_stay_separate(self):
        duplicate = copy.deepcopy(row())
        duplicate['id'] = 'public-record-2'
        paid = row(id='public-record-3', fecha='18/12/2026', dia_de_la_semana='Viernes',
                   entrada='Costo', costo='$200')
        result = parse([row(), duplicate, paid])
        self.assertEqual(result['counts']['duplicateOccurrencesMerged'], 1)
        occurrences = result['events'][0]['occurrences']
        self.assertEqual(len(occurrences), 2)
        self.assertEqual(len(occurrences[0]['sourceRecordIds']), 2)
        self.assertEqual(occurrences[0]['priceTexts'], ['Entrada libre / Cupo limitado'])
        self.assertEqual(occurrences[1]['priceTexts'], ['$200'])

    def test_contradictory_year_and_weekday_are_quarantined_without_correction(self):
        result = parse([row(fecha='25/11/2027', hora='20:00', dia_de_la_semana='Miércoles')])
        self.assertEqual(result['events'], [])
        event = result['review'][0]
        self.assertIsNone(event['horizon'])
        self.assertEqual(event['startsOn'], '2027-11-25')
        self.assertEqual({p['code'] for p in event['occurrences'][0]['reviewIssues']},
                         {'weekday_mismatch', 'poster_year_mismatch'})

    def test_unknown_date_time_and_conflicting_prices_do_not_become_ready_events(self):
        cases = [
            [row(fecha='del 17 al 20 de diciembre')],
            [row(hora='11:00 a 17:00')],
            [row(), row(id='other', entrada='Costo', costo='$300')],
            [row(fecha='17/12/2026,18/12/2026', hora='13:00 y 19:00', dia_de_la_semana='')],
        ]
        for rows in cases:
            with self.subTest(rows=rows):
                result = parse(rows)
                self.assertEqual(result['events'], [])
                self.assertTrue(result['review'])

    def test_horizon_boundaries_and_unapproved_rows(self):
        moment, _ = CDMX.parse_as_of('2026-12-13')
        source_rows = []
        for offset in (30, 31, 90, 91):
            day = moment.date() + dt.timedelta(days=offset)
            source_rows.append(row(id=str(offset), titulo_de_la_actividad=str(offset),
                                   fecha=day.isoformat(), dia_de_la_semana='',
                                   **{CDMX.POSTER_FIELD: 'poster.jpg'}))
        source_rows.append(row(id='unapproved', estado='pendiente'))
        result = parse(source_rows, '2026-12-13')
        self.assertEqual({e['title']: e['horizon'] for e in result['events']},
                         {'30': 'short', '31': 'medium', '90': 'medium', '91': 'long'})
        self.assertEqual(result['counts']['stateExcludedRows'], 1)
        self.assertTrue(all(not e['publishable'] for e in result['events']))


if __name__ == '__main__':
    unittest.main()
