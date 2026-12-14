"""Evidence integrity and safe routing regressions; offline only."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC=importlib.util.spec_from_file_location('edge_public_scan',Path(__file__).resolve().parents[1]/'scripts'/'edge-public-scan.py')
SCAN=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)

class EvidenceTests(unittest.TestCase):
    def test_distinct_events_keep_repeated_dates_and_price_context(self):
        html='''<title>Agenda</title><h2>Primera función</h2><p>17 diciembre 2026</p><p>Entrada libre</p><h2>Segunda función</h2><p>17 diciembre 2026</p><p>$200 MXN</p><script type="application/ld+json">{"@graph":[{"@type":"Event","name":"Primera función","startDate":"2026-12-17T13:00:00-06:00"},{"@type":"Event","name":"Segunda función","startDate":"2026-12-17T20:00:00-06:00"}]}</script>'''
        result=SCAN.extract_html(html,'https://example.com/agenda')
        self.assertEqual(result['dateAndPriceMentions'].count('17 diciembre 2026'),2)
        self.assertEqual(len(result['structuredEvents']),2)
        self.assertIn('$200 MXN',result['evidenceText'])

    def test_other_adapters_and_invalid_ids_never_fetch_or_write_raw_data(self):
        with tempfile.TemporaryDirectory() as output, patch.object(SCAN,'fetch_bytes',side_effect=AssertionError('Unexpected network call')):
            adapter=SCAN.scan_one({'id':'cdmx-events','url':'https://example.com/events','adapter':'cdmx_events_allowlist'},Path(output))
            invalid=SCAN.scan_one({'id':'../outside','url':'https://example.com/'},Path(output))
            self.assertEqual(adapter['status'],'separate_adapter_required')
            self.assertEqual(invalid['status'],'invalid_source_id')
            self.assertFalse(adapter['fetched'])
            self.assertEqual(list(Path(output).iterdir()),[])

    def test_truncated_evidence_is_explicit_and_not_reported_as_complete(self):
        html=''.join('<p>Fecha 2027 precio $'+str(x)+'</p>' for x in range(121))
        result=SCAN.extract_html(html,'https://example.com/agenda')
        self.assertEqual(result['totalMentions'],121)
        self.assertTrue(result['truncated']['dateAndPriceMentions'])
        self.assertEqual(len(result['dateAndPriceMentions']),120)

if __name__=='__main__':unittest.main()
