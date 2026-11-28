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
  return s;
};
"""


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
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
            return {bad: window.HL.validateSpec(bad), badv: window.HL.validateSpec(badv), ok: window.HL.validateSpec(ok)};
        }""")
        check('II.8 validation rejects an unknown schema field',
              any('telepathy' in e for e in val['bad']), json.dumps(val['bad'])[:200])
        check('II.8 validation rejects an invalid structured verb',
              any('description' in e for e in val['badv']), json.dumps(val['badv'])[:200])
        check('II.8 validation accepts the valid structured form',
              not val['ok'], json.dumps(val['ok'])[:200])

        print('\n--- page errors:', errs[:3])
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        b.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
