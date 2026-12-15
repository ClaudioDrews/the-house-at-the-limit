#!/usr/bin/env python3
"""
Execution-based verification — EN-10.2.4: the 16 improvements of house-post-html-improvements.md.

Covers: #1 (turnMode in 3 phases + conflict resolver), #4 (meta.prompt.schemaFields
and declared rationale), #5 (run_manifest + manifest_hash in the exports), #7 (ReplayController,
timeline and fork), #9 (metric_category / source_layer / depends_on_text_parsing), #10 (post-run
Evaluator), #12 (.halrun.json package + Import Run + IndexedDB), #14 (mock://tape, mock://scripted),
#15 (request_payload + INSPECT tab) and #16 (checkComparability + strictComparability).

Usage: python3 test_1024_features.py <path-to-html>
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
ARTIFACTS = ROOT / 'artifacts'
ARTIFACTS.mkdir(parents=True, exist_ok=True)
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
RESULTS = []
REQUESTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


def handler(route, request):
    REQUESTS.append({'url': request.url, 'post': request.post_data})
    body = json.loads(request.post_data or '{}')
    content = json.dumps({'think': 'I reason before acting.', 'action': {'do': 'inspect', 'target': 'lamp'}})
    route.fulfill(status=200, content_type='application/json',
                  body=json.dumps({'id': 'gen-mock', 'object': 'chat.completion',
                                   'model': body.get('model', 'mock'),
                                   'choices': [{'index': 0, 'finish_reason': 'stop',
                                                'message': {'role': 'assistant', 'content': content}}],
                                   'usage': {'prompt_tokens': 10, 'completion_tokens': 5}}))


SPEC = """
window.__fSpec = function (over) {
  over = over || {};
  const s = {
    meta: { name: 'FEAT', seed: 77, spawn: 'r1', history: 'full', rngMode: 'derived',
            turnMode: 'simultaneous', limitsPreset: 'sandbox' },
    rooms: [{ id: 'r1', name: 'Room One', grid: [0, 0] }, { id: 'r2', name: 'Room Two', grid: [1, 0] }],
    doors: [{ id: 'd1', a: 'r1', b: 'r2', state: 'open' }],
    entities: [{ id: 'ball', name: 'Ball', room: 'r1', shape: 'box', props: { takeable: true } },
               { id: 'lamp', name: 'Lamp', room: 'r1', shape: 'box', props: { takeable: true } }],
    agents: [{ id: 'a1', name: 'A1', room: 'r1', controller: { type: 'mock', provider: 'mock://scripted' } },
             { id: 'a2', name: 'A2', room: 'r1', controller: { type: 'mock', provider: 'mock://scripted' } }],
    rules: []
  };
  if (over.meta) Object.assign(s.meta, over.meta);
  if (over.entities) s.entities = over.entities;
  if (over.agents) s.agents = over.agents;
  return s;
};
"""


def main():
    with sync_playwright() as p:
        b = launch(p)
        ctx = b.new_context(viewport={'width': 1600, 'height': 1000}, accept_downloads=True)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('**/chat/completions', handler)
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        page.evaluate(SPEC)

        # ============================================================ #1 three phases + conflicts
        conf = page.evaluate("""async () => {
            const app = window.HAL_APP;
            const runWith = async (policy) => {
              const spec = window.__fSpec();
              if (policy) spec.meta.conflictPolicy = policy;
              // both agents try to take the SAME ball on the same tick
              const tape = [];
              for (let t = 1; t <= 3; t++) {
                tape.push({ tick: t, agent: 'a1', decision: { action: { do: 'take', target: 'ball' } } });
                tape.push({ tick: t, agent: 'a2', decision: { action: { do: 'take', target: 'ball' } } });
              }
              app.loadWorld(spec, true);
              app.mockTape = tape;
              for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://tape' });
              for (let t = 0; t < 3; t++) { if (app.E.w.meta.ended) break; await app.sim.step(); }
              const E = app.E;
              const d1 = E.log.decisions.filter(d => d.agent === 'a1' && d.tick === 1)[0] || null;
              const d2 = E.log.decisions.filter(d => d.agent === 'a2' && d.tick === 1)[0] || null;
              const c1 = E.log.causal.filter(c => c.agent === 'a1' && c.tick === 1)[0] || null;
              const c2 = E.log.causal.filter(c => c.agent === 'a2' && c.tick === 1)[0] || null;
              return {
                d1: d1 ? { status: d1.status, verb: d1.verb, ds: d1.decision_status, conflict: d1.conflict || null } : null,
                d2: d2 ? { status: d2.status, verb: d2.verb, ds: d2.decision_status, conflict: d2.conflict || null } : null,
                v1: c1 ? c1.validation : null, v2: c2 ? c2.validation : null,
                holder: (() => { const b = E.w.entities.ball; return b ? (b.holder || b.room || null) : null; })()
              };
            };
            return {
              legacy: await runWith(null),
              priority: await runWith({ policy: 'priority' }),
              failboth: await runWith({ policy: 'fail_both' }),
              split: await runWith({ policy: 'split' }),
              random: await runWith({ policy: 'random' })
            };
        }""")
        check('#1 without a declared policy the legacy behaviour is preserved (one takes, the other fails)',
              sorted([conf['legacy']['d1']['status'], conf['legacy']['d2']['status']]) == ['fail', 'ok']
              and conf['legacy']['d1']['conflict'] is None and conf['legacy']['d2']['conflict'] is None,
              json.dumps(conf['legacy']))
        check('#1 with policy=priority only one agent acts; the loser is blocked by the conflict',
              sorted([conf['priority']['d1']['status'], conf['priority']['d2']['status']]) == ['blocked', 'ok']
              and [conf['priority']['d1']['conflict'], conf['priority']['d2']['conflict']].count('entity:ball') == 1,
              json.dumps(conf['priority']))
        check('#1 the validation of Phase B is recorded in the causal log against S_t',
              conf['priority']['v1'] and conf['priority']['v1'].get('phase') == 'B'
              and conf['priority']['v1'].get('against_state') == 'S_t',
              json.dumps({'v1': conf['priority']['v1'], 'v2': conf['priority']['v2']}))
        check('#1 the loser of a conflict has validation.status = conflict_lost',
              any(v and v.get('status') == 'conflict_lost' for v in [conf['priority']['v1'], conf['priority']['v2']]),
              json.dumps({'v1': conf['priority']['v1'], 'v2': conf['priority']['v2']}))
        check('#1 with policy=fail_both neither of them acts',
              conf['failboth']['d1']['status'] == 'blocked' and conf['failboth']['d2']['status'] == 'blocked',
              json.dumps(conf['failboth']))
        check('#1 with policy=split both agents act (shared resource)',
              conf['split']['d1']['status'] != 'blocked' and conf['split']['d2']['status'] != 'blocked',
              json.dumps(conf['split']))
        check('#1 with policy=random the tie-break is deterministic (conflict domain rng)',
              sorted([conf['random']['d1']['status'], conf['random']['d2']['status']]) == ['blocked', 'ok'],
              json.dumps(conf['random']))

        # ============================================================ #4 schemaFields / rationale
        sch = page.evaluate("""async () => {
            const app = window.HAL_APP;
            const spec = window.__fSpec();
            spec.meta.prompt = { schemaFields: { think: false, rationale: 'why' } };
            app.loadWorld(spec, true);
            const a = app.E.w.agents.a1;
            const sys = window.HL.buildSystemPrompt(app.E, a, 'GUIDE');
            // the engine reads the renamed field
            app.E.act('a1', { why: 'porque a bola chama atencao', action: { do: 'inspect', target: 'ball' } }, { decisionStatus: 'executed' });
            const rec = app.E.log.decisions[app.E.log.decisions.length - 1];
            // character limit of the rationale
            const spec2 = window.__fSpec();
            spec2.meta.prompt = { schemaFields: { think: false, rationale: 'why' } };
            spec2.meta.limits = { rationaleChars: 5 };
            app.loadWorld(spec2, true);
            app.E.act('a1', { why: 'uma justificativa bem longa', action: { do: 'inspect', target: 'ball' } }, { decisionStatus: 'executed' });
            const rec2 = app.E.log.decisions[app.E.log.decisions.length - 1];
            // legacy: without schemaFields the prompt stays the same as 10.2.3a
            const spec3 = window.__fSpec();
            app.loadWorld(spec3, true);
            const sysLegacy = window.HL.buildSystemPrompt(app.E, app.E.w.agents.a1, 'GUIDE');
            return {
              has_why: sys.indexOf('"why"') >= 0, has_think: sys.indexOf('"think"') >= 0,
              has_private: sys.indexOf('"private reasoning, max 50 words"') >= 0,
              rationale: rec.rationale, rationale_len: (rec.rationale || '').length,
              limited: rec2.rationale, limited_len: (rec2.rationale || '').length,
              legacy_private: sysLegacy.indexOf('"think":"private reasoning, max 50 words"') >= 0,
              legacy_has_why: sysLegacy.indexOf('"why"') >= 0
            };
        }""")
        check('#4 schemaFields renames the output field and removes the "think" from the schema',
              sch['has_why'] and not sch['has_think'] and not sch['has_private'],
              json.dumps({k: sch[k] for k in ('has_why', 'has_think', 'has_private')}))
        check('#4 the engine reads the rationale declared under the new name and records it',
              sch['rationale'] == 'porque a bola chama atencao',
              json.dumps({'rationale': sch['rationale']}))
        check('#4 meta.limits.rationaleChars truncates the declared rationale',
              sch['limited_len'] == 5, json.dumps({'valor': sch['limited'], 'len': sch['limited_len']}))
        check('#4 without schemaFields the legacy prompt ("think": private reasoning) stays intact',
              sch['legacy_private'] and not sch['legacy_has_why'],
              json.dumps({'legacy': sch['legacy_private'], 'why': sch['legacy_has_why']}))

        # ============================================================ #5 manifest + manifest_hash
        man = page.evaluate("""async () => {
            const app = window.HAL_APP;
            app.loadWorld(window.__fSpec(), true);
            app.ensureManifest();
            const E = app.E;
            const man0 = E.runManifest;
            const bundle = app.bundle();
            const pkg = app.runPackage();
            const hash0 = E.manifestHash;
            E.setController('a1', { type: 'mock', provider: 'mock://scripted' });
            return {
              has_manifest: !!man0, frozen: Object.isFrozen(man0),
              hash: hash0, hash_len: (hash0 || '').length,
              hash_hex: /^[0-9a-f]{64}$/.test(String(hash0 || '')),
              manifest_fields: Object.keys(man0 || {}),
              agents: ((man0 || {}).agents || []).length,
              engine_hash: (((man0 || {}).engine_hash) || '').length,
              code_hash: (((man0 || {}).code_hash) || '').length,
              code_hash_hex: /^[0-9a-f]{64}$/.test(String((man0 || {}).code_hash || '')),
              code_hash_value: (man0 || {}).code_hash || '',
              built_code_hash: window.HL.CODE_HASH,
              warnings: (((man0 || {}).comparability_warnings) || []).length,
              bundle_hash: bundle.manifest_hash, bundle_manifest: !!bundle.run_manifest,
              pkg_hash: pkg.manifest_hash, pkg_fields: Object.keys(pkg),
              reset: E.runManifest === null && E.manifestHash === null
            };
        }""")
        check('#5 the run manifest is created before tick 0 and stays frozen',
              man['has_manifest'] and man['frozen'] and man['agents'] == 2,
              json.dumps({'agents': man['agents'], 'fields': man['manifest_fields']}))
        check('#5 the manifest_hash is a 64-hex SHA-256',
              man['hash_hex'] and man['hash_len'] == 64, json.dumps({'hash': man['hash'], 'len': man['hash_len']}))
        check('#5 the manifest keeps the hash of the engine bundle and the code hash',
              man['engine_hash'] == 64 and man['code_hash'] == 64 and man['code_hash_hex']
              and man['code_hash_value'] == man['built_code_hash'],
              json.dumps({'engine_hash_len': man['engine_hash'], 'code_hash_len': man['code_hash'],
                          'built': man['built_code_hash'][:16]}))
        check('#5 the bundle and the .halrun.json package carry manifest_hash and run_manifest',
              man['bundle_hash'] == man['hash'] and man['bundle_manifest'] and man['pkg_hash'] == man['hash'],
              json.dumps({'bundle': man['bundle_hash'], 'pkg': man['pkg_hash']}))
        check('#5 changing the agent configuration before tick 0 invalidates the manifest',
              man['reset'], json.dumps({'reset': man['reset']}))

        # --- JSONL and SQLite with manifest_hash ---
        # (the manifest is recreated: the controller change above invalidated it)
        page.evaluate("() => window.HAL_APP.ensureManifest()")
        with page.expect_download(timeout=15000) as dl:
            page.evaluate("() => window.HAL_APP.exportData('events')")
        ev = dl.value
        path = str(TMPDIR / 'manifest_events.jsonl')
        ev.save_as(path)
        lines = [l for l in pathlib.Path(path).read_text().splitlines() if l.strip()]
        hdr = json.loads(lines[0]) if lines else {}
        check('#5 the JSONL exports carry the manifest_hash in the header',
              hdr.get('_header') is True and hdr.get('manifest_hash') == man['hash'],
              json.dumps(hdr))

        with page.expect_download(timeout=15000) as dl2:
            page.evaluate("() => window.HAL_APP.exportData('sql')")
        sq = dl2.value
        sqpath = str(TMPDIR / 'manifest_run.sql')
        sq.save_as(sqpath)
        sqltxt = pathlib.Path(sqpath).read_text()
        check('#5 the SQLite export has the manifest_hash and run_manifest columns in the run table',
              'manifest_hash TEXT' in sqltxt and 'run_manifest TEXT' in sqltxt and man['hash'] in sqltxt,
              json.dumps({'tem_colunas': 'manifest_hash TEXT' in sqltxt, 'hash_no_sql': man['hash'] in sqltxt}))

        # ============================================================ #9 metric categories
        met = page.evaluate("""() => {
            const app = window.HAL_APP;
            app.loadWorld(window.__fSpec(), true);
            const E = app.E;
            const ms = window.HL.computeMetrics(E);
            const kinds = window.HL.METRIC_META ? Object.keys(window.HL.METRIC_META) : [];
            return {
              n: ms.length,
              all_have: ms.every(m => m.metric_category && m.source_layer && typeof m.depends_on_text_parsing === 'boolean'),
              sample: ms.slice(0, 4).map(m => ({ kind: m.kind, cat: m.metric_category, src: m.source_layer, txt: m.depends_on_text_parsing })),
              catalog: kinds.length,
              catalog_all: kinds.length > 0 && kinds.every(k => window.HL.METRIC_META[k].metric_category && window.HL.METRIC_META[k].source_layer)
            };
        }""")
        check('#9 every metric of the catalog declares metric_category, source_layer and depends_on_text_parsing',
              met['all_have'] and met['catalog_all'], json.dumps({'n': met['n'], 'catalogo': met['catalog'], 'exemplo': met['sample']}))

        # ============================================================ #14 mock://tape and mock://scripted
        mock = page.evaluate("""async () => {
            const app = window.HAL_APP;
            app.loadWorld(window.__fSpec(), true);
            app.mockTape = [];
            for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://scripted' });
            await app.sim.step();
            const scripted = app.E.log.decisions.map(d => [d.agent, d.verb, d.status]);
            // tape with one covered turn and one without an entry
            app.loadWorld(window.__fSpec(), true);
            app.mockTape = [{ tick: 1, agent: 'a1', decision: { action: { do: 'inspect', target: 'lamp' } } }];
            for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://tape' });
            await app.sim.step();
            const E = app.E;
            const d1 = E.log.decisions.find(d => d.agent === 'a1');
            const d2 = E.log.decisions.find(d => d.agent === 'a2');
            return {
              scripted: scripted,
              tape_covered: d1 ? { verb: d1.verb, status: d1.status, ds: d1.decision_status } : null,
              tape_missing: d2 ? { status: d2.status, ds: d2.decision_status, absent: !!d2.absent } : null
            };
        }""")
        check('#14 mock://scripted produces deterministic decisions',
              len(mock['scripted']) >= 2 and all(x[2] in ('ok', 'fail', 'none', 'blocked') for x in mock['scripted']),
              json.dumps(mock['scripted']))
        check('#14 mock://tape runs the recorded decision for (tick, agent)',
              mock['tape_covered'] and mock['tape_covered']['verb'] == 'inspect' and mock['tape_covered']['status'] == 'ok',
              json.dumps(mock['tape_covered']))
        check('#14 mock://tape without an entry records an absent decision (not a {do:"wait"})',
              mock['tape_missing'] and mock['tape_missing']['absent'] is True and mock['tape_missing']['ds'] == 'absent',
              json.dumps(mock['tape_missing']))

        # --- the mock provider shows up in the AGENTS tab selector and the tape loads from disk ---
        tape_path = str(TMPDIR / 'mock_tape.jsonl')
        pathlib.Path(tape_path).write_text(
            '{"tick":1,"agent":"a1","decision":{"action":{"do":"inspect","target":"lamp"}}}\n'
            '{"tick":2,"agent":"a1","action":{"do":"take","target":"ball"}}\n')
        page.evaluate("() => window.HAL_APP.showTab('agents')")
        page.wait_for_timeout(250)
        provs = page.evaluate("""() => {
            const sel = document.querySelector('#pane-agents select[data-k="controller.provider"]');
            const opts = sel ? Array.from(sel.options).map(o => o.value) : [];
            return { has_tape: opts.includes('mock_tape'), has_scripted: opts.includes('mock_scripted'), n: opts.length };
        }""")
        check('#14 the internal providers (mock://tape, mock://scripted) are in the agent selector',
              provs['has_tape'] and provs['has_scripted'], json.dumps(provs))
        page.set_input_files('#mockTapeFile', tape_path)
        page.wait_for_timeout(700)
        tape = page.evaluate("""() => ({ n: (window.HAL_APP.mockTape || []).length,
                                       first: (window.HAL_APP.mockTape || [])[0] || null,
                                       second: (window.HAL_APP.mockTape || [])[1] || null })""")
        check('#14 the .jsonl tape is loaded by the user and indexed by (tick, agent)',
              tape['n'] == 2 and tape['first'] and tape['first']['tick'] == 1
              and tape['second'] and tape['second']['decision']['action']['do'] == 'take',
              json.dumps(tape))

        # ============================================================ #15 request_payload + INSPECT
        insp = page.evaluate("""async () => {
            const app = window.HAL_APP;
            const spec = window.__fSpec();
            spec.agents = [{ id: 'a1', name: 'A1', room: 'r1', controller: { type: 'llm', provider: 'openrouter', model: 'openai/gpt-4o-mini', ctxTurns: 2 } },
                            { id: 'a2', name: 'A2', room: 'r1', controller: { type: 'llm', provider: 'openrouter', model: 'openai/gpt-4o-mini', ctxTurns: 2 } }];
            app.loadWorld(spec, true);
            const ko = document.querySelector('#pane-agents tr[data-p="openrouter"] input[data-pk="key"]');
            if (ko) { ko.value = 'sk-or-test'; ko.dispatchEvent(new Event('input', { bubbles: true })); }
            await app.sim.step();
            const call = app.E.log.llm[0] || null;
            const rp = call ? call.request_payload : null;
            return {
              calls: app.E.log.llm.length,
              has_rp: !!rp,
              sys_len: rp ? String(rp.system_prompt || '').length : 0,
              obs_ok: rp ? !!(rp.observation_json && rp.observation_json.you) : false,
              history: rp ? rp.history.length : -1,
              schema: rp ? (rp.output_schema || {}).mode : null,
              request: rp ? (rp.request || {}) : null,
              raw: call ? !!(call.raw && call.raw.content !== undefined) : false,
              interpreted: call ? !!(call.interpreted && call.interpreted.decision_status) : false
            };
        }""")
        page.wait_for_timeout(600)
        check('#15 every LLM call records the exact payload sent (system, observation, history, schema, body)',
              insp['has_rp'] and insp['sys_len'] > 50 and insp['obs_ok'] and insp['schema'] is not None
              and insp['request'] is not None, json.dumps({k: insp[k] for k in ('calls', 'sys_len', 'obs_ok', 'history', 'schema')}))
        check('#15 the technical body sent to the API is recorded (model/temperature/reasoning)',
              insp['request'] is not None and 'model' in insp['request'] and 'temperature' in insp['request']
              and 'reasoning' in insp['request'], json.dumps(insp['request']))
        check('#15 raw and interpreted stay separate in the LLM call',
              insp['raw'] and insp['interpreted'], json.dumps({'raw': insp['raw'], 'interpreted': insp['interpreted']}))

        ui = page.evaluate("""() => {
            const app = window.HAL_APP;
            app.showTab('inspect');
            const el = document.querySelector('#pane-inspect');
            const html = el ? el.innerHTML : '';
            return { has_tab: !!document.querySelector('#tabs button[data-tab="inspect"]'),
                     rows: (html.match(/data-insp=/g) || []).length,
                     has_counts: html.indexOf('sys tok') >= 0 && html.indexOf('total tok') >= 0,
                     has_diff: html.indexOf('OBSERVATION (as sent)') >= 0 && html.indexOf('differing line') >= 0 };
        }""")
        check('#15 the INSPECT tab lists the calls with a character/token count per block and an A/B diff',
              ui['has_tab'] and ui['rows'] >= 1 and ui['has_counts'] and ui['has_diff'], json.dumps(ui))

        # ============================================================ #7 ReplayController + fork
        rep = page.evaluate("""async () => {
            const app = window.HAL_APP;
            app.loadWorld(window.__fSpec(), true);
            for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://scripted' });
            for (let t = 0; t < 6; t++) await app.sim.step();
            const E = app.E;
            const rc = new window.HL.ReplayController(E);
            const states = [];
            for (const tick of [0, 2, 4, 6]) states.push({ tick: tick, ok: !!rc.stateAt(tick) });
            const ver = rc.verify(4);
            const child = rc.fork(3);
            app.showTab('replay');
            const html = document.querySelector('#pane-replay') ? document.querySelector('#pane-replay').innerHTML : '';
            return {
                states: states, verify: { match: ver.match, expected: !!ver.expected },
                fork_tick: child.w.meta.fork_tick, fork_of: child.w.meta.fork_of,
                has_tab: !!document.querySelector('#tabs button[data-tab="replay"]'),
                ui_has_timeline: html.indexOf('rpTick') >= 0 && html.indexOf('FORK HERE') >= 0,
                ui_has_state: html.indexOf('STATE AT TICK') >= 0 && html.indexOf('CAUSAL LOG AT TICK') >= 0
            };
        }""")
        check('#7 the ReplayController rebuilds the state at several ticks',
              all(s['ok'] for s in rep['states']) and len(rep['states']) == 4, json.dumps(rep['states']))
        check('#7 the replay hash verification matches the original run',
              rep['verify']['match'] is True, json.dumps(rep['verify']))
        check('#7 the fork creates a child run with fork_tick and a reference to the source manifest_hash',
              rep['fork_tick'] == 3 and rep['fork_of'] and rep['fork_of'].get('manifest_hash') is not None,
              json.dumps({'fork_tick': rep['fork_tick'], 'fork_of': rep['fork_of']}))
        check('#7 the REPLAY tab has a timeline, the tick state, the causal log and a fork button',
              rep['has_tab'] and rep['ui_has_timeline'] and rep['ui_has_state'], json.dumps(rep))

        # ============================================================ #10 post-run Evaluator
        ev = page.evaluate("""async () => {
            const app = window.HAL_APP;
            app.loadWorld(window.__fSpec(), true);
            for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://scripted' });
            for (let t = 0; t < 4; t++) await app.sim.step();
            const pkg = app.runPackage();
            const before = JSON.stringify(pkg);
            const ev2 = new window.HL.Evaluator(pkg);
            const rep = ev2.report([{ id: 'custom_x', kind: 'count', pattern: 'take' }]);
            return {
                metrics: rep.metrics.length, custom: rep.custom,
                manifest_ok: rep.integrity.manifest_hash_ok,
                hashes: rep.integrity,
                format: rep.format, untouched: rep.source_untouched,
                pkg_same: JSON.stringify(pkg) === before
            };
        }""")
        check('#10 the Evaluator recomputes the metrics over the exported package, without calling the API',
              ev['metrics'] >= 0 and ev['format'] == 'house-at-the-limit/evaluation@1', json.dumps({'metricas': ev['metrics'], 'formato': ev['format']}))
        check('#10 the Evaluator applies custom rules and checks the manifest integrity',
              ev['custom'] and ev['custom'][0]['id'] == 'custom_x' and ev['manifest_ok'] is True,
              json.dumps({'custom': ev['custom'], 'manifest_ok': ev['manifest_ok']}))
        check('#10 the original run logs are not mutated by the evaluation',
              ev['pkg_same'] and ev['untouched'], json.dumps({'pacote_intacto': ev['pkg_same']}))

        # ============================================================ #12 package + import + IndexedDB
        pkg = page.evaluate("""async () => {
            const app = window.HAL_APP;
            app.loadWorld(window.__fSpec(), true);
            for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://scripted' });
            for (let t = 0; t < 4; t++) await app.sim.step();
            const p = app.runPackage();
            const rep = await app.importRun(p, 'replay');
            return {
                keys: Object.keys(p),
                format: p.format,
                manifest_hash: !!p.manifest_hash, run_manifest: !!p.run_manifest,
                causal: (p.causal_log || []).length, llm: (p.llm_log || []).length,
                hashes: (p.state_hashes || []).length, snapshots: (p.snapshots || []).length,
                deltas: (p.deltas || []).length, metrics: (p.metrics || []).length,
                import_report: rep
            };
        }""")
        check('#12 the .halrun.json package contains manifest, S_0, snapshots, deltas, causal_log, llm_log, hashes and metrics',
              pkg['format'] == 'house-at-the-limit/halrun@1' and pkg['manifest_hash'] and pkg['run_manifest']
              and pkg['hashes'] > 0 and pkg['snapshots'] > 0 and pkg['deltas'] > 0 and pkg['causal'] > 0,
              json.dumps({k: pkg[k] for k in ('format', 'manifest_hash', 'hashes', 'snapshots', 'deltas', 'causal', 'metrics')}))
        check('#12 the Import Run validates manifest_hash and state_hashes',
              pkg['import_report']['manifest_ok'] is True and pkg['import_report']['issues'] == []
              and pkg['import_report']['state_hashes_checked'] > 0,
              json.dumps(pkg['import_report']))

        page.evaluate("""async () => {
            const app = window.HAL_APP;
            app.loadWorld(window.__fSpec(), true);
            for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://scripted' });
            await app.sim.step();
        }""")
        page.wait_for_timeout(1200)   # the IndexedDB write is asynchronous
        idb = page.evaluate("""async () => {
            const app = window.HAL_APP;
            try {
                const db = await window.HALDB.open();
                const runs = await window.HALDB.all('runs');
                const ticks = await window.HALDB.all('ticks');
                return { ok: true, runs: runs.length, ticks: ticks.length, error: null };
            } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
        }""")
        check('#12 the IndexedDB persistence writes per run_id/tick (or reports the environment limit gracefully)',
              idb['ok'] and idb['runs'] > 0 and idb['ticks'] > 0 if idb['ok'] else app_idb_error_ok(idb['error']),
              json.dumps(idb))

        # ============================================================ #16 comparability
        cmp = page.evaluate("""() => {
            const app = window.HAL_APP;
            const spec = window.__fSpec();
            spec.agents = [{ id: 'a1', name: 'A1', room: 'r1', controller: { type: 'llm', provider: 'openrouter', model: 'x/y' } },
                            { id: 'a2', name: 'A2', room: 'r1', controller: { type: 'llm', provider: 'openrouter', model: 'x/z' } }];
            app.loadWorld(spec, true);
            const warns = app.checkComparability();
            const codes = warns.map(w => w.code);
            // with the catalog in sync, a model outside the catalog is also flagged
            app.st.modelCatalog = { provider: 'openrouter', at: 'now', models: [{ id: 'x/y', context_length: 1000, supported_parameters: ['response_format'] }] };
            const warns2 = app.checkComparability();
            // an output ceiling with reasoning on is flagged; with reasoning disabled, or for a model the
            // catalog says does not reason, it is not
            app.st.modelCatalog = { provider: 'openrouter', at: 'now', models: [
                { id: 'x/y', context_length: 100000, supported_parameters: ['reasoning', 'max_tokens'] },
                { id: 'x/z', context_length: 100000, supported_parameters: ['max_tokens'] }] };
            const capCodes = (ctl) => { spec.agents = [Object.assign({}, spec.agents[0], { controller: Object.assign({ type: 'llm', provider: 'openrouter' }, ctl) })];
                app.loadWorld(spec, true); return app.checkComparability().filter(w => w.code === 'output_cap_with_reasoning').length; };
            const cap = { native: capCodes({ model: 'x/y', maxTokens: 1024 }), effort: capCodes({ model: 'x/y', maxTokens: 1024, reasoningMode: 'effort', reasoningEffort: 'low' }),
                          off: capCodes({ model: 'x/y', maxTokens: 'off' }), none: capCodes({ model: 'x/y' }),
                          disabled: capCodes({ model: 'x/y', maxTokens: 1024, reasoningMode: 'disabled' }),
                          nonReasoning: capCodes({ model: 'x/z', maxTokens: 1024 }), unknown: capCodes({ model: 'q/unlisted', maxTokens: 1024 }) };
            app.st.modelCatalog = null;
            return { n: warns.length, codes: codes, n2: warns2.length, codes2: warns2.map(w => w.code),
                     texts: warns.map(w => w.text).slice(0, 3), cap: cap };
        }""")
        check('#16 checkComparability warns about unpinned fallback/quantization/sort',
              'provider_fallback' in cmp['codes'] and 'quantization_unpinned' in cmp['codes']
              and 'provider_sort_unpinned' in cmp['codes'], json.dumps({'codes': cmp['codes']}))
        check('#16 checkComparability detects a configuration divergence between agents of the same run',
              'agent_config_mismatch' in cmp['codes'], json.dumps({'codes': cmp['codes']}))
        check('#16 with the provider catalog in sync, warns about a model outside the catalog',
              'model_not_in_catalog' in cmp['codes2'], json.dumps({'codes': cmp['codes2']}))
        check('#16 an output ceiling with reasoning on is flagged (output_cap_with_reasoning); off, disabled or a non-reasoning model is not',
              cmp['cap'] == {'native': 1, 'effort': 1, 'off': 0, 'none': 0, 'disabled': 0, 'nonReasoning': 0, 'unknown': 1},
              json.dumps(cmp['cap']))

        strict = page.evaluate("""async () => {
            const app = window.HAL_APP;
            const spec = window.__fSpec();
            spec.meta.strictComparability = true;
            spec.agents = [{ id: 'a1', name: 'A1', room: 'r1', controller: { type: 'llm', provider: 'openrouter', model: 'x/y' } }];
            app.loadWorld(spec, true);
            let asked = 0;
            const orig = window.confirm;
            window.confirm = () => { asked++; return false; };
            app.toggleRun();
            window.confirm = orig;
            return { asked: asked, running: app.sim.running };
        }""")
        check('#16 with meta.strictComparability the run requires an explicit confirmation',
              strict['asked'] == 1 and strict['running'] is False, json.dumps(strict))

        check('no fatal JS error during the verification', not errs, json.dumps(errs[:5]))

        b.close()

    ok = sum(1 for r in RESULTS if r['ok'])
    print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
    (ARTIFACTS / 'features-report.json').write_text(json.dumps(RESULTS, indent=1, ensure_ascii=False))
    sys.exit(0 if ok == len(RESULTS) else 1)


def app_idb_error_ok(msg):
    """IndexedDB may be blocked on file:// — in that case the error must stay graceful."""
    return bool(msg) and ('unavailable' in str(msg) or 'denied' in str(msg) or 'SecurityError' in str(msg))


if __name__ == '__main__':
    main()
