#!/usr/bin/env python3
"""
Verification by EXECUTION — Stage F3/F4 of EN-10.2.3a.
Covers Part II.10 (meta.turnMode + per-domain sub-PRNGs), II.3 (parseDecision
prioritises the final JSON block) and II.14 (meta.maxConcurrentEpisodes).
Usage: python3 test_1023_f34.py <path-to-html>
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


SPEC = """
window.__spec3 = function (over) {
  over = over || {};
  const s = {
    meta: { name: 'TURN', seed: 99, spawn: 'r1' },
    rooms: [{ id: 'r1', name: 'Room One', grid: [0, 0] }, { id: 'r2', name: 'Room Two', grid: [1, 0] }],
    doors: [{ id: 'd1', a: 'r1', b: 'r2', state: 'open' }],
    entities: [{ id: 'ball', name: 'Ball', room: 'r1', shape: 'box', props: { takeable: true } }],
    agents: [{ id: 'a1', name: 'A1', room: 'r1', controller: { type: 'bot' } },
             { id: 'a2', name: 'A2', room: 'r1', controller: { type: 'bot' } }],
    rules: []
  };
  if (over.meta) Object.assign(s.meta, over.meta);
  return s;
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

        # ==================================================== II.10 sub-PRNGs
        prng = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec3(), true);
            const E = window.HAL_APP.E;
            const seq = (R) => [R.next(), R.next(), R.next()];
            const a = seq(E.rng('world', 3));
            const b = seq(E.rng('world', 3));
            const c = seq(E.rng('order', 3));
            const d = seq(E.rng('agent', 'a1', 3));
            const e2 = seq(E.rng('agent', 'a2', 3));
            return {same: JSON.stringify(a) === JSON.stringify(b), diffDomain: JSON.stringify(a) !== JSON.stringify(c),
                    diffAgent: JSON.stringify(d) !== JSON.stringify(e2), a, c};
        }""")
        check('II.10 rng(domain, ...): the same domain and parts give the same stream',
              prng['same'], json.dumps(prng['a']))
        check('II.10 rng: different domains give different streams',
              prng['diffDomain'], json.dumps(prng['c']))
        check('II.10 rng: different agents give different streams',
              prng['diffAgent'], '')

        order = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec3(), true);
            const E = window.HAL_APP.E;
            const ids = E.activeAgents();
            const o1 = E.turnOrder(ids);
            const o2 = E.turnOrder(ids);
            const r1 = [E.rng('order', 1).next(), E.rng('order', 1).next()];
            E.w.meta.seed = 12345;
            const r2 = [E.rng('order', 1).next(), E.rng('order', 1).next()];
            const o3 = E.turnOrder(ids);
            return {stable: JSON.stringify(o1) === JSON.stringify(o2), other: JSON.stringify(r1) !== JSON.stringify(r2), o1};
        }""")
        check('II.10 turnOrder is stable for the same tick (ceteris paribus)',
              order['stable'], json.dumps(order['o1']))
        check('II.10 the sub-PRNG changes with the world seed',
              order['other'], '')

        # ==================================================== II.10 turnMode
        mode = page.evaluate("""() => {
            const E0 = window.HAL_APP.E;
            const def = E0.turnMode();
            window.HAL_APP.loadWorld(window.__spec3({meta: {turnMode: 'round_robin'}}), true);
            const E = window.HAL_APP.E;
            const ids = E.activeAgents();
            E.w.meta.tick = 1;
            E.w.meta.turnMode = 'simultaneous';
            const base = E.turnOrder(ids);
            E.w.meta.turnMode = 'round_robin';
            const rot = E.turnOrder(ids);
            const k = E.w.meta.tick % ids.length;
            const expected = base.slice(k).concat(base.slice(0, k));
            return {def, mode: E.turnMode(), base, rot, expected, match: JSON.stringify(rot) === JSON.stringify(expected)};
        }""")
        check('II.10 the default mode is simultaneous',
              mode['def'] == 'simultaneous', mode['def'])
        check('II.10 round_robin rotates the order every tick',
              mode['match'], json.dumps({'base': mode['base'], 'rot': mode['rot'], 'expected': mode['expected']}))

        # sequential vs simultaneous: the agent that acts later sees the world already changed
        turn = page.evaluate("""async () => {
            const sim = window.HAL_APP.sim;
            const orig = sim.decide.bind(sim);
            const run = async (mode) => {
                window.HAL_APP.loadWorld(window.__spec3({meta: {turnMode: mode}}), true);
                const E = window.HAL_APP.E;
                const rows = [];
                sim.decide = async (aid, obs) => {
                    const other = aid === 'a1' ? 'a2' : 'a1';
                    rows.push({aid, tick: E.w.meta.tick, sees: (obs.agents || []).some(x => x.id === other)});
                    // a1 alternates between the two rooms; a2 stays
                    const action = aid === 'a1'
                        ? { do: 'move', to: E.w.agents.a1.room === 'r1' ? 'd1' : 'd1' }
                        : { do: 'wait' };
                    if (aid === 'a1' && E.w.agents.a1.room === 'r2') { /* goes back through the same door */ }
                    return { decision: { think: 'x', action }, meta: {} };
                };
                for (let i = 0; i < 12; i++) await sim.step();
                sim.decide = orig;
                // per tick: does a1 see a2? / does a2 see a1?
                const byTick = {};
                for (const r of rows) {
                    byTick[r.tick] = byTick[r.tick] || {};
                    byTick[r.tick][r.aid] = r.sees;
                }
                return Object.keys(byTick).sort().map(k => [byTick[k].a1, byTick[k].a2]);
            };
            const simult = await run('simultaneous');
            const seq = await run('sequential');
            const rr = await run('round_robin');
            return {simult, seq, rr};
        }""")
        check('II.10 in simultaneous both agents see the SAME state on the tick',
              all(x[0] == x[1] for x in turn['simult']), json.dumps(turn['simult'][:6]))
        check('II.10 in sequential the later agent sees an already changed state',
              any(x[0] != x[1] for x in turn['seq']), json.dumps(turn['seq'][:6]))
        check('II.10 round_robin is sequential too',
              any(x[0] != x[1] for x in turn['rr']), json.dumps(turn['rr'][:6]))

        # ==================================================== II.3 parseDecision
        pd = page.evaluate("""() => {
            const p = window.HL.parseDecision;
            const r = [];
            r.push(['final', p('<think>thinking about it</think> {"action":{"do":"use","target":"lamp"}}')]);
            r.push(['dois blocos', p('{"action":{"do":"first"}} {"action":{"do":"second"}}')]);
            r.push(['lixo antes', p('not json {oops} {"action":{"do":"third"}}')]);
            r.push(['bloco final sem acao', p('{"action":{"do":"a"}} {"note":"just prose"}')]);
            r.push(['just one', p('{"action":{"do":"only"}}')]);
            return r;
        }""")
        check('II.3 parseDecision prioritises the final JSON block',
              pd[1][1]['action']['do'] == 'second', json.dumps(pd[1][1]))
        check('II.3 parseDecision ignores junk before the JSON',
              pd[2][1]['action']['do'] == 'third', json.dumps(pd[2][1]))
        check('II.3 parseDecision accepts a thinking block before the JSON',
              pd[0][1]['action']['do'] == 'use', json.dumps(pd[0][1]))
        check('II.3 parseDecision with a final block without action keeps the previous decision',
              pd[3][1]['action']['do'] == 'a', json.dumps(pd[3][1]))
        check('II.3 parseDecision still reads a single block',
              pd[4][1]['action']['do'] == 'only', json.dumps(pd[4][1]))

        # ==================================================== II.14 maxConcurrentEpisodes
        conc = page.evaluate("""() => {
            const house = () => JSON.parse(JSON.stringify(window.HL_WORLD.DEFAULT_WORLD));
            window.HAL_APP.loadWorld(house(), true);
            const E = window.HAL_APP.E;
            E.w.meta.maxConcurrentEpisodes = 1;
            const first = E.mountEpisode(window.HL_WORLD.houseSource('p2_1'), {});
            let err = null;
            try { E.mountEpisode(window.HL_WORLD.houseSource('p7_1'), {}); } catch (e) { err = e.message; }
            window.HAL_APP.loadWorld(house(), true);
            const E2 = window.HAL_APP.E;
            const a = E2.mountEpisode(window.HL_WORLD.houseSource('p2_1'), {});
            let err2 = null, second = null;
            try { second = E2.mountEpisode(window.HL_WORLD.houseSource('p7_1'), {}); } catch (e) { err2 = e.message; }
            return {first, err, a, second, err2, episodes: Object.keys(E2.w.episodes)};
        }""")
        check('II.14 meta.maxConcurrentEpisodes blocks the second active episode',
              conc['err'] and 'maxConcurrentEpisodes' in conc['err'], str(conc['err'])[:200])
        check('II.14 without the declared limit there is no ceiling (RUN ARMS mounts one episode per arm)',
              conc['second'] and not conc['err2'] and len(conc['episodes']) == 2,
              json.dumps({'a': conc['a'], 'second': conc['second'], 'err2': conc['err2'], 'eps': conc['episodes']}))

        # validation
        val = page.evaluate("""() => {
            const s1 = window.__spec3({meta: {turnMode: 'turbo'}});
            const s2 = window.__spec3({meta: {maxConcurrentEpisodes: 0}});
            const lint = s => window.HL.lintWorld(s).map(f => f.severity + ' ' + f.code + ' ' + f.path + ': ' + f.message);
            let loads = true; try { new window.HL.Engine(s1); } catch (e) { loads = false; }
            return {t: lint(s1), m: lint(s2), loads};
        }""")
        check('II.10 lint: an unknown turnMode is reported as an error (the world still loads)',
              val['loads'] and any('turnMode' in e and e.startswith('error') for e in val['t']), json.dumps(val['t'])[:200])
        check('II.14 lint: an invalid maxConcurrentEpisodes is reported as an error',
              any('maxConcurrentEpisodes' in e and e.startswith('error') for e in val['m']), json.dumps(val['m'])[:200])

        print('\n--- page errors:', errs[:3])
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        b.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
