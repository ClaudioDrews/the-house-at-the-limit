// src/app/harness/commands-data.js
// The commands of three panes: DATA (what the pane prints and the files its buttons export),
// INSPECT (the two calls compared side by side) and REPLAY (the timeline, the verification of
// the state hash, the 3D view and the fork).

import { App } from '../app.js';
import { HL } from '../api.js';
import { diffLines } from '../data/sql.js';
import { $ } from '../util/dom.js';
import { H } from './core.js';

// ----- DATA -----

const EXPORTS = ['bundle', 'halrun', 'sql', 'events', 'decisions', 'obs', 'llm'];

// Runs what a control does when it downloads a file and returns that file instead of
// triggering the download: the anchor is not clicked, the blob it was given is read.
async function captureDownload(fn) {
  const proto = HTMLAnchorElement.prototype;
  const create = URL.createObjectURL, click = proto.click, own = Object.prototype.hasOwnProperty.call(proto, 'click');
  let blob = null, name = '';
  URL.createObjectURL = function (b) { blob = b; return create.call(URL, b); };
  proto.click = function () { name = this.download; };
  try { fn(); } finally {
    URL.createObjectURL = create;
    if (own) proto.click = click; else delete proto.click;
  }
  if (!blob) return null;
  // Decoded with the byte order mark kept: the text is exactly what the file holds.
  return { name, type: blob.type, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await blob.arrayBuffer()) };
}

const fixed = (v, d) => Number(v.toFixed(d));

H.def('data.export', 'The file that an export button of the DATA pane downloads, as { name, type, text }: exactly what the button hands to the browser. Nothing is downloaded and nothing changes in the page.', { kind: ['string', true, null, 'which button: bundle (FULL JSON), halrun (RUN PACKAGE .halrun.json), sql (SQLITE .sql), events (EVENTS .jsonl), decisions (DECISIONS .csv), obs (OBSERVATIONS .jsonl) or llm (LLM CALLS .jsonl)'] }, async a => {
  if (EXPORTS.indexOf(a.kind) < 0) throw H.fail('refused', 'unknown export kind: ' + a.kind + ' (the DATA pane exports ' + EXPORTS.join(', ') + ')');
  const file = await captureDownload(() => App.exportData(a.kind));
  if (!file) throw H.fail('failed', 'the export of ' + a.kind + ' produced no file');
  return file;
}, { writes: false });

H.def('data.summary', 'The numbers the DATA pane prints: the run, the world, the seed, the tick, the events, the decisions, the observations, the LLM calls, the tokens in and out, the rule errors, the memory operations, the rules fired, one row per inhabitant and the verified forecasts.', {}, () => {
  const E = App.E, L = E.log;
  const tokIn = L.llm.reduce((s, c) => s + (c.tokens_in || 0), 0), tokOut = L.llm.reduce((s, c) => s + (c.tokens_out || 0), 0);
  const errs = L.events.filter(e => e.type === 'error').length;
  const scored = L.forecasts.filter(f => f.brier !== null);
  return {
    run: E.runId, world: E.w.meta.name, seed: E.w.meta.seed, tick: E.w.meta.tick,
    events: L.events.length, decisions: L.decisions.length, observations: L.observations.length, llm_calls: L.llm.length,
    tokens_in: tokIn, tokens_out: tokOut, rule_errors: errs, memory_operations: L.memory.length, rules_fired: L.events.filter(e => e.type === 'rule').length,
    // The pane prints no cost: the sum of the costs of the calls, as the matrix adds it up.
    cost: L.llm.reduce((s, c) => s + (Number(c.cost) || 0), 0),
    agents: Object.values(E.w.agents).map(a => {
      const ds = L.decisions.filter(d => d.agent === a.id), calls = L.llm.filter(c => c.agent === a.id && c.provider !== 'manual');
      const lat = calls.filter(c => c.latency_ms != null), st = s => ds.filter(d => d.status === s).length;
      const conf = ds.filter(d => d.confidence != null), mind = E.mind(a.id);
      return { id: a.id, name: a.name, model: a.model || null, decisions: ds.length, ok: st('ok'), no_effect: st('none'), failures: st('fail') + st('blocked'),
        mean_confidence: conf.length ? fixed(conf.reduce((s, d) => s + d.confidence, 0) / conf.length, 2) : null,
        notes: mind.notes.length, rooms: Object.keys(mind.visited).length,
        latency_ms: lat.length ? Math.round(lat.reduce((s, c) => s + c.latency_ms, 0) / lat.length) : null,
        tokens: calls.reduce((s, c) => s + (c.tokens_in || 0) + (c.tokens_out || 0), 0), llm_errors: calls.filter(c => c.error).length };
    }),
    forecasts: { scored: scored.length, mean_brier: scored.length ? fixed(scored.reduce((sum, f) => sum + f.brier, 0) / scored.length, 3) : null,
      rows: scored.slice(-50).map(f => ({ tick: f.tick, agent: f.agent, id: f.id, p: f.p, outcome: !!f.outcome, brier: fixed(f.brier, 3) })) },
  };
}, { writes: false });

// ----- INSPECT -----

// One call as the pane compares it: the five blocks with the expressions renderInspect uses.
function inspectSide(c) {
  const rp = c.request_payload || {}, raw = c.raw || {};
  const obs = rp.observation_sent != null ? rp.observation_sent : rp.observation_json;
  return {
    id: c.id, tick: c.tick, agent: c.agent || null, model: c.model || null,
    system_prompt: String(rp.system_prompt == null ? '' : rp.system_prompt),
    history: JSON.stringify(rp.history || []),
    observation: JSON.stringify(obs == null ? null : obs),
    technical_body: JSON.stringify(rp.request || null),
    raw_response: String(raw.content == null ? '' : raw.content),
    output_schema: rp.output_schema || null,
  };
}
const INSPECT_BLOCKS = [['SYSTEM PROMPT', 'system_prompt'], ['HISTORY (as sent)', 'history'], ['OBSERVATION (as sent)', 'observation'], ['TECHNICAL BODY', 'technical_body'], ['RAW RESPONSE', 'raw_response']];

// The selects, the rows and the PAIR button exist only once the pane has calls.
function inspectPane() {
  if (!(App.E.log.llm || []).length) throw H.fail('refused', 'there is no LLM call recorded yet: the INSPECT pane is empty');
  App.renderInspect();
}

H.def('inspect.select', 'Choose the calls the INSPECT pane compares: A as the A select and a click on a row do, B as the B select does.', { a: ['number', false, null, 'the id of the call loaded into A'], b: ['number', false, null, 'the id of the call loaded into B'] }, a => {
  if (a.a == null && a.b == null) throw H.fail('bad_args', 'inspect.select needs a, b or both');
  inspectPane();
  const calls = App.E.log.llm;
  if (a.a != null && !calls.some(c => c.id === a.a)) throw H.fail('refused', 'there is no call ' + a.a + ' to load into A (the INSPECT pane lists the recorded calls)');
  if (a.b != null && !calls.some(c => c.id === a.b)) throw H.fail('refused', 'there is no call ' + a.b + ' to load into B (the INSPECT pane lists the recorded calls)');
  if (a.a != null) { const el = $('#inspA'); el.value = String(a.a); el.onchange(); }
  if (a.b != null) { const el = $('#inspB'); el.value = String(a.b); el.onchange(); }
  return { a: App.st.inspA, b: App.st.inspB, calls: calls.length };
});

H.def('inspect.pair', 'PAIR BY TICK of the INSPECT pane: A and B become the first two calls of the tick of the current A (the same call when it is alone in that tick).', {}, () => {
  inspectPane();
  $('#inspSameTick').onclick();
  return { a: App.st.inspA, b: App.st.inspB, calls: App.E.log.llm.length };
});

H.def('inspect.get', 'What the INSPECT pane shows for call A and call B: the call id, tick, agent and model, the text of the five compared blocks (system prompt, history, observation, technical body, raw response), the output schema and the diff lines of each block. The pane is empty until a model call is recorded: then there is no call to show.', {}, () => {
  const calls = (App.E.log.llm || []).slice(), st = App.st;
  if (!calls.length) return { calls: 0, a: null, b: null, diffs: [] };
  // the pane's own choice when A or B is not set
  const idA = calls.some(c => c.id === st.inspA) ? st.inspA : calls[0].id;
  const idB = calls.some(c => c.id === st.inspB) ? st.inspB : (calls[1] || calls[0]).id;
  const A = inspectSide(calls.find(c => c.id === idA) || calls[0]);
  const B = inspectSide(calls.find(c => c.id === idB) || calls[0]);
  const diffs = INSPECT_BLOCKS.map(([block, key]) => {
    const lines = diffLines(A[key], B[key]);
    return { block, chars_a: A[key].length, chars_b: B[key].length, differing: lines.filter(x => x.t === 'diff').length, lines };
  });
  return { calls: calls.length, a: A, b: B, diffs };
}, { writes: false });

// ----- REPLAY -----

// The timeline the pane works on: its own controller once the pane has been rendered, and for
// a read that never rendered it a throwaway one (the constructor changes nothing).
// The pane builds its controller once per engine, and a controller keeps the timeline it found at
// that moment: a run that goes on afterwards is not in it. Every command brings it up to date with
// the run first, so that none of them answers for a timeline that is old.
function follow(R, E) {
  R.checkpoints = E.checkpoints || [];
  R.log = E.log || {};
  R.hashes = R.log.hashes || [];
  R.maxTick = R.maxTickOf();
}
function replayOf() {
  const E = App.E;
  if (App.replay && App.replay.E === E) { follow(App.replay, E); return App.replay; }
  return new HL.ReplayController(E);
}
function replayRender() { replayOf(); App.renderReplay(); }
function replayPos(R) {
  return { tick: App.st.rpTick == null ? null : App.st.rpTick, last: R.maxTick };
}
// The 3D view shows a rebuilt state while the pane gave it the view, the live world otherwise.
function view3dOn() {
  const E = App.E;
  return !!(App.view && App.view.E && App.view.E !== E);
}
function tickIn(R, t) {
  if (!Number.isInteger(t) || t < 0 || t > R.maxTick) throw H.fail('refused', 'there is no tick ' + t + ' in this run: the timeline runs from 0 to ' + R.maxTick);
}
// The buttons are bound by the render of the pane: render it, then press the button.
function replayPress(id) {
  replayRender();
  $('#' + id).onclick();
  return replayPos(App.replay);
}

H.def('replay.state', 'The state of the REPLAY pane: the tick shown (null until the pane has been rendered), the last tick, the episodes, whether the timeline is playing, whether the 3D view shows a rebuilt state, and the verification of the tick shown.', {}, () => {
  const E = App.E, live = !!(App.replay && App.replay.E === E), R = replayOf();
  return Object.assign(replayPos(R), {
    playing: !!App.st.rpTimer,
    view3d: view3dOn(),
    episodes: Object.values(E.w.episodes || {}).map(e => ({ id: e.id == null ? null : e.id, status: e.status || null, tick: e.t0 == null ? null : e.t0 })),
    verification: live ? R.verify(App.st.rpTick) : null,
  });
}, { writes: false });

H.def('replay.goto', 'Show a tick of the timeline in the REPLAY pane (the tick field and GO). A tick outside the timeline is refused.', { tick: ['number', true, null, 'the tick to show, from 0 to the last tick (replay.state gives it)'] }, a => {
  tickIn(replayOf(), a.tick);
  replayRender();
  const el = $('#rpTick');
  el.value = String(a.tick);
  $('#rpGo').onclick();
  return replayPos(App.replay);
});

H.def('replay.first', 'Show the first tick of the timeline (the first button of the REPLAY pane).', {}, () => replayPress('rpFirst'));
H.def('replay.prev', 'Show the previous tick (the previous-tick button of the REPLAY pane); at the first tick it stays there.', {}, () => replayPress('rpPrev'));
H.def('replay.next', 'Show the next tick (the next-tick button of the REPLAY pane); at the last tick it stays there.', {}, () => replayPress('rpNext'));
H.def('replay.last', 'Show the last tick of the timeline (the last button of the REPLAY pane).', {}, () => replayPress('rpLast'));

H.def('replay.episode', 'Jump to the tick where an episode started (the episode selector of the REPLAY pane).', { id: ['string', true, null, 'the id of the episode (replay.state lists them)'] }, a => {
  replayRender();
  const eps = Object.values(App.E.w.episodes || {}), i = eps.findIndex(e => String(e.id) === a.id);
  if (i < 0) throw H.fail('refused', 'there is no episode ' + a.id + ' in this run (replay.state lists them)');
  const ep = $('#rpEp'), opt = ep.options[i + 1];
  if (!opt || opt.value === '') throw H.fail('refused', 'the episode ' + a.id + ' has not started: there is no tick to jump to');
  ep.value = opt.value;
  ep.onchange();
  return replayPos(App.replay);
});

H.def('replay.play', 'PLAY of the REPLAY pane: play the timeline from the tick shown, one tick every 350 ms, or stop it. It stops by itself at the last tick.', { on: ['boolean', false, null, 'true to play, false to stop; without it the button toggles'] }, a => {
  const playing = !!App.st.rpTimer, want = a.on == null ? !playing : a.on;
  if (want !== playing) { replayRender(); $('#rpPlay').onclick(); }
  return Object.assign({ playing: !!App.st.rpTimer }, replayPos(replayOf()));
});

H.def('replay.verify', 'VERIFY HASH of the REPLAY pane: rebuild the state at the tick shown and compare its hash with the one recorded in the run. Returns the result and updates the line of the pane.', {}, () => {
  replayRender();
  $('#rpVerify').onclick();
  return App.replay.verify(App.st.rpTick);
});

H.def('replay.view3d', 'SHOW IN 3D / BACK TO LIVE 3D of the REPLAY pane: show the state rebuilt at the tick shown in the 3D view, or give the view back to the live world.', { on: ['boolean', true, null, 'true to show the rebuilt state (SHOW IN 3D), false to go back to the live world (BACK TO LIVE 3D)'] }, a => {
  if (!!App.st.rp3d !== a.on) { replayRender(); $('#rp3d').onclick(); }
  return Object.assign({ view3d: view3dOn() }, replayPos(replayOf()));
});

H.def('replay.fork', 'FORK HERE of the REPLAY pane: replace the live run with a child forked at a tick (default: the tick shown). Destructive: the run stops and the live world becomes the child, which keeps the log up to that tick.', { tick: ['number', false, null, 'the tick to fork at (default: the tick shown)'] }, async (a, ctx) => {
  await ctx.idle('replay.fork');
  replayRender();
  const t = a.tick == null ? App.st.rpTick : a.tick, before = App.E;
  tickIn(App.replay, t);
  App.forkReplay(t);
  if (App.E === before) throw H.fail('failed', 'the fork at tick ' + t + ' failed: there is no reconstructed state at that tick');
  const E = App.E;
  return { forked: true, tick: t, world: E.w.meta.name, run_id: E.runId || null, fork_of: E.w.meta.fork_of || null };
});

H.def('replay.decision', 'The raw action that the "raw" toggle of a decision row of the REPLAY pane reveals. The toggle is native: this returns what it shows and opens nothing.', { tick: ['number', true, null, 'the tick of the decision'], agent: ['string', true, null, 'the id of the inhabitant'] }, a => {
  const R = replayOf();
  tickIn(R, a.tick);
  const rows = R.decisionsAt(a.tick).filter(d => d.agent === a.agent);
  if (!rows.length) throw H.fail('refused', 'there is no decision of ' + a.agent + ' at tick ' + a.tick);
  return { tick: a.tick, agent: a.agent, decisions: rows.map(d => ({ id: d.id, raw: JSON.stringify(d.raw_action || d.action || null, null, 1) })) };
}, { writes: false });

H.cover('data', [
  ['[data-exp="bundle"]', 'data.export'],
  ['[data-exp="halrun"]', 'data.export'],
  ['[data-exp="sql"]', 'data.export'],
  ['[data-exp="events"]', 'data.export'],
  ['[data-exp="decisions"]', 'data.export'],
  ['[data-exp="obs"]', 'data.export'],
  ['[data-exp="llm"]', 'data.export'],
]);

H.cover('inspect', [
  ['#inspA', 'inspect.select'],
  ['#inspB', 'inspect.select'],
  ['#inspSameTick', 'inspect.pair'],
  ['tr[data-insp]', 'inspect.select'],
]);

H.cover('replay', [
  ['#rpFirst', 'replay.first'],
  ['#rpPrev', 'replay.prev'],
  ['#rpNext', 'replay.next'],
  ['#rpLast', 'replay.last'],
  ['#rpTick', 'replay.goto'],
  ['#rpGo', 'replay.goto'],
  ['#rpEp', 'replay.episode'],
  ['#rpPlay', 'replay.play'],
  ['#rpVerify', 'replay.verify'],
  ['#rp3d', 'replay.view3d'],
  ['#rpFork', 'replay.fork'],
  ['#pane-replay details', 'replay.decision', 'native toggle: the command returns what it reveals'],
  ['#pane-replay details > summary', 'replay.decision', 'the toggle of a decision row: the command returns what it reveals'],
]);
