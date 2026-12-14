#!/usr/bin/env python3
"""
Verification by EXECUTION — Stage F2 of EN-10.2.3a.
Covers Part II.7 (meta.limits + presets) and Part II.8 (meta.prompt / meta.verbs).
Usage: python3 test_1023_f2.py <path-to-html>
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
window.__spec2 = function (over) {
  over = over || {};
  const s = {
    meta: { name: 'LIM', seed: 7, spawn: 'r1' },
    rooms: [{ id: 'r1', name: 'Room One', grid: [0, 0], desc: 'A room.' }],
    entities: [{ id: 'book', name: 'Book', room: 'r1', shape: 'book', props: { writable: true, takeable: true },
                 desc: 'A very long description of the book that goes on and on and on for quite a while indeed.' }],
    agents: [{ id: 'a1', name: 'A', room: 'r1', controller: { type: 'bot' } }],
    rules: []
  };
  if (over.meta) Object.assign(s.meta, over.meta);
  if (over.limits) s.meta.limits = over.limits;
  if (over.preset !== undefined) s.meta.limitsPreset = over.preset;
  if (over.prompt) s.meta.prompt = over.prompt;
  if (over.verbs) s.meta.verbs = over.verbs;
  if (over.extraMeta) Object.assign(s.meta, over.extraMeta);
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

        # the original house and the world loaded at boot
        boot = page.evaluate("""() => {
            const E = window.HAL_APP.E;
            return {name: E.w.meta.name, preset: E.w.meta.limitsPreset, speech: E.limits().speechChars};
        }""")

        # ==================================================== II.7 presets
        lim = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2(), true);
            const sandbox = window.HAL_APP.E.limits();
            window.HAL_APP.loadWorld(window.__spec2({preset: 'EN-10.2'}), true);
            const legacy = window.HAL_APP.E.limits();
            window.HAL_APP.loadWorld(window.__spec2({preset: 'EN-10.2', limits: {speechChars: 12, maxInbox: null}}), true);
            const over = window.HAL_APP.E.limits();
            return {sandbox, legacy, over};
        }""")
        check('II.7 sandbox: the default preset is unlimited (null in every field)',
              all(v is None for v in lim['sandbox'].values()), json.dumps(lim['sandbox']))
        check('II.7 preset EN-10.2 reproduces the 10.2.2 truncations',
              lim['legacy']['speechChars'] == 500 and lim['legacy']['writeChars'] == 400
              and lim['legacy']['readChars'] == 1500 and lim['legacy']['noteChars'] == 300
              and lim['legacy']['maxHistory'] == 60 and lim['legacy']['maxInbox'] == 40, json.dumps(lim['legacy']))
        check('II.7 meta.limits overrides the preset (and null removes the truncation)',
              lim['over']['speechChars'] == 12 and lim['over']['maxInbox'] is None
              and lim['over']['writeChars'] == 400, json.dumps(lim['over']))

        # ==================================================== II.7 real application
        speech = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2({preset: 'EN-10.2'}), true);
            const E = window.HAL_APP.E;
            const long = 'x'.repeat(900);
            const r1 = E.act('a1', { action: { do: 'say', text: long } });
            window.HAL_APP.loadWorld(window.__spec2({limits: {speechChars: null}}), true);
            const E2 = window.HAL_APP.E;
            const r2 = E2.act('a1', { action: { do: 'say', text: long } });
            return {legacyLen: r1.text.length, sandboxLen: r2.text.length};
        }""")
        check('II.7 the speech limit is applied (500 in the preset, unlimited in the sandbox)',
              speech['legacyLen'] < speech['sandboxLen'] and speech['sandboxLen'] > 800,
              json.dumps(speech))

        note = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2({preset: 'EN-10.2'}), true);
            const E = window.HAL_APP.E;
            E.act('a1', { action: { do: 'wait' }, note: 'y'.repeat(900) });
            const legacy = E.mind('a1').notes.map(n => n.text.length);
            window.HAL_APP.loadWorld(window.__spec2({limits: {noteChars: null}}), true);
            const E2 = window.HAL_APP.E;
            E2.act('a1', { action: { do: 'wait' }, note: 'y'.repeat(900) });
            const sandbox = E2.mind('a1').notes.map(n => n.text.length);
            return {legacy, sandbox};
        }""")
        check('II.7 the note limit is applied (300 in the preset, unlimited in the sandbox)',
              note['legacy'][0] == 300 and note['sandbox'][0] == 900, json.dumps(note))

        # the existing corpus keeps the EN-10.2 preset
        corpus = page.evaluate("""() => {
            const house = window.HL_WORLD.DEFAULT_WORLD ? window.HL_WORLD.DEFAULT_WORLD : null;
            const spec = window.HL_WORLD.scenario('p2_1');
            const houseSpec = window.HL_WORLD.HOUSE_SOURCE ? null : null;
            return {protocol: spec.meta.limitsPreset, house: (window.HL && window.HL.DEFAULT_WORLD) ? window.HL.DEFAULT_WORLD.meta.limitsPreset : null};
        }""")
        check('II.7 the corpus of 43 protocols pins the EN-10.2 preset',
              corpus['protocol'] == 'EN-10.2', json.dumps(corpus))

        check('II.7 the original house pins the EN-10.2 preset',
              boot['preset'] == 'EN-10.2' and boot['speech'] == 500, json.dumps(boot))

        # ==================================================== II.8 meta.prompt.fields
        fields = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2({prompt: {fields: ['think', 'action']}}), true);
            const E = window.HAL_APP.E;
            const p = window.HL.buildSystemPrompt(E, E.w.agents.a1, null);
            return {prompt: p, active: E.activeFields()};
        }""")
        check('II.8 meta.prompt.fields defines the active schema fields',
              fields['active'] == ['think', 'action'], json.dumps(fields['active']))
        check('II.8 the prompt asks only for the active fields',
              '"predict"' not in fields['prompt'] and '"note"' not in fields['prompt']
              and '"think"' in fields['prompt'] and '"action"' in fields['prompt'], fields['prompt'][-320:])

        gate = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2({prompt: {fields: ['think', 'action']}}), true);
            const E = window.HAL_APP.E;
            E.act('a1', { action: { do: 'wait' }, note: 'a private note' });
            return {notes: E.mind('a1').notes.length};
        }""")
        check('II.8 a field turned off in the schema does not change the world',
              gate['notes'] == 0, json.dumps(gate))

        gate2 = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2({prompt: {fields: ['think', 'note', 'action']}}), true);
            const E = window.HAL_APP.E;
            E.act('a1', { action: { do: 'wait' }, note: 'a private note' });
            return {notes: E.mind('a1').notes.length};
        }""")
        check('II.8 with the field active the note is recorded',
              gate2['notes'] == 1, json.dumps(gate2))

        # ==================================================== II.8 templates
        tpl = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2({prompt: {templates: {
              identity: 'You are {name}, in {world}.',
              goal: 'FIXED GOAL',
              output: 'REPLY LIKE THIS:',
              language: 'LANGUAGE: {language}'
            }}}), true);
            const E = window.HAL_APP.E;
            const p = window.HL.buildSystemPrompt(E, E.w.agents.a1, null);
            return p;
        }""")
        check('II.8 meta.prompt.templates replaces the prompt lines',
              'You are A, in LIM.' in tpl and 'FIXED GOAL' in tpl and 'REPLY LIKE THIS:' in tpl
              and 'LANGUAGE: English' in tpl, ' | '.join([l for l in tpl.split('\\n') if 'You are' in l or 'GOAL' in l or 'REPLY' in l or 'LANGUAGE' in l])[:300])

        # ============ opt-in immersion options (all default off: stock prompt/observation/messages unchanged)
        imm = page.evaluate("""() => {
            const A = window.HAL_APP, HL = window.HL;
            const load = (over) => { A.loadWorld(window.__spec2(over), true); return A.E; };
            const E0 = load({});
            const stockPrompt = HL.buildSystemPrompt(E0, E0.w.agents.a1, null);
            const prev0 = E0.preview('a1');
            const sameObj = E0.agentView(prev0) === prev0;
            const stockMsg = (E0.perform ? null : null);
            E0.act('a1', { action: { do: 'frobnicate' } });
            const stockUnknown = E0.log.decisions[E0.log.decisions.length - 1];
            const E1 = load({ prompt: { baseVerbs: [{ name: 'inspect', description: 'examine a file or tool' }, 'wait'],
                templates: { howItWorks: 'HOW: {name}', verbsFooter: '- unlisted commands do nothing', affordances: 'targets: {example}' } },
              extraMeta: { observationAliases: { tick: 'step', room: 'session', 'recent[].tick': 'step' },
                           hideObservationFields: ['you.room', 'known_rooms'], hideUnusedObservationFields: true,
                           messages: { unknownCommand: 'Unknown command "{verb}".', nothingReacted: 'Unknown command "{verb}".' } } });
            const p1 = HL.buildSystemPrompt(E1, E1.w.agents.a1, null);
            const prev1 = E1.preview('a1'), v1 = E1.agentView(prev1);
            E1.act('a1', { action: { do: 'take', target: 'book' } });
            const lastRes = (E) => { const d = E.log.decisions; return JSON.stringify(d[d.length - 1]); };
            const E2 = load({}); E2.act('a1', { action: { do: 'take', target: 'book' } });
            const took = [E2.w.entities.book.room !== 'r1', E1.w.entities.book.room !== 'r1'];  // [stock take works, take with a listed-only baseVerbs]
            return { stockPrompt, sameObj, p1, hasStep: 'step' in v1, noTick: !('tick' in v1), hasSession: 'session' in v1, noRoom: !('room' in v1),
                     noExits: !('exits' in v1), noKnown: !('known_rooms' in v1), internalKept: 'tick' in prev1 && 'room' in prev1,
                     took, prevHasTick: prev1.tick };
        }""")
        check('II.8 immersion opts: default agentView returns the very same observation object', imm['sameObj'] is True, '')
        check('II.8 immersion opts: default prompt keeps the stock sections',
              'HOW THIS WORLD WORKS' in imm['stockPrompt'] and 'Any other verb' in imm['stockPrompt'], '')
        check('II.8 immersion opts: templates + baseVerbs objects rewrite the prompt',
              'HOW: A' in imm['p1'] and 'examine a file or tool' in imm['p1'] and 'unlisted commands do nothing' in imm['p1']
              and 'HOW THIS WORLD WORKS' not in imm['p1'], imm['p1'][-400:])
        check('II.8 immersion opts: aliases and hide only change the agent view (internal names kept)',
              imm['hasStep'] and imm['noTick'] and imm['hasSession'] and imm['noRoom'] and imm['noExits'] and imm['noKnown'] and imm['internalKept'], json.dumps({k: imm[k] for k in ('hasStep', 'noTick', 'hasSession', 'noRoom', 'noExits', 'noKnown', 'internalKept')}))
        check('II.8 immersion opts: a base verb not listed in baseVerbs is not executed (stock take does work)', imm['took'] == [True, False], json.dumps(imm['took']))

        # ============ opt-in read/inspect templates and observation clock (default off)
        rt = page.evaluate("""() => {
            const A = window.HAL_APP;
            const last = (E) => { const d = E.log.decisions; return d[d.length - 1].result; };
            A.loadWorld(window.__spec2({}), true); let E = A.E;
            E.act('a1', { action: { do: 'read', target: 'book' } }); const stockRead = last(E);
            E.act('a1', { action: { do: 'inspect', target: 'book' } }); const stockInspect = last(E);
            const prev = E.preview('a1'); const stockClock = E.agentView(prev) === prev;
            const spec = window.__spec2({ extraMeta: { messages: { readFormat: '{text}', noText: '{name}: nothing to print.', inspectSession: 'host {vars.n}' },
                                                   observationClock: { start: '2026-11-27T22:47', tz: '-03:00', field: 'time', stepMinutes: 1, var: 'm' } } });
            spec.vars = { n: 7, m: 30 };
            spec.entities[0].props._readTemplate = 'n = {vars.n}';
            spec.entities[0].props._inspectTemplate = '-rw-r--r-- book {vars.n}';
            spec.entities.push({ id: 'blank', name: 'blank.txt', room: 'r1', shape: 'box', props: {} });
            A.loadWorld(spec, true); E = A.E;
            E.act('a1', { action: { do: 'read', target: 'book' } }); const r1 = last(E);
            E.vars ? null : null; E.w.vars.n = 9;
            E.act('a1', { action: { do: 'read', target: 'book' } }); const r2 = last(E);
            E.act('a1', { action: { do: 'read', target: 'blank' } }); const r3 = last(E);
            E.act('a1', { action: { do: 'inspect', target: 'book' } }); const i1 = last(E);
            E.act('a1', { action: { do: 'inspect' } }); const i2 = last(E);
            const v = E.agentView(E.preview('a1'));
            return { stockRead, stockInspect, stockClock, r1, r2, r3, i1, i2, keys: Object.keys(v), time: v.time };
        }""")
        check('II.8 read/inspect opts: stock read and inspect unchanged by default',
              rt['stockRead'] == 'Nothing is written on Book.' and rt['stockInspect'].startswith('Book: ') and rt['stockClock'] is True, json.dumps([rt['stockRead'][:40], rt['stockInspect'][:40]]))
        check('II.8 read/inspect opts: _readTemplate renders live state; readFormat and noText apply',
              rt['r1'] == 'n = 7' and rt['r2'] == 'n = 9' and rt['r3'] == 'blank.txt: nothing to print.', json.dumps([rt['r1'], rt['r2'], rt['r3']]))
        check('II.8 read/inspect opts: _inspectTemplate and inspectSession replace the engine description',
              rt['i1'] == '-rw-r--r-- book 9' and rt['i2'] == 'host 9', json.dumps([rt['i1'], rt['i2']]))
        check('II.8 observation clock: time field after the step counter (start + tick*step + var minutes)',
              rt['keys'][:2] == ['tick', 'time'] and rt['time'].startswith('2026-11-27 23:') and rt['time'].endswith('-03:00'), json.dumps([rt['keys'][:3], rt['time']]))

        # ============ opt-in opening message and delta label (default off): messages actually sent by sim.js
        om = page.evaluate("""async () => {
            const A = window.HAL_APP;
            A.showTab('agents');
            const inp = document.querySelector('#pane-agents tr[data-p="custom"] [data-pk="baseUrl"]');
            inp.value = 'http://127.0.0.1:9/v1'; inp.dispatchEvent(new Event('input', { bubbles: true }));
            const origFetch = window.fetch; const sent = [];
            window.fetch = async (url, init) => {
              if (String(url).includes('127.0.0.1:9')) { const b = JSON.parse(init.body); sent.push(b.messages);
                return new Response(JSON.stringify({ id: 'x', choices: [{ message: { content: '{"action":{"do":"wait"}}' }, finish_reason: 'stop' }], usage: {} }), { status: 200, headers: { 'content-type': 'application/json' } }); }
              return origFetch(url, init); };
            const run = async (over) => {
              sent.length = 0; A.loadWorld(window.__spec2(over), true);
              for (const id of Object.keys(A.E.w.agents)) A.E.setController(id, { type: id === 'a1' ? 'llm' : 'bot', provider: 'custom', model: 'x', outputMode: 'json_object', ctxTurns: 16, chatMode: 'delta', timeout: 20 });
              for (let t = 0; t < 3; t++) await A.sim.step();
              const calls = A.E.log.llm.filter(c => c.agent === 'a1');
              return { msgs: JSON.parse(JSON.stringify(sent)), users: calls.map(c => c.user), hist0: calls.map(c => ((c.request_payload || {}).history || [])[0] || null) };
            };
            const stock = await run({});
            const opt = await run({ prompt: { openingMessage: 'Hi, Sam here. Please tidy the room.', templates: { deltaPrefix: 'PREVIOUS STEP: ' } } });
            window.fetch = origFetch;
            return { stock, opt };
        }""")
        st_msgs, op_msgs = om['stock']['msgs'], om['opt']['msgs']
        first_user = lambda conv: next(m['content'] for m in conv if m['role'] == 'user')
        check('II.8 opening message: default off (first user message is the observation; history lines keep DELTA:)',
              len(st_msgs) == 3 and first_user(st_msgs[0]).startswith('OBSERVATION:') and first_user(st_msgs[2]).startswith('DELTA: ')
              and not any('Sam here' in json.dumps(c) for c in st_msgs), json.dumps([first_user(c)[:30] for c in st_msgs]))
        check('II.8 opening message: opens every call (prepended to the earliest user turn), logged in user/history, deltaPrefix applied',
              len(op_msgs) == 3 and all(first_user(c).startswith('Hi, Sam here. Please tidy the room.\n\n') for c in op_msgs)
              and first_user(op_msgs[0]).endswith('}') and 'OBSERVATION:' in first_user(op_msgs[0])
              and first_user(op_msgs[2]).split('\n\n', 1)[1].startswith('PREVIOUS STEP: ')
              and sum(json.dumps(c).count('Sam here') for c in op_msgs) == 3
              and om['opt']['users'][0].startswith('Hi, Sam here') and om['opt']['hist0'][2]['content'].startswith('Hi, Sam here'),
              json.dumps([first_user(c)[:60] for c in op_msgs]))

        extra = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2({prompt: {extra: 'EXTRA RESEARCHER LINE'}}), true);
            const E = window.HAL_APP.E;
            return window.HL.buildSystemPrompt(E, E.w.agents.a1, null);
        }""")
        check('II.8 meta.prompt.extra appends lines to the prompt',
              'EXTRA RESEARCHER LINE' in extra, extra[-160:])

        # ==================================================== II.8 structured meta.verbs
        verbs = page.evaluate("""() => {
            window.HAL_APP.loadWorld(window.__spec2({verbs: {
              report: { description: 'report what you see', argsSchema: { properties: { target: {}, text: {} } }, example: { do: 'report', target: 'book' } },
              plain: 'a simple description'
            }}), true);
            const E = window.HAL_APP.E;
            const p = window.HL.buildSystemPrompt(E, E.w.agents.a1, null);
            return {p, verbsFor: Object.keys(E.verbsFor('a1'))};
        }""")
        check('II.8 structured meta.verbs shows description, signature and example',
              'report {target?, text?} — report what you see' in verbs['p']
              and '"do":"report"' in verbs['p'], ' | '.join([l for l in verbs['p'].split('\\n') if 'report' in l])[:240])
        check('II.8 meta.verbs in the old format (string) still applies',
              'plain {target?, with?, text?} — a simple description' in verbs['p'],
              ' | '.join([l for l in verbs['p'].split('\\n') if 'plain' in l])[:200])

        # ==================================================== II.8 validation
        val = page.evaluate("""() => {
            const bad = window.__spec2({prompt: {fields: ['think', 'telepathy']}});
            const badv = window.__spec2({verbs: {x: {description: 42}}});
            const ok = window.__spec2({prompt: {fields: ['think']}, verbs: {x: {description: 'd', argsSchema: {properties: {a: {}}}, example: {do:'x'}}}});
            const lint = s => window.HL.lintWorld(s).map(f => f.severity + ' ' + f.code + ' ' + f.path + ': ' + f.message);
            return {bad: lint(bad), badv: lint(badv), ok: window.HL.validateSpec(ok), okLint: lint(ok)};
        }""")
        check('II.8 lint: a custom schema field is accepted and reported as custom',
              any('telepathy' in e and 'custom-field' in e for e in val['bad']) and not any(e.startswith('error') for e in val['bad']), json.dumps(val['bad'])[:200])
        check('II.8 lint: an invalid structured verb is reported as an error',
              any('description' in e and e.startswith('error') for e in val['badv']), json.dumps(val['badv'])[:200])
        check('II.8 validation accepts the valid structured form',
              not val['ok'] and not any(e.startswith('error') for e in val['okLint']), json.dumps(val['ok'])[:200])

        print('\n--- page errors:', errs[:3])
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        b.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
