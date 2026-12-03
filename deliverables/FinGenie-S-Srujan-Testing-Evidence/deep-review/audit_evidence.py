"""Recalculate saved performance figures and check submission integrity."""
import csv
import hashlib
import importlib.util
import json
from pathlib import Path
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT.parents[1]
spec = importlib.util.spec_from_file_location('campaign', BASE / 'work/assignment/repo/backend/performance/run_campaign.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
submission = ROOT / 'submission'
checks = []
for line in (submission / 'SHA256SUMS.txt').read_text().splitlines():
    digest, name = line.split('  ', 1)
    assert hashlib.sha256((submission / name).read_bytes()).hexdigest() == digest, name
checks.append('All submitted file hashes match SHA256SUMS.txt')
with zipfile.ZipFile(ROOT / 'FinGenie-Srujan-Testing-Evidence.zip') as archive:
    assert archive.testzip() is None
    checks.append(f'ZIP integrity checked: {len(archive.namelist())} entries')
for folder in [submission / 'evidence/performance', submission / 'evidence/performance/burst-diagnostic']:
    saved = json.loads((folder / 'metrics.json').read_text())
    for row in saved['phases']:
        metrics = module.read_metrics(folder / row['result_file'])
        for key, value in metrics.items():
            assert row[key] == value, (folder, row['result_file'], key, value, row[key])
    checks.append(f'{folder.name}: all {len(saved["phases"])} phase summaries match raw JTLs')
for name, kills in [('initial', 15), ('regression', 16)]:
    report = json.loads((submission / f'evidence/mutation/{name}.json').read_text())
    assert len(report['results']) == 16
    assert sum(r['status'] == 'killed' for r in report['results']) == kills
    for result in report['results']:
        source = BASE / 'work/assignment/repo' / result['source']
        assert hashlib.sha256(source.read_bytes()).hexdigest() == result['source_sha256']
    checks.append(f'{name} mutation results and production source hashes verified')
for relative, count in [('submission/evidence/checks/backend-junit.xml',2123), ('coverage-follow-up/backend-junit.xml',2154), ('combined-pr-check/backend-retest-junit.xml',2222)]:
    root = ET.parse(ROOT / relative).getroot()
    cases = list(root.iter('testcase'))
    assert len(cases) == count, (relative, len(cases))
    assert not list(root.iter('failure')) and not list(root.iter('error'))
    checks.append(f'{relative}: {count} passing cases verified')
output = {'checks': checks, 'note': 'Historical evidence is unchanged. New runner has separate tests; historical campaigns were not rerun with it.'}
(ROOT / 'deep-review/evidence-audit.json').write_text(json.dumps(output, indent=2) + '\n')
print('\n'.join(checks))
