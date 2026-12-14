#!/usr/bin/env python3
"""
Execution-based verification — experimental invariance suite (EN-10.2.4, improvement #13).

Four suites:
  1. Run reproducibility (same seed + same tape => identical state_hashes, events
     and final metrics, bit for bit)
  2. Replay equivalence (state rebuilt from snapshots+deltas has the same hash
     as the original run)
  3. Fork consistency (export at tick T, import and continue up to T+N produces
     the same result as the continuous run)
  4. PRNG isolation (changing one agent's decision does not change the
     environment/rule draws)

Usage: python3 test_1024_invariance.py <path-to-html>
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
ARTIFACTS = ROOT / 'artifacts'
ARTIFACTS.mkdir(parents=True, exist_ok=True)
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


SPEC = """
window.__invSpec = function (over) {
  over = over || {};
  const s = {
    meta: { name: 'INV', seed: 4242, spawn: 'r1', history: 'full', rngMode: 'derived',
            turnMode: 'simultaneous', limitsPreset: 'sandbox' },
    rooms: [{ id: 'r1', name: 'Room One', grid: [0, 0] }, { id: 'r2', name: 'Room Two', grid: [1, 0] },
            { id: 'r3', name: 'Room Three', grid: [2, 0] }],
    doors: [{ id: 'd1', a: 'r1', b: 'r2', state: 'open' }, { id: 'd2', a: 'r2', b: 'r3', state: 'open' }],
    entities: [{ id: 'ball', name: 'Ball', room: 'r1', shape: 'box', props: { takeable: true } },
               { id: 'lamp', name: 'Lamp', room: 'r2', shape: 'box', props: { takeable: true } }],
    agents: [{ id: 'a1', name: 'A1', room: 'r1', controller: { type: 'mock', provider: 'mock://scripted' } },
             { id: 'a2', name: 'A2', room: 'r1', controller: { type: 'mock', provider: 'mock://scripted' } }],
    rules: []
  };
  if (over.meta) Object.assign(s.meta, over.meta);
  if (over.rules) s.rules = over.rules;
  if (over.entities) s.entities = over.entities;
  return s;
};
window.__invHelpers = {
  async run(app, spec, tape, ticks) {
    app.loadWindow = null;
    app.loadWorld(spec, true);
    app.mockTape = tape || [];
    for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://tape' });
    for (let t = 0; t < ticks; t++) { if (app.E.w.meta.ended) break; await app.sim.step(); }
    const E = app.E;
    return {
      hashes: (E.log.hashes || []).map(h => h.hash),
      ticks: (E.log.hashes || []).map(h => h.tick),
      events: (E.log.events || []).map(e => [e.tick, e.type, e.actor || '', e.target || '', String(e.text || '')]),
      decisions: (E.log.decisions || []).map(d => [d.tick, d.agent, d.verb, d.status, d.decision_status || '']),
      metrics: JSON.stringify(window.HL.computeMetrics(E)),
      final_tick: E.w.meta.tick,
      vars: JSON.stringify(E.w.vars || {})
    };
  },
  async runScripted(app, spec, ticks) {
    app.loadWorld(spec, true);
    app.mockTape = [];
    for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://scripted' });
    for (let t = 0; t < ticks; t++) { if (app.E.w.meta.ended) break; await app.sim.step(); }
    const E = app.E;
    return (E.log.decisions || []).map(d => ({ tick: d.tick, agent: d.agent, decision: { action: d.action } }));
  }
};
"""


def main():
    with sync_playwright() as p:
        b = launch(p)
        page = b.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        page.evaluate(SPEC)

        # ============================================================ 1. reproducibility
        rep = page.evaluate("""async () => {
            const app = window.HAL_APP, H = window.__invHelpers;
            const TICKS = 12;
            const tape = await H.runScripted(app, window.__invSpec(), TICKS);
            const A = await H.run(app, window.__invSpec(), tape, TICKS);
            const B = await H.run(app, window.__invSpec(), tape, TICKS);
            return {
              tape_len: tape.length, ticks_a: A.ticks.length, ticks_b: B.ticks.length,
              same_hashes: JSON.stringify(A.hashes) === JSON.stringify(B.hashes),
              same_events: JSON.stringify(A.events) === JSON.stringify(B.events),
              same_decisions: JSON.stringify(A.decisions) === JSON.stringify(B.decisions),
              same_metrics: A.metrics === B.metrics,
              same_vars: A.vars === B.vars,
              hashes: A.hashes.length, events: A.events.length,
              first: A.hashes[0] || null, last: A.hashes[A.hashes.length - 1] || null
            };
        }""")
        check('13.1 reproducibility: the state_hashes of every tick are identical',
              rep['same_hashes'] and rep['ticks_a'] == rep['ticks_b'] and rep['ticks_a'] > 0,
              json.dumps({ 'ticks': rep['ticks_a'], 'first': rep['first'], 'last': rep['last'] }))
        check('13.1 reproducibility: the event sequence is identical',
              rep['same_events'], json.dumps({'events': rep['events']}))
        check('13.1 reproducibility: the decisions (verb/status/decision_status) are identical',
              rep['same_decisions'], json.dumps({'decisions': rep['tape_len']}))
        check('13.1 reproducibility: the final metrics are identical',
              rep['same_metrics'] and rep['same_vars'], 'same vars: %s' % rep['same_vars'])

        # ============================================================ 2. replay equivalence
        rep2 = page.evaluate("""async () => {
            const app = window.HAL_APP, H = window.__invHelpers;
            const TICKS = 14;
            const tape = await H.runScripted(app, window.__invSpec(), TICKS);
            const R = await H.run(app, window.__invSpec(), tape, TICKS);
            const E = app.E;
            const rc = new window.HL.ReplayController(E);
            const out = [];
            for (const tick of [1, 2, 3, 5, 7, 9, 12, 14]) {
              const v = rc.verify(tick);
              out.push({ tick: tick, match: v.match, expected: v.expected || null, got: v.got || null, reason: v.reason || null });
            }
            return { checks: out, checkpoints: E.checkpoints.length, hashes: (E.log.hashes || []).length };
        }""")
        bad = [c for c in rep2['checks'] if c['match'] is not True]
        check('13.2 replay equivalence: the rebuilt state has the same hash as the original run',
              len(rep2['checks']) >= 6 and not bad,
              json.dumps({'checkpoints': rep2['checkpoints'], 'hashes': rep2['hashes'],
                          'failures': bad[:3], 'ok': len(rep2['checks']) - len(bad)}))

        # ============================================================ 3. fork consistency
        rep3 = page.evaluate("""async () => {
            const app = window.HAL_APP, H = window.__invHelpers;
            const T = 6, N = 6, TOTAL = T + N;
            const tape = await H.runScripted(app, window.__invSpec(), TOTAL);
            // continuous run up to T+N
            const cont = await H.run(app, window.__invSpec(), tape, TOTAL);
            // run up to T, export, import, continue up to T+N
            await H.run(app, window.__invSpec(), tape, T);
            const pkg = app.runPackage();
            const report = await app.importRun(pkg, 'resume');
            for (let t = 0; t < N; t++) { if (app.E.w.meta.ended) break; await app.sim.step(); }
            const E = app.E;
            const forked = (E.log.hashes || []).map(h => h.hash);
            return {
              manifest_ok: report.manifest_ok, issues: report.issues.length,
              cont_total: cont.hashes.length, forked_total: forked.length,
              cont_tail: cont.hashes.slice(T), forked_tail: forked.slice(T),
              cont_events: cont.events.length, forked_events: (E.log.events || []).length,
              pkg_has: { manifest: !!pkg.run_manifest, causal: (pkg.causal_log || []).length,
                         llm: (pkg.llm_log || []).length, hashes: (pkg.state_hashes || []).length,
                         snapshots: (pkg.snapshots || []).length, deltas: (pkg.deltas || []).length }
            };
        }""")
        check('13.3 fork: the manifest of the exported package is valid',
              rep3['manifest_ok'] is True and rep3['issues'] == 0,
              json.dumps({'manifest_ok': rep3['manifest_ok'], 'issues': rep3['issues']}))
        check('13.3 fork: the .halrun.json package carries manifest, causal_log, hashes, snapshots and deltas',
              rep3['pkg_has']['manifest'] and rep3['pkg_has']['hashes'] > 0 and rep3['pkg_has']['snapshots'] > 0,
              json.dumps(rep3['pkg_has']))
        check('13.3 fork: continuing after export/import reproduces the hashes of the continuous run',
              rep3['cont_tail'] == rep3['forked_tail'] and len(rep3['cont_tail']) > 0,
              json.dumps({'cont': rep3['cont_tail'], 'forked': rep3['forked_tail']}))

        # ============================================================ 4. PRNG isolation
        rep4 = page.evaluate("""async () => {
            const app = window.HAL_APP, H = window.__invHelpers;
            const TICKS = 12;
            const coinRule = [{ id: 'coin', on: 'tick', chance: 0.5, do: [{ log: 'coin' }] }];
            const spec = window.__invSpec({ rules: coinRule });
            const runWith = async (actionA1) => {
              app.loadWorld(window.__invSpec({ rules: coinRule }), true);
              const tape = [];
              for (let t = 1; t <= TICKS; t++) {
                tape.push({ tick: t, agent: 'a1', decision: { action: actionA1 } });
                tape.push({ tick: t, agent: 'a2', decision: { action: { do: 'wait' } } });
              }
              app.mockTape = tape;
              for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://tape' });
              for (let t = 0; t < TICKS; t++) { if (app.E.w.meta.ended) break; await app.sim.step(); }
              const E = app.E;
              const draws = (E.log.events || []).filter(e => e.type === 'rule' && e.rule === 'coin').map(e => e.tick);
              return { draws: draws, all_rule_ticks: (E.log.events || []).filter(e => e.type === 'rule').map(e => e.tick) };
            };
            const A = await runWith({ do: 'wait' });
            const B = await runWith({ do: 'look' });
            const C = await runWith({ do: 'say', text: 'outra rota' });
            return { a: A.draws, b: B.draws, c: C.draws,
                     same_ab: JSON.stringify(A.draws) === JSON.stringify(B.draws),
                     same_ac: JSON.stringify(A.draws) === JSON.stringify(C.draws) };
        }""")
        check('13.4 PRNG isolation: changing the decision of agent A does not change the environmental rule draws',
              rep4['same_ab'] and rep4['same_ac'] and len(rep4['a']) > 0,
              json.dumps({'wait': rep4['a'], 'look': rep4['b'], 'say': rep4['c']}))

        # ============================================================ invariants and hashes
        inv = page.evaluate("""async () => {
            const app = window.HAL_APP, H = window.__invHelpers;
            const tape = await H.runScripted(app, window.__invSpec(), 10);
            await H.run(app, window.__invSpec(), tape, 10);
            const E = app.E;
            return {
              hashes: (E.log.hashes || []).length,
              invariants: (E.log.invariants || []).length,
              violations: (E.log.invariants || []).flatMap(r => r.violations || []),
              causal: (E.log.causal || []).length,
              causal_layers: (E.log.causal || []).slice(0, 1).map(c => Object.keys(c)),
              manifest: !!E.runManifest, manifest_hash: !!E.manifestHash,
              manifest_frozen: E.runManifest ? Object.isFrozen(E.runManifest) : false
            };
        }""")
        check('13.x integrity: every tick records the state_hash and the invariants list',
              inv['hashes'] > 0 and inv['invariants'] > 0, json.dumps({'hashes': inv['hashes'], 'invariantes': inv['invariants']}))
        check('13.x integrity: no invariant violation detected',
              len(inv['violations']) == 0, json.dumps(inv['violations'][:5]))
        check('13.x run manifest: created, frozen and hashed',
              inv['manifest'] and inv['manifest_hash'] and inv['manifest_frozen'],
              json.dumps({'manifest': inv['manifest'], 'hash': inv['manifest_hash'], 'frozen': inv['manifest_frozen']}))

        check('13.x no fatal JS error during the verification', not errs, json.dumps(errs[:5]))

        b.close()

    ok = sum(1 for r in RESULTS if r['ok'])
    print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
    (ARTIFACTS / 'invariance-report.json').write_text(json.dumps(RESULTS, indent=1, ensure_ascii=False))
    sys.exit(0 if ok == len(RESULTS) else 1)


if __name__ == '__main__':
    main()
