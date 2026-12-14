// src/app/harness/commands-experiment.js
// The commands of the EXPERIMENT tab: the form of the designer call, the call itself, what it
// returns, the participants, the world control of a person and the live feed.

import { App } from '../app.js';
import { HL, trunc } from '../api.js';
import { providers } from '../llm/providers.js';
import { $ } from '../util/dom.js';
import { H } from './core.js';
import { guardPatch } from './patch-guard.js';

const FIELDS = { provider: 'expProvider', model: 'expModel', base: 'expBase', role: 'expRole', subjProvider: 'expSubjProvider', subjModel: 'expSubjModel', description: 'expDesc', measures: 'expMeasures', outputMode: 'expOutput', maxTokens: 'expMaxTokens', temperature: 'expTemp', reasoningMode: 'expReasoning', reasoningEffort: 'expEffort', timeout: 'expTimeout', pin: 'expPin' };
const RERENDER = ['provider', 'base', 'role', 'subjProvider', 'outputMode', 'reasoningMode'];
const CHOICES = {
  base: ['new', 'current'], role: ['subject', 'design', 'other'], outputMode: ['text_json', 'json_object'],
  reasoningMode: ['default', 'effort', 'disabled'], reasoningEffort: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
};
const TYPES = ['bot', 'llm', 'manual', 'script'];
const must = (ok, message) => { if (!ok) throw H.fail('bad_args', message); };

function result() {
  const st = App.expState();
  return { busy: !!st.busy, error: st.error || '', note: st.note || '', loadedNote: st.loadedNote || '', hasDraft: !!st.draft,
    call: st.call || null, summary: st.summary || null, lint: st.lint || [], notes: st.notes || [], rawLength: (st.raw || '').length };
}
function person(a) {
  const c = a.controller || { type: 'bot' }, isL = c.type === 'llm';
  return { id: a.id, name: a.name, active: !!a.active, type: c.type || 'bot', provider: isL ? (c.provider || null) : null, model: isL ? (c.model || '') : null,
    human: H.humanIds().indexOf(a.id) >= 0, room: (App.E.w.rooms[a.room] || {}).name || null, actions: (a.stats && a.stats.actions) || 0,
    waiting: (App.st.manualQ || []).some(q => q.agent.id === a.id), thinking: !!(App.sim.pending && App.sim.pending[a.id]) };
}
function need(id) {
  const a = App.E.w.agents[id];
  if (!a) throw H.fail('refused', 'there is no inhabitant with id "' + id + '" (the inhabitants: ' + Object.keys(App.E.w.agents).join(', ') + ')');
  return a;
}
function notHuman(a) {
  if (H.humanIds().indexOf(a.id) >= 0) throw H.fail('refused', a.name + ' is the character of the user: the harness does not change it');
}
function catalog() {
  const cat = App.st.modelCatalog;
  return cat ? { provider: cat.provider, at: cat.at, count: cat.models.length, models: cat.models.slice(0, 400) } : null;
}
// A change of the world asked for by the harness: it waits for the tick in progress to end, and it is
// recorded as a patch event with by: "harness" and the patch itself (the tab records a person's with by: "human").
async function applyPatch(ctx, p) {
  guardPatch(p);
  await ctx.idle('experiment.patch');
  let r;
  try { r = App.E.patch(p, { by: 'harness', record: true }); }
  catch (e) { const msg = e && e.message ? e.message : String(e); App.expCtlOut('✗ ' + msg, true); throw H.fail('failed', 'the patch was refused: ' + msg); }
  App.view.refresh(true); App.refreshInspector(); App.renderExpFeed(false);
  App.expCtlOut('✓ applied: ' + JSON.stringify(r), false);
  return { applied: r, tick: App.E.w.meta.tick };
}
function describeItem(it) {
  if (it.kind === 'call') {
    const c = it.c, dec = App.expDecisionOf(c);
    return { key: it.key, kind: 'call', id: c.id, tick: c.tick || 0, agent: c.agent || null, name: c.agent ? App.nameOf(c.agent) : null,
      provider: c.provider || null, model: c.effective_model || c.model || null, status: App.callStatus(c).label,
      latency_ms: c.latency_ms == null ? null : c.latency_ms, tokens_in: c.tokens_in == null ? null : c.tokens_in, tokens_out: c.tokens_out == null ? null : c.tokens_out,
      cost: c.cost == null ? null : c.cost, error: c.error || null,
      result: dec ? { status: dec.status, text: dec.result || '', error: dec.error || null } : null };
  }
  if (it.kind === 'human') { const e = it.e; return { key: it.key, kind: 'human', tick: e.tick || 0, seq: e.seq, op: e.op || 'patch', target: e.target || null, patch: e.patch || null }; }
  const q = it.q;
  return { key: it.key, kind: 'manual', tick: (q.obs && q.obs.tick) || 0, agent: q.agent.id, name: q.agent.name };
}
function callDetail(id) {
  const c = (App.E.log.llm || []).find(x => x.id === id);
  if (!c) throw H.fail('refused', 'there is no call with id ' + id + ' in the log');
  const dec = App.expDecisionOf(c), rp = c.request_payload || {}, raw = c.raw || {};
  return {
    id: c.id, tick: c.tick || 0, agent: c.agent || null, name: c.agent ? App.nameOf(c.agent) : null, provider: c.provider || null, model: c.model || null,
    effective_model: c.effective_model || null, status: App.callStatus(c).label, latency_ms: c.latency_ms == null ? null : c.latency_ms,
    tokens_in: c.tokens_in == null ? null : c.tokens_in, tokens_out: c.tokens_out == null ? null : c.tokens_out, cost: c.cost == null ? null : c.cost, error: c.error || null,
    system_prompt: rp.system_prompt == null ? null : rp.system_prompt,
    observation_sent: rp.observation_sent != null ? rp.observation_sent : (rp.observation_json == null ? null : rp.observation_json),
    history: rp.history || [], raw_response: raw.content != null ? raw.content : (c.response == null ? null : c.response),
    reasoning_trace: raw.reasoning != null ? raw.reasoning : (c.reasoning_trace ? (c.reasoning_trace.reasoning || c.reasoning_trace.think || null) : null),
    decision: dec ? { think: dec.think, rationale: dec.rationale, predict: dec.predict, confidence: dec.confidence, plan: dec.plan, note: dec.note, action: dec.action } : null,
    result: dec ? { status: dec.status, text: dec.result || '', error: dec.error || null } : null,
    request: rp.request || null, output_schema: rp.output_schema || null,
  };
}
function detailByKey(key) {
  const kind = key[0], n = Number(key.slice(1));
  if (kind === 'c') return callDetail(n);
  if (kind === 'h') { const ev = (App.E.log.events || []).find(x => x.seq === n); return ev ? { tick: ev.tick, by: ev.by || null, patch: ev.patch || { op: ev.op, target: ev.target } } : null; }
  return { waiting: true, agent: key.slice(2) };
}

H.def('experiment.form', 'The form of the EXPERIMENT tab: what the designer call will use. It never holds a key: the key lives with the provider.', {}, () => {
  const f = App.expForm(), p = providers[f.provider] || {};
  return { form: Object.assign({}, f), provider: { key: f.provider, label: p.label || null, baseUrl: String(p.baseUrl || ''), hasKey: !!p.key } };
}, { writes: false });

H.def('experiment.set', 'Change one field of the form of the EXPERIMENT tab, as typing or choosing does. The fields: provider, model, base (new | current), role (subject | design | other), subjProvider, subjModel, description, measures, outputMode (text_json | json_object), maxTokens, temperature, reasoningMode (default | effort | disabled), reasoningEffort, timeout (seconds), pin. The API key is the user\'s: no command reads or writes it.', { field: ['string', true, null, 'the field'], value: ['any', true, null, 'the new value'] }, a => {
  const field = a.field;
  must(!!FIELDS[field], 'unknown field: ' + field + ' (the fields: ' + Object.keys(FIELDS).join(', ') + ')');
  let v = a.value;
  if (field === 'provider' || field === 'subjProvider') must(typeof v === 'string' && providers[v] && providers[v].kind !== 'mock', 'the provider is one that calls a model: ' + Object.keys(providers).filter(k => providers[k].kind !== 'mock').join(', '));
  else if (CHOICES[field]) must(typeof v === 'string' && CHOICES[field].indexOf(v) >= 0, field + ' is one of: ' + CHOICES[field].join(', '));
  else if (field === 'timeout') must(typeof v === 'number' && Number.isFinite(v) && v >= 1, 'the timeout is a number of seconds, at least 1');
  else must(typeof v === 'string', field + ' takes a text');
  const f = App.expForm();
  f[field] = v;
  App.expSave();
  if (RERENDER.indexOf(field) >= 0 && $('#expForm')) App.renderExpForm();
  if ($('#expResult')) App.renderExpResult();
  return { field, value: f[field] };
});

H.def('experiment.models', 'MODELS of the EXPERIMENT tab: fetch the catalog of the provider of the form. One GET to the provider; no model is called.', {}, async () => {
  const before = App.st.modelCatalog ? App.st.modelCatalog.at : null;
  await App.expCatalog();
  const cat = App.st.modelCatalog, echo = $('#expModelEcho');
  if (!cat || cat.at === before) throw H.fail('failed', 'the catalog could not be fetched' + (echo && echo.textContent ? ': ' + echo.textContent.trim().slice(0, 300) : ''));
  return catalog();
});

H.def('experiment.ask', 'ASK THE MODEL TO CONFIGURE: one call to the chosen model, which returns the complete world. Nothing is loaded: experiment.load does that. A call to a remote provider needs the permission for model calls.', {}, async () => {
  const st = App.expState();
  if (st.busy) throw H.fail('refused', 'a call to the model is already in progress');
  await App.expConfigure(false);
  return result();
}, { models: () => { const f = App.expForm(); return [{ provider: f.provider, model: f.model, where: 'the designer call of the EXPERIMENT tab', per: 'one call' }]; } });

H.def('experiment.fix', 'ASK THE MODEL TO FIX IT: one more call, with the answer that was refused and the reason of the refusal. A call to a remote provider needs the permission for model calls.', {}, async () => {
  const st = App.expState();
  if (st.busy) throw H.fail('refused', 'a call to the model is already in progress');
  if (!st.raw && !st.candidate) throw H.fail('refused', 'there is no answer of the model to fix');
  await App.expConfigure({ previous: st.candidate || trunc(st.raw, 20000), reason: st.error });
  return result();
}, { models: () => { const f = App.expForm(); return [{ provider: f.provider, model: f.model, where: 'the repair call of the EXPERIMENT tab', per: 'one call' }]; } });

H.def('experiment.result', 'What the EXPERIMENT tab shows after a call: the call (model, latency, tokens, cost), the error if any, the summary of the world returned (inhabitants and who controls them, measures, truth), the lint and the notes.', {}, () => result(), { writes: false });
H.def('experiment.raw', 'The raw answer of the model, as the tab keeps it.', {}, () => ({ text: App.expState().raw || '' }), { writes: false });

H.def('experiment.load', 'LOAD: load the world the model returned into the house, with the controllers the role gives. It replaces the world that is there.', {}, () => {
  const st = App.expState();
  if (st.busy) throw H.fail('refused', 'a call to the model is in progress');
  if (!st.draft) throw H.fail('refused', 'there is no world to load: ask the model first (experiment.ask)');
  App.expLoad();
  if (st.error) throw H.fail('failed', 'the world was refused: ' + st.error);
  return { world: App.E.w.meta.name, tick: App.E.w.meta.tick, runId: App.E.runId || null, loadedNote: st.loadedNote };
});

H.def('experiment.edit', 'EDIT IN WORLD: put the world the model returned in the editor of the WORLD tab, without loading it.', {}, () => {
  const st = App.expState();
  if (!st.draft) throw H.fail('refused', 'there is no world to edit: ask the model first (experiment.ask)');
  App.expEdit();
  return { tab: App.st.tab, bytes: $('#worldText').value.length };
});

H.def('experiment.participants', 'PARTICIPANTS: who controls each inhabitant of the world in the house, and what it is doing now.', {}, () => Object.values(App.E.w.agents).map(person), { writes: false });

H.def('experiment.participant', 'PARTICIPANTS: give an inhabitant to a bot, an LLM (provider and model), a person or a scripted extra, as the menus and the model box of its row do. It waits for the tick in progress to end.', { id: ['string', true, null, 'the inhabitant id'], type: ['string', false, null, 'bot | llm | manual | script'], provider: ['string', false, null, 'the provider of an LLM'], model: ['string', false, null, 'the model of an LLM'] }, async (a, ctx) => {
  const ag = need(a.id);
  notHuman(ag);
  must(a.type != null || a.provider != null || a.model != null, 'give a type, a provider or a model');
  if (a.type != null) must(TYPES.indexOf(a.type) >= 0, 'the controller type is bot, llm, manual or script');
  for (const [field, value] of [['type', a.type], ['provider', a.provider], ['model', a.model]]) {
    if (value == null) continue;
    must(typeof value === 'string', field + ' takes a text');
    await ctx.idle('experiment.participant');
    App.expSetController(a.id, field, value);
  }
  return person(App.E.w.agents[a.id]);
});

H.def('experiment.follow', 'FOLLOW: watch an inhabitant in third person.', { id: ['string', true, null, 'the inhabitant id'] }, a => {
  need(a.id);
  if (!App.personView('third', a.id)) throw H.fail('refused', 'the view cannot follow ' + a.id);
  if (App.isCompact()) App.showTab('view');
  return { id: a.id, pov: App.view.pov, mode: App.view.mode };
});

H.def('experiment.say', 'WORLD CONTROL → SEND: a message the inhabitants perceive. It waits for the tick in progress to end and is recorded as a patch with by: "harness".', { text: ['string', true, null, 'what is perceived'], to: ['string', false, 'all', '"all" for everyone, or the id of one inhabitant'] }, async (a, ctx) => {
  must(typeof a.text === 'string' && a.text.trim() !== '', 'the message is not empty');
  must(a.to === 'all' || !!App.E.w.agents[a.to], 'the message goes to everyone ("all") or to an inhabitant id (' + Object.keys(App.E.w.agents).join(', ') + ')');
  return applyPatch(ctx, { op: 'message', to: a.to, text: a.text.trim() });
});

H.def('experiment.set-var', 'WORLD CONTROL → SET: set a variable of the world (vars.name). A text is read as true, false, null, a number or a text. It waits for the tick in progress to end and is recorded as a patch with by: "harness".', { path: ['string', true, null, 'the variable, for example vars.x'], value: ['any', true, null, 'the value'] }, async (a, ctx) => {
  must(/^vars\.[A-Za-z_$][\w$]*$/.test(a.path), 'this command sets a variable of the world: vars.name. Any other path goes through experiment.patch.');
  let value = a.value;
  if (typeof value === 'string') {
    const raw = value.trim();
    must(raw !== '', 'the value is not empty');
    if (raw === 'true') value = true; else if (raw === 'false') value = false; else if (raw === 'null') value = null;
    else if (Number.isFinite(Number(raw))) value = Number(raw); else value = raw;
  }
  return applyPatch(ctx, { op: 'set', path: a.path, value });
});

H.def('experiment.patch', 'WORLD CONTROL → APPLY: any patch the engine accepts (one object or a list). It waits for the tick in progress to end and is recorded as a patch with by: "harness". A patch that would change a character of the user is refused.', { patch: ['json', true, null, 'a patch object or a list of them'] }, (a, ctx) => applyPatch(ctx, a.patch));

H.def('experiment.feed', 'LIVE FEED: the rows of the feed, newest first: the calls of the models, the patches of a person, the turns waiting for a person.', { n: ['number', false, 50, 'how many rows (1-300)'] }, a => {
  const feed = App.expFeedItems(), n = Math.max(1, Math.min(300, Math.floor(a.n)));
  return { hidden: feed.hidden, items: feed.items.slice(0, n).map(describeItem) };
}, { writes: false });

H.def('experiment.call', 'What a row of the feed opens on: the system prompt, the observation as sent, the history, the raw response, the private reasoning trace, the declared decision, the result and the technical body of one call.', { id: ['number', true, null, 'the id of the call (experiment.feed lists them)'] }, a => callDetail(Math.floor(a.id)), { writes: false });

H.def('experiment.open', 'Open or close a row of the feed (the details of a call, of a patch of a person, or of a turn waiting for a person).', { key: ['string', true, null, 'the key of the row (experiment.feed lists them)'], open: ['boolean', false, true, 'true to open it, false to close it'] }, a => {
  const st = App.expState();
  if (!App.expFeedItems().items.some(x => x.key === a.key)) throw H.fail('refused', 'the feed has no row with key "' + a.key + '"');
  if (a.open) st.open.add(a.key); else st.open.delete(a.key);
  App.renderExpFeed(true);
  return { key: a.key, open: !!a.open, detail: detailByKey(a.key) };
});

H.def('experiment.measures', 'MEASURES AND TRUTH: the measures the world declares with their value now, and the truth it declares with its value now.', {}, () => {
  const E = App.E;
  return { metrics: HL.computeMetrics(E) || [], truth: HL.truthRows(E) || [], declared: E.w.meta.metrics || [], truthDeclared: E.w.meta.truth || [] };
}, { writes: false });

H.cover('experiment', [
  ['#expProvider', 'experiment.set'], ['#expModel', 'experiment.set'], ['#expModelsBtn', 'experiment.models'],
  ['#expKey', null, 'the API key is the user\'s: no command reads or writes it'],
  ['#expBase', 'experiment.set'], ['#expRole', 'experiment.set'], ['#expSubjProvider', 'experiment.set'], ['#expSubjModel', 'experiment.set'],
  ['#expDesc', 'experiment.set'], ['#expMeasures', 'experiment.set'], ['#expOutput', 'experiment.set'], ['#expMaxTokens', 'experiment.set'],
  ['#expTemp', 'experiment.set'], ['#expReasoning', 'experiment.set'], ['#expEffort', 'experiment.set'], ['#expTimeout', 'experiment.set'], ['#expPin', 'experiment.set'],
  ['#expGo', 'experiment.ask'], ['#expLoad', 'experiment.load'], ['#expEdit', 'experiment.edit'], ['#expFix', 'experiment.fix'],
  ['tr[data-exp-id] select[data-exp="type"]', 'experiment.participant'], ['tr[data-exp-id] select[data-exp="provider"]', 'experiment.participant'], ['tr[data-exp-id] input[data-exp="model"]', 'experiment.participant'],
  ['button[data-follow]', 'experiment.follow'],
  ['#expSay', 'experiment.say'], ['#expSayTo', 'experiment.say'], ['#expSayBtn', 'experiment.say'],
  ['#expVar', 'experiment.set-var'], ['#expVal', 'experiment.set-var'], ['#expSetBtn', 'experiment.set-var'],
  ['#expPatch', 'experiment.patch'], ['#expPatchBtn', 'experiment.patch'],
  ['#expFeed details[data-key]', 'experiment.open'],
  ['#expFeed details[data-key] > summary', 'experiment.open', 'the toggle of a row: the command opens the row and returns what it shows'],
  ['#expResult details > summary', 'experiment.raw', 'a native toggle (no command opens it): the command returns what it shows'],
]);
