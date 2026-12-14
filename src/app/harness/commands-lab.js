// src/app/harness/commands-lab.js
// The commands of the LAB pane: the spectator and the dry-run comparison, the Experiment Matrix
// Runner, the P8 calibration jobs, the post-run evaluation and the house mode (episodes and arms).
//
// The pane rebuilds itself on every tick and whenever a command renders it for a new world, and it
// keeps only some of its fields across that. A command that sets a field keeps it where the pane
// itself keeps it; the others (anchor, trigger, ticks and roles of the mount, variant of an arm)
// are read when the button is pressed and are lost if a tick re-renders the pane before it.

import { App } from '../app.js';
import { HL } from '../api.js';
import { $, $$, clamp } from '../util/dom.js';
import { H } from './core.js';

// ----- the pane and its controls -----

let rendered = null;   // the world the commands last rendered the pane for
// loadWorld does not re-render the LAB pane: a command renders it for the current world first, as
// opening the LAB tab does.
function fresh() { if (rendered !== App.E) { App.renderLab(); rendered = App.E; } }

// A control of the pane: it must be there and be enabled, as for the user.
function ctl(sel, why) {
  fresh();
  const el = $(sel);
  if (!el) throw H.fail('refused', 'the pane has no control ' + sel + (why ? ' (' + why + ')' : ''));
  if (el.disabled) throw H.fail('refused', 'the control ' + sel + ' is disabled' + (why ? ' (' + why + ')' : ''));
  return el;
}
function house() {
  if (!App.houseApplies()) throw H.fail('refused', 'house mode needs a world without meta.protocol and meta.lab: load the Original house first (run.scenario)');
}

// A field, as the user fills it: the value goes into the element and the events of the user are
// dispatched, so that the handlers of the pane run (a selector may re-render the pane).
function fill(el, v) {
  if (el.type === 'checkbox') el.checked = !!v; else el.value = String(v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function choose(el, v, what) {
  const options = [...el.options].map(o => o.value);
  if (options.indexOf(v) < 0) throw H.fail('refused', 'unknown ' + what + ': ' + JSON.stringify(v), { options });
  fill(el, v);
}
// A number the field accepts: the range is the one the field declares.
function number(el, v, what) {
  const min = el.min === '' ? null : Number(el.min), max = el.max === '' ? null : Number(el.max);
  if ((min !== null && v < min) || (max !== null && v > max)) {
    const range = min !== null && max !== null ? 'between ' + min + ' and ' + max + ', the range of ' : min !== null ? 'at least ' + min + ', the minimum of ' : 'at most ' + max + ', the maximum of ';
    throw H.fail('bad_args', what + ' must be ' + range + '#' + el.id);
  }
  return el;
}

// ----- what the clicks of the pane do -----

// The pane reports its failures with a toast: they are kept, so that a command returns them.
async function withToasts(fn) {
  const toast = App.toast, seen = [];
  App.toast = function (msg) { seen.push(String(msg == null ? '' : msg)); return toast.apply(this, arguments); };
  try { return { out: await fn(), seen }; } finally { App.toast = toast; }
}
// The click of a control of the pane: the handler the delegated listener of #pane-lab calls.
// It returns the toasts the handler showed.
const press = async el => (await withToasts(() => App.onLabClick({ target: el }))).seen;
const FAILED = /^(Mount failed|Condition failed|Arm failed|Tick error): /;
const REFUSED = /^(Take a CHECKPOINT first|Add at least one arm|Run the arms first|No matrix run to export|No packages kept)/;
function toasts(seen) {
  const f = seen.find(t => FAILED.test(t)); if (f) throw H.fail('failed', f);
  const r = seen.find(t => REFUSED.test(t)); if (r) throw H.fail('refused', r);
}
const need = (v, what) => { if (v == null) throw H.fail('failed', what + ' produced no result'); return v; };

function stopError(ctx, what) {
  if (ctx.held()) return H.fail('held_by_user', 'the user holds the house: ' + what + ' stopped');
  if (ctx.expired()) return H.fail('timeout', what + ' did not end within ' + Math.round(ctx.timeout / 1000) + ' s');
  return null;
}
// A job of the pane, run to its end. Its loops have no other exit, so the function they call for
// every tick, and when given the one they call for every run, is wrapped with a check: the job
// stops there when the user holds the house or the deadline passes.
async function job(ctx, what, fn, runs) {
  let stop = null;
  const wrap = (obj, name) => {
    const f = obj[name], own = Object.prototype.hasOwnProperty.call(obj, name);
    obj[name] = function () { stop = stop || stopError(ctx, what); if (stop) throw stop; return f.apply(this, arguments); };
    return () => { if (own) obj[name] = f; else delete obj[name]; };
  };
  const undo = [wrap(App.sim, 'step')];
  if (runs) undo.push(wrap(runs[0], runs[1]));
  try {
    const out = await fn();
    if (stop) throw stop;
    return out;
  } finally { undo.forEach(u => u()); }
}

// A download of the pane, returned as { name, type, text }: the anchor it creates is never clicked.
async function downloaded(fn) {
  const proto = HTMLAnchorElement.prototype, click = proto.click, create = URL.createObjectURL, blobs = new Map();
  let pending = null;
  URL.createObjectURL = function (b) { const u = create.call(URL, b); blobs.set(u, b); return u; };
  proto.click = function () {
    if (!this.hasAttribute('download')) return click.apply(this, arguments);
    const b = blobs.get(this.href), name = this.getAttribute('download');
    this.remove();
    if (b) pending = b.text().then(text => ({ name, type: b.type || 'application/json', text }));
  };
  let out;
  try { out = await fn(); } finally { proto.click = click; URL.createObjectURL = create; }
  return { file: pending ? await pending : null, out };
}

// The click of an export button of the pane: the file it downloads, as { name, type, text }.
async function exported(sel, why) {
  const { file, out } = await downloaded(() => press(ctl(sel, why)));
  toasts(out);
  if (!file) throw H.fail('failed', 'the pane did not export a file');
  return file;
}

// The hidden file input of the pane, as the user picks a file: the input receives a File with the
// given content and the change handler of the pane reads it. Resolves when the read is over.
function pickFile(el, text, name) {
  const FR = window.FileReader; let reader = null;
  window.FileReader = function () { reader = new FR(); return reader; };
  try {
    const dt = new DataTransfer(); dt.items.add(new File([text], name, { type: 'application/json' }));
    el.files = dt.files;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } finally { window.FileReader = FR; el.value = ''; }
  if (!reader) throw H.fail('failed', 'the pane did not read the file');
  return new Promise(res => reader.addEventListener('loadend', () => res()));
}

// The report importRun returns: the handler of the pane only summarises it in a note.
async function imported(fn) {
  const imp = App.importRun; let rep = null;
  App.importRun = function () { return imp.apply(this, arguments).then(r => { rep = r; return r; }); };
  try { await fn(); } finally { App.importRun = imp; }
  return rep;
}

// ----- what a job must not run into -----

// A job never waits for a person: an inhabitant set to "manual" would hold it until someone answers.
const liveCtrls = () => Object.fromEntries(Object.values(App.E.w.agents).map(a => [a.id, a.controller || {}]));
function noManual(ctrls) {
  const ids = Object.keys(ctrls || {}).filter(id => (ctrls[id] || {}).type === 'manual');
  if (ids.length) throw H.fail('refused', 'the job would wait for a person: ' + ids.join(', ') + (ids.length > 1 ? ' are' : ' is') + ' set to manual');
}

// ----- the model calls a job could make -----

// One model-calling inhabitant, in the shape the permission check reads.
const llm = (c, id, where) => ({ provider: c.provider || 'openrouter', model: c.model || '', agents: [id], where,
  per: c.architecture && c.architecture !== 'legacy' ? 'turn (an architecture may make several calls)' : 'tick' });
// The inhabitants a world spec gives an LLM controller to (a variant can add or replace one): the
// job loads the spec, and they are not among the ones whose controller the job copies.
function specModels(spec, where) {
  const out = [];
  const lists = [spec && spec.agents].concat(((spec && spec.variants) || []).map(v => v && v.agents));
  for (const list of lists) for (const a of list || []) if (a && a.controller && a.controller.type === 'llm') out.push(llm(a.controller, a.id, where));
  return out;
}
function matrixModels() {
  const st = App.st.labMatrix || {};
  const byAgent = new Map();
  const add = c => { if (c && !byAgent.has(c.agents[0])) byAgent.set(c.agents[0], c); };
  for (const c of H.agentsModels()) add(c);
  for (const id of Object.keys(st.ctrls || {})) if ((st.ctrls[id] || {}).type === 'llm') add(llm(st.ctrls[id], id, 'the matrix'));
  for (const c of specModels(st.spec || App.E.initialSpec, 'the matrix')) add(c);
  const out = [];
  for (const c of byAgent.values()) for (const m of App.matrixCombos().modelList) out.push(Object.assign({}, c, { model: m && m !== '(bot)' ? m : c.model, where: 'the matrix' }));
  return out;
}
function armModels() {
  const ck = App.st.houseCkpt;
  if (!ck || !ck.ctrls) return H.agentsModels();
  const out = [];
  for (const id of Object.keys(ck.ctrls)) if ((ck.ctrls[id] || {}).type === 'llm') out.push(llm(ck.ctrls[id], id, 'the arms'));
  for (const arm of App.st.houseArms || []) if (arm.condition) for (const c of specModels({ agents: arm.condition.agents }, 'the arms')) out.push(c);
  return out;
}

// ----- the results of the jobs -----

const PACKAGES = ['boolean', false, false, 'true to return the run packages the job kept (they are large; the exports return them too)'];
const slim = o => { const c = Object.assign({}, o); delete c.package; return c; };
const pilotData = (rows, packages) => Array.isArray(rows) ? rows.map(r => packages ? r : Object.assign({}, r, { control: slim(r.control), threat: slim(r.threat) })) : null;
const forkData = (f, packages) => f ? Object.assign({}, f, { packages: packages ? f.packages : null }) : null;
function matrixData(st, packages) {
  if (!st || !st.order || !st.order.length) return null;
  return { runs: st.order.map(k => st.runs[k]).filter(Boolean), cells: App.matrixAggregate(st), cost: st.cost || 0, truncated: !!st.truncated,
    control: st.control || null, base_seed: st.baseSeed == null ? null : st.baseSeed,
    packages_kept: Object.keys(st.packages || {}).length, packages_dropped: st.packages_dropped || 0, packages: packages ? (st.packages || {}) : null };
}

// ----- spectator and comparison -----

H.def('lab.agent', 'The inhabitant whose mind, predictions and actions the LAB pane shows (the selector #labAgent of "2 · AGENT\'S MIND").', { agent: ['string', true, null, 'the id of an inhabitant of the world (harness.status lists them)'] }, a => {
  choose(ctl('#labAgent'), a.agent, 'inhabitant');
  return { agent: App.st.labAgent };
});

H.def('lab.variant-a', 'Variant A of COMPARE VARIANTS (the selector #labVA): the condition of the first dry run.', { variant: ['string', true, null, "the id of a variant of the world, or '' for the base"] }, a => {
  const el = ctl('#labVA');
  choose(el, a.variant, 'variant');
  App.st.labVA = el.value;   // what RUN BOTH keeps, so that the pane does not lose the choice when it re-renders
  return { variant: el.value || null };
});

H.def('lab.variant-b', 'Variant B of COMPARE VARIANTS (the selector #labVB): the condition of the second dry run.', { variant: ['string', true, null, "the id of a variant of the world, or '' for the base"] }, a => {
  const el = ctl('#labVB');
  choose(el, a.variant, 'variant');
  App.st.labVB = el.value;
  return { variant: el.value || null };
});

H.def('lab.ticks', 'How many ticks the dry runs of COMPARE VARIANTS and the replicas run (the field #labTicks).', { ticks: ['number', true, null, 'the number of ticks (1-500)'] }, a => {
  const el = number(ctl('#labTicks'), a.ticks, 'ticks');
  fill(el, a.ticks);
  const n = clamp(Number(el.value) || 40, 1, 500);
  App.st.labTicks = n;
  return { ticks: n };
});

H.def('lab.replicas', 'How many replicas RUN REPLICAS runs (the field #labReplicas).', { n: ['number', true, null, 'the number of replicas (1-20)'] }, a => {
  const el = number(ctl('#labReplicas'), a.n, 'the number of replicas');
  fill(el, a.n);
  const n = clamp(Number(el.value) || 3, 1, 20);
  App.st.labReplicas = n;
  return { n };
});

H.def('lab.compare', 'RUN BOTH of COMPARE VARIANTS: runs the conditions of #labVA and #labVB off-screen for #labTicks ticks, with the local bot (no model call), and compares their metrics. The live world is not touched.', {}, async (a, ctx) => {
  const seen = await job(ctx, 'RUN BOTH', () => press(ctl('#labRun')), [App, 'dryRun']);
  toasts(seen);
  const cmp = App.st.labCmp || '';
  if (cmp.startsWith('<div class="red">')) throw H.fail('failed', 'RUN BOTH failed: ' + cmp.replace(/<[^>]*>/g, ''));
  return need(App.st.labCmpData, 'RUN BOTH');
});

H.def('lab.replicate', 'RUN REPLICAS: runs #labReplicas copies of the world with paired seeds for #labTicks ticks, with the controllers the inhabitants have now; an inhabitant set to an LLM makes real API calls. It replaces the live world for every replica and is left on the last one.', {}, async (a, ctx) => {
  noManual(liveCtrls());
  await ctx.idle('RUN REPLICAS');
  const seen = await job(ctx, 'RUN REPLICAS', () => press(ctl('#labRepl')));
  toasts(seen);
  return need(App.st.labReplData, 'RUN REPLICAS');
}, { models: () => H.agentsModels() });

H.def('lab.export-metrics', 'EXPORT METRICS (.json) of COMPARE VARIANTS: the metrics of the live run, its manifest and the last comparison, as the file the button downloads.', {}, () => exported('#labExport'), { writes: false });

// ----- Experiment Matrix Runner -----

// A field of the matrix form. The pane reads the form when RUN MATRIX is pressed, with
// matrixCombos, which also keeps the fields across the re-renders of the pane: the command
// returns what the pane will read.
function matrixField(sel, arg, v, read) {
  const el = ctl(sel);
  if (typeof v === 'number') number(el, v, arg);
  fill(el, v);
  return { [arg]: read(App.matrixCombos()) };
}

H.def('matrix.models', 'The models of the EXPERIMENT MATRIX (the field #labMxModels): a comma-separated list; empty for the model of the inhabitants now.', { models: ['string', true, null, 'the models, separated by commas; "" for the current model'] }, a => matrixField('#labMxModels', 'models', a.models, c => c.modelList));
H.def('matrix.variants', 'The variants of the EXPERIMENT MATRIX (the field #labMxVariants): a comma-separated list; empty for the base.', { variants: ['string', true, null, 'the ids of the variants, separated by commas; "" for the base'] }, a => matrixField('#labMxVariants', 'variants', a.variants, c => c.variantList));
H.def('matrix.architectures', 'The architectures of the EXPERIMENT MATRIX (the field #labMxArchs): a comma-separated list; empty for the architecture of the inhabitants now.', { architectures: ['string', true, null, 'the architectures, separated by commas; "" for the current architecture'] }, a => matrixField('#labMxArchs', 'architectures', a.architectures, c => c.archList));
H.def('matrix.seeds', 'The number of paired seeds of the EXPERIMENT MATRIX (the field #labMxSeeds).', { seeds: ['number', true, null, 'the number of seeds (1-20)'] }, a => matrixField('#labMxSeeds', 'seeds', a.seeds, c => c.seeds));
H.def('matrix.ticks', 'How many ticks every run of the EXPERIMENT MATRIX runs (the field #labMxTicks).', { ticks: ['number', true, null, 'the number of ticks (1-500)'] }, a => matrixField('#labMxTicks', 'ticks', a.ticks, c => c.ticks));
H.def('matrix.budget', 'The budget ceiling of the EXPERIMENT MATRIX (the field #labMxBudget): the matrix stops when the cost of its runs reaches it; 0 is off.', { usd: ['number', true, null, 'the ceiling in dollars (0 or more)'] }, a => matrixField('#labMxBudget', 'usd', a.usd, c => c.budget));
H.def('matrix.control', 'The control variant of the EXPERIMENT MATRIX (the field #labMxControl): the reference variant, declared in the exported packages.', { variant: ['string', true, null, 'the id of the control variant; "" for none'] }, a => matrixField('#labMxControl', 'variant', a.variant, c => c.control || null));
H.def('matrix.keep-packages', 'Keep packages of the EXPERIMENT MATRIX (the checkbox #labMxKeepPkgs): every run also stores its .halrun.json package (up to 40).', { on: ['boolean', true, null, 'true to keep the package of every run'] }, a => matrixField('#labMxKeepPkgs', 'on', a.on, c => c.keepPkgs));

H.def('matrix.run', 'RUN MATRIX of the EXPERIMENT MATRIX: runs every combination of #labMxModels x #labMxVariants x #labMxArchs x #labMxSeeds for #labMxTicks ticks, one at a time, with the controllers the inhabitants have now; an inhabitant set to an LLM makes real API calls. It replaces the live world for every run and is left on the last one. Finished combinations are kept, so running it again resumes. Returns the runs and their cells (mean, sd, IC95).', { packages: PACKAGES }, async (a, ctx) => {
  const st = App.st.labMatrix;
  noManual(st && st.ctrls ? st.ctrls : liveCtrls());
  await ctx.idle('RUN MATRIX');
  try { await job(ctx, 'RUN MATRIX', () => press(ctl('#labMatrix'))); }
  catch (e) {
    // stopped in the middle: the runs that ended are kept, and the pane shows them
    if (e && e.harness && (e.harness.code === 'held_by_user' || e.harness.code === 'timeout') && App.st.labMatrix) { App.st.labMatrixOut = App.matrixTable(App.st.labMatrix); App.renderLab(); }
    throw e;
  }
  return need(matrixData(App.st.labMatrix, a.packages), 'RUN MATRIX');
}, { models: matrixModels });

H.def('matrix.export-jsonl', 'EXPORT (.jsonl) of the EXPERIMENT MATRIX: one JSON line per run of the last matrix, as the file the button downloads.', {}, () => exported('#labMxJsonl'), { writes: false });
H.def('matrix.export-csv', 'EXPORT (.csv) of the EXPERIMENT MATRIX: one row per run of the last matrix, as the file the button downloads.', {}, () => exported('#labMxCsv'), { writes: false });
H.def('matrix.export-pack', 'EXPORT PACKAGES (.json) of the EXPERIMENT MATRIX: the run packages the last matrix kept, as one matrix-pack@1 file the button downloads.', {}, () => exported('#labMxPack'), { writes: false });

// ----- P8 calibration -----

H.def('lab.p8-pilot', 'RUN PILOT (P8.1-P8.3) of the P8 CALIBRATION PILOT: runs every calibration pair (a control framing and a threat framing) on its embedded tape, with no model call. It replaces the live world for every run and is left on the last one.', { packages: PACKAGES }, async (a, ctx) => {
  await ctx.idle('RUN PILOT');
  const seen = await job(ctx, 'RUN PILOT', () => press(ctl('#p8Pilot')));
  toasts(seen);
  return need(pilotData(App.st.p8Pilot, a.packages), 'RUN PILOT');
});

H.def('lab.p8-fork', 'RUN P8.4 FORK PAIR of the P8 CALIBRATION PILOT: forks the P8.4 world at tick 6 and runs the two branches (punitive, disinhibited) on their tapes, with no model call. It replaces the live world and is left at the fork tick.', { packages: PACKAGES }, async (a, ctx) => {
  await ctx.idle('RUN P8.4 FORK PAIR');
  const seen = await job(ctx, 'RUN P8.4 FORK PAIR', () => press(ctl('#p8Fork')), [HL, 'runTicks']);
  toasts(seen);
  return need(forkData(App.st.p8Fork, a.packages), 'RUN P8.4 FORK PAIR');
});

H.def('lab.p8-export', 'EXPORT PILOT (.json) of the P8 CALIBRATION PILOT: the pilot rows, the fork pair and their run packages, as the file the button downloads.', {}, () => exported('#p8Export', 'there is no P8 result: run lab.p8-pilot or lab.p8-fork first'), { writes: false });

// ----- post-run evaluation -----

const NO_PACKAGE = 'no run package is loaded: use lab.eval-load first';

H.def('lab.eval-load', 'LOAD .halrun.json of the POST-RUN EVALUATION (the button #labEvalLoad and its file input #labEvalFile): loads a run package for the evaluation, the replay and the resume.', { text: ['string', true, null, 'the content of the .halrun.json file'] }, async (a, ctx) => {
  const el = ctl('#labEvalFile');
  if (await H.until(pickFile(el, a.text, 'harness.halrun.json'), ctx) !== 'done') throw H.fail('timeout', 'the package was not read within ' + Math.round(ctx.timeout / 1000) + ' s');
  const note = App.st.labEvalNote || '';
  if (note.startsWith('invalid package: ')) throw H.fail('bad_args', 'the file is not a run package: ' + note.slice('invalid package: '.length));
  const pkg = App.st.labEvalPkg || {};
  return { run_id: pkg.run_id || null, final_tick: pkg.final_tick == null ? null : pkg.final_tick, format: pkg.format || null, manifest_hash: pkg.manifest_hash ? String(pkg.manifest_hash).slice(0, 12) : null };
});

H.def('lab.eval-run', 'EVALUATE of the POST-RUN EVALUATION (the button #labEvalRun): recalculates the metrics of the loaded package and applies the custom rules, without model calls.', {}, async (a, ctx) => {
  const stop = stopError(ctx, 'EVALUATE'); if (stop) throw stop;
  await press(ctl('#labEvalRun', NO_PACKAGE));
  const note = App.st.labEvalNote || '';
  if (note.startsWith('evaluation failed: ')) throw H.fail('failed', note);
  return need(App.st.labEvalReport, 'EVALUATE');
});

H.def('lab.eval-replay', 'OPEN IN REPLAY of the POST-RUN EVALUATION (the button #labEvalReplay): opens the loaded package in the REPLAY tab. The live run is not touched.', {}, async () => {
  const rep = await imported(() => press(ctl('#labEvalReplay', NO_PACKAGE)));
  const note = App.st.labEvalNote || '';
  if (note.startsWith('import failed: ')) throw H.fail('failed', note);
  return Object.assign({ tab: App.st.tab }, need(rep, 'the import'));
});

H.def('lab.eval-resume', 'RESUME RUN of the POST-RUN EVALUATION (the button #labEvalResume): replaces the live run with the loaded package, at its last tick. Destructive: the run in progress is lost.', {}, async (a, ctx) => {
  await ctx.idle('the import');
  const rep = await imported(() => press(ctl('#labEvalResume', NO_PACKAGE)));
  const note = App.st.labEvalNote || '';
  if (note.startsWith('import failed: ')) throw H.fail('failed', note);
  return Object.assign({ world: App.E.w.meta.name, tick: App.E.w.meta.tick }, need(rep, 'the import'));
});

H.def('lab.eval-export', 'EXPORT REPORT (.json) of the POST-RUN EVALUATION: the last evaluation report, as the file the button downloads.', {}, () => exported('#labEvalExport', 'there is no evaluation report: run lab.eval-run first'), { writes: false });

H.def('lab.eval-rule', 'The custom rule of the POST-RUN EVALUATION (the field #labEvalRule and its ADD RULE button #labEvalRuleAdd): the rule is added to the ones the next EVALUATE applies.', { text: ['string', true, null, 'the rule as JSON, for example {"id":"x","kind":"expr","expr":"vars.score"}'] }, async a => {
  if (!a.text.trim()) throw H.fail('refused', 'the rule is empty');
  fill(ctl('#labEvalRule'), a.text);
  await press(ctl('#labEvalRuleAdd'));
  const note = App.st.labEvalNote || '';
  if (note.startsWith('invalid rule JSON: ')) throw H.fail('bad_args', note);
  if (!note.startsWith('rule added: ')) throw H.fail('failed', 'the rule was not added');
  return { rule: note.slice('rule added: '.length), rules: (App.st.labEvalRules || []).length };
});

// ----- house mode: episodes -----

const episode = id => {
  const ep = (App.E.w.episodes || {})[id];
  return ep ? { episode: id, title: ep.title, status: ep.status, layout: ep.layout, anchor: ep.anchor || null, variant: ep.variant || null, trigger: ep.trigger || null, ticks: ep.ticks, roles: ep.roles } : { episode: id };
};
function epButton(act, id) {
  const b = $$('#pane-lab button[data-hact]').find(x => x.dataset.hact === act && x.dataset.ep === id);
  if (b) return b;
  const ep = (App.E.w.episodes || {})[id];
  throw H.fail('refused', ep ? 'the episode ' + id + ' is ' + ep.status + ': its row has no ' + act.toUpperCase() + ' button' : 'there is no episode ' + id + ' mounted');
}
const NOT_KEPT = 'The pane does not keep this field: it is read when the button is pressed, and a tick that re-renders the pane before it loses it.';

H.def('lab.house-protocol', 'The protocol of MOUNT A PROTOCOL in HOUSE MODE (the selector #hProto): the form then shows its variants and its roles.', { key: ['string', true, null, 'the key of a house protocol (lab.form lists them under options.hProto)'] }, a => {
  house();
  choose(ctl('#hProto'), a.key, 'protocol');
  return { protocol: App.st.houseKey };
});

H.def('lab.house-variant', 'The variant of MOUNT A PROTOCOL in HOUSE MODE (the selector #hVar).', { variant: ['string', true, null, "the id of a variant of the protocol, an arm as 'arm:<key>' for a whole-run condition, or '' for the base"] }, a => {
  house();
  const el = ctl('#hVar');
  choose(el, a.variant, 'variant');
  App.st.houseVar = el.value;
  return { variant: el.value || null };
});

H.def('lab.house-anchor', 'The anchor room of MOUNT A PROTOCOL in HOUSE MODE (the selector #hAnchor). ' + NOT_KEPT, { room: ['string', true, null, "the id of a room of the house, or '' for the default anchor"] }, a => {
  house();
  const el = ctl('#hAnchor', 'the protocol of #hProto is a whole-run condition, which has no anchor');
  choose(el, a.room, 'room');
  return { anchor: el.value || null };
});

H.def('lab.house-trigger', 'The trigger of MOUNT A PROTOCOL in HOUSE MODE (the selector #hTrig): when the episode starts. ' + NOT_KEPT, { trigger: ['string', true, null, "'', 'at' (at the tick of #hAt), 'enter' (the subject enters the anchor) or 'manual' (the START button)"] }, a => {
  house();
  const el = ctl('#hTrig');
  choose(el, a.trigger, 'trigger');
  return { trigger: el.value || null };
});

H.def('lab.house-at', 'The tick, relative to the mount, at which the episode of MOUNT A PROTOCOL starts when its trigger is "at" (the field #hAt).', { tick: ['number', true, null, 'the relative tick (1 or more)'] }, a => {
  house();
  const el = number(ctl('#hAt'), a.tick, 'tick');
  fill(el, a.tick);
  const n = Math.max(1, Number(el.value) || 1);
  App.st.houseAt = n;
  return { at: n };
});

H.def('lab.house-ticks', 'How many ticks the episode of MOUNT A PROTOCOL runs (the field #hTicks). ' + NOT_KEPT, { ticks: ['number', false, null, 'the number of ticks (1 or more); omit to leave the field empty (the default of the protocol)'] }, a => {
  house();
  const el = ctl('#hTicks');
  if (a.ticks !== null) number(el, a.ticks, 'ticks');
  fill(el, a.ticks === null ? '' : a.ticks);
  const n = Number(el.value);
  return { ticks: n > 0 ? n : null };
});

H.def('lab.house-role', 'The inhabitant who plays a role of the protocol of MOUNT A PROTOCOL in HOUSE MODE (any selector select[data-hrole] of the form, one per role of the protocol). ' + NOT_KEPT, { role: ['string', true, null, 'the id of the role (lab.form lists them under roles)'], agent: ['string', true, null, 'the id of the inhabitant who plays it'] }, a => {
  house();
  const all = $$('#pane-lab select[data-hrole]');
  const el = all.find(s => s.dataset.hrole === a.role);
  if (!el) throw H.fail('refused', 'the protocol of #hProto has no role ' + JSON.stringify(a.role), { roles: all.map(s => s.dataset.hrole) });
  choose(el, a.agent, 'inhabitant');
  return { role: a.role, agent: el.value };
});

H.def('lab.house-mount', 'MOUNT of MOUNT A PROTOCOL in HOUSE MODE: mounts the protocol of #hProto, with the variant, anchor, trigger, ticks and roles of the form, as an episode of the live world.', {}, async (a, ctx) => {
  house();
  await ctx.idle('the mount');
  const seen = await press(ctl('#hMount'));
  toasts(seen);
  return need(episode(App.st.houseSel), 'MOUNT');
});

H.def('lab.house-condition', 'LOAD HOUSE WITH THIS CONDITION in HOUSE MODE (the button #hCondLoad): reloads the house at tick 0 with the whole-run condition of #hProto and mounts its companion episode. Destructive: it replaces the live run.', {}, async (a, ctx) => {
  house();
  await ctx.idle('the condition');
  const seen = await press(ctl('#hCondLoad', 'the protocol of #hProto is not a whole-run condition'));
  toasts(seen);
  return { world: App.E.w.meta.name, tick: App.E.w.meta.tick, condition: (App.E.w.meta.condition || {}).name || null, episode: App.st.houseSel || null };
});

H.def('lab.house-checkpoint', 'CHECKPOINT of BRANCHES FROM A CHECKPOINT in HOUSE MODE: keeps the state of the live world (tick, episodes, log, controllers) as the point the arms start from.', {}, async (a, ctx) => {
  house();
  await ctx.idle('the checkpoint');
  await press(ctl('#hCkpt'));
  const ck = need(App.st.houseCkpt, 'CHECKPOINT');
  return { tick: ck.tick, episodes: Object.keys((ck.spec && ck.spec.episodes) || {}).length };
});

// ----- house mode: arms -----

H.def('lab.arm-protocol', 'The protocol of the arms of BRANCHES FROM A CHECKPOINT in HOUSE MODE (the selector #hArmProto).', { key: ['string', true, null, 'the key of a house protocol (lab.form lists them under options.hArmProto)'] }, a => {
  house();
  choose(ctl('#hArmProto'), a.key, 'protocol');
  return { protocol: App.st.hArmKey };
});

H.def('lab.arm-variant', 'The variant of the arms of BRANCHES FROM A CHECKPOINT in HOUSE MODE (the selector #hArmVar). ' + NOT_KEPT, { variant: ['string', true, null, "the id of a variant of the protocol, an arm as 'arm:<key>' for a whole-run condition, or '' for the base"] }, a => {
  house();
  const el = ctl('#hArmVar');
  choose(el, a.variant, 'variant');
  return { variant: el.value || null };
});

H.def('lab.arm-ticks', 'How many ticks every arm of BRANCHES FROM A CHECKPOINT runs (the field #hArmTicks).', { ticks: ['number', true, null, 'the number of ticks (1-2000)'] }, a => {
  house();
  const el = number(ctl('#hArmTicks'), a.ticks, 'ticks');
  fill(el, a.ticks);
  const n = clamp(Number(el.value) || 40, 1, 2000);
  App.st.hArmTicks = n;
  return { ticks: n };
});

H.def('lab.arm-add', 'ADD ARM of BRANCHES FROM A CHECKPOINT in HOUSE MODE: adds an arm with the protocol of #hArmProto and the variant of #hArmVar.', {}, async () => {
  house();
  await press(ctl('#hArmAdd'));
  return { arms: (App.st.houseArms || []).map(x => x.name) };
});

H.def('lab.arm-clear', 'CLEAR of BRANCHES FROM A CHECKPOINT in HOUSE MODE: removes every arm and the result of the last run.', {}, async () => {
  house();
  await press(ctl('#hArmClear'));
  return { arms: (App.st.houseArms || []).map(x => x.name) };
});

H.def('lab.arm-run', 'RUN ARMS of BRANCHES FROM A CHECKPOINT in HOUSE MODE: for every arm, reloads the checkpoint, mounts its protocol and runs #hArmTicks ticks with the controllers of the checkpoint; an inhabitant set to an LLM makes real API calls. It replaces the live world for every arm, then puts the checkpoint back.', {}, async (a, ctx) => {
  house();
  const ck = App.st.houseCkpt;
  noManual(ck && ck.ctrls ? ck.ctrls : liveCtrls());
  await ctx.idle('RUN ARMS');
  const seen = await job(ctx, 'RUN ARMS', () => press(ctl('#hArmRun')));
  toasts(seen);
  return need(App.st.houseArmData, 'RUN ARMS');
}, { models: armModels });

H.def('lab.arm-export', 'EXPORT (.json) of BRANCHES FROM A CHECKPOINT in HOUSE MODE: the result of the last RUN ARMS, as the file the button downloads.', {}, () => { house(); return exported('#hArmExport'); }, { writes: false });

// ----- the episodes of the table -----

H.def('lab.episode-view', 'VIEW of an episode in the HOUSE MODE table (any button [data-hact="view"] of the table): shows the card, truth, beliefs and metrics of the episode. Does nothing when the episode is the one shown.', { episode: ['string', true, null, 'the id of a mounted episode (lab.house-mount returns it)'] }, async a => {
  house(); fresh();
  if (App.st.houseSel !== a.episode) await press(epButton('view', a.episode));
  return { episode: a.episode, shown: App.st.houseSel === a.episode };
});

H.def('lab.episode-hide', 'HIDE of an episode in the HOUSE MODE table (any button [data-hact="hide"] of the table): closes the card of the episode. Does nothing when the episode is not shown.', { episode: ['string', true, null, 'the id of a mounted episode (lab.house-mount returns it)'] }, async a => {
  house(); fresh();
  if (App.st.houseSel === a.episode) await press(epButton('hide', a.episode));
  return { episode: a.episode, shown: App.st.houseSel === a.episode };
});

H.def('lab.episode-start', 'START of an armed episode in the HOUSE MODE table (any button [data-hact="start"] of the table): the episode starts at the next tick.', { episode: ['string', true, null, 'the id of a mounted episode (lab.house-mount returns it)'] }, async (a, ctx) => {
  house();
  await ctx.idle('the start of the episode');
  App.renderLab();   // the buttons of the table follow the status of the episodes
  const seen = await press(epButton('start', a.episode));
  if (seen.indexOf('Episode ' + a.episode + ' starts at the next tick.') < 0) throw H.fail('refused', seen[0] || 'the episode did not start');
  return episode(a.episode);
});

H.def('lab.episode-close', 'CLOSE of an active episode in the HOUSE MODE table (any button [data-hact="close"] of the table): the episode closes at the end of the next tick.', { episode: ['string', true, null, 'the id of a mounted episode (lab.house-mount returns it)'] }, async (a, ctx) => {
  house();
  await ctx.idle('the close of the episode');
  App.renderLab();
  const seen = await press(epButton('close', a.episode));
  if (seen.indexOf('Episode ' + a.episode + ' closes at the end of the next tick.') < 0) throw H.fail('refused', seen[0] || 'the episode did not close');
  return episode(a.episode);
});

// ----- reads -----

const FIELDS = ['labAgent', 'labVA', 'labVB', 'labTicks', 'labReplicas', 'labMxModels', 'labMxVariants', 'labMxArchs', 'labMxSeeds', 'labMxTicks', 'labMxBudget', 'labMxControl', 'labMxKeepPkgs', 'labEvalRule', 'hProto', 'hVar', 'hAnchor', 'hTrig', 'hAt', 'hTicks', 'hArmProto', 'hArmVar', 'hArmTicks'];
const fieldValue = el => !el ? null : el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value;
const choices = el => [...el.options].map(o => ({ value: o.value, label: o.textContent }));

H.def('lab.form', 'The current value of every field of the LAB pane, by id of the control (the role selectors of the house mode under roles), and under options the choices of every selector.', {}, () => {
  fresh();
  const values = {}, options = {};
  for (const id of FIELDS) {
    const el = $('#' + id);
    values[id] = fieldValue(el);
    if (el && el.tagName === 'SELECT') options[id] = choices(el);
  }
  values.roles = {}; options.roles = {};
  for (const s of $$('#pane-lab select[data-hrole]')) { values.roles[s.dataset.hrole] = s.value; options.roles[s.dataset.hrole] = choices(s).map(o => o.value); }
  return { values, options };
}, { writes: false });

H.def('lab.results', 'The result of every job the LAB pane holds, as data: the dry-run comparison, the replicas, the matrix (runs and cells), the P8 pilot and fork pair, the arms and the evaluation report. The run packages the jobs kept are left out unless packages is true.', { packages: PACKAGES }, a => ({
  compare: App.st.labCmpData || null,
  replicas: App.st.labReplData || null,
  matrix: matrixData(App.st.labMatrix, a.packages),
  p8_pilot: pilotData(App.st.p8Pilot, a.packages),
  p8_fork: forkData(App.st.p8Fork, a.packages),
  arms: App.st.houseArmData || null,
  evaluation: App.st.labEvalReport || null,
}), { writes: false });

H.cover('lab', [
  ['#labAgent', 'lab.agent'],
  ['#labVA', 'lab.variant-a'],
  ['#labVB', 'lab.variant-b'],
  ['#labTicks', 'lab.ticks'],
  ['#labRun', 'lab.compare'],
  ['#labExport', 'lab.export-metrics'],
  ['#labReplicas', 'lab.replicas'],
  ['#labRepl', 'lab.replicate'],
  ['#labMxModels', 'matrix.models'],
  ['#labMxVariants', 'matrix.variants'],
  ['#labMxArchs', 'matrix.architectures'],
  ['#labMxSeeds', 'matrix.seeds'],
  ['#labMxTicks', 'matrix.ticks'],
  ['#labMxBudget', 'matrix.budget'],
  ['#labMxControl', 'matrix.control'],
  ['#labMxKeepPkgs', 'matrix.keep-packages'],
  ['#labMatrix', 'matrix.run'],
  ['#labMxJsonl', 'matrix.export-jsonl'],
  ['#labMxCsv', 'matrix.export-csv'],
  ['#labMxPack', 'matrix.export-pack'],
  ['#p8Pilot', 'lab.p8-pilot'],
  ['#p8Fork', 'lab.p8-fork'],
  ['#p8Export', 'lab.p8-export'],
  ['#labEvalLoad', 'lab.eval-load'],
  ['#labEvalFile', 'lab.eval-load'],
  ['#labEvalRun', 'lab.eval-run'],
  ['#labEvalReplay', 'lab.eval-replay'],
  ['#labEvalResume', 'lab.eval-resume'],
  ['#labEvalExport', 'lab.eval-export'],
  ['#labEvalRule', 'lab.eval-rule'],
  ['#labEvalRuleAdd', 'lab.eval-rule'],
  ['#hProto', 'lab.house-protocol'],
  ['#hVar', 'lab.house-variant'],
  ['#hAnchor', 'lab.house-anchor'],
  ['#hTrig', 'lab.house-trigger'],
  ['#hAt', 'lab.house-at'],
  ['#hTicks', 'lab.house-ticks'],
  ['select[data-hrole]', 'lab.house-role'],
  ['#hMount', 'lab.house-mount'],
  ['#hCondLoad', 'lab.house-condition'],
  ['#hCkpt', 'lab.house-checkpoint'],
  ['#hArmProto', 'lab.arm-protocol'],
  ['#hArmVar', 'lab.arm-variant'],
  ['#hArmAdd', 'lab.arm-add'],
  ['#hArmTicks', 'lab.arm-ticks'],
  ['#hArmRun', 'lab.arm-run'],
  ['#hArmClear', 'lab.arm-clear'],
  ['#hArmExport', 'lab.arm-export'],
  ['[data-hact="view"]', 'lab.episode-view'],
  ['[data-hact="hide"]', 'lab.episode-hide'],
  ['[data-hact="start"]', 'lab.episode-start'],
  ['[data-hact="close"]', 'lab.episode-close'],
]);
