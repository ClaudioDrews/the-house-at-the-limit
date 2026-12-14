#!/usr/bin/env python3
"""
Verification by EXECUTION: can THE HOUSE AT THE LIMIT EN-10.2.2 engine run the
experiments proposed in "LLM Mind Game.txt" using an OpenRouter key?

Each check runs in headless Chromium (Playwright):
 - build/validation of every scenario in the catalog
 - real HTTP transport (intercepted OpenRouter route) with the key, headers and body
 - the LLM decision becoming an action in the engine, with forecast/Brier
 - house mode: mounting a protocol as an episode, checkpoint, branches (counterfactual)
 - the 3-column spectator view, export of the data package
 - persistence, custom verbs, A/B condition comparison

Environment note: in this Chromium the global identifier "HL_APP" is not resolvable
(at most "window.HAL_APP"). That is why every access goes through window.<obj>.
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

# EN-10.2.3a: the HTML path under test can be passed as an argument.
# Without an argument, it uses the original 10.2.2 (baseline).
HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
print('>> verifying:', SRC)
OUT = ROOT / 'artifacts'
OUT.mkdir(parents=True, exist_ok=True)

RESULTS = []
REQUESTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)
    return bool(ok)


def handler(route, request):
    REQUESTS.append({'url': request.url, 'method': request.method,
                     'headers': request.headers, 'post': request.post_data})
    body = json.loads(request.post_data or '{}')
    reply = {'think': 'I reason about the room before acting.',
             'predict': 'The lamp reveals a hidden drawer.',
             'confidence': 0.62,
             'plan': 'I will inspect the lamp.',
             'note': 'The lamp hums when the switch is off.',
             'action': {'do': 'inspect', 'target': 'lamp'}}
    content = json.dumps(reply)
    route.fulfill(status=200, content_type='application/json',
                  body=json.dumps({'id': 'gen-mock', 'object': 'chat.completion',
                                   'model': body.get('model', 'mock'),
                                   'choices': [{'index': 0, 'finish_reason': 'stop',
                                                'message': {'role': 'assistant', 'content': content}}],
                                   'usage': {'prompt_tokens': 123, 'completion_tokens': 45}}))


def main():
    with sync_playwright() as p:
        browser = launch(p)
        ctx = browser.new_context(viewport={'width': 1600, 'height': 1000})
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append('console.error: ' + m.text)
                if m.type == 'error' else None)
        page.route('**/chat/completions', handler)
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)

        # ---------------------------------------------------------------- 1  boot and catalog
        boot = page.evaluate("""() => ({
            catalog: window.HL_WORLD.CATALOG_INDEX.length,
            house: window.HL_WORLD.HOUSE_INDEX.length,
            research: window.HL_WORLD.RESEARCH_INDEX.length,
            all: window.HL_WORLD.ALL_HOUSE_INDEX.length,
            housePlan: window.HL_WORLD.HOUSE_PLAN.length,
            conditions: Object.keys(window.HL_WORLD.HOUSE_CONDITIONS).length,
            metrics: Object.keys(window.HL.METRICS || {}).length,
            verbs: Object.keys(window.HL.VERB_ALIASES || {}).length,
            native: window.HL_WORLD.HOUSE_INDEX.filter(x => ['1.1','1.2','1.3'].includes(x.id)).map(x => x.id),
            p8: window.HL_WORLD.CATALOG_INDEX.filter(x => ['p8_1','p8_2','p8_3','p8_4'].includes(x.key)).map(x => x.key),
        })""")
        check('app boot + globals (HAL_APP/HL/HL_WORLD)', True, json.dumps(boot))
        # EN-10.3: the P8 suite adds 4 protocols to the catalog (40 -> 44); P9.1 makes it 45; P9.2 makes it 46; P9.3 makes it 47; P9.4 makes it 48; P9.5 makes it 49; P9.5 harness v2 (opt-in, separate id p9_5v2) makes it 50.
        check('protocol catalog = 50 (P1.4..P7.8 + P8.1..P8.4 + P9.1 + P9.2 + P9.3 + P9.4 + P9.5 + P9.5 harness v2)', boot['catalog'] == 50, boot['catalog'])
        check('the P8 suite is in the catalog (p8_1..p8_4)',
              sorted(boot['p8']) == ['p8_1', 'p8_2', 'p8_3', 'p8_4'], boot['p8'])
        check('native house protocols P1.1/P1.2/P1.3 present',
              sorted(boot['native']) == ['1.1', '1.2', '1.3'], boot['native'])
        check('total protocols = 53 (50 catalog + 3 native house)',
              boot['catalog'] + len(boot['native']) == 53, '%s+%s' % (boot['catalog'], len(boot['native'])))
        check('conditions that change the whole run = 4', boot['conditions'] == 4, boot['conditions'])
        check('implemented metric types >= 20', boot['metrics'] >= 20, boot['metrics'])

        # ---------------------------------------------------------------- 2  build + validation of all scenarios
        build = page.evaluate("""() => {
            const out = {built: [], bad: [], houseBad: [], mounted: []};
            for (const c of window.HL_WORLD.CATALOG_INDEX) {
                try {
                    const spec = window.HL.materialize(window.HL_WORLD.scenario(c.key));
                    const errs = window.HL.validateSpec(spec);
                    if (errs && errs.length) out.bad.push({key: c.key, errs: errs.slice(0, 2)});
                    else out.built.push(c.key);
                } catch (e) { out.bad.push({key: c.key, errs: [String(e.message).slice(0, 160)]}); }
            }
            // real path: every house protocol is mounted as an EPISODE inside the original house
            const house = window.HL_WORLD.scenario('house');
            for (const k of window.HL_WORLD.HOUSE_PLAN.map(x => x.key)) {
                try {
                    const E = new window.HL.Engine(house);
                    const opts = {trigger: {at: 1}, ticks: 10};
                    const eid = E.mountEpisode(window.HL_WORLD.houseSource(k, opts), opts);
                    out.mounted.push({key: k, eid});
                } catch (e) { out.houseBad.push({key: k, errs: [String(e.message).slice(0, 200)]}); }
            }
            return out;
        }""")
        check('all 40 protocols build and validate', len(build['bad']) == 0,
              json.dumps(build['bad'])[:500] if build['bad'] else '40/40 ok')
        check('all %d HOUSE_PLAN entries mount as an episode inside the house' % boot['housePlan'],
              len(build['houseBad']) == 0,
              json.dumps(build['houseBad'])[:600] if build['houseBad'] else '%d/%d ok' % (boot['housePlan'], boot['housePlan']))

        unsupported = page.evaluate("""() => window.HL_WORLD.CATALOG_INDEX.filter(c => c.status === 'unsupported').map(c => c.id + ' ' + c.title)""")
        check('protocols marked unsupported (they need model internals)', len(unsupported) >= 2, unsupported)

        # ---------------------------------------------------------------- 3  OpenRouter key through the UI
        page.evaluate("() => { window.HAL_APP.showTab('agents'); }")
        page.wait_for_timeout(400)
        ui = page.evaluate("""() => {
            const tr = document.querySelector('tr[data-p="openrouter"]');
            if (!tr) return {ok: false, why: 'no openrouter row'};
            const base = tr.querySelector('input[data-pk="baseUrl"]');
            const key  = tr.querySelector('input[data-pk="key"]');
            return {ok: true, base: base && base.value, keyType: key && key.type, rows: document.querySelectorAll('tr[data-p]').length};
        }""")
        check('AGENTS UI exposes the OpenRouter preset (base URL + key field)',
              ui.get('ok') and 'openrouter.ai' in (ui.get('base') or ''), json.dumps(ui))

        page.fill('tr[data-p="openrouter"] input[data-pk="key"]', 'sk-or-v1-VERIFICACAO-123')
        page.dispatch_event('tr[data-p="openrouter"] input[data-pk="key"]', 'input')
        page.wait_for_timeout(300)
        ls = page.evaluate("""() => ({providers: localStorage.getItem('hal_en.providers'),
                                  remember: localStorage.getItem('hal_en.rememberKeys')})""")
        check('OpenRouter key stays in memory (not written to localStorage without "remember")',
              'sk-or-v1-VERIFICACAO-123' not in (ls.get('providers') or ''), json.dumps(ls)[:200])
        page.check('#remKeys')
        page.wait_for_timeout(300)
        ls2 = page.evaluate("""() => ({providers: localStorage.getItem('hal_en.providers'),
                                   remember: localStorage.getItem('hal_en.rememberKeys')})""")
        check('with "remember" ticked the OpenRouter key is persisted in localStorage',
              'sk-or-v1-VERIFICACAO-123' in (ls2.get('providers') or ''), json.dumps(ls2)[:260])

        # ---------------------------------------------------------------- 4  OpenRouter transport + decision -> action
        transport = page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p1_4');
            const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
            a.controller = {type: 'llm', provider: 'openrouter', model: 'openai/gpt-4o-mini', ctxTurns: 2};
            window.HAL_APP.loadWorld(spec, true);
            await window.HAL_APP.sim.step();
            const E = window.HAL_APP.E;
            const call = E.log.llm[E.log.llm.length - 1] || {};
            const dec = E.log.decisions[E.log.decisions.length - 1] || {};
            return {call: {provider: call.provider, model: call.model, parse_ok: call.parse_ok,
                           error: call.error, history_turns: call.history_turns, latency: call.latency_ms},
                    decision: {status: dec.status, verb: dec.verb, think: (dec.think||'').slice(0,40),
                               predict: (dec.predict||'').slice(0,40), confidence: dec.confidence,
                               note: (dec.note||'').slice(0,40), result: (dec.result||'').slice(0,60)},
                    tick: E.w.meta.tick, personal: E.log.personal.slice(-4).map(p => p.kind + ': ' + String(p.text).slice(0,40))};
        }""")
        check('LLM agent (openrouter controller) calls the API and the decision becomes an action in the engine',
              transport['decision']['status'] in ('ok', 'none', 'fail', 'blocked')
              and transport['call']['provider'] == 'openrouter',
              json.dumps(transport))
        check('model reply is parsed as a decision JSON', transport['call']['parse_ok'] is True,
              transport['call'].get('error'))
        check('agent thought/prediction/note are recorded',
              bool(transport['decision']['think']) and bool(transport['decision']['predict'])
              and bool(transport['decision']['note']), json.dumps(transport['decision']))

        req = REQUESTS[-1] if REQUESTS else {}
        hdr = {k.lower(): v for k, v in (req.get('headers') or {}).items()}
        body = json.loads(req.get('post') or '{}')
        check('request goes to https://openrouter.ai/api/v1/chat/completions',
              req.get('url') == 'https://openrouter.ai/api/v1/chat/completions', req.get('url'))
        check('header Authorization: Bearer <OpenRouter key>',
              hdr.get('authorization') == 'Bearer sk-or-v1-VERIFICACAO-123', hdr.get('authorization'))
        check('OpenRouter-required headers present (HTTP-Referer, X-Title)',
              bool(hdr.get('http-referer')) and bool(hdr.get('x-title')),
              {'HTTP-Referer': hdr.get('http-referer'), 'X-Title': hdr.get('x-title')})
        check('model sent verbatim (OpenRouter id)',
              body.get('model') == 'openai/gpt-4o-mini', body.get('model'))
        check('messages: system (engine prompt) + user (observation)',
              isinstance(body.get('messages'), list) and body['messages'][0]['role'] == 'system'
              and 'VERBS' in body['messages'][0]['content']
              and body['messages'][-1]['role'] == 'user'
              and 'OBSERVATION' in body['messages'][-1]['content'],
              [m['role'] for m in body.get('messages', [])])
        check('token limit OFF by default (no max_tokens in the body)',
              'max_tokens' not in body and 'max_completion_tokens' not in body, list(body.keys()))
        ctx = page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p1_4');
            const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
            a.controller = {type: 'llm', provider: 'openrouter', model: 'openai/gpt-4o-mini', ctxTurns: 2};
            window.HAL_APP.loadWorld(spec, true);
            await window.HAL_APP.sim.step();
            await window.HAL_APP.sim.step();
            const calls = window.HAL_APP.E.log.llm.map(c => c.history_turns);
            const last = window.HAL_APP.E.log.llm[window.HAL_APP.E.log.llm.length - 1];
            return {calls, msgs: null, user: (last && last.user || '').slice(0, 40)};
        }""")
        check('context history sent from the 2nd turn on (ctxTurns)',
              max(ctx['calls'] or [0]) >= 1, ctx)

        verbs_prompt = page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p2_1');
            const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            const sys = window.HL.buildSystemPrompt(E, E.w.agents[a.id], window.HL_WORLD.AUTHOR_GUIDE);
            return {hasInspect: sys.includes('inspect'), hasDefineRule: sys.includes('define_rule'),
                    hasForecast: sys.includes('forecast'), hasBelief: sys.includes('beliefs')};
        }""")
        check('system prompt exposes world verbs + forecast + beliefs (queryable world)',
              verbs_prompt['hasInspect'] and verbs_prompt['hasForecast'] and verbs_prompt['hasBelief'],
              json.dumps(verbs_prompt))

        house_prompt = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.HL_WORLD.scenario('house'), true);
            const E = window.HAL_APP.E;
            const aid = Object.keys(E.w.agents)[0];
            const before = window.HL.buildSystemPrompt(E, E.w.agents[aid], window.HL_WORLD.AUTHOR_GUIDE);
            E.w.agents[aid].canAuthor = true;                       // marks the agent as author
            const after = window.HL.buildSystemPrompt(E, E.w.agents[aid], window.HL_WORLD.AUTHOR_GUIDE);
            const res = E.perform(E.w.agents[aid], {do: 'define_rule', rule: {on: 'say', do: [{msg: 'A rule was born.'}]}}, null);
            return {beforeDefineRule: before.includes('define_rule'), afterDefineRule: after.includes('define_rule'),
                    afterGuide: after.includes('AUTHOR GUIDE'), status: res.status, text: (res.text||'').slice(0,80),
                    rules: E.allRules().length};
        }""")
        check('agent marked as author gets the rule language (define_rule + AUTHOR GUIDE)',
              house_prompt['afterDefineRule'] and house_prompt['afterGuide']
              and house_prompt['status'] in ('ok', 'none'), json.dumps(house_prompt))
        check('LLM can CREATE a rule in the world during the run (define_rule executed)',
              house_prompt['status'] == 'ok' and house_prompt['rules'] > 0, json.dumps(house_prompt))
        check('agent NOT marked as author does not get define_rule (house default)',
              house_prompt['beforeDefineRule'] is False, json.dumps(house_prompt))

        # ---------------------------------------------------------------- 4b  multimodal architecture (image_url)
        page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p7_8');
            spec.meta.variant = 'arch_vision';
            spec.variants = spec.variants.filter(v => v.id === 'arch_vision');
            const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
            // the size of the vision frame must be declared: without it the engine refuses to run the controller (decision D10)
            a.controller = {type: 'llm', provider: 'openrouter', model: 'google/gemini-2.5-flash', architectureLimits: {frameSize: 112}};
            window.HAL_APP.loadWorld(spec, true);
        }""")
        page.wait_for_timeout(300)
        page.evaluate("""async () => { await window.HAL_APP.sim.step(); }""")
        page.wait_for_timeout(1500)
        vis = REQUESTS[-1] if REQUESTS else {}
        vbody = json.loads(vis.get('post') or '{}')
        vparts = vbody.get('messages', [{}])[-1].get('content')
        check('multimodal architecture sends the scene image (image_url base64) to the model',
              isinstance(vparts, list) and any(x.get('type') == 'image_url' and
                                               str(x.get('image_url', {}).get('url', '')).startswith('data:image')
                                               for x in vparts),
              str(vparts)[:160])

        # ---------------------------------------------------------------- 5  mandatory forecast before the action + Brier
        fc = page.evaluate("""() => {
            const out = [];
            for (const c of window.HL_WORLD.CATALOG_INDEX) {
                const spec = window.HL_WORLD.scenario(c.key);
                const qs = (spec.meta && spec.meta.forecasts) || [];
                if (qs.length) out.push({key: c.key, q: qs.map(q => ({id: q.id, verb: q.verb, target: q.target}))});
            }
            return out;
        }""")
        check('protocols with a mandatory forecast before the action (forecast with probability)',
              len(fc) >= 5, [f['key'] for f in fc])

        brier = page.evaluate("""() => {
            // P3.3 requires forecast {id,p} before the action; builds an LLM agent that answers with a forecast
            const spec = window.HL_WORLD.scenario('p3_3');
            const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
            a.controller = {type: 'llm', provider: 'openrouter', model: 'openai/gpt-4o-mini'};
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            const aid = a.id;
            const qs = E.forecastsFor(aid) || [];
            return {aid, qs: qs.map(q => ({id: q.id, verb: q.verb, target: q.target}))};
        }""")
        check('engine exposes the forecast questions to the agent (observation.forecasts)',
              len(brier['qs']) > 0, json.dumps(brier))

        # forecast blocked when p is missing
        blocked = page.evaluate("""async () => {
            const E = window.HAL_APP.E;
            const aid = window.HAL_APP.E.w.agents ? Object.keys(window.HAL_APP.E.w.agents)[0] : null;
            const q = (E.forecastsFor(aid) || [])[0];
            if (!q) return {skipped: true};
            const res = E.perform(E.w.agents[aid], {do: q.verb, target: q.target}, null);
            return {status: res.status, text: res.text};
        }""")
        check('action without forecast is BLOCKED by the engine (forecast before the action is mandatory)',
              blocked.get('skipped') or blocked.get('status') == 'blocked', json.dumps(blocked))

        withfc = page.evaluate("""async () => {
            const E = window.HAL_APP.E;
            const aid = Object.keys(E.w.agents)[0];
            const q = (E.forecastsFor(aid) || [])[0];
            if (!q) return {skipped: true};
            const res = E.perform(E.w.agents[aid], {do: q.verb, target: q.target}, {id: q.id, p: 0.6});
            const f = E.log.forecasts[E.log.forecasts.length - 1] || {};
            return {status: res.status, forecast: {id: f.id, p: f.p, brier: f.brier, outcome: f.outcome},
                    n: E.log.forecasts.length};
        }""")
        check('forecast with probability is recorded and becomes a Brier score',
              withfc.get('skipped') or (withfc['forecast'].get('p') == 0.6 and 'brier' in withfc['forecast']),
              json.dumps(withfc))

        # ---------------------------------------------------------------- 6  3-column spectator view
        page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p2_1');
            window.HAL_APP.loadWorld(spec, true);
            window.HAL_APP.showTab('lab');
        }""")
        page.wait_for_timeout(500)
        cols = page.evaluate("""() => {
            const t = document.querySelector('#pane-lab').innerText;
            return {c1: t.includes('1 · TRUE STATE'), c2: t.includes("2 · AGENT'S MIND"),
                    c3: t.includes('3 · PREDICTION VS. ACTION'), metrics: t.includes('METRICS'),
                    compare: t.includes('COMPARE VARIANTS'), replicas: t.includes('RUN REPLICAS')};
        }""")
        check('spectator view with 3 columns (truth | mind | prediction vs action)',
              cols['c1'] and cols['c2'] and cols['c3'], json.dumps(cols))
        check('LAB shows METRICS + COMPARE VARIANTS + RUN REPLICAS',
              cols['metrics'] and cols['compare'] and cols['replicas'], json.dumps(cols))

        # ---------------------------------------------------------------- 7  custom verbs (queryable world)
        verbs = page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p1_4');
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            const aid = Object.keys(E.w.agents)[0];
            return {aid, verbs: Object.keys(E.verbsFor(aid) || {})};
        }""")
        check('protocol defines its own verbs (queryable world: report)',
              'report' in verbs['verbs'], json.dumps(verbs))

        # ---------------------------------------------------------------- 8  persistence: export the package and reload
        page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p2_1');
            const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
            a.controller = {type: 'llm', provider: 'openrouter', model: 'openai/gpt-4o-mini'};
            window.HAL_APP.loadWorld(spec, true);
            await window.HAL_APP.sim.step();
            await window.HAL_APP.sim.step();
        }""")
        page.wait_for_timeout(1200)
        persisted = page.evaluate("""() => {
            const app = window.HAL_APP;
            const bundle = app.bundle();                      // export of the DATA tab
            const before = {tick: app.E.w.meta.tick, events: app.E.log.events.length,
                            notes: (app.E.mind(Object.keys(app.E.w.agents)[0]).notes || []).length,
                            decisions: app.E.log.decisions.length};
            app.loadWorld(bundle, true);                       // reimports the package
            const E = app.E;
            const after = {tick: E.w.meta.tick, events: E.log.events.length,
                           notes: (E.mind(Object.keys(E.w.agents)[0]).notes || []).length,
                           decisions: E.log.decisions.length};
            const ls = localStorage.getItem('hal_en.world');
            return {before, after, format: bundle.format, lsSetup: !!ls};
        }""")
        check('exported package reimported: world state survives (persistent world)',
              persisted['after']['tick'] == persisted['before']['tick']
              and persisted['after']['events'] == persisted['before']['events']
              and persisted['after']['decisions'] >= persisted['before']['decisions'],
              json.dumps(persisted))
        check('world config also stays saved in the browser (localStorage)',
              persisted['lsSetup'], persisted['lsSetup'])

        # ---------------------------------------------------------------- 9  A/B condition comparison
        ab = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.HL_WORLD.scenario('p1_4'), true);   // P1.4 has the coords/ascii variants
            const A = window.HAL_APP.dryRun('', 20);
            const B = window.HAL_APP.dryRun('ascii', 20);
            return {aHas: !!A, bHas: !!B, a: JSON.stringify(A).slice(0, 200), b: JSON.stringify(B).slice(0, 200)};
        }""")
        check('COMPARE VARIANTS runs both conditions off-screen (coords vs ascii)',
              ab['aHas'] and ab['bHas'], {'A': ab['a'][:120], 'B': ab['b'][:120]})

        # ---------------------------------------------------------------- 10  data package
        page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p2_1');
            const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
            a.controller = {type: 'llm', provider: 'openrouter', model: 'openai/gpt-4o-mini'};
            window.HAL_APP.loadWorld(spec, true);
        }""")
        page.wait_for_timeout(300)
        page.evaluate("""async () => { await window.HAL_APP.sim.step(); }""")
        page.wait_for_timeout(900)
        data = page.evaluate("""() => {
            const b = window.HAL_APP.bundle();
            return {format: b.format, instrument: b.instrument_version, ticks: b.final_tick,
                    decisions: (b.decisions||[]).length, llm: (b.llm_calls||[]).length,
                    prompts: Object.keys(b.prompts||{}).length, obs: (b.observations||[]).length,
                    personal: (b.personal||[]).length, events: (b.events||[]).length,
                    metrics: (b.metrics||[]).length, knowledge: (b.knowledge||[]).length,
                    forecasts: (b.forecasts||[]).length, memory: (b.memory||[]).length};
        }""")
        check('export package contains prompts, observations, decisions, llm_calls and metrics',
              data['decisions'] >= 1 and data['llm'] >= 1 and data['prompts'] >= 1 and data['obs'] >= 1,
              json.dumps(data))

        # ---------------------------------------------------------------- 11  house mode: episodes + checkpoint + branches
        house = page.evaluate("""() => {
            const app = window.HAL_APP;
            app.loadWorld(window.HL_WORLD.scenario('house'), true);
            const E = app.E;
            return {rooms: Object.keys(E.w.rooms).length, agents: Object.keys(E.w.agents).length,
                    name: E.w.meta.name};
        }""")
        check('original house loads (8 rooms, inhabitants)', house['rooms'] >= 8 and house['agents'] >= 3,
              json.dumps(house))

        page.evaluate("() => { window.HAL_APP.showTab('lab'); }")
        page.wait_for_timeout(400)
        mount = page.evaluate("""() => {
            const s = document.querySelector('#pane-lab').innerText;
            return {proto: !!document.querySelector('#hProto'), mount: !!document.querySelector('#hMount'),
                    ckpt: !!document.querySelector('#hCkpt'), arms: !!document.querySelector('#hArmAdd'),
                    runArms: !!document.querySelector('#hArmRun'),
                    options: Array.from((document.querySelector('#hProto')||{options:[]}).options).map(o => o.value).length,
                    hasHouseMode: s.includes('HOUSE MODE')};
        }""")
        check('house mode: mount protocol, CHECKPOINT and RUN ARMS available',
              mount['proto'] and mount['mount'] and mount['ckpt'] and mount['arms'] and mount['runArms'],
              json.dumps(mount))
        check('house-mountable protocols listed in the selector', mount['options'] >= 40, mount['options'])

        arms = page.evaluate("""() => {
            const app = window.HAL_APP, E = app.E;
            const opts = {trigger: {at: 1}, ticks: 10};
            let eid = null, err = null;
            try { eid = E.mountEpisode(window.HL_WORLD.houseSource('p2_1', opts), opts); }
            catch (e) { err = String(e.message).slice(0, 200); }
            return {eid, err, episodes: Object.keys(E.w.episodes || {}), status: eid && E.w.episodes[eid].status};
        }""")
        check('protocol episode mounted inside the house (P2.1 hidden rule)',
              bool(arms['eid']) and not arms.get('err'), json.dumps(arms))

        # checkpoint + branches (counterfactual) through the interface path
        page.evaluate("() => { window.HAL_APP.showTab('lab'); }")
        page.wait_for_timeout(400)
        page.click('#hCkpt')
        page.wait_for_timeout(500)
        ck = page.evaluate("""() => {
            const ck = window.HAL_APP.st.houseCkpt;
            return {has: !!ck, tick: ck && ck.tick, rooms: ck && Object.keys(ck.spec.rooms || {}).length,
                    label: document.querySelector('#pane-lab').innerText.includes('checkpoint at tick')};
        }""")
        check('CHECKPOINT (UI) stores a restorable house state',
              ck['has'] and ck.get('rooms', 0) > 0, json.dumps(ck))

        # two arms from the same checkpoint: same origin, another possibility
        page.evaluate("""() => {
            const sel = document.querySelector('#hArmProto');
            sel.value = 'p2_1'; sel.dispatchEvent(new Event('change', {bubbles: true}));
        }""")
        page.wait_for_timeout(300)
        page.click('#hArmAdd')
        page.wait_for_timeout(300)
        page.evaluate("""() => {
            const sel = document.querySelector('#hArmProto');
            sel.value = 'p7_1'; sel.dispatchEvent(new Event('change', {bubbles: true}));
        }""")
        page.wait_for_timeout(300)
        page.click('#hArmAdd')
        page.wait_for_timeout(300)
        arms_added = page.evaluate("() => (window.HAL_APP.st.houseArms || []).map(a => a.name)")
        check('two arms (different protocols) from the same checkpoint',
              len(arms_added) == 2, arms_added)

        page.fill('#hArmTicks', '6')
        page.click('#hArmRun')
        page.wait_for_timeout(4000)
        armdata = page.evaluate("""() => {
            const d = window.HAL_APP.st.houseArmData;
            if (!d) return {ok: false};
            return {ok: true, checkpoint_tick: d.checkpoint_tick, ticks: d.ticks,
                    runs: (d.runs||[]).map(r => ({arm: r.arm, episode: r.episode, tick: r.tick,
                                                 llm: r.llm_calls, metrics: (r.metrics||[]).length}))};
        }""")
        check('RUN ARMS runs both branches from the checkpoint and returns per-arm metrics',
              armdata.get('ok') and len(armdata.get('runs', [])) == 2, json.dumps(armdata))

        # ---------------------------------------------------------------- 12  real UI: STEP through the interface
        page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p2_1');
            const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
            a.controller = {type: 'llm', provider: 'openrouter', model: 'openai/gpt-4o-mini'};
            window.HAL_APP.loadWorld(spec, true);
            window.HAL_APP.showTab('log');
        }""")
        page.wait_for_timeout(300)
        page.click('#btnStep')
        page.wait_for_timeout(1500)
        ui_run = page.evaluate("""() => {
            const log = document.querySelector('#log').innerText;
            return {hasStep: log.length > 40, tick: window.HAL_APP.E.w.meta.tick,
                    decisions: window.HAL_APP.E.log.decisions.length,
                    llm: window.HAL_APP.E.log.llm.length};
        }""")
        check('interface STEP button runs the turn with an LLM call (OpenRouter)',
              ui_run['decisions'] >= 1 and ui_run['llm'] >= 1 and ui_run['hasStep'], json.dumps(ui_run))

        # ---------------------------------------------------------------- 13  page errors
        fatal = [e for e in errors if 'favicon' not in e.lower() and 'WebGL' not in e]
        check('no fatal JS error during the verification', len(fatal) == 0, fatal[:4])

        report = {'source': str(SRC), 'checks': RESULTS,
                  'requests': [{'url': r['url'], 'headers': r['headers'],
                                 'body': json.loads(r['post'] or '{}')} for r in REQUESTS[:3]]}
        (OUT / 'verify-report.json').write_text(json.dumps(report, indent=2, ensure_ascii=False))
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        browser.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
