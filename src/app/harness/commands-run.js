// src/app/harness/commands-run.js
// The commands of the run: the RUN, STEP, restart, speed and scenario controls, the resume bar
// and what the engine asks before a run.

import { App } from '../app.js';
import { HL_WORLD } from '../api.js';
import { $ } from '../util/dom.js';
import { H } from './core.js';

// The dialogs that block a run are answered by declared arguments.
const GATE = {
  frameSize: ['number', false, null, 'the size of the vision frame in pixels, when the engine refuses to run without it'],
  proceed: ['boolean', false, false, 'true to proceed with undeclared ceilings or with comparability warnings'],
};

function tickState() {
  const E = App.E, sim = App.sim;
  return { tick: E.w.meta.tick, ended: !!E.w.meta.ended, running: !!sim.running, busy: !!sim.busy, waiting: H.waitingList(), llm: Object.keys(sim.pending) };
}

H.def('run.status', 'The state of the run: the world, the tick, whether it is running or busy, and who is waited for (a manual answer, a model).', {}, () => Object.assign({ world: App.E.w.meta.name, runId: App.E.runId || null }, tickState()), { writes: false });

H.def('run.live', 'The model calls in progress, while they stream: for each one the agent, the model, the seconds since it started and since the last data, the chunks and keepalives, the effective provider, and the reasoning and the answer received so far (the last "tail" characters of each).', {
  tail: ['number', false, 2000, 'how many characters of the reasoning and of the answer to return (the end of each)'],
}, a => {
  const n = Math.max(0, Math.floor(Number(a.tail) || 0)), now = performance.now(), wall = Date.now();
  const cut = s => (n && s.length > n ? s.slice(-n) : (n ? s : ''));
  return Object.entries(App.sim.pending || {}).map(([id, p]) => {
    const g = p.stream;
    return { agent: id, model: p.model || null, elapsed_s: Math.round((now - p.t0) / 100) / 10,
      streaming: !!g, since_data_s: g && g.lastDataAt != null ? Math.round((wall - g.lastDataAt) / 100) / 10 : null,
      first_data_s: g && g.firstDataAt != null ? Math.round((g.firstDataAt - g.startedAt) / 100) / 10 : null,
      chunks: g ? g.chunks : 0, keepalives: g ? g.keepalives : 0, provider: g ? g.provider : null,
      reasoning_chars: g ? g.reasoning.length : 0, answer_chars: g ? g.content.length : 0,
      reasoning: g ? cut(g.reasoning) : '', answer: g ? cut(g.content) : '' };
  });
}, { writes: false });

H.def('run.scenarios', 'The scenarios of the selector: key, label and group.', {}, () => {
  const sel = $('#scenario');
  return [...sel.options].filter(o => o.value).map(o => ({ key: o.value, label: o.textContent, group: o.parentElement && o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : '' }));
}, { writes: false });

H.def('run.scenario', 'Load a scenario of the selector, as choosing it does: the run stops and a new world starts.', { key: ['string', true, null, 'the key of the scenario (run.scenarios lists them)'] }, a => {
  const keys = [...$('#scenario').options].map(o => o.value);
  if (keys.indexOf(a.key) < 0) throw H.fail('refused', 'unknown scenario: ' + a.key + ' (run.scenarios lists them)');
  App.loadWorld(HL_WORLD.scenario(a.key));
  App.showTab(App.isCompact() ? 'view' : 'log');
  return { loaded: a.key, world: App.E.w.meta.name, tick: App.E.w.meta.tick };
});

H.def('run.restart', 'Restart the world with the inhabitants as they are configured now (the restart button).', {}, () => {
  try { App.loadWorld(App.restartSpec()); } catch (e) { App.toast('Restart failed: ' + e.message); throw H.fail('failed', 'restart failed: ' + e.message); }
  return { world: App.E.w.meta.name, tick: App.E.w.meta.tick };
});

H.def('run.step', 'Advance up to n ticks and wait for each one. It stops early when the world ends, when the user holds the house, when an answer is needed for a manual inhabitant, or when the timeout passes.', Object.assign({ n: ['number', false, 1, 'how many ticks (1-10000)'] }, GATE), async (a, ctx) => {
  const n = Math.max(1, Math.min(10000, Math.floor(a.n)));
  const sim = App.sim, E = App.E;
  if (!ctx.gate(() => App.gateRun())) throw H.fail('refused', 'the engine does not let the run start (run.gate says why)');
  if (sim.running) throw H.fail('refused', 'the run is active: pause it first (run.pause) or let it run (run.start)');
  const from = E.w.meta.tick;
  let done = 0, why = 'done';
  while (done < n) {
    if (ctx.held()) { why = 'held_by_user'; break; }
    if (H.waitingList().length) { why = 'waiting_for_answer'; break; }
    if (ctx.expired()) { why = 'timeout'; break; }
    await ctx.idle('run.step');
    if (App.E !== E) throw H.fail('refused', 'the world was replaced while stepping');
    if (sim.running) throw H.fail('refused', 'the run was started while stepping');
    if (ctx.held() || H.waitingList().length) continue;
    const before = E.w.meta.tick;
    const r = await H.until(sim.step(), ctx, () => H.waitingList().length > 0);
    if (r === 'timeout') { why = 'timeout'; break; }
    if (r === 'stopped') { why = 'waiting_for_answer'; break; }
    if (E.w.meta.tick === before) { why = E.w.meta.ended ? 'ended' : 'no_tick'; break; }
    done++;
    if (E.w.meta.ended) { why = 'ended'; break; }
  }
  return Object.assign({ ticks_done: done, from, why }, tickState());
}, { models: () => H.agentsModels() });

H.def('run.start', 'Start the run (the RUN button). It keeps running until run.pause, until the user stops it or until the world ends.', GATE, (a, ctx) => {
  if (App.sim.running) return Object.assign({ started: false, why: 'already running' }, tickState());
  if (!ctx.gate(() => App.startRun('harness'))) throw H.fail('refused', 'the engine does not let the run start (run.gate says why)');
  return Object.assign({ started: true }, tickState());
}, { models: () => H.agentsModels() });

H.def('run.pause', 'Stop the run (the PAUSE button). A tick in progress ends first.', {}, () => { App.sim.stop(); return tickState(); });
H.def('run.toggle', 'Run or pause, as the RUN/PAUSE button does.', GATE, (a, ctx) => {
  if (App.sim.running) { App.sim.stop(); return Object.assign({ running: false }, tickState()); }
  if (!ctx.gate(() => App.startRun('harness'))) throw H.fail('refused', 'the engine does not let the run start (run.gate says why)');
  return Object.assign({ running: true }, tickState());
}, { models: () => H.agentsModels() });

H.def('run.speed', 'The minimum interval between ticks in milliseconds (the speed selector: 150, 600, 1500, 4000).', { ms: ['number', true, null, 'the interval in milliseconds'] }, a => { App.setSpeed(a.ms); return { speed: App.sim.delay }; });

// The resume bar is what offers an interrupted run: App.resume() answers with nothing, so the bar tells.
H.def('run.resume', 'Restore the interrupted run of the resume bar (state and log).', {}, () => {
  const bar = $('#resumeBar');
  if (!bar || bar.hidden) throw H.fail('refused', 'there is no interrupted run to restore');
  const toast = App.toast, said = [];
  App.toast = function (msg) { said.push(String(msg == null ? '' : msg)); return toast.apply(this, arguments); };
  try { App.resume(); } finally { App.toast = toast; }
  if (!bar.hidden) throw H.fail('failed', 'the interrupted run could not be restored: ' + (said.join(' ') || 'the page kept the bar'));
  return Object.assign({ resumed: true }, tickState());
});
H.def('run.discard-resume', 'Discard the interrupted run of the resume bar.', {}, () => {
  const bar = $('#resumeBar');
  if (!bar || bar.hidden) throw H.fail('refused', 'there is no interrupted run to discard');
  App.discardResume();
  return { discarded: true };
});

H.def('run.gate', 'What the engine asks before a run: the refusals, the warnings (ceilings that are not declared), the comparability warnings.', {}, () => {
  const E = App.E, pf = typeof E.preflight === 'function' ? E.preflight() : { refusals: [], warnings: [] };
  return { refusals: pf.refusals, warnings: pf.warnings, acknowledged: App.st.ceilingAck === JSON.stringify(pf), comparability: App.checkComparability(), strict: !!(E.w.meta && E.w.meta.strictComparability) };
}, { writes: false });

H.cover('run', [
  ['#btnPlay', 'run.toggle'],
  ['#btnStep', 'run.step'],
  ['#selSpeed', 'run.speed'],
  ['#scenario', 'run.scenario'],
  ['#btnRestart', 'run.restart'],
  ['#btnResume', 'run.resume'],
  ['#btnResumeDiscard', 'run.discard-resume'],
]);
