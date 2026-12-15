// src/app/harness/commands-agents.js
// The commands of the AGENTS tab: the inhabitants and their controllers, the providers (never their
// keys), the model catalog, the pre-run checks and the mock tapes.

import { App } from '../app.js';
import { HL_WORLD as HW, clone } from '../api.js';
import { callLLM } from '../llm/client.js';
import { providers, saveProviders } from '../llm/providers.js';
import { confirmRemove } from '../util/io.js';
import { $ } from '../util/dom.js';
import { H } from './core.js';

const SHAPES = ['octa', 'icosa', 'tetra', 'dodeca', 'sphere', 'box', 'cone', 'torus'];
const TYPES = ['bot', 'llm', 'manual', 'script'];
const PLAIN_FIELDS = ['name', 'shape', 'active', 'canAuthor', 'goal', 'persona'];
const CTRL_FIELDS = ['type', 'provider', 'architecture', 'model', 'maxTokens', 'temperature', 'ctxTurns', 'timeout', 'stream', 'streamIdleTimeout', 'jsonMode', 'reasoningMode', 'reasoningEffort', 'outputMode', 'modelMetaFallback', 'providerSort', 'apiSeed'];
const NUM_FIELDS = ['temperature', 'maxTokens', 'ctxTurns', 'timeout', 'apiSeed', 'streamIdleTimeout'];
const TEXT_FIELDS = ['type', 'provider', 'architecture', 'model', 'reasoningMode', 'reasoningEffort', 'outputMode', 'modelMetaFallback', 'providerSort'];
const ARCH_LIMITS = ['queryChars', 'recallEpisodes', 'preloadedEpisodes', 'expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'toolRequests', 'draftChars', 'frameSize'];

function agentInfo(a) {
  const E = App.E, m = E.mind(a.id);
  return {
    id: a.id, name: a.name, shape: a.shape, room: a.room, roomName: (E.w.rooms[a.room] || {}).name || null,
    active: !!a.active, canAuthor: !!a.canAuthor, goal: a.goal || '', persona: a.persona || '',
    controller: clone(a.controller || { type: 'bot' }), model: a.model || null,
    human: H.humanIds().indexOf(a.id) >= 0,
    actions: (a.stats && a.stats.actions) || 0, notes: m.notes.length, knownRooms: Object.keys(m.visited).length,
    holding: E.inventory(a.id).map(e => e.id),
  };
}
function need(id) {
  const a = App.E.w.agents[id];
  if (!a) throw H.fail('refused', 'there is no inhabitant with id "' + id + '" (the inhabitants: ' + Object.keys(App.E.w.agents).join(', ') + ')');
  return a;
}
function notHuman(a) {
  if (H.humanIds().indexOf(a.id) >= 0) throw H.fail('refused', a.name + ' is the character of the user: the harness does not change it (the user gives it back or removes it)');
}
function after() {
  App.renderAgents(); App.renderFilters(); App.view.refresh(); App.saveSetup();
  if (typeof App.expState === 'function') { App.expState().peopleSig = ''; if (App.st.tab === 'experiment') App.renderExpPeople(); }
}
const must = (ok, message) => { if (!ok) throw H.fail('bad_args', message); };

H.def('agents.list', 'Every inhabitant of the world: its room, its controller, whether it is the character of the user, and what it has done so far.', {}, () => Object.values(App.E.w.agents).map(agentInfo), { writes: false });
H.def('agents.get', 'One inhabitant, as agents.list describes them.', { id: ['string', true, null, 'the inhabitant id'] }, a => agentInfo(need(a.id)), { writes: false });

H.def('agents.add', '+ AGENT: add an inhabitant to the world. It enters at the spawn room unless a room is given. It waits for the tick in progress to end.', {
  name: ['string', false, null, 'its name (AGENT n by default)'], shape: ['string', false, null, 'octa, icosa, tetra, dodeca, sphere, box, cone or torus'],
  room: ['string', false, null, 'the room it enters'], goal: ['string', false, null, 'its goal'], persona: ['string', false, null, 'its persona'],
  canAuthor: ['boolean', false, null, 'it may define rules and create objects'], active: ['boolean', false, null, 'false: it stands still until it is activated'],
  controller: ['json', false, null, 'its controller, { "type": "bot" } by default'],
}, async (a, ctx) => {
  const E = App.E;
  let i = Object.keys(E.w.agents).length + 1;
  while (E.get('agent_' + i)) i++;
  const shapes = ['dodeca', 'sphere', 'box', 'cone', 'torus', 'octa', 'icosa', 'tetra'];
  const spec = { id: 'agent_' + i, name: a.name || 'AGENT ' + i, shape: a.shape || shapes[i % shapes.length], controller: a.controller || { type: 'bot' } };
  must(SHAPES.indexOf(spec.shape) >= 0, 'the shape is one of: ' + SHAPES.join(', '));
  must(spec.controller && typeof spec.controller === 'object' && !Array.isArray(spec.controller), 'the controller is an object');
  must(!spec.controller.type || TYPES.indexOf(spec.controller.type) >= 0, 'the controller type is bot, llm, manual or script');
  for (const k of ['room', 'goal', 'persona', 'canAuthor', 'active']) if (a[k] != null) spec[k] = a[k];
  if (spec.room != null && !E.w.rooms[spec.room]) throw H.fail('refused', 'there is no room with id "' + spec.room + '"');
  await ctx.idle('agents.add');
  try { E.addAgent(spec); } catch (e) { App.toast(e.message); throw H.fail('failed', 'the inhabitant was refused: ' + e.message); }
  App.colorOf(spec.id);
  after();
  return agentInfo(E.w.agents[spec.id]);
});

H.def('agents.remove', 'REMOVE of a card: remove an inhabitant from the world (the data of the log is kept). The confirmation is declared with proceed: true. It waits for the tick in progress to end.', { id: ['string', true, null, 'the inhabitant id'], proceed: ['boolean', false, false, 'true to confirm the removal'] }, async (a, ctx) => {
  const ag = need(a.id);
  notHuman(ag);
  ctx.gate(() => confirmRemove(ag.name));
  if (ctx.blocked) return null;   // the runner answers blocked_by_dialog with the text of the confirmation
  await ctx.idle('agents.remove');
  App.E.removeAgent(a.id); delete App.sim.bots[a.id];
  after();
  return { removed: a.id, name: ag.name };
});

H.def('agents.set', 'Change one field of an inhabitant, as the box or the menu of its card does. The fields: name, shape, active, canAuthor, goal, persona, controller.<f> with f = type (bot | llm | manual | script), provider, architecture, model, maxTokens, temperature, ctxTurns, timeout, stream (true | false), streamIdleTimeout (seconds without data before a stalled stream is cut), jsonMode, reasoningMode, reasoningEffort, outputMode, modelMetaFallback, providerSort, apiSeed, and controller.architectureLimits.<ceiling> (a blank ceiling is no ceiling). It waits for the tick in progress to end and applies from the next tick.', {
  id: ['string', true, null, 'the inhabitant id'], field: ['string', true, null, 'the field'], value: ['any', true, null, 'the new value: a text, a number (or "" for none), true or false'],
}, async (a, ctx) => {
  const ag = need(a.id), k = a.field;
  notHuman(ag);
  let v = a.value;
  if (k.startsWith('controller.')) {
    const f = k.slice(11), c = Object.assign({}, ag.controller);
    if (f.startsWith('architectureLimits.')) {
      const key = f.slice(19);
      must(ARCH_LIMITS.indexOf(key) >= 0, 'unknown ceiling: ' + key + ' (the ceilings: ' + ARCH_LIMITS.join(', ') + ')');
      must(v === '' || v === null || (typeof v === 'number' && Number.isFinite(v)), key + ' is a number, or "" for no ceiling');
      const lim = Object.assign({}, c.architectureLimits), n = (v === '' || v === null) ? null : Number(v);
      must(n === null || n >= (key === 'frameSize' ? 1 : 0), key === 'frameSize' ? 'the size of the vision frame is a number >= 1' : 'a ceiling is blank (no ceiling) or a number >= 0');
      if (n === null) delete lim[key]; else lim[key] = n;
      if (Object.keys(lim).length) c.architectureLimits = lim; else delete c.architectureLimits;
      await ctx.idle('agents.set');
      App.E.setController(a.id, c);
      if (typeof App.renderPreflight === 'function') App.renderPreflight();
    } else {
      must(CTRL_FIELDS.indexOf(f) >= 0, 'unknown controller field: ' + f + ' (the fields: ' + CTRL_FIELDS.join(', ') + ')');
      if (f === 'jsonMode' || f === 'stream') { must(typeof v === 'boolean', f + ' takes true or false'); }
      else if (NUM_FIELDS.indexOf(f) >= 0) {
        if (v === '' || v === null) v = null;
        else { must(typeof v === 'number' && Number.isFinite(v), f + ' takes a number, or "" for none'); v = Number(v); }
        if (f === 'maxTokens') { must(v === null || (Number.isSafeInteger(v) && v >= 0), 'max tokens is off (blank or 0) or a positive integer'); if (v === 0) v = null; }
      } else { must(typeof v === 'string', f + ' takes a text'); }
      if (f === 'type') must(TYPES.indexOf(v) >= 0, 'the controller type is bot, llm, manual or script');
      c[f] = v;
      if (f === 'type' && v === 'llm' && !c.provider) c.provider = 'openrouter';
      await ctx.idle('agents.set');
      App.E.setController(a.id, c);
    }
  } else {
    must(PLAIN_FIELDS.indexOf(k) >= 0, 'unknown field: ' + k + ' (the fields: ' + PLAIN_FIELDS.concat(['controller.<f>', 'controller.architectureLimits.<ceiling>']).join(', ') + ')');
    if (k === 'active' || k === 'canAuthor') must(typeof v === 'boolean', k + ' takes true or false');
    else must(typeof v === 'string', k + ' takes a text');
    if (k === 'shape') must(SHAPES.indexOf(v) >= 0, 'the shape is one of: ' + SHAPES.join(', '));
    await ctx.idle('agents.set');
    ag[k] = v;
  }
  after();
  return agentInfo(App.E.w.agents[a.id]);
});

H.def('agents.controller', 'Replace the whole controller of an inhabitant. It waits for the tick in progress to end and applies from the next tick.', { id: ['string', true, null, 'the inhabitant id'], controller: ['json', true, null, 'the controller: { "type": "bot" | "llm" | "manual" | "script", ... }'] }, async (a, ctx) => {
  const ag = need(a.id), c = a.controller;
  notHuman(ag);
  must(c && typeof c === 'object' && !Array.isArray(c), 'the controller is an object');
  must(!c.type || TYPES.indexOf(c.type) >= 0, 'the controller type is bot, llm, manual or script');
  const next = clone(c);
  if (next.type === 'llm' && !next.provider) next.provider = 'openrouter';
  await ctx.idle('agents.controller');
  App.E.setController(a.id, next);
  after();
  return agentInfo(App.E.w.agents[a.id]);
});

H.def('agents.pov', 'VIEW of a card: open the record of the inhabitant and see through its eyes.', { id: ['string', true, null, 'the inhabitant id'] }, a => {
  need(a.id);
  App.inspect('agent', a.id); App.enterPov(a.id);
  return { id: a.id, pov: App.view.pov, mode: App.view.mode };
});

H.def('agents.test', 'TEST LLM of a card: one small call to the provider of the inhabitant ("Reply exactly: {\"ok\":true}"). A call to a remote provider needs the permission for model calls.', { id: ['string', true, null, 'the inhabitant id'] }, async a => {
  const ag = need(a.id), c = ag.controller || {};
  if (c.type !== 'llm') throw H.fail('refused', 'the controller of ' + a.id + ' is not an LLM');
  const prov = providers[c.provider || 'openrouter'];
  if (!prov) throw H.fail('refused', 'unknown provider: ' + c.provider);
  const t0 = performance.now();
  try {
    const r = await callLLM(prov, Object.assign({}, c, { jsonMode: false }), [{ role: 'system', content: 'Reply only with JSON.' }, { role: 'user', content: 'Reply exactly: {"ok":true}' }], undefined);
    return { ok: true, provider: c.provider || 'openrouter', model: c.model || '', ms: Math.round(performance.now() - t0), text: r.text };
  } catch (e) { throw H.fail('failed', 'the test call failed: ' + (e && e.message ? e.message : e)); }
}, { models: a => { const c = ((App.E.w.agents[a.id] || {}).controller) || {}; return c.type === 'llm' ? [{ provider: c.provider || 'openrouter', model: c.model || '', agents: [a.id], where: 'the test call' }] : []; } });

H.def('agents.stats', 'The line each card shows: the room, the number of actions, of notes and of known rooms.', {}, () => Object.values(App.E.w.agents).map(a => {
  const m = App.E.mind(a.id);
  return { id: a.id, name: a.name, room: (App.E.w.rooms[a.room] || {}).name || null, actions: a.stats.actions, notes: m.notes.length, knownRooms: Object.keys(m.visited).length };
}), { writes: false });

// ----- providers: the base URL and the catalog. The API key and "remember keys" stay with the user. -----

H.def('providers.list', 'The providers: their base URL, whether they are a remote (paid) service, and whether a key is set. The key itself never leaves the page.', {}, () => Object.keys(providers).map(k => {
  const p = providers[k], r = H.remoteOf(k);
  return { key: k, label: p.label || k, kind: p.kind || 'openai', baseUrl: String(p.baseUrl || ''), remote: r.remote, hasKey: !!p.key };
}), { writes: false });

H.def('providers.set-url', 'The base URL of a provider (the base URL box of the AGENTS tab). The API key and "remember keys" are the user\'s: no command reads or writes them.', { provider: ['string', true, null, 'the provider key (providers.list)'], baseUrl: ['string', true, null, 'the base URL, for example https://openrouter.ai/api/v1'] }, a => {
  must(!!providers[a.provider], 'unknown provider: ' + a.provider + ' (providers.list lists them)');
  providers[a.provider].baseUrl = a.baseUrl.trim();
  saveProviders(); App.renderAgents();
  const r = H.remoteOf(a.provider);
  return { provider: a.provider, label: r.label, baseUrl: r.baseUrl, remote: r.remote };
});

function catalog(limit) {
  const cat = App.st.modelCatalog;
  return cat ? { provider: cat.provider, at: cat.at, count: cat.models.length, models: cat.models.slice(0, Math.max(1, Math.floor(limit))) } : null;
}

H.def('providers.models', 'MODELS of a provider: fetch its catalog (/models: context length, prices, supported parameters). One GET to the provider; no model is called. The pre-run warnings and the comparability check read it.', { provider: ['string', true, null, 'the provider key'], limit: ['number', false, 400, 'how many models to return (the catalog keeps all of them)'] }, async a => {
  must(!!providers[a.provider], 'unknown provider: ' + a.provider + ' (providers.list lists them)');
  const before = App.st.modelCatalog ? App.st.modelCatalog.at : null;
  await App.syncModels(a.provider);
  const cat = App.st.modelCatalog;
  if (!cat || cat.provider !== a.provider || cat.at === before) {
    const el = $('#modelSync'), msg = el ? el.textContent.trim() : '';
    throw H.fail('failed', 'the catalog of ' + a.provider + ' could not be fetched' + (msg ? ': ' + msg.slice(0, 300) : ''));
  }
  return catalog(a.limit);
});

H.def('providers.catalog', 'The catalog that was synced last (providers.models), or null.', { limit: ['number', false, 400, 'how many models to return'] }, a => catalog(a.limit), { writes: false });

H.def('providers.preflight', 'What is checked before a run: the pre-run warnings (the model against the catalog), the comparability warnings between the arms, what the engine refuses, the ceilings it finds undeclared, and whether the manifest is frozen.', {}, () => {
  const E = App.E, pf = typeof E.preflight === 'function' ? E.preflight() : { refusals: [], warnings: [] };
  return { warnings: App.preflight(), comparability: App.checkComparability(), refusals: pf.refusals, ceilings: pf.warnings, manifest: !!E.runManifest, manifestHash: E.manifestHash || null };
}, { writes: false });

// ----- the mock tapes (mock://tape) -----

H.def('tape.get', 'The tape of decisions loaded for mock://tape, and the note of the AGENTS tab.', {}, () => ({ note: App.st.mockTapeNote || 'no tape loaded', entries: App.mockTape || [] }), { writes: false });

H.def('tape.load', 'LOAD TAPE (.jsonl): load a tape of decisions in JSONL, indexed by (tick, agent_id). Each line: {"tick":1,"agent":"a1","decision":{"action":{"do":"look"}}}. The command line reads the file (--file).', { text: ['string', true, null, 'the content of the .jsonl file'] }, a => App.loadMockTapeText(a.text));

H.def('tape.clear', 'CLEAR: empty the tape of decisions.', {}, () => {
  App.mockTape = []; App.st.mockTapeNote = 'no tape loaded'; App.renderAgents(); App.toast('Mock tape cleared.');
  return { note: App.st.mockTapeNote };
});

H.def('tape.embedded', 'The tapes embedded in the instrument (the P8 suite), with the key each one takes in tape.load-embedded.', {}, () => Object.entries(HW.P8_TAPES || {}).map(([k, v]) => ({ key: k, label: v.label || k, entries: (v.entries || []).length })), { writes: false });

H.def('tape.load-embedded', 'LOAD EMBEDDED TAPE: load one of the embedded tapes and give every inhabitant to it (mock://tape).', { key: ['string', true, null, 'the key of the tape (tape.embedded)'] }, a => {
  const t = App.loadP8Tape(a.key);
  if (!t) throw H.fail('refused', 'unknown tape: ' + a.key + ' (tape.embedded lists them)');
  return { key: a.key, entries: t.length, note: App.st.mockTapeNote };
});

H.cover('agents', [
  ['tr[data-p] input[data-pk="baseUrl"]', 'providers.set-url'],
  ['tr[data-p] input[data-pk="key"]', null, 'the API key is the user\'s: no command reads or writes it'],
  ['tr[data-p] [data-act="syncmodels"]', 'providers.models'],
  ['#remKeys', null, '"remember keys" is the user\'s: no command reads or writes it'],
  ['#mockTapeFile', 'tape.load'], ['[data-act="mocktapeload"]', 'tape.load'], ['[data-act="mocktapeclear"]', 'tape.clear'],
  ['#p8TapeSel', 'tape.load-embedded'], ['[data-act="p8tapeload"]', 'tape.load-embedded'],
  ['.card[data-id] [data-act="pov"]', 'agents.pov'], ['.card[data-id] [data-act="test"]', 'agents.test'], ['.card[data-id] [data-act="remove"]', 'agents.remove'],
  ['[data-act="add"]', 'agents.add'],
  ['.card[data-id] [data-k]', 'agents.set'],
]);
