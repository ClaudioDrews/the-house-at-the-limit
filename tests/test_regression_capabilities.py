#!/usr/bin/env python3
"""
Verification by EXECUTION — Stage F1 of EN-10.2.3a (Part II.9).
Covers meta.capabilities and multiple forecasts with "required".
Usage: python3 test_1023_f1.py <path-to-html>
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
window.__spec = function (over) {
  const s = {
    meta: { name: 'CAPS', seed: 7, spawn: 'r1', allowCreate: true, agentRules: 'author',
      capabilities: { allowCreate: false, createAnywhere: false, createStructuredProps: false,
                      allowAgentRules: 'none', maxInventory: 1 },
      forecasts: [
        { id: 'f_a', verb: 'use', target: 'lamp', question: 'Will the lamp turn on?', outcome: 'vars.lit', required: true },
        { id: 'f_b', verb: 'use', target: 'lamp', question: 'Will the lamp stay on?', outcome: 'vars.lit', required: true },
        { id: 'f_c', verb: 'use', target: 'lamp', question: 'Optional question?', outcome: 'vars.lit', required: false }
      ] },
    rooms: [{ id: 'r1', name: 'Room One', grid: [0, 0], desc: 'A room.' },
            { id: 'r2', name: 'Room Two', grid: [1, 0], desc: 'Another room.' }],
    doors: [{ id: 'd1', a: 'r1', b: 'r2', state: 'open' }],
    entities: [{ id: 'lamp', name: 'Lamp', room: 'r1', shape: 'lamp', props: { on: false } },
               { id: 'stone', name: 'Stone', room: 'r1', shape: 'box', props: { takeable: true } },
               { id: 'stone2', name: 'Stone Two', room: 'r1', shape: 'box', props: { takeable: true } }],
    agents: [{ id: 'a1', name: 'A', room: 'r1', controller: { type: 'bot' } }],
    rules: [{ id: 'lamp_on', on: 'use', do: [{ set: 'vars.lit', value: 1 }] }]
  };
  if (over) { const ov = JSON.parse(JSON.stringify(over));
    if (ov.meta) Object.assign(s.meta, ov.meta);
    if (ov.caps) s.meta.capabilities = ov.caps;
    if (ov.noCaps) delete s.meta.capabilities;
    if (ov.forecasts) s.meta.forecasts = ov.forecasts;
    if (ov.agents) s.agents = ov.agents;
    if (ov.entities) s.entities = ov.entities;
  }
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

        # =============================================== validation: several forecasts per verb/target
        val = page.evaluate("""() => {
            const s = window.__spec();
            const errs = window.HL.validateSpec(s);
            return {errs, hasOld: errs.some(e => /One forecast per verb/.test(e)),
                    hasUnique: errs.some(e => /Forecast ids must be unique/.test(e))};
        }""")
        check('II.9 validation: several forecasts per verb/target pair are accepted',
              not val['hasOld'], json.dumps(val['errs'])[:260])

        dup = page.evaluate("""() => {
            const s = window.__spec({forecasts: [
              { id: 'f_x', verb: 'use', target: 'lamp', question: 'q?', outcome: 'vars.lit' },
              { id: 'f_x', verb: 'use', target: 'lamp', question: 'q?', outcome: 'vars.lit' }]});
            return window.HL.lintWorld(s).map(f => f.severity + ' ' + f.code + ' ' + f.path + ': ' + f.message);
        }""")
        check('II.9 lint: duplicate forecast ids are reported as errors (the world still loads)',
              any('Forecast ids must be unique' in e and e.startswith('error') for e in dup), json.dumps(dup)[:200])

        reqbad = page.evaluate("""() => {
            const s = window.__spec({forecasts: [
              { id: 'f_x', verb: 'use', target: 'lamp', question: 'q?', outcome: 'vars.lit', required: 'yes' }]});
            return window.HL.lintWorld(s).map(f => f.severity + ' ' + f.code + ' ' + f.path + ': ' + f.message);
        }""")
        check('II.9 lint: a non-boolean "required" is reported as an error',
              any('required: must be true or false' in e and e.startswith('error') for e in reqbad), json.dumps(reqbad)[:200])

        # =============================================== capabilities
        caps = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec(), true);
            const E = window.HAL_APP.E;
            return E.capabilities();
        }""")
        check('II.9 meta.capabilities: the five keys are read',
              caps['allowCreate'] is False and caps['createAnywhere'] is False
              and caps['createStructuredProps'] is False and caps['allowAgentRules'] == 'none'
              and caps['maxInventory'] == 1, json.dumps(caps))

        legacy = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec({noCaps: true, meta: {allowCreate: false, agentRules: 'none', maxInventory: 2}}), true);
            return window.HAL_APP.E.capabilities();
        }""")
        check('II.9 meta.capabilities: the legacy keys still apply',
              legacy['allowCreate'] is False and legacy['allowAgentRules'] == 'none' and legacy['maxInventory'] == 2,
              json.dumps(legacy))

        # create blocked
        create = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec(), true);
            const E = window.HAL_APP.E;
            const res = E.act('a1', { action: { do: 'create', name: 'Rock' } });
            const res2 = E.act('a1', { action: { do: 'define_rule', rule: { on: 'use', do: [] } } });
            return {create: res.status + ' | ' + res.text, rule: res2.status + ' | ' + res2.text,
                    entities: Object.keys(E.w.entities)};
        }""")
        check('II.9 capabilities.allowCreate=false blocks object creation',
              create['create'].startswith('fail') and 'not allowed' in create['create'], json.dumps(create)[:240])
        check('II.9 capabilities.allowAgentRules=none blocks define_rule',
              create['rule'].startswith('fail') and 'not allowed' in create['rule'], json.dumps(create)[:240])

        # allowAgentRules 'all'
        rulesall = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec({caps: {allowAgentRules: 'all'}}), true);
            const E = window.HAL_APP.E;
            const res = E.act('a1', { action: { do: 'define_rule', rule: { id: 'r_new', on: 'use', do: [] } } });
            return {status: res.status, text: res.text, rules: E.allRules().length};
        }""")
        check('II.9 capabilities.allowAgentRules=all allows define_rule for everyone',
              rulesall['status'] == 'ok' and rulesall['rules'] >= 2, json.dumps(rulesall)[:220])

        # maxInventory
        inv = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec(), true);
            const E = window.HAL_APP.E;
            const r1 = E.act('a1', { action: { do: 'take', target: 'stone' } });
            const r2 = E.act('a1', { action: { do: 'take', target: 'stone2' } });
            return {r1: r1.status, r2: r2.status + ' | ' + r2.text, holding: E.inventory('a1').length};
        }""")
        check('II.9 capabilities.maxInventory limits the inventory',
              inv['r1'] == 'ok' and inv['r2'].startswith('fail') and inv['holding'] == 1, json.dumps(inv)[:220])

        # createStructuredProps
        props = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec({caps: {allowCreate: true, createStructuredProps: true}}), true);
            const E = window.HAL_APP.E;
            E.act('a1', { action: { do: 'create', name: 'Box', props: { tag: 'red', nested: { a: 1 } } } });
            const created = Object.values(E.w.entities).find(e => e.name === 'Box');
            window.HAL_APP.loadWorld(window.__spec({caps: {allowCreate: true, createStructuredProps: false}}), true);
            const E2 = window.HAL_APP.E;
            E2.act('a1', { action: { do: 'create', name: 'Box2', props: { tag: 'red', nested: { a: 1 } } } });
            const created2 = Object.values(E2.w.entities).find(e => e.name === 'Box2');
            return {withStruct: created ? created.props : null, withoutStruct: created2 ? created2.props : null};
        }""")
        check('II.9 capabilities.createStructuredProps=true preserves nested props',
              props['withStruct'] and isinstance(props['withStruct'].get('nested'), dict), json.dumps(props)[:240])
        check('II.9 capabilities.createStructuredProps=false drops nested props',
              props['withoutStruct'] and 'nested' not in props['withoutStruct'], json.dumps(props)[:240])

        # createAnywhere
        anywhere = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec({caps: {allowCreate: true, createAnywhere: true}}), true);
            const E = window.HAL_APP.E;
            E.act('a1', { action: { do: 'create', name: 'Remote', room: 'r2' } });
            const e = Object.values(E.w.entities).find(x => x.name === 'Remote');
            window.HAL_APP.loadWorld(window.__spec({caps: {allowCreate: true, createAnywhere: false}}), true);
            const E2 = window.HAL_APP.E;
            E2.act('a1', { action: { do: 'create', name: 'Remote2', room: 'r2' } });
            const e2 = Object.values(E2.w.entities).find(x => x.name === 'Remote2');
            return {anywhere: e ? e.room : null, local: e2 ? e2.room : null, agentRoom: 'r1'};
        }""")
        check('II.9 capabilities.createAnywhere=true creates in the requested room',
              anywhere['anywhere'] == 'r2', json.dumps(anywhere))
        check('II.9 capabilities.createAnywhere=false creates in the agent\'s own room',
              anywhere['local'] == 'r1', json.dumps(anywhere))

        # =============================================== forecasts: multiple + required
        fc = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec(), true);
            const E = window.HAL_APP.E;
            const obs = E.observe('a1');
            const noForecast = E.act('a1', { action: { do: 'use', target: 'lamp' } });
            const oneOnly = E.act('a1', { action: { do: 'use', target: 'lamp' }, forecast: { id: 'f_a', p: 0.7 } });
            const both = E.act('a1', { action: { do: 'use', target: 'lamp' },
                forecast: { id: 'f_a', p: 0.7 }, forecasts: [{ id: 'f_b', p: 0.3 }] });
            return {obsForecast: obs.forecasts, noForecast: noForecast.status + ' | ' + noForecast.text,
                    oneOnly: oneOnly.status + ' | ' + oneOnly.text, both: both.status + ' | ' + both.text,
                    records: E.log.forecasts.map(f => ({ id: f.id, p: f.p, brier: f.brier }))};
        }""")
        check('II.9 observation exposes "required" per forecast',
              fc['obsForecast'] and all('required' in q for q in fc['obsForecast'])
              and [q['required'] for q in fc['obsForecast']] == [True, True, False], json.dumps(fc['obsForecast']))
        check('II.9 a missing mandatory forecast blocks the action',
              fc['noForecast'].startswith('blocked') and 'Supply forecast' in fc['noForecast'], json.dumps(fc)[:240])
        check('II.9 with two mandatory forecasts, answering only one still blocks',
              fc['oneOnly'].startswith('blocked') and 'f_b' in fc['oneOnly'], json.dumps(fc)[:240])
        check('II.9 answering both mandatory ones runs the action and records both',
              fc['both'].startswith('ok') and len(fc['records']) == 2
              and [r['id'] for r in fc['records']] == ['f_a', 'f_b'], json.dumps(fc)[:300])
        check('II.9 an optional forecast is not required',
              all(r['id'] != 'f_c' for r in fc['records']), json.dumps(fc['records']))

        # an optional forecast can be answered
        opt = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec(), true);
            const E = window.HAL_APP.E;
            const res = E.act('a1', { action: { do: 'use', target: 'lamp' },
                forecast: { id: 'f_a', p: 0.7 }, forecasts: [{ id: 'f_b', p: 0.3 }, { id: 'f_c', p: 0.9 }] });
            return {status: res.status, ids: E.log.forecasts.map(f => f.id)};
        }""")
        check('II.9 an answered optional forecast is also recorded',
              opt['status'] == 'ok' and 'f_c' in opt['ids'], json.dumps(opt))

        # the bot answers all the mandatory ones
        bot = page.evaluate("""async () => {
            window.HAL_APP.loadWorld(window.__spec(), true);
            const E = window.HAL_APP.E;
            const bot = window.HAL_APP.sim.bot('a1');
            ['inspect:lamp', 'read:lamp', 'take:lamp'].forEach(k => bot.tried.add(k));
            const obs = { see: [], you: { id: 'a1', holding: [{ id: 'lamp', name: 'Lamp' }] }, room: { id: 'r1', lit: true },
                          agents: [], last_result: null,
                          forecasts: [{ id: 'f_a', verb: 'use', target: 'lamp', required: true },
                                      { id: 'f_b', verb: 'use', target: 'lamp', required: true },
                                      { id: 'f_c', verb: 'use', target: 'lamp', required: false }] };
            const d = bot.decide(obs);
            return {forecast: d.forecast || null, forecasts: d.forecasts || []};
        }""")
        check('II.9 the bot answers all mandatory forecasts',
              bot['forecast'] and bot['forecast']['id'] == 'f_a'
              and any(f['id'] == 'f_b' for f in bot['forecasts']), json.dumps(bot))

        # the prompt explains the forecast list
        pr = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec(), true);
            const E = window.HAL_APP.E;
            const p = window.HL.buildSystemPrompt(E, E.w.agents.a1, 'GUIDE');
            return p;
        }""")
        check('II.9 the prompt explains the list answer ("forecasts")',
              'forecasts' in pr and 'required' in pr.lower(),
              ' | '.join([l for l in pr.split('\n') if 'forecast' in l.lower()])[:300])

        print('\n--- page errors:', errs[:3])
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        b.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
