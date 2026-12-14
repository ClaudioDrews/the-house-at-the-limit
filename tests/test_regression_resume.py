#!/usr/bin/env python3
"""
Execution-based verification — Stage E2 of EN-10.2.3a.
Covers: I.8 (auto-save + resume), II.4 (unified telemetry + SQLite columns +
model metadata cache), II.5 (/models sync + pre-run alert + output modes).
Usage: python3 test_1023_e2.py <path-to-html>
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
REQUESTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


def chat_handler(route, request):
    REQUESTS.append({'url': request.url, 'method': request.method, 'post': request.post_data})
    body = json.loads(request.post_data or '{}')
    reply = {'think': 'I reason about the room before acting.', 'predict': 'The lamp reveals a hidden drawer.',
             'confidence': 0.62, 'action': {'do': 'inspect', 'target': 'lamp'}}
    route.fulfill(status=200, content_type='application/json',
                  body=json.dumps({'id': 'gen-mock', 'object': 'chat.completion', 'model': body.get('model', 'mock'),
                                   'usage': {'prompt_tokens': 123, 'completion_tokens': 45, 'cost': 0.0004},
                                   'choices': [{'index': 0, 'finish_reason': 'stop',
                                                'message': {'role': 'assistant', 'content': json.dumps(reply)}}]}))


def main():
    with sync_playwright() as p:
        b = launch(p)
        ctx = b.new_context(viewport={'width': 1600, 'height': 1000})
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('**/chat/completions', chat_handler)
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        # provider keys (the UI keeps them in memory; only the AGENTS input changes them)
        page.evaluate("""() => {
            const ko = document.querySelector('#pane-agents tr[data-p="openrouter"] input[data-pk="key"]');
            ko.value = 'sk-or-mock'; ko.dispatchEvent(new Event('input', {bubbles:true}));
            const ka = document.querySelector('#pane-agents tr[data-p="anthropic"] input[data-pk="key"]');
            ka.value = 'sk-ant-mock'; ka.dispatchEvent(new Event('input', {bubbles:true}));
        }""")

        # ===================================================== I.8 auto-save on every tick
        save = page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p2_1');
            window.HAL_APP.loadWorld(spec, true);
            for (let i = 0; i < 3; i++) await window.HAL_APP.sim.step();
            const raw = localStorage.getItem('hal_en.autosave');
            const s = raw ? JSON.parse(raw) : null;
            return {has: !!s, tick: s ? s.tick : null, v: s ? s.v : null,
                    hasWorld: !!(s && s.world), hasLog: !!(s && s.log), events: s && s.log ? s.log.events.length : -1,
                    decisions: s && s.log ? s.log.decisions.length : -1,
                    liveTick: window.HAL_APP.E.w.meta.tick, liveEvents: window.HAL_APP.E.log.events.length,
                    liveDecisions: window.HAL_APP.E.log.decisions.length,
                    hasCheckpoints: !!(s && s.checkpoints), hasInitialSpec: !!(s && s.initial_spec),
                    size: raw ? raw.length : 0, saved_at: s ? s.saved_at : null};
        }""")
        check('I.8 auto-save writes the state on every tick (localStorage)',
              save['has'] and save['tick'] == 3 and save['hasWorld'] and save['hasLog'] and save['hasCheckpoints'],
              json.dumps(save))
        check('I.8 auto-save stores the log (events and decisions) and the world state',
              save['events'] == save['liveEvents'] and save['decisions'] == save['liveDecisions'],
              json.dumps(save))

        # ---- resume: reload the page and resume
        page.reload()
        page.wait_for_function('window.HAL_APP && window.HL_WORLD', timeout=30000)
        page.evaluate("""() => {
            const ko = document.querySelector('#pane-agents tr[data-p="openrouter"] input[data-pk="key"]');
            ko.value = 'sk-or-mock'; ko.dispatchEvent(new Event('input', {bubbles:true}));
            const ka = document.querySelector('#pane-agents tr[data-p="anthropic"] input[data-pk="key"]');
            ka.value = 'sk-ant-mock'; ka.dispatchEvent(new Event('input', {bubbles:true}));
        }""")

        res = page.evaluate("""() => {
            const bar = document.querySelector('#resumeBar');
            const msg = document.querySelector('#resumeMsg');
            const before = {hidden: bar ? bar.hidden : null, msg: msg ? msg.textContent : null,
                            tick: window.HAL_APP.E.w.meta.tick, pending: !!window.HAL_APP.st.autosavePending};
            document.querySelector('#btnResume').click();
            const E = window.HAL_APP.E;
            return {before, after: {tick: E.w.meta.tick, events: E.log.events.length, decisions: E.log.decisions.length,
                                    hidden: document.querySelector('#resumeBar').hidden,
                                    name: E.w.meta.name}};
        }""")
        check('I.8 resume: boot offers to recover the interrupted run',
              res['before']['hidden'] is False and 'tick 3' in (res['before']['msg'] or '') and res['before']['pending'],
              json.dumps(res['before']))
        check('I.8 resume: RESUME restores state + log and hides the notice',
              res['after']['tick'] == 3 and res['after']['events'] == save['liveEvents']
              and res['after']['decisions'] == save['liveDecisions'] and res['after']['hidden'] is True,
              json.dumps(res['after']))

        # ---- discard
        disc = page.evaluate("""() => {
            window.HAL_APP.st.autosavePending = {world:{meta:{name:'x'}}, tick: 5, log:{}};
            document.querySelector('#btnResumeDiscard').click();
            return {gone: !localStorage.getItem('hal_en.autosave'), hidden: document.querySelector('#resumeBar').hidden};
        }""")
        check('I.8 resume: DISCARD deletes the auto-save', disc['gone'] and disc['hidden'], json.dumps(disc))

        # ===================================================== II.4 buildSQL: new columns
        sql = page.evaluate("""() => {
            const E = window.HAL_APP.E;
            if (!E.log.llm.length) E.log.llm.push({id:1, tick:0, agent:'atlas', provider:'openrouter', model:'mock/model'});
            const s = window.HAL_buildSQL(E, window.HAL_APP);
            const head = (s.split('\\n').find(l => l.startsWith('CREATE TABLE llm_calls')) || '');
            const ins  = (s.split('\\n').find(l => l.startsWith('INSERT INTO llm_calls')) || '');
            return {head, ins, hasCost: head.includes('cost REAL'), hasTrace: head.includes('reasoning_trace TEXT'),
                    hasArch: head.includes('architecture TEXT'), hasRole: head.includes('role TEXT'),
                    hasModel: head.includes('effective_model TEXT'),
                    insCost: ins.includes('cost'), insTrace: ins.includes('reasoning_trace'),
                    insArch: ins.includes('architecture'), insRole: ins.includes('role'), insModel: ins.includes('effective_model')};
        }""")
        check('II.4 SQLite: llm_calls gains cost, reasoning_trace, architecture, role, effective_model',
              sql['hasCost'] and sql['hasTrace'] and sql['hasArch'] and sql['hasRole'] and sql['hasModel'], sql['head'][:220])
        check('II.4 SQLite: the INSERT carries the new columns',
              sql['insCost'] and sql['insTrace'] and sql['insArch'] and sql['insRole'] and sql['insModel'], sql['ins'][:260])

        # ===================================================== II.4 unified telemetry
        tele = page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p2_1');
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            const a = Object.values(E.w.agents).find(x => (x.controller||{}).type === 'llm')
                      || Object.values(E.w.agents)[0];
            const ctl = Object.assign({}, a.controller, {type:'llm', provider:'openrouter', model:'mock/model', architecture:'legacy', key:''});
            E.setController(a.id, ctl);
            const obs = E.observe(a.id);
            await window.HAL_APP.sim.decide(a.id, obs);
            const c1 = E.log.llm[E.log.llm.length - 1];
            const keys1 = Object.keys(c1).sort();
            return {keys1, cost: c1.cost, effModel: c1.effective_model, role: c1.role, arch: c1.architecture,
                    nativeSampling: c1.native_sampling, nativeReasoning: c1.native_reasoning,
                    chatMode: c1.chat_mode, trace: c1.reasoning_trace};
        }""")
        need = ['cost', 'effective_model', 'role', 'architecture', 'reasoning_trace', 'native_sampling',
                'native_reasoning', 'requested_reasoning', 'chat_mode', 'requested_provider_sort',
                'requested_api_seed', 'response_truncated', 'effective_provider']
        check('II.4 unified telemetry: the LLM call has all the new fields',
              all(k in tele['keys1'] for k in need), json.dumps([k for k in need if k not in tele['keys1']]))
        check('II.4 unified telemetry: cost and effective model come from the response',
              tele['cost'] == 0.0004 and tele['effModel'] == 'mock/model', json.dumps(tele)[:200])
        check('II.4 unified telemetry: native sampling and reasoning by default',
              tele['nativeSampling'] is True and tele['nativeReasoning'] is True, json.dumps(tele)[:200])

        # same key path for decideArchitecture
        arch = page.evaluate("""async () => {
            const E = window.HAL_APP.E;
            const a = Object.values(E.w.agents).find(x => (x.controller||{}).type === 'llm');
            const ctl = Object.assign({}, a.controller, {type:'llm', provider:'openrouter', model:'mock/model',
              architecture:'council', key:''});
            E.setController(a.id, ctl);
            const obs = E.observe(a.id);
            try { await window.HAL_APP.sim.decide(a.id, obs); } catch (e) {}
            const calls = E.log.llm.filter(c => c.architecture);
            const c = calls[calls.length - 1] || null;
            return {n: calls.length, keys: c ? Object.keys(c).sort() : [], arch: c ? c.architecture : null,
                    role: c ? c.role : null};
        }""")
        check('II.4 unified telemetry: the architecture uses the same record format',
              arch['n'] >= 1 and all(k in arch['keys'] for k in need), json.dumps([k for k in need if k not in arch['keys']]))
        check('II.4 unified telemetry: the architecture records architecture and role',
              arch['arch'] == 'council' and arch['role'] is not None, json.dumps(arch)[:200])

        # ===================================================== II.4 model metadata cache
        meta_reqs = []

        def anthropic_models(route, request):
            meta_reqs.append(request.url)
            route.fulfill(status=200, content_type='application/json',
                          body=json.dumps({'id': 'claude-x', 'max_tokens': 4096}))

        page.route('**/models/claude*', anthropic_models)

        def anthropic_messages(route, request):
            route.fulfill(status=200, content_type='application/json',
                          body=json.dumps({'id': 'msg', 'model': 'claude-x', 'stop_reason': 'end_turn',
                                           'usage': {'input_tokens': 10, 'output_tokens': 5},
                                           'content': [{'type': 'text', 'text': json.dumps({'think': 'ok', 'action': {'do': 'wait'}})}]}))

        page.route('**/messages', anthropic_messages)
        cache = page.evaluate("""async () => {
            const E = window.HAL_APP.E;
            const a = Object.values(E.w.agents)[0];
            E.setController(a.id, Object.assign({}, a.controller, {type:'llm', provider:'anthropic', model:'claude-x', architecture:'legacy'}));
            const obs = E.observe(a.id);
            await window.HAL_APP.sim.decide(a.id, obs);
            await window.HAL_APP.sim.decide(a.id, obs);
            return {cacheSize: window.HAL_modelMetaCache.size};
        }""")
        out = page.evaluate("""() => {
            const E = window.HAL_APP.E;
            const c = E.log.llm[E.log.llm.length - 1];
            return {error: c.error, parse_ok: c.parse_ok, cacheSize: window.HAL_modelMetaCache.size};
        }""")
        check('II.4 metadata cache: the second turn does not repeat GET /models/:id',
              len(meta_reqs) == 1 and out['cacheSize'] >= 1 and out['parse_ok'] is True,
              json.dumps({'reqs': meta_reqs, 'out': out})[:260])

        # configurable fallback: without metadata -> 'operator' uses the explicit ceiling
        page.unroute('**/models/claude*')

        def anthropic_models_fail(route, request):
            route.fulfill(status=404, content_type='application/json', body=json.dumps({'error': {'message': 'not found'}}))

        page.route('**/models/claude*', anthropic_models_fail)
        direct = page.evaluate("""async () => {
            // real path: one decision step with the Anthropic controller
            const E = window.HAL_APP.E;
            const a = Object.values(E.w.agents)[0];
            E.setController(a.id, Object.assign({}, a.controller, {type:'llm', provider:'anthropic', model:'claude-fail',
              architecture:'legacy', maxTokens: 256, modelMetaFallback: 'operator'}));
            const obs = E.observe(a.id);
            await window.HAL_APP.sim.decide(a.id, obs);
            const c = E.log.llm[E.log.llm.length - 1];
            return {error: c.error, parse_ok: c.parse_ok, response: (c.response||'').slice(0,60)};
        }""")
        check('II.4 metadata fallback: "operator" uses the explicit ceiling when the catalog fails',
              direct['error'] is None and direct['parse_ok'] is True, json.dumps(direct)[:240])

        # 'error' (default) still refuses when there is neither metadata nor an explicit ceiling
        strict = page.evaluate("""async () => {
            const E = window.HAL_APP.E;
            const a = Object.values(E.w.agents)[0];
            E.setController(a.id, Object.assign({}, a.controller, {type:'llm', provider:'anthropic', model:'claude-fail2',
              architecture:'legacy', maxTokens: null, modelMetaFallback: 'error'}));
            const obs = E.observe(a.id);
            await window.HAL_APP.sim.decide(a.id, obs);
            const c = E.log.llm[E.log.llm.length - 1];
            return {error: c.error, parse_ok: c.parse_ok};
        }""")
        check('II.4 metadata fallback: "error" (default) imposes no limit of its own',
              strict['error'] is not None and 'native Anthropic output capacity' in (strict['error'] or '')
              and strict['parse_ok'] is False, json.dumps(strict)[:240])

        # ===================================================== II.5 /models sync + preflight
        def models_endpoint(route, request):
            route.fulfill(status=200, content_type='application/json', body=json.dumps({'data': [
                {'id': 'vendor/good', 'context_length': 128000, 'pricing': {'prompt': '0.000001', 'completion': '0.000003'},
                 'supported_parameters': ['max_tokens', 'temperature', 'reasoning', 'response_format', 'tools']},
                {'id': 'vendor/plain', 'context_length': 8000, 'pricing': {'prompt': '0.0000005', 'completion': '0.0000015'},
                 'supported_parameters': ['max_tokens', 'temperature']}]}))

        page.route('**/api/v1/models', models_endpoint)
        sync = page.evaluate("""async () => {
            await window.HAL_APP.syncModels('openrouter');
            const cat = window.HAL_APP.st.modelCatalog;
            const html = document.querySelector('#modelSync').innerHTML;
            return {provider: cat && cat.provider, n: cat ? cat.models.length : -1,
                    ids: cat ? cat.models.map(m => m.id) : [],
                    ctx: cat ? cat.models.map(m => m.context_length) : [],
                    prices: cat ? cat.models.map(m => [m.prompt_price, m.completion_price]) : [],
                    sp: cat ? cat.models.map(m => m.supported_parameters.length) : [],
                    html: html.slice(0, 400), hasTable: html.includes('<table')};
        }""")
        check('II.5 /models sync: the OpenRouter catalog is read (ids, context, prices, supported_parameters)',
              sync['provider'] == 'openrouter' and sync['n'] == 2 and 'vendor/good' in sync['ids']
              and 128000 in sync['ctx'] and sync['sp'][0] == 5 and sync['hasTable'], json.dumps(sync)[:300])

        pre = page.evaluate("""() => {
            const E = window.HAL_APP.E;
            const a = Object.values(E.w.agents)[0];
            E.setController(a.id, Object.assign({}, a.controller, {type:'llm', provider:'openrouter',
              model:'vendor/plain', reasoningMode:'effort', reasoningEffort:'high'}));
            const w = window.HAL_APP.preflight();
            E.setController(a.id, Object.assign({}, a.controller, {type:'llm', provider:'openrouter', model:'vendor/absent'}));
            const w2 = window.HAL_APP.preflight();
            E.setController(a.id, Object.assign({}, a.controller, {type:'llm', provider:'openrouter', model:'vendor/good', reasoningMode:'native'}));
            const w3 = window.HAL_APP.preflight();
            const box = document.querySelector('#preflightBox').innerHTML;
            return {w, w2, w3, box};
        }""")
        check('II.5 pre-run alert: incompatible option (reasoning) produces a warning',
              len(pre['w']) >= 1 and any('reasoning' in x['text'] for x in pre['w']), json.dumps(pre['w'])[:260])
        check('II.5 pre-run alert: model outside the catalog produces a warning',
              len(pre['w2']) >= 1 and any('not in the synced' in x['text'] for x in pre['w2']), json.dumps(pre['w2'])[:260])
        check('II.5 pre-run alert: compatible configuration produces no warning',
              len(pre['w3']) == 0 and 'PRE-RUN' not in pre['box'], json.dumps(pre['w3'])[:200])

        # ===================================================== II.5 output modes
        modes = page.evaluate("""async () => {
            const E = window.HAL_APP.E;
            const a = Object.values(E.w.agents)[0];
            const out = {};
            for (const mode of ['text_json', 'json_object', 'json_schema', 'native_tools']) {
                E.setController(a.id, Object.assign({}, a.controller, {type:'llm', provider:'openrouter',
                  model:'mock/model', outputMode: mode, architecture:'legacy'}));
                const n0 = E.log.llm.length;
                const obs = E.observe(a.id);
                await window.HAL_APP.sim.decide(a.id, obs);
                out[mode] = E.log.llm.length > n0;
            }
            return out;
        }""")
        check('II.5 output modes: text_json/json_object/json_schema/native_tools all produce a call',
              all(modes.values()), json.dumps(modes))

        print('\n--- page errors:', errs[:3])
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        b.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
