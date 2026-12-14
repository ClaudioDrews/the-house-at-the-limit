// src/app/harness/commands-world.js
// The commands of the WORLD tab: the editor, the semantic linter, the load, the scenario settings,
// the file controls and LIVE INJECT.

import { App } from '../app.js';
import { AUTHOR_GUIDE, DEFAULT_WORLD, HL } from '../api.js';
import { $, esc } from '../util/dom.js';
import { H } from './core.js';
import { guardPatch } from './patch-guard.js';

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function editorSpec() {
  try { return JSON.parse($('#worldText').value); }
  catch (e) { throw H.fail('bad_args', 'the editor does not hold valid JSON: ' + e.message); }
}
function setEditor(text) { $('#worldText').value = text; App.renderLabSettings(); $('#wLintOut').hidden = true; }
function out(html) { $('#wOut').innerHTML = html; }
function worldInfo() {
  const E = App.E;
  return { world: E.w.meta.name, tick: E.w.meta.tick, runId: E.runId || null, rooms: Object.keys(E.w.rooms).length, entities: Object.keys(E.w.entities).length, agents: Object.keys(E.w.agents).length };
}

// The scenario settings of the editor, under the names the commands use (renderLabSettings draws them).
function optionsOf(spec) {
  const m = spec.meta || {}, out = [];
  (m.clues || []).forEach((c, i) => out.push({ name: 'clue:' + i, label: c.text, type: 'boolean', value: c.enabled !== false }));
  if (m.channels) for (const ch of ['say', 'shout', 'whisper', 'write']) out.push({ name: 'channel:' + ch, label: ch, type: 'boolean', value: m.channels[ch] !== false });
  if (Array.isArray(spec.variants) && spec.variants.length) out.push({ name: 'variant', label: 'variant', type: 'select', value: m.variant || '', choices: [''].concat(spec.variants.map(v => v.id)) });
  if (m.params && typeof m.params === 'object') for (const k of Object.keys(m.params)) {
    const def = m.params[k], cur = m.paramValues && hasOwn(m.paramValues, k) ? m.paramValues[k] : def;
    out.push({ name: 'param:' + k, label: k, type: typeof def === 'number' ? 'number' : 'text', value: cur, default: def });
  }
  out.push({ name: 'history', label: 'history', type: 'select', value: m.history == null ? '' : String(m.history), choices: ['', 'full', 'summary', 'off'] });
  out.push({ name: 'affordanceMode', label: 'affordances', type: 'select', value: m.affordanceMode == null ? '' : String(m.affordanceMode), choices: ['', 'minimal', 'declared_verbs', 'full'] });
  const mem = (m.memory && typeof m.memory === 'object') ? m.memory : {};
  for (const k of ['recentTurns', 'maxNotes', 'evidenceMemory']) out.push({ name: 'memory.' + k, label: k, type: 'number', value: mem[k] != null ? mem[k] : (m[k] != null ? m[k] : null), empty: 'unlimited' });
  out.push({ name: 'memory.claims', label: 'claims in observation', type: 'boolean', value: mem.claims !== false });
  return out;
}

H.def('world.text', 'The JSON the editor of the WORLD tab holds.', {}, () => ({ text: $('#worldText').value }), { writes: false });

H.def('world.set-text', 'Put a JSON text in the editor of the WORLD tab, as typing or pasting does. It is not loaded: world.load does that.', { text: ['string', true, null, 'the world JSON'] }, a => {
  setEditor(a.text);
  return { bytes: a.text.length, options: optionsOf(editorSpec()).map(o => o.name) };
});

H.def('world.lint', 'VALIDATE: the semantic linter on the JSON of the editor (or on a spec given here). It advises; only what cannot run stops a load.', { spec: ['json', false, null, 'a world spec; the editor by default'] }, a => {
  const spec = a.spec == null ? editorSpec() : a.spec;
  const findings = HL.lintWorld(spec) || [], n = s => findings.filter(f => f.severity === s).length;
  App.renderLint(findings);
  return { findings, errors: n('error'), warnings: n('warning'), info: n('info') };
});

H.def('world.load', 'LOAD AND RESTART: load the JSON of the editor (or a spec given here) as the world of the house. The run stops and a new world starts.', { spec: ['json', false, null, 'a world spec; the editor by default'] }, a => {
  const spec = a.spec == null ? editorSpec() : a.spec;
  try { App.loadWorld(spec); out('<span>✓ world loaded.</span>'); }
  catch (e) { out('<span class="red">' + esc(e.message) + '</span>'); throw H.fail('failed', 'the world was refused: ' + e.message); }
  return worldInfo();
});

H.def('world.snapshot', 'CURRENT STATE → EDITOR: put the state of the world as it is now (memories, tick and random streams included) in the editor. world.load continues from there.', {}, () => {
  setEditor(JSON.stringify(App.E.snapshot(true), null, 2));
  out('Current state (includes agent memories, tick and RNG state). LOAD continues from here.');
  return { bytes: $('#worldText').value.length };
});

H.def('world.default', 'DEFAULT WORLD: put the default world in the editor. It is not loaded.', {}, () => {
  setEditor(JSON.stringify(DEFAULT_WORLD, null, 2));
  out('Default world in the editor. Click LOAD to use it.');
  return { bytes: $('#worldText').value.length };
});

H.def('world.open', 'OPEN .JSON: put the content of a file in the editor. It is not loaded. The command line reads the file (--file).', { text: ['string', true, null, 'the content of the file'], name: ['string', false, null, 'the name of the file, shown in the WORLD tab'] }, a => {
  setEditor(a.text);
  out((a.name || 'file') + ' opened. Click LOAD.');
  return { bytes: a.text.length };
});

H.def('world.save', 'DOWNLOAD .JSON: the file the editor holds, as a name and its content. The command line writes it to disk (--out).', {}, () => ({
  filename: 'world_' + HL.slug(App.E.w.meta.name) + '.json', mime: 'application/json', text: $('#worldText').value,
}), { writes: false });

H.def('world.guide', 'COPY GUIDE + WORLD: the text the button copies — the authoring guide, the current world and the place to describe what is wanted.', {}, () => ({
  text: AUTHOR_GUIDE + '\n\n=== CURRENT WORLD (JSON) ===\n' + JSON.stringify(App.restartSpec(), null, 1)
    + '\n\n=== TASK ===\n[Describe here the world, rules or objects you want.] Reply ONLY with the complete, valid world JSON, following the guide above.',
}), { writes: false });

H.def('world.options', 'The scenario settings the WORLD tab draws for the JSON of the editor: clues, channels, variant, params, history, affordances and memory, with the name each one takes in world.option.', {}, () => optionsOf(editorSpec()), { writes: false });

H.def('world.option', 'Change one scenario setting of the editor (world.options lists them). It edits the JSON of the editor; world.load applies it.', { name: ['string', true, null, 'the name of the setting, as world.options gives it'], value: ['any', true, null, 'the new value: true/false, a number, a text, or "" for none'] }, a => {
  const spec = editorSpec(), m = spec.meta || (spec.meta = {});
  const opt = optionsOf(spec).find(o => o.name === a.name);
  if (!opt) throw H.fail('bad_args', 'unknown setting: ' + a.name + ' (the settings of this world: ' + optionsOf(spec).map(o => o.name).join(', ') + ')');
  if (opt.type === 'boolean') { if (typeof a.value !== 'boolean') throw H.fail('bad_args', a.name + ' takes true or false'); }
  else if (opt.type === 'select') { if (opt.choices.indexOf(String(a.value)) < 0) throw H.fail('bad_args', a.name + ' takes one of: ' + opt.choices.map(c => c === '' ? '(none)' : c).join(', ')); }
  else if (opt.type === 'number') { if (a.value !== '' && a.value !== null && !(typeof a.value === 'number' && Number.isFinite(a.value))) throw H.fail('bad_args', a.name + ' takes a number, or "" for none'); }
  const v = a.value;
  if (a.name.startsWith('clue:')) m.clues[Number(a.name.slice(5))].enabled = !!v;
  else if (a.name.startsWith('channel:')) m.channels[a.name.slice(8)] = !!v;
  else if (a.name === 'variant') { if (v === '' || v === null) delete m.variant; else m.variant = String(v); }
  else if (a.name.startsWith('param:')) {
    const k = a.name.slice(6), def = m.params[k], nv = typeof def === 'number' ? Number(v) : String(v);
    m.paramValues = Object.assign({}, m.paramValues || {});
    if (nv === def) delete m.paramValues[k]; else m.paramValues[k] = nv;
    if (!Object.keys(m.paramValues).length) delete m.paramValues;
  } else if (a.name === 'history' || a.name === 'affordanceMode') { if (v === '' || v === null) delete m[a.name]; else m[a.name] = String(v); }
  else if (a.name === 'memory.claims') { m.memory = Object.assign({}, m.memory || {}); m.memory.claims = !!v; }
  else if (a.name.startsWith('memory.')) {
    const k = a.name.slice(7);
    m.memory = Object.assign({}, m.memory || {});
    if (v === '' || v === null) delete m.memory[k]; else m.memory[k] = Number(v);
  }
  setEditor(JSON.stringify(spec, null, 2));
  return optionsOf(spec).find(o => o.name === a.name);
});

H.def('world.state', 'The true state of the world, as the observer sees it: meta, rooms, entities, agents, doors, vars, episodes, or all (the complete snapshot). With a room: that room with its objects, its inhabitants and its doors.', { what: ['string', false, 'all', 'meta | rooms | entities | agents | doors | vars | episodes | all'], room: ['string', false, null, 'a room id'] }, a => {
  const E = App.E;
  if (a.room) {
    const r = E.w.rooms[a.room];
    if (!r) throw H.fail('refused', 'there is no room with id "' + a.room + '"');
    return Object.assign({}, r, { lit: E.isLit(r.id), entities: E.entitiesIn(r.id, false).map(e => e.id), agents: E.agentsIn(r.id).map(x => x.id),
      doors: E.doorsOf(r.id, true).map(d => ({ id: d.id, state: d.state, hidden: !!d.hidden })) });
  }
  if (a.what === 'all') return E.snapshot(true);
  if (!hasOwn(E.w, a.what)) throw H.fail('bad_args', 'unknown part of the state: ' + a.what + ' (meta, rooms, entities, agents, doors, vars, episodes, all)');
  return E.w[a.what];
}, { writes: false });

H.def('world.observe', 'What an inhabitant perceives now: its observation, and the same as the model would receive it (the agent-facing view).', { agent: ['string', true, null, 'the inhabitant id'] }, a => {
  const ag = App.E.w.agents[a.agent];
  if (!ag) throw H.fail('refused', 'there is no inhabitant with id "' + a.agent + '"');
  const obs = App.E.preview(a.agent);
  return { agent: a.agent, name: ag.name, tick: App.E.w.meta.tick, observation: obs, as_sent: App.E.agentView(obs) };
}, { writes: false });

H.def('world.patch', 'LIVE INJECT: apply one patch or a list of patches to the world that is running, without restarting. Without arguments it applies what the patch box holds. It waits for the tick in progress to end. Every patch is recorded as a patch event with by: "harness" and the patch itself. A patch that would change a character of the user is refused.', { patch: ['json', false, null, 'a patch object or a list of them'], text: ['string', false, null, 'the same, as JSON text'] }, async (a, ctx) => {
  let p = a.patch;
  if (p == null) {
    const t = a.text != null ? a.text : $('#patchText').value;
    try { p = JSON.parse(t); }
    catch (e) { $('#pOut').innerHTML = '<span class="red">Invalid JSON: ' + esc(e.message) + '</span>'; throw H.fail('bad_args', 'the patch is not valid JSON: ' + e.message); }
  }
  guardPatch(p);
  await ctx.idle('world.patch');
  let r;
  try { r = App.E.patch(p, { by: 'harness', record: true }); }
  catch (e) {
    App.view.refresh(true); App.refreshInspector();
    $('#pOut').innerHTML = '<span class="red">' + esc(e.message) + '</span>';
    throw H.fail('failed', 'the patch was refused: ' + e.message);
  }
  App.view.refresh(true); App.refreshInspector();
  $('#pOut').innerHTML = '✓ ' + esc(JSON.stringify(r));
  return { applied: r, tick: App.E.w.meta.tick };
});

H.cover('world', [
  ['#wLoad', 'world.load'], ['#wLint', 'world.lint'], ['#wSnap', 'world.snapshot'], ['#wDefault', 'world.default'],
  ['#wOpen', 'world.open'], ['#wFile', 'world.open'], ['#wSave', 'world.save'], ['#wGuide', 'world.guide'],
  ['#worldText', 'world.set-text'],
  ['#labOptions input', 'world.option'], ['#labOptions select', 'world.option'],
  ['#patchText', 'world.patch'], ['#pApply', 'world.patch'],
]);
