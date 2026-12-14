#!/usr/bin/env python3
"""Build the dated, standalone EDGE review from the user's photo preview.

Usage: python3 scripts/build-edge-preview-4.7.py --base /path/EDGE_Life_4_6.html
The base's photo data and nine cards are retained byte for byte. The current
research JSON and temporal engine are embedded; no network request is made.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Base preview does not match the expected single anchor: ' + old[:75])
    return text.replace(old, new, 1)


def main():
    repo = Path(__file__).resolve().parents[1]
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--base', required=True, type=Path)
    ap.add_argument('--data', type=Path, default=repo / 'review/edge-research-2026-12-13.json')
    ap.add_argument('--output', type=Path, default=repo.parent / 'EDGE_Life_4_7.html')
    args = ap.parse_args()
    source = args.base.read_text(encoding='utf-8')
    start = source.index('const data=') + len('const data=')
    legacy, size = json.JSONDecoder().raw_decode(source[start:])
    legacy_bytes = source[start:start + size]
    if len(legacy['cards']) != 9 or len(legacy['photos']) != 11:
        raise ValueError('Expected the reviewed nine-card, eleven-photo base')
    dataset = json.loads(args.data.read_text(encoding='utf-8'))
    if not isinstance(dataset.get('records'), list) or not dataset['records']:
        raise ValueError('Research dataset needs a nonempty records array')
    if len({row['id'] for row in dataset['records']}) != len(dataset['records']):
        raise ValueError('Research candidate IDs must be unique')
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', dataset.get('asOfLocal', '')):
        raise ValueError('Explicit research snapshot day required')
    if 'id="radarView"' in source:
        raise ValueError('Use the unmodified 4.6 base, not a previously built 4.7 output')
    css = (repo / 'review/edge-radar-4.7.css').read_text(encoding='utf-8')
    shell = (repo / 'review/edge-radar-4.7.shell.html').read_text(encoding='utf-8')
    js = (repo / 'review/edge-radar-4.7.js').read_text(encoding='utf-8')
    horizons = (repo / 'public/edge-horizons.js').read_text(encoding='utf-8')
    for name, value in [('radar script', js), ('horizons script', horizons)]:
        if '</script' in value.lower():
            raise ValueError('Unexpected closing script marker in ' + name)
    encoded = json.dumps(dataset, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
    result = replace_once(source, '<title>EDGE / Life Intelligence 4.6</title>', '<title>EDGE / Radar y Life Intelligence 4.7</title>')
    result = replace_once(result, '</head>', '<style id="edge-radar-styles">\n' + css + '\n</style></head>')
    result = replace_once(result, '<body><main>', '<body class="radar-mode">\n' + shell + '\n<section id="swipeView" hidden><p class="radar-photo-notice">Muestra con fotografías de archivo acreditadas. <a href="#" data-app-view="radar">Ver los nuevos hallazgos del Radar →</a></p><main>')
    result = replace_once(result, '</main><div id="overlay"', '</main></section><div id="overlay"')
    result = replace_once(result, "cards.length+' fichas de prueba · 29 vigentes en catálogo*'", "cards.length+' fichas con fotografía · corte 13 dic 2026'")
    result = replace_once(result, 'Versión 4.5 · selección de revisión, no catálogo en vivo.', 'Versión 4.7 · muestra de revisión, no catálogo en vivo.')
    result = replace_once(result, "if($('overlay').classList.contains('open')||['SELECT','BUTTON','A'].includes(e.target.tagName))return;", "if(document.body.classList.contains('radar-mode')||$('overlay').classList.contains('open')||['SELECT','BUTTON','A','INPUT'].includes(e.target.tagName))return;")
    result, removed = re.subn(r'<p class="foot" style="max-width:500px;[^>]*>\* 29 fichas vigentes.*?</p>', '', result, flags=re.S)
    if removed != 1:
        raise ValueError('Expected the old snapshot footer once')
    scripts = '\n<script id="edge-horizons-inline">\n' + horizons + '\n</script>\n<script type="application/json" id="edge-research-data">' + encoded + '</script>\n<script id="edge-radar-script">\n' + js + '\n</script>\n'
    result = replace_once(result, '</body>', scripts + '</body>')
    if legacy_bytes not in result:
        raise ValueError('The original reviewed photo/card payload changed')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(result, encoding='utf-8')
    print(json.dumps({'output': str(args.output.resolve()), 'bytes': args.output.stat().st_size,
        'candidateCount': len(dataset['records']), 'legacyCards': len(legacy['cards']),
        'embeddedPhotos': len(legacy['photos']), 'snapshot': dataset['asOfLocal'],
        'sha256': hashlib.sha256(args.output.read_bytes()).hexdigest()}, ensure_ascii=False))


if __name__ == '__main__':
    main()
