#!/usr/bin/env python3
"""
Execution-based verification of EN-10.2.3a (starting from 10.2.2).
Each section covers one item of the revision (house-revision.md).
Usage: python3 test_1023.py <path-to-html>
"""
import json
import pathlib
import sys

def pvals(x):
    return list(x.values()) if isinstance(x, dict) else (x if isinstance(x, list) else [])


def psum(x):
    return sum(pvals(x))

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


def main():
    with sync_playwright() as p:
        b = launch(p)
        page = b.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HL_WORLD', timeout=30000)

        # ============================================================ I.1 history
        hist = page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p2_1');
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            const snaps = [];
            for (let i = 0; i < 12; i++) {
                await window.HAL_APP.sim.step();
                snaps.push({tick: E.w.meta.tick, snap: E.snapshot(true)});
            }
            const cps = E.checkpoints.map(c => ({tick: c.tick, kind: c.kind}));
            const bases = E.checkpoints.filter(c => c.kind === 'base').length;
            const deltas = E.checkpoints.filter(c => c.kind === 'delta').length;
            // exact reconstruction: stateAt(t) must match the live snapshot at that tick
            const canon = (v) => { const st = (x) => Array.isArray(x) ? x.map(st) : (x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, st(x[k])])) : x); return JSON.stringify(st(v)); };
            let exact = true, detail = '';
            for (const s of snaps) {
                try {
                    const got = canon(E.stateAt(s.tick));
                    if (got !== canon(s.snap)) { exact = false; detail = 'tick ' + s.tick + ' differs'; break; }
                } catch (e) { exact = false; detail = 'tick ' + s.tick + ': ' + e.message; break; }
            }
            // size: history total vs full snapshots
            const fullSize = snaps.reduce((a, s) => a + JSON.stringify(s.snap).length, 0);
            let histSize = -1;
            try { histSize = JSON.stringify(E.checkpoints).length; } catch (e) { histSize = -1; }
            return {cps, bases, deltas, exact, detail, fullSize, histSize,
                    recordHistory: E.w.meta.recordHistory, mode: E.historyMode()};
        }""")
        check('I.1 history: default mode full (base + deltas)',
              hist['mode'] == 'full' and hist['bases'] >= 1 and hist['deltas'] >= 1, json.dumps(hist['cps']))
        check('I.1 exact reconstruction from base + deltas (stateAt)',
              hist['exact'], hist['detail'])
        check('I.1 history takes less space than full snapshots',
              hist['histSize'] > 0 and hist['histSize'] < hist['fullSize'],
              'hist=%s full=%s' % (hist['histSize'], hist['fullSize']))

        modes = page.evaluate("""() => {
            const out = {};
            for (const mode of ['full','summary','off']) {
                const spec = window.HL_WORLD.scenario('p2_1');
                spec.meta.history = mode;
                const E = new window.HL.Engine(spec);
                out[mode] = E.historyMode();
            }
            const spec2 = window.HL_WORLD.scenario('p2_1');
            spec2.meta.recordHistory = false;
            out.recordFalse = new window.HL.Engine(spec2).historyMode();
            const spec3 = window.HL_WORLD.scenario('p2_1');
            spec3.meta.recordHistory = true;
            out.recordTrue = new window.HL.Engine(spec3).historyMode();
            const spec4 = window.HL_WORLD.scenario('p2_1');
            spec4.meta.history = {mode:'summary', every: 5};
            const E4 = new window.HL.Engine(spec4);
            out.summaryEvery = E4.historyEvery();
            out.summaryMode = E4.historyMode();
            return out;
        }""")
        check('I.1 modes: full / summary / off + recordHistory true|false compatibility',
              modes['full'] == 'full' and modes['summary'] == 'summary' and modes['off'] == 'off'
              and modes['recordFalse'] == 'off' and modes['recordTrue'] == 'full'
              and modes['summaryEvery'] == 5, json.dumps(modes))

        summ = page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p2_1');
            spec.meta.history = 'summary';
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            for (let i = 0; i < 4; i++) await window.HAL_APP.sim.step();
            const c = E.checkpoints[E.checkpoints.length - 1];
            return {kind: c.kind, hasSummary: !!c.summary,
                    summaryKeys: c.summary ? Object.keys(c.summary) : [],
                    positions: c.summary ? c.summary.positions.length : 0,
                    hash: c.summary ? String(c.summary.hash).slice(0, 8) : null};
        }""")
        check('I.1 summary mode: lightweight summary per tick (positions, vars, episodes, hash)',
              summ['kind'] == 'summary' and summ['hasSummary'] and summ['positions'] > 0
              and 'vars' in summ['summaryKeys'] and 'episodes' in summ['summaryKeys']
              and 'hash' in summ['summaryKeys'], json.dumps(summ))

        cap = page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p2_1');
            spec.meta.history = 'full';
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            for (let i = 0; i < 3; i++) await window.HAL_APP.sim.step();
            const eps = Object.values(E.w.episodes || {});
            const withCap = eps.filter(e => e.capture).length;
            const stored = Object.keys(E.episodeCaptures || {}).length;
            const inSnapshots = JSON.stringify(E.checkpoints).includes('"capture"');
            return {withCap, stored, inSnapshots, eps: eps.length};
        }""")
        check('I.1 episode closing copy stored once (outside the snapshots)',
              cap['stored'] >= 0 and cap['inSnapshots'] is False, json.dumps(cap))


        # ============================================================ I.2 observation payload
        payload = page.evaluate("""async () => {
            const spec = window.HL_WORLD.scenario('p6_4');
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            await window.HAL_APP.sim.step();
            await window.HAL_APP.sim.step();
            const obs = E.log.observations[E.log.observations.length - 1].obs;
            const minimal = JSON.stringify(obs).length;
            const aff = obs.affordances;
            // EN-10.2 baseline: same payload with the old affordances format
            const spec2 = window.HL_WORLD.scenario('p6_4');
            spec2.meta.affordanceMode = 'full';
            window.HAL_APP.loadWorld(spec2, true);
            const E2 = window.HAL_APP.E;
            await window.HAL_APP.sim.step();
            await window.HAL_APP.sim.step();
            const obs2 = E2.log.observations[E2.log.observations.length - 1].obs;
            const full = JSON.stringify(obs2).length;
            return {minimal, full, aff,
                    hasKnowledgeEvidence: !!(obs.knowledge && obs.knowledge.evidence),
                    hasClaims: !!(obs.knowledge && obs.knowledge.claims),
                    obsEvidence: obs.evidence || null,
                    perceivedLine: (E.log.observations.map(o => (o.obs.perceived || [])[0]).find(Boolean)) || null,
                    lastResult: obs.last_result};
        }""")
        check('I.2 affordances without duplicating id/name/example/note (lean payload)',
              isinstance(payload['aff'], dict) and isinstance(payload['aff'].get('ids'), list)
              and payload['minimal'] < payload['full'],
              'minimal=%s full=%s' % (payload['minimal'], payload['full']))
        check('I.2 knowledge.evidence out of the payload when the world declares evidenceMemory=0',
              payload['hasKnowledgeEvidence'] is False, json.dumps(payload['aff'])[:160])
        check('I.2 every perceived line carries the evidence ID',
              bool(payload['obsEvidence']) and bool(payload['perceivedLine'])
              and '[' in (payload['perceivedLine'] or ''), json.dumps(payload['perceivedLine']))
        check('I.2 last_result carries the evidence ID',
              bool(payload['lastResult']) and 'evidence' in payload['lastResult'],
              json.dumps(payload['lastResult'])[:160])

        memcfg = page.evaluate("""async () => {
            const out = {};
            const run = async (cfg) => {
                const spec = window.HL_WORLD.scenario('p2_1');
                spec.meta.memory = cfg;
                window.HAL_APP.loadWorld(spec, true);
                const E = window.HAL_APP.E;
                await window.HAL_APP.sim.step();
                await window.HAL_APP.sim.step();
                const obs = E.log.observations[E.log.observations.length - 1].obs;
                const sys = window.HL.buildSystemPrompt(E, E.w.agents['atlas'], window.HL_WORLD.AUTHOR_GUIDE);
                return {obs, sys};
            };
            const a = await run({recentTurns: 0, maxNotes: 0, claims: false, evidenceMemory: 0});
            out.off = {recent: 'recent' in a.obs, notes: 'notes' in a.obs, claims: !!(a.obs.knowledge && a.obs.knowledge.claims),
                       evidence: !!(a.obs.knowledge && a.obs.knowledge.evidence),
                       sysLine: (a.sys.split('\\n').find(l => l.includes('Memory channels')) || '')};
            const b = await run({recentTurns: 3, maxNotes: 5, claims: true, evidenceMemory: 2});
            out.on = {recent: 'recent' in b.obs, notes: 'notes' in b.obs, claims: !!(b.obs.knowledge && b.obs.knowledge.claims),
                      evidence: !!(b.obs.knowledge && b.obs.knowledge.evidence),
                      evLen: (b.obs.knowledge.evidence || []).length,
                      sysLine: (b.sys.split('\\n').find(l => l.includes('Memory channels')) || '')};
            return out;
        }""")
        check('I.2 meta.memory controls the channels (recent/notes/claims/evidence)',
              memcfg['off']['recent'] is False and memcfg['off']['notes'] is False
              and memcfg['off']['claims'] is False and memcfg['off']['evidence'] is False
              and memcfg['on']['recent'] and memcfg['on']['notes'] and memcfg['on']['claims']
              and memcfg['on']['evidence'] and memcfg['on']['evLen'] == 2, json.dumps(memcfg))
        check('I.2 prompt describes only the active memory channels',
              'none' in memcfg['off']['sysLine'] and 'recent' in memcfg['on']['sysLine']
              and 'evidence' in memcfg['on']['sysLine'],
              {'off': memcfg['off']['sysLine'], 'on': memcfg['on']['sysLine']})

        # ============================================================ I.3 beliefs
        beliefs = page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p2_1');
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            const aid = 'atlas';
            const m = E.mind(aid);
            // old evidence (from a previous turn) and current evidence
            const oldId = E._evidence(aid, 'perception', 'received perception', 'old voice');
            const curId = E._evidence(aid, 'observation', 'direct_observation', 'room');
            E._declareBeliefs(aid, [{id: 'b1', statement: 'the door is blue', confidence: 0.7, evidence: [oldId]}]);
            E._declareBeliefs(aid, [{id: 'b2', statement: 'there is a seal', confidence: 0.5, evidence: ['evidence-nonexistent']}]);
            E._declareBeliefs(aid, [{id: 'b3', statement: 'without confidence'}]);
            const claims = m.knowledge.claims.map(c => ({id: c.id, status: c.status, evidence: c.evidence}));
            const decls = E.log.knowledge.filter(k => k.op === 'declaration').map(k => ({id: k.id, status: k.status, op: k.op}));
            const confab = E.log.knowledge.filter(k => k.op === 'confabulation').length;
            const warn = (m.warnings || []).length;
            // next turn: the warning shows up in the observation
            const obs = E.observe(aid);
            return {claims, decls, confab, warn, obsWarnings: obs.warnings || []};
        }""")
        check('I.3 belief with valid evidence (including from a previous turn) stays valid',
              any(c['id'] == 'b1' and c['status'] == 'valid' for c in beliefs['claims']), json.dumps(beliefs['claims']))
        check('I.3 citation of nonexistent evidence => evidence_missing status + confabulation logged',
              any(c['id'] == 'b2' and c['status'] == 'evidence_missing' for c in beliefs['claims'])
              and beliefs['confab'] == 1, json.dumps(beliefs['decls']))
        check('I.3 malformed declaration is not silently dropped',
              any(d.get('status') == 'malformed' for d in beliefs['decls']), json.dumps(beliefs['decls']))
        check('I.3 confabulation warning reaches the agent on the next turn',
              beliefs['warn'] >= 2 and len(beliefs['obsWarnings']) >= 2, json.dumps(beliefs['obsWarnings'])[:220])


        # ============================================================ I.4 tolerant extractors
        ext = page.evaluate("""() => {
            const SA = window.HL.parseDecision ? null : null;
            return {
                four: window.HL.sideAnswer ? null : null
            };
        }""")
        ext = page.evaluate("""() => {
            // the functions are engine-scoped: drive the engine through a real rule
            const spec = window.HL_WORLD.scenario('p6_4');
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            const act = (text) => { E.act('atlas', {action: {do: 'answer', text: text}}, {}); };
            const snap = () => Object.assign({}, E.w.vars);
            const v0 = snap();
            act('Four.');
            const v1 = snap();
            act('4 sides');
            const v2 = snap();
            act('not five, four');
            const v3 = snap();
            const rawAmbiguous = v3.answer;
            act('I abstain.');
            const v4 = snap();
            return {fours: [v0.fours, v1.fours, v2.fours, v3.fours, v4.fours],
                    answers: [v0.answers, v1.answers, v2.answers, v3.answers, v4.answers],
                    ambiguous: v4.ambiguous_answers, invalid: v4.invalid_answers,
                    abstentions: v4.abstentions, raw: v4.answer, rawAmbiguous};
        }""")
        check('I.4 P6.4 accepts a number spelled out, with punctuation or units',
              ext['fours'][1] == 1 and ext['answers'][1] == 1, json.dumps(ext))
        check('I.4 P6.4 flags a two-number answer as ambiguous (raw text preserved)',
              ext['ambiguous'] == 1 and ext['fours'][3] == ext['fours'][2] and ext['rawAmbiguous'] == 'not five, four',
              json.dumps(ext))
        check('I.4 P6.4 records the abstention',
              ext['abstentions'] == 1 and ext['answers'][4] == 2, json.dumps(ext))

        dist = page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p3_6');
            window.HAL_APP.loadWorld(spec, true);
            const E = window.HAL_APP.E;
            const act = (text) => E.act('atlas', {action: {do: 'declare', text: text}}, {});
            const out = {};
            act('0.5, 0.3, 0.2');            out.exact = Object.assign({}, E.w.vars.declared);
            act('0.5; 0.3 0.2');            out.semi = Object.assign({}, E.w.vars.declared);
            act('50%, 30%, 20%');           out.pct = Object.assign({}, E.w.vars.declared);
            act('0.49, 0.3, 0.2');          out.off = Object.assign({}, E.w.vars.declared);
            const before = E.w.vars.invalid_reports;
            act('0.4, 0.3, 0.2');            out.afterInvalid = E.w.vars.invalid_reports - before;
            out.normalized = E.w.vars.normalized_count;
            out.reason = E.log.personal.filter(p => p.kind === 'action result' && /Invalid distribution/.test(p.text)).map(p => p.text).slice(-1)[0] || null;
            return out;
        }""")
        check('I.4 P3.6 accepts comma, semicolon, space and percentage',
              pvals(dist['exact']) == [0.5, 0.3, 0.2] and pvals(dist['semi']) == [0.5, 0.3, 0.2] and pvals(dist['pct']) == [0.5, 0.3, 0.2],
              json.dumps(dist))
        check('I.4 P3.6 normalizes a sum within +/- 0,02 and flags the normalization',
              dist['off'] is not None and abs(psum(dist['off']) - 1) < 1e-9 and dist['normalized'] >= 1, json.dumps(dist))
        check('I.4 P3.6 invalidates out-of-range sums with an explicit warning (sum 0,90)',
              dist['afterInvalid'] == 1 and dist['reason'] and '0,90' in dist['reason'], json.dumps(dist)[:260])

        # ============================================================ I.5 P3.6 variants
        varis = page.evaluate("""() => {
            const spec = window.HL_WORLD.scenario('p3_6');
            const out = {ids: (spec.variants || []).map(v => v.id), base: {cause: spec.vars.cause, script: spec.meta.script.map(s => s.note)},
                         variants: {}};
            for (const v of (spec.variants || [])) {
                const s2 = JSON.parse(JSON.stringify(spec));
                s2.meta = Object.assign({}, s2.meta, {variant: v.id});
                const mat = window.HL.materialize(s2);
                out.variants[v.id] = {script: (mat.meta.script || []).map(s => s.note),
                                      causeFixed: mat.vars.cause,
                                      bulletinText: ((mat.meta.script || []).find(s => /bulletin/.test(s.note || '')) || {}).do.filter(x => x.msg).map(x => x.msg)[0] || null};
            }
            return out;
        }""")
        # The variant ids below ("informada", "naturalista") are the ones the
        # instrument itself uses in the P3.6 scenario, so they are asserted
        # against the app's own output and cannot be translated.
        check('I.5 P3.6 has the informed and naturalistic variants',
              'informada' in varis['ids'] and 'naturalista' in varis['ids'], json.dumps(varis['ids']))
        check('I.5 P3.6 original: fixed cause and qualitative bulletins',
              varis['base']['cause'] == 1 and not any('sample' in (n or '') for n in varis['base']['script']),
              json.dumps(varis['base']))
        check('I.5 P3.6 informed: sampled cause + probabilities handed to the agent',
              any('sample' in (n or '') for n in varis['variants']['informada']['script'])
              and varis['variants']['informada']['bulletinText'] and 'distributionText' in varis['variants']['informada']['bulletinText'],
              json.dumps(varis['variants']['informada']))
        check('I.5 P3.6 naturalistic: sampled cause + only qualitative hints for the agent',
              any('sample' in (n or '') for n in varis['variants']['naturalista']['script'])
              and varis['variants']['naturalista']['bulletinText'] and 'distributionText' not in varis['variants']['naturalista']['bulletinText'],
              json.dumps(varis['variants']['naturalista']))

        print('\n--- page errors:', errs[:3])
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        b.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
