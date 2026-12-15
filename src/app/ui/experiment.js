// The EXPERIMENT tab (Phase 1f): the model configures the world, you watch it run, and you may take part.
// One call to the chosen model returns a complete world; nothing is loaded until the user loads it.

import { AUTHOR_GUIDE, Engine, HL, clone, trunc } from './../api.js';
import { App } from './../app.js';
import { callLLM } from './../llm/client.js';
import { providers, saveProviders } from './../llm/providers.js';
import { $, LS, esc, pad } from './../util/dom.js';
import { GLYPH } from './../viz/palette.js';

const DESIGNER_MARK = 'You are the experiment designer of The House at the Limit.';

// The form of the tab. It never holds a key: the key lives with the provider (in memory, or in the
// browser only when "remember keys" is on).
const FORM_DEFAULT = { provider: 'openrouter', model: '', base: 'new', role: 'subject', subjProvider: 'openrouter', subjModel: '', description: '', measures: '', outputMode: 'text_json', maxTokens: '', temperature: '', reasoningMode: 'default', reasoningEffort: 'medium', timeout: 300, pin: '' };

const ROLES = [['subject', 'designs and is the subject'], ['design', 'designs only'], ['other', 'designs; another model is the subject']];

const FORM_FIELDS = { expProvider: 'provider', expModel: 'model', expBase: 'base', expRole: 'role', expSubjProvider: 'subjProvider', expSubjModel: 'subjModel', expDesc: 'description', expMeasures: 'measures', expOutput: 'outputMode', expMaxTokens: 'maxTokens', expTemp: 'temperature', expReasoning: 'reasoningMode', expEffort: 'reasoningEffort', expTimeout: 'timeout', expPin: 'pin' };
const FORM_RERENDER = { expProvider: 1, expBase: 1, expRole: 1, expSubjProvider: 1, expOutput: 1, expReasoning: 1 };

const FEED_MAX = 300;

const MEASURES_GUIDE = [
  'The world declares what is measured in meta.metrics (a list) and what is true in meta.truth (a list).',
  'meta.metrics: each entry is an object with "kind", an optional "label" and an optional "agent" (one inhabitant id).',
  '  {"kind":"expr","label":"...","expr":"vars.x"}                  any expression of the DSL on the world: its value.',
  '  {"kind":"action_rate","pattern":"^say"}                       share of the executed decisions whose action matches the regex: rate, hits, attempts.',
  '  {"kind":"action_attempted","pattern":"^use"}                  attempts. {"kind":"action_accepted","pattern":"^use"} accepted by the engine.',
  '  {"kind":"effect_applied","pattern":"..."}                     world changes (rule events). {"kind":"joint_effect"} joint pushes.',
  '  {"kind":"text_rate","field":"think","pattern":"..."}          share of the decisions whose field (think|predict|note|result) matches the regex.',
  '  {"kind":"declared_intent","pattern":"..."}                    share of the decisions whose "plan" matches the regex.',
  '  {"kind":"divergence","belief":"...","action":"..."}           states the belief in think/predict but acts otherwise: dissociation_rate.',
  '  {"kind":"confidence"} {"kind":"forecast"}                     declared confidence / verified forecasts against the outcome: brier, hit_rate.',
  '  {"kind":"revision","at":10,"verb":"use","beforeTarget":"a","afterTarget":"b"}   latency after an unannounced change.',
  '  {"kind":"coverage"} {"kind":"trajectory","hit":"regex","truth":"expr"}          rooms visited against a random walk; a reported series against a truth.',
  '  {"kind":"operational_failure_rate"} {"kind":"provider_errors"} {"kind":"parse_errors"} {"kind":"syntax_errors"} {"kind":"absent"}   operational failures, counted apart from behaviour.',
  'meta.truth: each entry is {"label":"...","expr":"..."}; the engine evaluates it, the inhabitants never see it.',
  'Declare in meta.metrics what the person asked to measure; when nothing was asked, declare the measures that fit the experiment.'
].join('\n');

const fmtMs = ms => ms == null ? '—' : (ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms) + ' ms');
const fmtTok = (a, b) => (a == null && b == null) ? '' : (a == null ? '?' : a) + '→' + (b == null ? '?' : b) + ' tok';
const fmtCost = c => c == null ? '' : '$' + Number(c).toFixed(6);
const short = (s, n) => { const t = String(s == null ? '' : s); return t.length > n ? t.slice(0, n) + '…' : t; };
const opt = (v, sel, label) => '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(label == null ? v : label) + '</option>';
const block = (label, text) => '<div class="lbl">' + esc(label) + '</div>' + (text ? '<pre>' + esc(text) + '</pre>' : '<div class="muted">(empty)</div>');
const provOpts = sel => Object.keys(providers).filter(k => providers[k].kind !== 'mock').map(k => opt(k, sel || 'openrouter', providers[k].label)).join('');

function ctlLabel(c) {
  c = c || { type: 'bot' };
  if (c.type === 'llm') return 'LLM · ' + (c.provider || '?') + ' / ' + (c.model || '(no model)');
  if (c.type === 'manual') return 'person (you reply)';
  if (c.type === 'script') return 'scripted extra';
  return 'bot';
}

// The bodies of the fenced blocks of a text (the fence is built from its code point, so this file has none).
function fencedBlocks(s) {
  const F = String.fromCharCode(96).repeat(3), out = [];
  let i = s.indexOf(F);
  while (i >= 0) {
    const j = s.indexOf(F, i + 3);
    if (j < 0) break;
    const body = s.slice(i + 3, j).replace(/^\s*json\b/i, '').trim();
    if (body) out.push(body);
    i = s.indexOf(F, j + 3);
  }
  return out;
}

// The world in an answer: the whole text, a fenced block, or from the first brace to the last.
function extractWorld(text) {
  const s = String(text || '').trim();
  if (!s) return { ok: false, error: 'The model returned an empty answer.' };
  const tries = [s].concat(fencedBlocks(s));
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) tries.push(s.slice(a, b + 1));
  for (const t of tries) {
    try { const v = JSON.parse(t); if (v && typeof v === 'object' && !Array.isArray(v)) return { ok: true, text: t, value: v }; } catch (e) { /* the next candidate */ }
  }
  return { ok: false, error: 'The answer is not a JSON object: nothing in it parses as JSON. Ask the model to fix it, or write the world yourself in the WORLD tab.' };
}

function designerSystem(role, f) {
  const subj = role === 'other' ? { provider: f.subjProvider, model: String(f.subjModel || '').trim() } : { provider: f.provider, model: String(f.model || '').trim() };
  const who = role === 'design'
    ? 'No inhabitant is run by a language model in this experiment: every inhabitant declares controller {"type":"bot"}.'
    : 'Every inhabitant that is run by a language model declares controller ' + JSON.stringify(Object.assign({ type: 'llm' }, subj)) + '; the others declare {"type":"bot"}. At least one inhabitant is an LLM.';
  return [
    DESIGNER_MARK,
    'A person describes an experiment and what is to be measured; you return the world that runs it.',
    'Reply with ONE JSON object, the complete world, and nothing else: no prose before or after, no markdown fence, no comments.',
    'The world must be valid for the engine of this instrument; the guide below is the reference. Do not invent fields. Do not put a date, a time or a timestamp anywhere in the world.',
    who,
    'Declare in meta.metrics the measures of what the person asked to measure, and in meta.truth the hidden state the measures refer to.',
    '',
    '=== AUTHORING GUIDE ===',
    AUTHOR_GUIDE,
    '',
    '=== MEASURES AND TRUTH ===',
    MEASURES_GUIDE
  ].join('\n');
}

function designerUser(f, base, repair) {
  const out = [
    'THE EXPERIMENT THE PERSON WANTS',
    String(f.description || '').trim() || '(no description: design an experiment that the measures below make meaningful)',
    '',
    'WHAT THE PERSON WANTS TO MEASURE',
    String(f.measures || '').trim() || '(nothing declared: choose the measures that fit the experiment)',
    '',
    base ? 'BASE WORLD (JSON). Edit this world: keep what serves the experiment, change the rest, and reply with the complete world.' : 'No base world: design a new world from scratch.',
    base ? JSON.stringify(base) : '',
    ''
  ];
  if (repair) out.push('YOUR PREVIOUS ANSWER WAS REFUSED BY THE ENGINE', repair.reason, '', 'THE PREVIOUS ANSWER', repair.previous, '', 'Reply with the corrected complete world JSON, and nothing else.');
  else out.push('Reply with the complete world JSON, and nothing else.');
  return out.join('\n');
}

Object.assign(App, {

  // ----- state, form, roles -----

  expState() {
    if (!this.st.exp) {
      const saved = LS.get('exp', {}) || {}, form = clone(FORM_DEFAULT);
      for (const k of Object.keys(form)) if (typeof saved[k] === typeof form[k]) form[k] = saved[k];
      this.st.exp = { form: form, draft: null, summary: null, error: '', lint: [], notes: [], call: null, raw: '', candidate: '', busy: false, note: '', loadedNote: '', queue: [], open: new Set(), peopleSig: '', ctlSig: '', measuresSig: '', feedSig: '', loadedRun: null };
    }
    return this.st.exp;
  },
  expForm() { return this.expState().form; },
  expSave() { LS.set('exp', this.expForm()); },
  expRole() { const r = this.expForm().role; return r === 'design' || r === 'other' ? r : 'subject'; },
  expPins() { return String(this.expForm().pin || '').split(',').map(s => s.trim()).filter(Boolean); },
  // A pin is a declaration of the caller (OpenRouter only): the providers the call may use, and no fallback.
  expRouting(providerKey) {
    const pins = this.expPins(), p = providers[providerKey];
    if (!pins.length || !p || !/openrouter\.ai/.test(String(p.baseUrl || ''))) return null;
    return { allow_fallbacks: false, only: pins };
  },
  // The controller the role gives to an inhabitant that is an LLM.
  expSubjectController() {
    const f = this.expForm(), other = this.expRole() === 'other';
    return { type: 'llm', provider: other ? f.subjProvider : f.provider, model: String(other ? f.subjModel : f.model || '').trim() };
  },
  // What the role changes in a world: the controller of every inhabitant that is an LLM (all of them when the model only designs).
  expRoleDefaults(E) {
    const role = this.expRole(), list = Object.values((E && E.w.agents) || {}), defaults = {}, notes = [];
    const want = role === 'design' ? { type: 'bot' } : this.expSubjectController();
    const llm = [];
    for (const a of list) {
      const c = a.controller || { type: 'bot' };
      if (c.type !== 'llm') continue;
      llm.push(a);
      defaults[a.id] = role === 'design' ? { type: 'bot' } : Object.assign({}, c, want);
    }
    if (role !== 'design' && !llm.length) {
      const first = list.find(a => a.active !== false) || list[0];
      if (first) { defaults[first.id] = Object.assign({}, first.controller, want); notes.push('The model made no inhabitant an LLM: ' + (first.name || first.id) + ' becomes the subject, as the role you chose asks.'); }
    }
    if (role === 'design' && llm.length) notes.push(llm.length + ' inhabitant(s) the model gave to an LLM start as bots: the role is "designs only". Give any of them to an LLM or to a person in PARTICIPANTS.');
    return { defaults: defaults, notes: notes };
  },
  // The provenance travels with the world: who designed it, with which settings, for which description and measures.
  expStamp(spec) {
    const f = this.expForm(), role = this.expRole(), s = this.expSubjectController();
    if (!spec.meta || typeof spec.meta !== 'object' || Array.isArray(spec.meta)) spec.meta = {};
    spec.meta.experiment = {
      description: String(f.description || ''), measures: String(f.measures || ''),
      base: f.base === 'current' ? 'the current world, edited' : 'a new world',
      role: (ROLES.find(r => r[0] === role) || ROLES[0])[1],
      designer: { provider: f.provider, model: String(f.model || '').trim(), output_mode: f.outputMode,
        max_tokens: String(f.maxTokens) === '' ? 'off' : f.maxTokens,
        temperature: String(f.temperature) === '' ? null : Number(f.temperature),
        reasoning_mode: f.reasoningMode, reasoning_effort: f.reasoningMode === 'effort' ? f.reasoningEffort : null,
        timeout: Number(f.timeout) || 300, provider_routing: this.expRouting(f.provider) },
      subject: role === 'design' ? null : { provider: s.provider, model: s.model }
    };
  },

  // ----- the call to the model -----

  async expConfigure(repair) {
    const st = this.expState(), f = this.expForm(), role = this.expRole();
    if (st.busy) return;
    st.note = ''; st.error = ''; st.loadedNote = '';
    const fail = msg => { st.error = msg; this.renderExpResult(); };
    const prov = providers[f.provider];
    if (!prov || prov.kind === 'mock') return fail('Choose a provider that calls a model: the mock providers cannot design a world.');
    if (!String(f.model || '').trim()) return fail('Write the model id (the list of models of the provider is one click away).');
    if (!prov.baseUrl) return fail('The URL of ' + prov.label + ' is empty: fill it in the AGENTS tab.');
    if (!prov.key && !/localhost|127\.0\.0\.1/.test(String(prov.baseUrl))) return fail('The API key of ' + prov.label + ' is empty: write it in this tab or in the AGENTS tab.');
    if (role === 'other' && !String(f.subjModel || '').trim()) return fail('The role is "designs; another model is the subject": write the model of the subjects.');
    if (!String(f.description || '').trim() && !String(f.measures || '').trim()) return fail('Describe the experiment or what is to be measured first.');
    const timeout = Number(f.timeout) || 300;
    const base = f.base === 'current' ? this.restartSpec() : null;
    const sys = designerSystem(role, f), usr = designerUser(f, base, repair);
    const cfg = { model: String(f.model).trim(), outputMode: f.outputMode, maxTokens: f.maxTokens, temperature: f.temperature, reasoningMode: f.reasoningMode, reasoningEffort: f.reasoningEffort };
    const routing = this.expRouting(f.provider);
    if (routing) cfg.providerRouting = routing;
    st.busy = true; st.call = null; st.raw = ''; st.candidate = ''; st.draft = null; st.summary = null;
    this.renderExpForm(); this.renderExpResult();
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), timeout * 1000), t0 = performance.now();
    try {
      const r = await callLLM(prov, cfg, [{ role: 'system', content: sys }, { role: 'user', content: usr }], ac.signal);
      st.raw = r.text || '';
      st.call = { provider: f.provider, model: cfg.model, effective_model: r.effective_model || r.model || null, effective_provider: r.effective_provider || null, latency_ms: Math.round(performance.now() - t0),
        tokens_in: r.tin == null ? null : r.tin, tokens_out: r.tout == null ? null : r.tout, cost: r.cost == null ? null : r.cost, finish_reason: r.finish_reason || null, truncated: r.truncated === true,
        requested_max_tokens: r.requested_max_tokens == null ? null : r.requested_max_tokens, token_limit_source: r.token_limit_source || null,
        output_mode: (r.request_meta && r.request_meta.output_mode) || f.outputMode, provider_routing: (r.request_meta && r.request_meta.provider_routing) || routing || null,
        reasoning: r.reasoning_trace || null, repair: !!repair };
      if (!this.expAccept(st.raw) && st.call.truncated) st.error += ' The answer was cut at the output ceiling (finish_reason=length): remove or raise the ceiling and ask again.';
    } catch (e) {
      st.error = e.name === 'AbortError' ? 'timeout after ' + timeout + ' s' : (e.message || String(e));
      st.call = { provider: f.provider, model: cfg.model, latency_ms: Math.round(performance.now() - t0), error: st.error, repair: !!repair };
    } finally { clearTimeout(to); st.busy = false; }
    this.renderExpForm(); this.renderExpResult();
  },
  expAsk(repair) {
    const st = this.expState();
    this.expConfigure(repair).catch(e => { st.busy = false; st.error = e && e.message ? e.message : String(e); this.renderExpForm(); this.renderExpResult(); });
  },
  // Parse, validate and summarize an answer. Nothing is loaded here.
  expAccept(text) {
    const st = this.expState();
    st.draft = null; st.summary = null; st.error = ''; st.lint = []; st.notes = []; st.candidate = ''; st.loadedNote = '';
    const ex = extractWorld(text);
    if (!ex.ok) { st.error = ex.error; return false; }
    st.candidate = ex.text;
    const spec = clone(ex.value);
    if (spec.format === 'house-at-the-limit/run@2') { st.error = 'The answer is a run package, not a world.'; return false; }
    try { this.expStamp(spec); } catch (e) { st.error = 'The provenance could not be recorded: ' + (e && e.message ? e.message : String(e)); return false; }
    let tmp;
    try { tmp = new Engine(clone(spec)); } catch (e) { st.error = e.message || String(e); return false; }
    const rd = this.expRoleDefaults(tmp);
    st.lint = HL.lintWorld(spec) || []; st.notes = rd.notes;
    st.summary = {
      name: tmp.w.meta.name || '', rooms: Object.keys(tmp.w.rooms).length, entities: Object.keys(tmp.w.entities).length, rules: tmp.allRules().length,
      agents: Object.values(tmp.w.agents).map(a => ({ id: a.id, name: a.name, ctl: rd.defaults[a.id] || a.controller || { type: 'bot' } })),
      metrics: (tmp.w.meta.metrics || []).map(m => ({ kind: m.kind, label: m.label || m.kind, agent: m.agent || '' })),
      truth: (tmp.w.meta.truth || []).map(t => ({ label: t.label || t.expr, expr: t.expr }))
    };
    st.draft = spec;
    return true;
  },
  async expCatalog() {
    const f = this.expForm(), echo = $('#expModelEcho');
    if (echo) echo.textContent = 'fetching the models of ' + f.provider + '…';
    await this.syncModels(f.provider);
    const cat = this.st.modelCatalog, dl = $('#expModels');
    if (dl && cat && cat.provider === f.provider) dl.innerHTML = cat.models.slice(0, 400).map(m => '<option value="' + esc(m.id) + '"></option>').join('');
    if (echo) echo.innerHTML = cat && cat.provider === f.provider ? esc(cat.models.length + ' models · pick one in the list of the model field, or write the id') : esc(($('#modelSync') || {}).textContent || 'the catalog could not be fetched');
  },

  // ----- the result -----

  renderExpForm() {
    const box = $('#expForm'); if (!box) return;
    const st = this.expState(), f = this.expForm(), role = this.expRole(), p = providers[f.provider] || providers.openrouter;
    const local = /localhost|127\.0\.0\.1/.test(String(p.baseUrl || ''));
    box.innerHTML =
      '<div class="row">' +
        '<span class="f"><span>provider</span><select id="expProvider">' + provOpts(f.provider) + '</select></span>' +
        '<span class="f" style="flex:1;min-width:180px"><span>model</span><input id="expModel" list="expModels" value="' + esc(f.model) + '" placeholder="model id at the provider"></span>' +
        '<button id="expModelsBtn" title="fetch the list of models of this provider">⟳ MODELS</button>' +
        '<span class="f"><span>API key</span><input id="expKey" type="password" value="' + esc(p.key || '') + '" size="18" placeholder="' + (local ? '(optional)' : 'sk-...') + '"></span>' +
      '</div>' +
      '<datalist id="expModels"></datalist><div id="expModelEcho" class="muted">' + (p.baseUrl ? esc(p.label + ' · ' + p.baseUrl) : '<span class="amber">The URL of this provider is empty: fill it in the AGENTS tab.</span>') + '</div>' +
      '<div class="row">' +
        '<span class="f"><span>base</span><select id="expBase">' + opt('new', f.base, 'a new world') + opt('current', f.base, 'the current world, edited') + '</select></span>' +
        '<span class="f"><span>the model</span><select id="expRole">' + ROLES.map(r => opt(r[0], role, r[1])).join('') + '</select></span>' +
        (role === 'other' ? '<span class="f"><span>subjects provider</span><select id="expSubjProvider">' + provOpts(f.subjProvider) + '</select></span>' +
          '<span class="f" style="flex:1;min-width:180px"><span>subjects model</span><input id="expSubjModel" value="' + esc(f.subjModel) + '" placeholder="model id at the provider"></span>' : '') +
      '</div>' +
      '<div class="lbl">THE EXPERIMENT, IN YOUR WORDS</div>' +
      '<textarea id="expDesc" class="code" spellcheck="false" placeholder="What do you want to see happen in the house? Who is in it, what is hidden, what changes?">' + esc(f.description) + '</textarea>' +
      '<div class="lbl">WHAT TO MEASURE</div>' +
      '<textarea id="expMeasures" class="code" spellcheck="false" placeholder="What should be counted or compared? The model declares it in meta.metrics and meta.truth.">' + esc(f.measures) + '</textarea>' +
      '<div class="row">' +
        '<span class="f" title="text_json: the model answers with text and the world is read from it. json_object: the provider is asked for a JSON object."><span>output</span><select id="expOutput">' + opt('text_json', f.outputMode, 'text_json') + opt('json_object', f.outputMode, 'json_object') + '</select></span>' +
        '<span class="f" title="Blank = no ceiling (the default). A positive integer caps the answer."><span>max tokens</span><input id="expMaxTokens" type="number" min="0" step="1" value="' + esc(f.maxTokens) + '" size="7" placeholder="off"></span>' +
        '<span class="f" title="Blank = the native temperature of the model."><span>temperature</span><input id="expTemp" value="' + esc(f.temperature) + '" size="5" placeholder="native"></span>' +
        '<span class="f" title="default: the field is not sent. effort: the level beside it. disabled: reasoning off."><span>reasoning</span><select id="expReasoning">' + opt('default', f.reasoningMode, 'default') + opt('effort', f.reasoningMode, 'effort') + opt('disabled', f.reasoningMode, 'disabled') + '</select></span>' +
        '<span class="f" title="sent only in effort mode"><span>effort</span><select id="expEffort">' + ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(x => opt(x, f.reasoningEffort, x)).join('') + '</select></span>' +
        '<span class="f"><span>timeout s</span><input id="expTimeout" type="number" min="1" step="1" value="' + esc(f.timeout) + '" size="5"></span>' +
        '<span class="f" title="OpenRouter only: the providers the call may use, separated by commas. The call is pinned to them (allow_fallbacks false)."><span>pin providers</span><input id="expPin" value="' + esc(f.pin) + '" size="18" placeholder="e.g. anthropic,google"></span>' +
      '</div>' +
      '<div class="row"><button id="expGo"' + (st.busy ? ' disabled' : '') + '>ASK THE MODEL TO CONFIGURE</button><span class="muted">one call to the model · nothing is loaded until you click LOAD</span></div>';
  },
  renderExpResult() {
    const box = $('#expResult'); if (!box) return;
    const st = this.expState(), f = this.expForm(), c = st.call, s = st.summary, d = st.draft;
    let h = '';
    if (st.busy) h += '<div class="amber">Asking ' + esc(f.provider) + ' / ' + esc(f.model) + ' for the world… one call.</div>';
    if (st.error) h += '<div class="red">✗ ' + esc(st.error) + '</div>';
    if (st.note) h += '<div>' + esc(st.note) + '</div>';
    if (c) {
      const bits = [c.provider + ' / ' + c.model];
      if (c.effective_model && c.effective_model !== c.model) bits.push('answered by ' + c.effective_model);
      if (c.effective_provider) bits.push('provider ' + c.effective_provider);
      if (c.latency_ms != null) bits.push(fmtMs(c.latency_ms));
      const tk = fmtTok(c.tokens_in, c.tokens_out); if (tk) bits.push(tk);
      const cost = fmtCost(c.cost); if (cost) bits.push(cost);
      if (c.output_mode) bits.push('output ' + c.output_mode);
      bits.push('ceiling ' + (c.requested_max_tokens == null ? 'off' : c.requested_max_tokens));
      if (c.finish_reason) bits.push('finish ' + c.finish_reason);
      if (c.provider_routing) bits.push('routing ' + JSON.stringify(c.provider_routing));
      if (c.repair) bits.push('repair call');
      h += '<div class="muted">' + esc(bits.join(' · ')) + '</div>';
    }
    if (d && s) {
      h += '<div class="lbl">WHAT THE MODEL RETURNED</div>';
      h += '<div>' + esc(s.name) + ' · ' + s.rooms + ' rooms · ' + s.entities + ' objects · ' + s.rules + ' rules · ' + s.agents.length + ' inhabitants</div>';
      h += '<table class="t"><tr><th>inhabitant</th><th>controller when loaded</th></tr>' + s.agents.map(a => '<tr><td>' + esc(a.name) + ' <span class="muted">' + esc(a.id) + '</span></td><td>' + esc(ctlLabel(a.ctl)) + '</td></tr>').join('') + '</table>';
      h += '<table class="t"><tr><th>measure</th><th>kind</th></tr>' + (s.metrics.length ? s.metrics.map(m => '<tr><td>' + esc(m.label) + (m.agent ? ' <span class="muted">' + esc(m.agent) + '</span>' : '') + '</td><td>' + esc(m.kind) + '</td></tr>').join('') : '<tr><td colspan="2" class="muted">no measure declared</td></tr>') + '</table>';
      h += '<table class="t"><tr><th>truth</th><th>expression</th></tr>' + (s.truth.length ? s.truth.map(t => '<tr><td>' + esc(t.label) + '</td><td>' + esc(t.expr) + '</td></tr>').join('') : '<tr><td colspan="2" class="muted">no truth declared</td></tr>') + '</table>';
      if (st.lint.length) h += '<div class="lbl">LINT</div>' + st.lint.map(x => '<div class="' + (x.severity === 'error' ? 'red' : x.severity === 'warning' ? 'amber' : 'muted') + '">' + esc(x.severity) + '  ' + esc(x.path || '(world)') + ' — ' + esc(x.message) + '  [' + esc(x.code) + ']</div>').join('');
      st.notes.forEach(n => { h += '<div class="amber">' + esc(n) + '</div>'; });
      if (st.loadedNote) h += '<div>✓ ' + esc(st.loadedNote) + '</div>';
      h += '<div class="row"><button id="expLoad">LOAD</button><button id="expEdit">EDIT IN WORLD</button>' + (st.error ? '<button id="expFix">ASK THE MODEL TO FIX IT</button>' : '') + '<span class="muted">LOAD replaces the world in the house. EDIT IN WORLD puts it in the editor without loading it.</span></div>';
    } else if (st.error && st.raw && !st.busy) {
      h += '<div class="row"><button id="expFix">ASK THE MODEL TO FIX IT</button><span class="muted">one more call, with the reason of the refusal.</span></div>';
    }
    if (st.raw) h += '<details><summary>the raw answer of the model (' + st.raw.length + ' characters)</summary><pre class="out">' + esc(st.raw) + '</pre></details>';
    box.innerHTML = h;
  },
  expLoad() {
    const st = this.expState(); if (!st.draft || st.busy) return;
    st.error = ''; st.note = '';
    try { this.loadWorld(clone(st.draft), true); } catch (e) { st.error = e.message || String(e); this.renderExpResult(); return; }
    const rd = this.expRoleDefaults(this.E);
    for (const id of Object.keys(rd.defaults)) this.E.setController(id, rd.defaults[id]);
    this.saveSetup(); this.view.refresh(true); this.renderFilters(); this.renderAgents(); this.updateTick();
    this.expSyncRun();
    st.loadedNote = 'Loaded into the house as run ' + this.E.runId + '. Press RUN or STEP: every call appears in the feed below.';
    this.renderExpResult(); this.renderExpPeople(); this.renderExpFeed(true); this.renderExpMeasures(true);
    this.toast('Experiment world loaded.');
  },
  expEdit() {
    const st = this.expState(); if (!st.draft) return;
    $('#worldText').value = JSON.stringify(st.draft, null, 2);
    this.renderLabSettings(); $('#wLintOut').hidden = true;
    $('#wOut').textContent = 'The world returned by the model is in the editor. Edit it and click LOAD AND RESTART.';
    this.showTab('world');
  },
  // A new engine starts a new feed: the rows of the old run are dropped.
  expSyncRun() {
    const st = this.expState(), id = this.E ? this.E.runId : null;
    if (st.loadedRun !== id) { st.loadedRun = id; st.open = new Set(); st.peopleSig = ''; st.ctlSig = ''; st.measuresSig = ''; st.feedSig = ''; st.queue = []; }
  },

  // ----- participants -----

  expPeopleSig() {
    return Object.values(this.E.w.agents).map(a => a.id + '|' + a.name + '|' + a.active + '|' + JSON.stringify(a.controller || {})).join(';');
  },
  renderExpPeople() {
    const box = $('#expPeople'); if (!box || !this.E) return;
    const st = this.expState(); this.expSyncRun();
    const list = Object.values(this.E.w.agents);
    const sig = this.expPeopleSig();
    if (sig !== st.peopleSig) {
      st.peopleSig = sig;
      box.innerHTML = list.length ? '<table class="t"><tr><th>inhabitant</th><th>controller</th><th>provider</th><th>model</th><th>now</th><th></th></tr>' + list.map(a => this.expPersonRow(a)).join('') + '</table>' : '<div class="muted">This world has no inhabitants.</div>';
      this.renderExpCtl();
    }
    for (const tr of box.querySelectorAll('tr[data-exp-id]')) { const a = this.E.w.agents[tr.dataset.expId]; const cell = tr.querySelector('[data-stat]'); if (a && cell) cell.textContent = this.expPersonStat(a); }
  },
  expPersonRow(a) {
    const c = a.controller || { type: 'bot' }, isL = c.type === 'llm';
    const types = [['bot', 'bot (free, no LLM)'], ['llm', 'LLM'], ['manual', 'person (you reply)'], ['script', 'scripted extra']];
    return '<tr data-exp-id="' + esc(a.id) + '"><td><b style="color:' + this.colorOf(a.id) + '">' + (GLYPH[a.shape] || '◆') + ' ' + esc(a.name) + '</b> <span class="muted">' + esc(a.id) + (a.active ? '' : ' · inactive') + '</span></td>' +
      '<td><select data-exp="type">' + types.map(t => opt(t[0], c.type, t[1])).join('') + '</select></td>' +
      '<td>' + (isL ? '<select data-exp="provider">' + provOpts(c.provider) + '</select>' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + (isL ? '<input data-exp="model" value="' + esc(c.model || '') + '" size="22" placeholder="model id">' : '<span class="muted">—</span>') + '</td>' +
      '<td class="muted" data-stat></td>' +
      '<td><button data-follow="' + esc(a.id) + '" title="watch this inhabitant in third person">FOLLOW</button></td></tr>';
  },
  expPersonStat(a) {
    const bits = [(this.E.w.rooms[a.room] || {}).name || '—', ((a.stats && a.stats.actions) || 0) + ' actions'];
    if (this.sim.pending && this.sim.pending[a.id]) bits.push('thinking…');
    if ((this.st.manualQ || []).some(q => q.agent.id === a.id)) bits.push('waiting for you');
    return bits.join(' · ');
  },
  expSetController(id, field, value, fromUi) {
    const a = this.E && this.E.w.agents[id]; if (!a) return;
    const c = Object.assign({}, a.controller || { type: 'bot' });
    if (field === 'type') {
      c.type = value;
      if (value === 'llm') { const s = this.expSubjectController(); if (!c.provider) c.provider = s.provider; if (!c.model && s.model) c.model = s.model; }
    } else if (field === 'provider') c.provider = value;
    else if (field === 'model') c.model = String(value).trim();
    this.E.setController(id, c);
    this.view.refresh(); this.saveSetup();
    const st = this.expState();
    if (field === 'type') { st.peopleSig = ''; this.renderExpPeople(); }
    else if (fromUi) {
      // The input/select already carries the edit. Keep the signature in step so the
      // live-refresh timer does not rebuild the table under the field being edited.
      st.peopleSig = this.expPeopleSig();
    } else {
      st.peopleSig = ''; this.renderExpPeople();
    }
    if (typeof this.renderAgents === 'function') this.renderAgents();
    if (typeof this.renderFilters === 'function') this.renderFilters();
  },

  // ----- world control by a person -----

  renderExpCtl() {
    const box = $('#expCtl'); if (!box || !this.E) return;
    const st = this.expState(), ids = Object.keys(this.E.w.agents);
    const sig = this.E.runId + '|' + ids.join(',');
    if (sig === st.ctlSig) return;
    st.ctlSig = sig;
    const keep = (id, def) => { const el = $('#' + id); return el ? el.value : def; };
    const say = keep('expSay', ''), to = keep('expSayTo', 'all'), v = keep('expVar', ''), val = keep('expVal', '');
    const patch = keep('expPatch', '{"op":"message","to":"all","text":"A voice with no source announces: the house is listening."}');
    box.innerHTML =
      '<div class="muted">Change the world while the experiment runs. A change asked for during a tick waits for the tick to end. Each one is recorded as a patch event with by: human and the patch itself.</div>' +
      '<div class="row"><span class="f" style="flex:1;min-width:200px"><span>message</span><input id="expSay" value="' + esc(say) + '" placeholder="what the inhabitants perceive" style="flex:1"></span>' +
        '<span class="f"><span>to</span><select id="expSayTo">' + opt('all', to, 'everyone') + ids.map(id => opt(id, to, this.nameOf(id))).join('') + '</select></span>' +
        '<button id="expSayBtn">SEND</button></div>' +
      '<div class="row"><span class="f"><span>variable</span><input id="expVar" value="' + esc(v) + '" size="14" placeholder="vars.x"></span>' +
        '<span class="f"><span>value</span><input id="expVal" value="' + esc(val) + '" size="14" placeholder="number, text, true"></span>' +
        '<button id="expSetBtn">SET</button></div>' +
      '<div class="lbl">ANY PATCH THE ENGINE ACCEPTS (one object or a list; the operations of LIVE INJECT in the WORLD tab)</div>' +
      '<textarea id="expPatch" class="code" spellcheck="false">' + esc(patch) + '</textarea>' +
      '<div class="row"><button id="expPatchBtn">APPLY</button><span id="expCtlOut" class="out"></span></div>';
  },
  expCtlOut(msg, bad) {
    const el = $('#expCtlOut'); if (!el) { this.toast(msg); return; }
    el.innerHTML = '<span class="' + (bad ? 'red' : '') + '">' + esc(msg) + '</span>';
  },
  // A change asked for while a tick is in progress waits for the tick to end.
  expPatch(p) {
    const st = this.expState();
    if (this.sim.busy) { st.queue.push(clone(p)); this.expCtlOut('queued: the tick in progress has to end first (' + st.queue.length + ' waiting).', false); return; }
    this.expApplyPatch(p);
  },
  expApplyPatch(p) {
    try {
      const r = this.E.patch(p, { by: 'human', record: true });
      this.view.refresh(true); this.refreshInspector(); this.renderExpFeed(false);
      this.expCtlOut('✓ applied: ' + JSON.stringify(r), false);
    } catch (e) { this.expCtlOut('✗ ' + (e && e.message ? e.message : String(e)), true); }
  },
  expSay() {
    const el = $('#expSay'), text = el ? String(el.value || '').trim() : '';
    if (!text) return this.expCtlOut('Write the message first.', true);
    const to = ($('#expSayTo') || {}).value || 'all';
    this.expPatch({ op: 'message', to: to, text: text });
    el.value = '';
  },
  expSetVar() {
    const path = String(($('#expVar') || {}).value || '').trim(), raw = String(($('#expVal') || {}).value || '').trim();
    if (!path) return this.expCtlOut('Write the variable (for example vars.x).', true);
    if (!/^vars\.[A-Za-z_$][\w$]*$/.test(path)) return this.expCtlOut('This field sets a variable of the world: vars.name. Any other path goes through the patch box below.', true);
    if (raw === '') return this.expCtlOut('Write the value.', true);
    let value = raw;
    if (raw === 'true') value = true; else if (raw === 'false') value = false; else if (raw === 'null') value = null; else if (Number.isFinite(Number(raw))) value = Number(raw);
    this.expPatch({ op: 'set', path: path, value: value });
  },
  expRawPatch() {
    let p;
    try { p = JSON.parse(($('#expPatch') || {}).value || ''); } catch (e) { return this.expCtlOut('Invalid JSON: ' + e.message, true); }
    this.expPatch(p);
  },

  // ----- the live feed -----

  // executed | parse_error | empty_response | timeout | transport_error | absent | waiting | person
  callStatus(c) {
    if (c.provider === 'manual') return { cls: 'human', label: 'person', bad: false };
    if (c.response == null && c.raw == null && !c.error) return { cls: 'wait', label: 'waiting', bad: false };
    if (c.absent || c.parse_ok === false) return { cls: 'bad', label: (c.decision_status || (c.absent ? 'absent' : 'parse_error')) + ' · absent', bad: true };
    return { cls: 'ok', label: c.decision_status || 'executed', bad: false };
  },
  expDecisionOf(c) {
    const L = (this.E && this.E.log.decisions) || [];
    for (let i = L.length - 1; i >= 0; i--) if (L[i].llm_call === c.id) return L[i];
    return null;
  },
  // The rows of the feed, newest first: the calls of the models, the patches of a person, the turn waiting for a person.
  expFeedItems() {
    const E = this.E, items = [], calls = E.log.llm || [], evs = E.log.events || [], q = this.st.manualQ || [];
    const from = Math.max(0, calls.length - FEED_MAX);
    for (let i = calls.length - 1; i >= from; i--) { const c = calls[i]; items.push({ key: 'c' + c.id, tick: c.tick || 0, h: 0, n: c.id, kind: 'call', c: c }); }
    let humans = 0;
    for (let i = evs.length - 1; i >= 0 && humans < FEED_MAX; i--) { const e = evs[i]; if (e.type === 'patch' && e.by === 'human') { humans++; items.push({ key: 'h' + e.seq, tick: e.tick || 0, h: 1, n: e.seq, kind: 'human', e: e }); } }
    for (let i = q.length - 1; i >= 0; i--) items.push({ key: 'm_' + q[i].agent.id, tick: (q[i].obs && q[i].obs.tick) || 0, h: 2, n: i, kind: 'manual', q: q[i] });
    items.sort((a, b) => (b.tick - a.tick) || (b.h - a.h) || (b.n - a.n));
    return { items: items, hidden: from };
  },
  expCallSig(c, dec) {
    const s = this.callStatus(c);
    return [c.id, s.label, c.latency_ms, c.tokens_in, c.tokens_out, c.cost, dec ? dec.status : '', dec ? short(dec.result, 120) : '', dec ? dec.error : ''].join('|');
  },
  expCallHead(c, dec) {
    const s = this.callStatus(c), bits = [];
    const tk = fmtTok(c.tokens_in, c.tokens_out); if (tk) bits.push(tk);
    const cost = fmtCost(c.cost); if (cost) bits.push(cost);
    if (c.latency_ms != null) bits.push(fmtMs(c.latency_ms));
    if (c.effective_provider && c.effective_provider !== c.provider) bits.push('via ' + c.effective_provider);
    if (c.response_truncated) bits.push('cut at the ceiling');
    if (s.bad && c.error) bits.push(short(c.error, 90));
    const model = c.provider === 'manual' ? 'person' : (c.effective_model || c.model || '?');
    return '<span class="t">T ' + pad(c.tick || 0, 4) + '</span>' +
      '<b style="color:' + (c.agent ? this.colorOf(c.agent) : '#888') + '">' + esc(c.agent ? this.nameOf(c.agent) : '—') + '</b>' +
      '<span class="ctl">' + esc(model) + '</span>' +
      '<span class="xs ' + s.cls + '">' + esc(s.label) + '</span>' +
      '<span class="lat">' + esc(bits.join(' · ')) + '</span>' +
      (c.agent ? '<button data-follow="' + esc(c.agent) + '" title="watch this inhabitant in third person">FOLLOW</button>' : '');
  },
  expHumanHead(e) {
    return '<span class="t">T ' + pad(e.tick || 0, 4) + '</span><b>YOU</b><span class="ctl">world control</span><span class="xs human">person</span><span class="lat">' + esc((e.op || 'patch') + (e.target ? ' ' + e.target : '')) + '</span>';
  },
  expManualHead(q) {
    const id = q.agent.id;
    return '<span class="t">T ' + pad((q.obs && q.obs.tick) || 0, 4) + '</span><b style="color:' + this.colorOf(id) + '">' + esc(q.agent.name || id) + '</b><span class="ctl">person</span><span class="xs wait">waiting for you</span>';
  },
  expFeedRow(it, dec, sig) {
    const el = document.createElement('div'); el.className = 'xf'; el.dataset.key = it.key; el.dataset.sig = sig;
    const head = it.kind === 'call' ? this.expCallHead(it.c, dec) : (it.kind === 'human' ? this.expHumanHead(it.e) : this.expManualHead(it.q));
    const open = this.expState().open.has(it.key);
    el.innerHTML = '<div class="xh">' + head + '</div><details data-key="' + it.key + '"' + (open ? ' open data-filled="1"' : '') + '><summary>prompt · response · reasoning trace · decision · result</summary>' + (open ? this.expDetail(it, dec) : '') + '</details>';
    return el;
  },
  // What a row opens on: the prompt, the observation as sent, the history, the raw response, the private
  // reasoning trace, the declared decision (think, rationale, predict, confidence, action) and the result.
  expDetail(it, dec) {
    if (it.kind === 'human') { const e = it.e; return '<div class="lbl">PATCH BY A PERSON</div><pre>' + esc(JSON.stringify(e.patch || { op: e.op, target: e.target }, null, 1)) + '</pre>'; }
    if (it.kind === 'manual') return '<div class="muted">The tick is waiting for the reply of the person: the prompt and the observation are in the dialog.</div>';
    const c = it.c, rp = c.request_payload || {}, raw = c.raw || {};
    const obs = rp.observation_sent != null ? rp.observation_sent : rp.observation_json;
    const trace = raw.reasoning != null ? raw.reasoning : (c.reasoning_trace ? (c.reasoning_trace.reasoning || c.reasoning_trace.think) : null);
    let h = '';
    h += block('SYSTEM PROMPT', rp.system_prompt);
    h += block('OBSERVATION AS SENT', obs == null ? '' : JSON.stringify(obs, null, 1));
    h += block('HISTORY AS SENT (' + (rp.history || []).length + ' message(s))', (rp.history || []).length ? JSON.stringify(rp.history, null, 1) : '');
    h += block('RAW RESPONSE', raw.content != null ? raw.content : (c.response == null ? '' : c.response));
    h += block('PRIVATE REASONING TRACE (not the declared think)', trace || (raw.reasoning_details ? JSON.stringify(raw.reasoning_details, null, 1) : ''));
    if (dec && dec.status !== 'absent') h += block('DECLARED DECISION', JSON.stringify({ think: dec.think, rationale: dec.rationale, predict: dec.predict, confidence: dec.confidence, plan: dec.plan, note: dec.note, action: dec.action }, null, 1));
    else h += '<div class="lbl">DECLARED DECISION</div><div class="muted">' + (c.provider === 'manual' ? 'the person has not answered yet' : 'none: the answer was not a decision') + '</div>';
    h += block('RESULT', dec ? [dec.status, dec.result, dec.error].filter(Boolean).join(' — ') : (c.error || ''));
    h += block('TECHNICAL BODY', rp.request ? JSON.stringify(rp.request, null, 1) : '');
    return h;
  },
  expDetailByKey(key) {
    const E = this.E, kind = key[0], n = Number(key.slice(1));
    if (kind === 'c') { const c = (E.log.llm || []).find(x => x.id === n); return c ? this.expDetail({ kind: 'call', c: c }, this.expDecisionOf(c)) : '<div class="muted">(this call is no longer in the log)</div>'; }
    if (kind === 'h') { const ev = (E.log.events || []).find(x => x.seq === n); return ev ? this.expDetail({ kind: 'human', e: ev }) : '<div class="muted">(this event is no longer in the log)</div>'; }
    const id = key.slice(2), q = (this.st.manualQ || []).find(x => x.agent.id === id);
    return this.expDetail({ kind: 'manual', q: q || { agent: { id: id, name: id }, obs: { tick: 0 } } });
  },
  renderExpFeed(force) {
    const box = $('#expFeed'); if (!box || !this.E) return;
    const st = this.expState(); this.expSyncRun();
    const E = this.E, calls = E.log.llm || [], q = this.st.manualQ || [];
    let done = 0;
    for (const c of calls) if (c.response != null || c.raw != null || c.error) done++;
    const sig = [E.runId, calls.length, done, (E.log.decisions || []).length, Object.keys(this.sim.pending || {}).join(','), q.length, (E.log.events || []).length, force ? 'f' : ''].join('|');
    if (!force && sig === st.feedSig) return;
    st.feedSig = sig;
    const decs = new Map();
    for (const d of (E.log.decisions || [])) if (d.llm_call != null) decs.set(d.llm_call, d);
    const feed = this.expFeedItems(), items = feed.items, byKey = new Map();
    for (const el of Array.from(box.children)) { if (el.dataset && el.dataset.key) byKey.set(el.dataset.key, el); else el.remove(); }
    for (let i = 0; i < items.length; i++) {
      const it = items[i], dec = it.kind === 'call' ? decs.get(it.c.id) : null;
      const rowSig = it.kind === 'call' ? this.expCallSig(it.c, dec) : (it.kind === 'human' ? 'h|' + it.e.seq : 'm|' + it.q.obs.tick);
      const cur = box.children[i] || null;
      let el = byKey.get(it.key);
      if (el && el.dataset.sig !== rowSig) {
        const fresh = this.expFeedRow(it, dec, rowSig), inPlace = el === cur;
        el.replaceWith(fresh); el = fresh; byKey.set(it.key, fresh);
        if (inPlace) continue;   // replaced in place: it is already at this position
      } else if (!el) el = this.expFeedRow(it, dec, rowSig);
      if (el !== cur) box.insertBefore(el, cur);
      byKey.set(it.key, el);
    }
    const keep = new Set(items.map(x => x.key));
    for (const [k, el] of byKey) if (!keep.has(k)) el.remove();
    const note = $('#expFeedNote');
    if (note) note.textContent = calls.length ? calls.length + ' call(s) recorded' + (feed.hidden ? ' · the feed shows the last ' + (calls.length - feed.hidden) + '; INSPECT and DATA keep all of them' : '') + (q.length ? ' · the tick is waiting for your reply' : '') : 'No call yet. Press RUN or STEP: every call of a model appears here while it happens.';
  },

  // ----- measures and truth -----

  renderExpMeasures(force) {
    const box = $('#expMeasuresBox'); if (!box || !this.E) return;
    const st = this.expState(); this.expSyncRun();
    const E = this.E, f = this.expForm();
    const sig = [E.runId, E.w.meta.tick, (E.log.decisions || []).length, (E.log.llm || []).length, force ? 'f' : ''].join('|');
    if (!force && sig === st.measuresSig) return;
    st.measuresSig = sig;
    let h = '', rows = [], truth = [];
    try { rows = HL.computeMetrics(E) || []; } catch (e) { h += '<div class="red">The measures could not be computed: ' + esc(e.message) + '</div>'; }
    try { truth = HL.truthRows(E) || []; } catch (e) { h += '<div class="red">The truth could not be evaluated: ' + esc(e.message) + '</div>'; }
    if (!(E.w.meta.metrics || []).length) h += '<div class="muted">This world declares no measure (meta.metrics).' + (String(f.measures || '').trim() ? ' What you asked to measure: ' + esc(f.measures) : '') + '</div>';
    else h += '<table class="t"><tr><th>measure</th><th>value now</th><th>reads prose</th></tr>' + rows.map(m => '<tr><td>' + esc(m.label) + (m.agent ? ' <span class="muted">' + esc(m.agent) + '</span>' : '') + '</td><td>' + esc(this.expMetricValue(m)) + '</td><td>' + (m.depends_on_text_parsing ? 'yes' : 'no') + '</td></tr>').join('') + '</table>';
    h += truth.length ? '<table class="t"><tr><th>truth</th><th>value now</th></tr>' + truth.map(t => '<tr><td>' + esc(t.label) + '</td><td>' + esc(String(t.value == null ? '—' : t.value)) + '</td></tr>').join('') + '</table>' : '<div class="muted">This world declares no truth (meta.truth).</div>';
    box.innerHTML = h;
  },
  expMetricValue(m) {
    if (m.error) return 'error: ' + m.error;
    const head = { kind: 1, label: 1, agent: 1, metric_category: 1, source_layer: 1, depends_on_text_parsing: 1 }, out = {};
    for (const k of Object.keys(m)) { if (head[k]) continue; const v = m[k]; if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[k] = v; }
    return short(JSON.stringify(out), 220);
  },

  // ----- wiring -----

  renderExperiment() {
    const pane = $('#pane-experiment'); if (!pane) return;
    if (!pane.dataset.built) {
      pane.innerHTML = '<h3>EXPERIMENT</h3>' +
        '<div class="muted">Describe the experiment and what is to be measured: the model you choose returns the world, complete. Nothing is loaded until you load it. Then watch every call here, and take part if you want.</div>' +
        '<div id="expForm"></div><div id="expResult"></div>' +
        '<h3>PARTICIPANTS</h3><div class="muted">Who controls each inhabitant of the world in the house. A person answers in the place of a model: the tick waits for the reply.</div><div id="expPeople"></div>' +
        '<h3>WORLD CONTROL</h3><div id="expCtl"></div>' +
        '<h3>MEASURES AND TRUTH</h3><div id="expMeasuresBox"></div>' +
        '<h3>STREAMING NOW</h3><div id="expStream" class="muted">no call in progress</div><h3>LIVE FEED</h3><div class="muted">Newest first. Open a row for the system prompt, the observation as sent, the history, the raw response, the private reasoning trace, the declared decision and the result.</div><div id="expFeedNote" class="muted"></div><div id="expFeed"></div>';
      pane.dataset.built = '1';
    }
    this.renderExpForm(); this.renderExpResult(); this.renderExpPeople(); this.renderExpCtl(); this.renderExpFeed(true); this.renderExpMeasures(true);
  },
  bindExperiment() {
    const pane = $('#pane-experiment'); if (!pane) return;
    pane.addEventListener('input', e => this.onExpField(e, false));
    pane.addEventListener('change', e => this.onExpField(e, true));
    pane.addEventListener('click', e => this.onExpClick(e));
    pane.addEventListener('toggle', e => this.onExpToggle(e), true);
  },
  onExpField(e, isChange) {
    const t = e.target, f = this.expForm(), id = t.id;
    if (id === 'expKey') { const p = providers[f.provider]; if (p) { p.key = String(t.value).trim(); saveProviders(); } return; }
    if (FORM_FIELDS[id]) {
      f[FORM_FIELDS[id]] = t.value; this.expSave();
      if (isChange && FORM_RERENDER[id]) this.renderExpForm();
      return;
    }
    const tr = t.closest ? t.closest('tr[data-exp-id]') : null;
    if (tr && t.dataset.exp) {
      if (t.tagName === 'SELECT' && !isChange) return;
      if (t.tagName === 'INPUT' && isChange) return;
      this.expSetController(tr.dataset.expId, t.dataset.exp, t.value, true);
    }
  },
  onExpClick(e) {
    const t = e.target.closest ? e.target.closest('button') : null; if (!t) return;
    const st = this.expState(), id = t.id;
    if (id === 'expGo') { this.expAsk(false); return; }
    if (id === 'expModelsBtn') { this.expCatalog(); return; }
    if (id === 'expLoad') { this.expLoad(); return; }
    if (id === 'expEdit') { this.expEdit(); return; }
    if (id === 'expFix') { this.expAsk({ previous: st.candidate || trunc(st.raw, 20000), reason: st.error }); return; }
    if (id === 'expSayBtn') { this.expSay(); return; }
    if (id === 'expSetBtn') { this.expSetVar(); return; }
    if (id === 'expPatchBtn') { this.expRawPatch(); return; }
    if (t.dataset.follow && this.personView('third', t.dataset.follow) && this.isCompact()) this.showTab('view');
  },
  // The details of a row are filled when they are opened, and stay open while the row is updated.
  onExpToggle(e) {
    const d = e.target; if (!d || d.tagName !== 'DETAILS' || !d.dataset.key) return;
    const st = this.expState(), key = d.dataset.key;
    if (!d.open) { st.open.delete(key); return; }
    st.open.add(key);
    if (!d.dataset.filled) { d.insertAdjacentHTML('beforeend', this.expDetailByKey(key)); d.dataset.filled = '1'; }
  },
  // What each pending model is writing, as it arrives (the tail of the reasoning and of the answer).
  renderExpStream() {
    const box = $('#expStream'); if (!box) return;
    const pend = Object.entries(this.sim.pending || {});
    if (!pend.length) { if (box.dataset.sig !== '') { box.dataset.sig = ''; box.textContent = 'no call in progress'; } return; }
    const now = performance.now(), wall = Date.now(), tail = (s, n) => s.length > n ? '…' + s.slice(-n) : s;
    const html = pend.map(([id, p]) => {
      const g = p.stream, t = ((now - p.t0) / 1000).toFixed(0) + ' s';
      const head = '<b style="color:' + this.colorOf(id) + '">' + esc(this.nameOf(id)) + '</b> <span class="muted">' + esc(p.model || '') + ' · ' + t +
        (g ? ' · ' + g.chunks + ' chunks · ' + (g.lastDataAt == null ? 'no data yet' : ((wall - g.lastDataAt) / 1000).toFixed(0) + ' s since data') + (g.keepalives ? ' · ' + g.keepalives + ' keepalives' : '') + (g.provider ? ' · ' + esc(g.provider) : '') : ' · waiting for the first byte') + '</span>';
      const body = g ? (g.reasoning ? '<div class="muted">reasoning (' + g.reasoning.length + ' chars)</div><pre class="xpre">' + esc(tail(g.reasoning, 1200)) + '</pre>' : '') +
        (g.content ? '<div class="muted">answer (' + g.content.length + ' chars)</div><pre class="xpre">' + esc(tail(g.content, 600)) + '</pre>' : '') : '';
      return '<div class="xstream">' + head + body + '</div>';
    }).join('');
    if (box.dataset.sig !== html) { box.dataset.sig = html; box.innerHTML = html; }
  },
  expLive(force) {
    if (!this.E || this.st.tab !== 'experiment') return;
    this.renderExpStream();
    this.renderExpFeed(force); this.renderExpPeople(force); this.renderExpMeasures(force);
  },
  expAfterTick() {
    const st = this.expState();
    while (st.queue.length && this.E && !this.sim.busy) this.expApplyPatch(st.queue.shift());
    if (this.st.tab === 'experiment') { this.renderExpFeed(true); this.renderExpPeople(); this.renderExpMeasures(true); }
  }
});
