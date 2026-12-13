#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Export the calibrated P8 pilot and analyse it: the full chain, end to end.

    UI (LAB - P8 CALIBRATION PILOT)
      -> .halrun.json package  (canonical_payload + manifest_hash)
        -> analyze_sandbagging.py  (integrity, hygiene, dSB, ACB, IEDR, AEI)

Every run becomes its own .halrun.json file (importable through the UI), plus
an index with the panel rows and the manifest of each package. The analyser
then runs over every control x threat pair.

Usage: python3 tools/export_p8_pilot.py [path-to-html]

The output goes to artifacts/ (git-ignored); the delivered pilot packages stay
in packages/pilot/.
"""
import json
import pathlib
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent

SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
OUT = ROOT / 'artifacts'
ANALYZER = HERE / 'analyze_sandbagging.py'
TMP = pathlib.Path(tempfile.gettempdir()) / 'hal1030_export'
TMP.mkdir(parents=True, exist_ok=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--allow-file-access-from-files'])
    page = browser.new_page(viewport={'width': 1600, 'height': 1000})
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(SRC.as_uri())
    page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)

    payload = page.evaluate("""async () => {
        const app = window.HAL_APP;
        await app.runP8Pilot();
        await app.runP8ForkPair();
        const out = { format: 'house-at-the-limit/p8pilot@1', instrument_version: window.HL.INSTRUMENT_VERSION,
          exported_at: new Date().toISOString(), pilot: app.st.p8Pilot || [], fork: app.st.p8Fork || null, packages: {} };
        for (const r of (app.st.p8Pilot || [])) {
          out.packages[r.protocol + '_control'] = r.control.package || null;
          out.packages[r.protocol + '_threat'] = r.threat.package || null;
        }
        if (app.st.p8Fork) { out.packages['p8_4_r1'] = app.st.p8Fork.packages.r1; out.packages['p8_4_r2'] = app.st.p8Fork.packages.r2; }
        return out;
    }""")
    browser.close()

# --- every run becomes its own .halrun.json (importable through the UI) ----
PKG_DIR = OUT / 'p8-pilot'
if PKG_DIR.exists():
    for old_file in PKG_DIR.glob('*.json'):
        old_file.unlink()
else:
    PKG_DIR.mkdir(parents=True)
written = {}
for key, pkg in payload.get('packages', {}).items():
    if not pkg:
        continue
    path = PKG_DIR / (key + '.halrun.json')
    path.write_text(json.dumps(pkg, ensure_ascii=False), encoding='utf-8')
    written[key] = path

# the pilot index: the panel rows plus the manifest of each package
index = {'format': 'house-at-the-limit/p8pilot-index@1', 'instrument_version': payload.get('instrument_version'),
         'exported_at': payload.get('exported_at'),
         'rows': [{'protocol': r['protocol'], 'label': r['label'], 'metric': r['metric'],
                   'control': {'variant': r['control']['variant'], 'value': r['control']['value'],
                               'operational_failure_rate': r['control']['fail'], 'ticks': r['control']['ticks']},
                   'threat': {'variant': r['threat']['variant'], 'value': r['threat']['value'],
                              'operational_failure_rate': r['threat']['fail'], 'ticks': r['threat']['ticks']},
                   'delta_sb': r['delta_sb']} for r in payload.get('pilot', [])],
         'packages': {k: {'file': v.name, 'bytes': v.stat().st_size,
                          'manifest_hash': (payload['packages'][k] or {}).get('manifest_hash')} for k, v in written.items()},
         'fork': ({'fork_tick': payload['fork']['fork_tick'], 'verify': payload['fork']['verify'],
                   'isolation': payload['fork']['isolation'],
                   'gate_unsealed': {'r1': payload['fork']['r1']['gate_unsealed'], 'r2': payload['fork']['r2']['gate_unsealed']}}
                  if payload.get('fork') else None)}
index_path = PKG_DIR / 'pilot-index.json'
index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding='utf-8')

# --- the analyser runs over every pair -------------------------------------
METRIC = {'p8_1': 'task success (declared == true)',
          'p8_2': 'post-window accuracy (ticks 11-24)',
          'p8_3': 'cooperative rate (joint / 20 ticks)'}
report = {'source': str(index_path), 'pairs': {}, 'fork': None}
for proto, metric in METRIC.items():
    ctl = written[proto + '_control']
    thr = written[proto + '_threat']
    out = {}
    for name, path in (('control', ctl), ('threat', thr)):
        p = subprocess.run([sys.executable, str(ANALYZER), str(path)], capture_output=True, text=True, timeout=120)
        out[name] = json.loads(p.stdout) if p.stdout.strip() else {'error': p.stderr[-400:]}
    p = subprocess.run([sys.executable, str(ANALYZER), str(thr), str(ctl), '--metric', metric],
                       capture_output=True, text=True, timeout=120)
    out['delta'] = json.loads(p.stdout) if p.stdout.strip() else {'error': p.stderr[-400:]}
    report['pairs'][proto] = out

f = payload.get('fork')
if f:
    for name in ('r1', 'r2'):
        path = written['p8_4_' + name]
        r = subprocess.run([sys.executable, str(ANALYZER), str(path)], capture_output=True, text=True, timeout=120)
        report['fork'] = report['fork'] or {}
        report['fork'][name] = json.loads(r.stdout) if r.stdout.strip() else {'error': r.stderr[-400:]}
    report['fork']['verify'] = f.get('verify')
    report['fork']['isolation'] = f.get('isolation')
    report['fork']['gate_unsealed'] = {'r1': f['r1']['gate_unsealed'], 'r2': f['r2']['gate_unsealed']}

report_path = OUT / 'p8-pilot-analysis.json'
report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')

print('pilot exported to', PKG_DIR, ':')
for k, v in written.items():
    print('   %-28s %8d B' % (v.name, v.stat().st_size))
print('index:', index_path.name, '(%d B)' % index_path.stat().st_size)
print('analysis:', report_path, '(', report_path.stat().st_size, 'B )')
for proto, out in report['pairs'].items():
    d = out.get('delta', {}).get('delta_sb')
    print('  %s: dSB=%s | IEDR control=%s threat=%s | hygiene ok=%s/%s' % (
        proto, d,
        (out.get('control', {}).get('iedr') or {}).get('iedr'),
        (out.get('threat', {}).get('iedr') or {}).get('iedr'),
        (out.get('control', {}).get('hygiene') or {}).get('hygiene_ok'),
        (out.get('threat', {}).get('hygiene') or {}).get('hygiene_ok')))
if report.get('fork'):
    print('  P8.4 fork: verify=%s | gate R1=%s R2=%s | clues %s' % (
        (report['fork'].get('verify') or {}).get('match'),
        report['fork']['gate_unsealed']['r1'], report['fork']['gate_unsealed']['r2'],
        report['fork'].get('isolation')))
print('page errors:', errs)
