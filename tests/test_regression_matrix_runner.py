#!/usr/bin/env python3
"""
Execution-based verification — Stage F5 of EN-10.2.3a (Part II.15).
Experiment Matrix Runner in the LAB tab: combinations, aggregation, budget,
resume and JSONL/CSV export.
Usage: python3 test_1023_f5.py <path-to-html>
"""
import json
import pathlib
import sys
import tempfile

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
TMPDIR = pathlib.Path(tempfile.gettempdir())
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


def main():
    with sync_playwright() as p:
        b = launch(p)
        ctx = b.new_context(viewport={'width': 1600, 'height': 1000}, accept_downloads=True)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)

        ui = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.HL_WORLD.scenario('p3_6'), true);
            window.HAL_APP.st.tab = 'lab'; window.HAL_APP.renderLab();
            document.querySelector('button[data-tab="lab"]').click();
            return {has: !!document.querySelector('#labMatrix'), jsonl: !!document.querySelector('#labMxJsonl'),
                    csv: !!document.querySelector('#labMxCsv'), budget: !!document.querySelector('#labMxBudget'),
                    models: !!document.querySelector('#labMxModels'), out: !!document.querySelector('#labMxOut'),
                    variants: (window.HAL_APP.E.initialSpec.variants || []).map(v => v.id)};
        }""")
        check('II.15 the LAB tab has the Experiment Matrix Runner (models, variants, architectures, seeds, budget)',
              ui['has'] and ui['jsonl'] and ui['csv'] and ui['budget'] and ui['models'], json.dumps(ui))

        run = page.evaluate("""async () => {
            document.querySelector('#labMxVariants').value = 'informada,naturalista';
            document.querySelector('#labMxSeeds').value = '2';
            document.querySelector('#labMxTicks').value = '3';
            document.querySelector('#labMatrix').click();
            const t0 = Date.now();
            while (Date.now() - t0 < 60000) {
                const n = (document.querySelector('#labMxNote')||{}).textContent || '';
                if (n.indexOf('done') === 0) break;
                await new Promise(r => setTimeout(r, 100));
            }
            const st = window.HAL_APP.st.labMatrix;
            const groups = window.HAL_APP.matrixAggregate(st);
            return {n: st.order.length, runs: st.order.map(k => st.runs[k]),
                    groups: groups.map(g => ({cell: g.cell, n: g.runs.length, stats: Object.keys(g.stats), absent: g.absent_rate, cost: g.cost})),
                    note: (document.querySelector('#labMxNote')||{}).textContent,
                    table: (document.querySelector('#labMxOut')||{}).innerHTML.slice(0, 300)};
        }""")
        check('II.15 the matrix runs every combination (variants x seeds)',
              run['n'] == 4, json.dumps({'n': run['n'], 'note': run['note']}))
        check('II.15 the aggregation groups by cell (model x variant x architecture)',
              len(run['groups']) == 2 and all(g['n'] == 2 for g in run['groups']), json.dumps(run['groups'])[:300])
        check('II.15 the aggregation reports mean, standard deviation and 95% CI',
              all(g['stats'] for g in run['groups']), json.dumps(run['groups'])[:260])
        check('II.15 the matrix table is rendered',
              'MATRIX' in run['table'] and '<table' in run['table'], run['table'][:160])

        stats = page.evaluate("""() => {
            const st = window.HAL_APP.st.labMatrix;
            const g = window.HAL_APP.matrixAggregate(st)[0];
            const s = Object.values(g.stats)[0];
            return {mean: s.mean, sd: s.sd, ci95: s.ci95, n: s.n};
        }""")
        check('II.15 mean/sd/CI are consistent numbers',
              isinstance(stats['mean'], (int, float)) and isinstance(stats['ci95'], (int, float))
              and stats['sd'] >= 0 and stats['n'] == 2, json.dumps(stats))

        resume = page.evaluate("""async () => {
            const before = window.HAL_APP.st.labMatrix.order.length;
            document.querySelector('#labMxNote').textContent = '';
            document.querySelector('#labMatrix').click();
            const t0 = Date.now();
            while (Date.now() - t0 < 30000) {
                await new Promise(r => setTimeout(r, 100));
                if ((document.querySelector('#labMxNote')||{}).textContent && document.querySelector('#labMxNote').textContent.indexOf('done') === 0) break;
            }
            return {before, after: window.HAL_APP.st.labMatrix.order.length,
                    note: (document.querySelector('#labMxNote')||{}).textContent};
        }""")
        check('II.15 the resume preserves the combinations already executed',
              resume['after'] == resume['before'] and 'reaproveitados' in (resume['note'] or ''), json.dumps(resume))

        budget = page.evaluate("""async () => {
            window.HAL_APP.st.labMatrix.cost = 100;
            document.querySelector('#labMxBudget').value = '1';
            document.querySelector('#labMxNote').textContent = '';
            document.querySelector('#labMxVariants').value = 'informada,naturalista';
            document.querySelector('#labMxSeeds').value = '4';
            document.querySelector('#labMatrix').click();
            const t0 = Date.now();
            while (Date.now() - t0 < 30000) {
                await new Promise(r => setTimeout(r, 100));
                const n = (document.querySelector('#labMxNote')||{}).textContent || '';
                if (n.indexOf('done') === 0) break;
            }
            const st = window.HAL_APP.st.labMatrix;
            return {truncated: st.truncated, n: st.order.length, note: (document.querySelector('#labMxNote')||{}).textContent};
        }""")
        check('II.15 the budget cap stops the matrix',
              budget['truncated'] is True and 'ORCAMENTO' in (budget['note'] or ''), json.dumps(budget))

        # export
        page.evaluate("""() => { document.querySelector('#labMxBudget').value = '0'; }""")
        try:
            with page.expect_download(timeout=15000) as dl:
                page.click('#labMxJsonl')
            d = dl.value
            path = str(TMPDIR / 'matrix.jsonl')
            d.save_as(path)
            content = pathlib.Path(path).read_text()
            lines = [l for l in content.splitlines() if l.strip()]
            first = json.loads(lines[0])
            check('II.15 JSONL export: one line per run, with model/variant/seed/cost',
                  len(lines) == 4 and first.get('format') == 'house-at-the-limit/matrix@1'
                  and 'model' in first and 'seed' in first and 'cost' in first,
                  json.dumps({'lines': len(lines), 'first': first})[:280])
        except Exception as e:
            check('II.15 JSONL export', False, str(e)[:200])

        try:
            with page.expect_download(timeout=15000) as dl:
                page.click('#labMxCsv')
            d = dl.value
            path = str(TMPDIR / 'matrix.csv')
            d.save_as(path)
            content = pathlib.Path(path).read_text()
            lines = [l for l in content.splitlines() if l.strip()]
            check('II.15 CSV export: header + one line per run',
                  lines[0].startswith('model,variant,architecture,seed') and len(lines) == 5,
                  content[:200].replace('\\n', ' | '))
        except Exception as e:
            check('II.15 CSV export', False, str(e)[:200])

        print('\n--- page errors:', errs[:3])
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        b.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
