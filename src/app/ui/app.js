// EN-10.2.3 II.5: the model catalog + the pre-run warning
// Derived from the EN-10.3.1 single-file build.

import { AUTHOR_GUIDE, HL } from './../api.js';
import { App } from './../app.js';
import { providers } from './../llm/providers.js';
import { $, $$, esc, pad } from './../util/dom.js';
import { scenario } from './../../world/p8/pilot.js';

Object.assign(App, {

  // ----- EN-10.2.3 II.5: the model catalog + the pre-run warning -----

  async syncModels(pk) {
    const p = providers[pk]; const out = $('#modelSync');
    if (!out || !p) return;
    // EN-10.2.4 (#14): internal providers have no model catalog
    if (p.kind === 'mock') { out.innerHTML = '<div class="muted">' + esc(p.label) + ': internal mode, no API and no catalog.</div>'; return; }
    out.innerHTML = '<div class="muted">fetching the model catalog of ' + esc(p.label) + '\u2026</div>';
    try {
      const base = String(p.baseUrl || '').replace(/\/+$/, '');
      if (!base) throw new Error('provider URL is empty');
      const headers = { 'content-type': 'application/json' };
      if (p.kind === 'anthropic') { headers['x-api-key'] = p.key; headers['anthropic-version'] = '2023-06-01'; headers['anthropic-dangerous-direct-browser-access'] = 'true'; }
      else if (p.key) headers.Authorization = 'Bearer ' + p.key;
      if (/openrouter\.ai/.test(base)) { headers['HTTP-Referer'] = /^https?:/.test(location.origin) ? location.origin : 'https://house-at-the-limit.local'; headers['X-Title'] = 'The House at the Limit'; }
      const r = await fetch(base + '/models', { headers });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + (j && j.error ? (j.error.message || JSON.stringify(j.error)) : r.statusText));
      const arr = Array.isArray(j) ? j : (j && Array.isArray(j.data) ? j.data : []);
      if (!arr.length) throw new Error('the provider returned no models');
      const models = arr.map(m => ({ id: String(m.id || m.name || ''), context_length: Number(m.context_length) || null,
        prompt_price: (m.pricing && m.pricing.prompt != null) ? Number(m.pricing.prompt) : null,
        completion_price: (m.pricing && m.pricing.completion != null) ? Number(m.pricing.completion) : null,
        supported_parameters: Array.isArray(m.supported_parameters) ? m.supported_parameters.slice() : [] })).filter(m => m.id);
      this.st.modelCatalog = { provider: pk, at: new Date().toISOString(), models };
      this.renderModelCatalog();
      this.preflight();
    } catch (e) { out.innerHTML = '<div class="ev" style="border-color:var(--red)">\u2717 ' + esc(e.message) + '</div>'; }
  },
  renderModelCatalog() {
    const out = $('#modelSync'); if (!out) return;
    const cat = this.st.modelCatalog; if (!cat) { out.innerHTML = ''; return; }
    const used = new Set(Object.values(this.E.w.agents).map(a => (a.controller || {}).model).filter(Boolean));
    const rows = cat.models.slice(0, 400).map(m => {
      const price = (m.prompt_price != null) ? (m.prompt_price * 1e6).toFixed(2) + ' / ' + ((m.completion_price != null) ? (m.completion_price * 1e6).toFixed(2) : '?') : '\u2014';
      return '<tr' + (used.has(m.id) ? ' style="color:var(--fg2)"' : '') + '><td>' + esc(m.id) + (used.has(m.id) ? ' \u25cf' : '') + '</td><td>' + (m.context_length || '\u2014') + '</td><td>' + price + '</td><td>' + esc((m.supported_parameters || []).join(' ')) + '</td></tr>';
    }).join('');
    out.innerHTML = '<div class="muted">' + cat.models.length + ' models \u00b7 ' + esc(cat.provider) + ' \u00b7 synced ' + esc(cat.at) + ' \u00b7 prices in $ per 1M tokens</div><table class="t"><tr><th>model</th><th>context</th><th>prompt/completion</th><th>supported parameters</th></tr>' + rows + '</table>';
  },
  // Crosses the provider metadata (/models) with the experiment configuration and
  // with the differences between paired arms. Returns a list of warnings.
  checkComparability(agents, scenario) {
    const warns = [];
    const E = this.E; if (!E) return warns;
    const cat = this.st.modelCatalog;
    const sc = scenario || E.w.meta || {};
    const list = agents || Object.values(E.w.agents).map(a => ({ id: a.id, controller: a.controller || {}, name: a.name }));
    const push = (code, agent, text) => warns.push({ code, agent: agent || null, text });
    for (const a of list) {
      const c = a.controller || {};
      if (c.type !== 'llm') continue;
      const m = (cat && cat.models || []).find(x => x.id === c.model);
      // An output ceiling with reasoning on: the ceiling counts the reasoning tokens, so a model
      // that reasons past it returns no decision (empty content, finish_reason=length). The house
      // sends no ceiling by default; this warns when a run declares one. Skipped when reasoning is
      // disabled, or when the synced catalog says the model does not reason.
      const capped = c.maxTokens != null && c.maxTokens !== '' && c.maxTokens !== 'off' && Number(c.maxTokens) > 0;
      const mSp = m ? (m.supported_parameters || []) : [];
      const reasons = !(m && mSp.length && !mSp.includes('reasoning') && !mSp.includes('include_reasoning'));
      if (capped && c.reasoningMode !== 'disabled' && reasons)
        push('output_cap_with_reasoning', a.id, 'maxTokens ' + Number(c.maxTokens) + ' with reasoning on (' + (c.reasoningMode || 'default') + '): the ceiling counts the reasoning tokens, and a reasoning that reaches it leaves no decision. Run reasoning models with maxTokens off; to bound the reasoning, use reasoningEffort, not the output ceiling.');
      if (cat && c.model && !m) push('model_not_in_catalog', a.id, 'model "' + c.model + '" is not in the synced ' + cat.provider + ' catalog');
      if (m) {
        const est = this.estimatePromptTokens(a.id);
        if (m.context_length && est > m.context_length) push('context_overflow', a.id, 'prompt estimate ~' + est + ' tokens exceeds the context_length of ' + m.id + ' (' + m.context_length + ')');
        const sp = m.supported_parameters || [];
        if ((c.reasoningMode === 'effort' || c.reasoningMode === 'max_tokens' || c.reasoningMode === 'disabled') && sp.length && !sp.includes('reasoning'))
          push('reasoning_unsupported', a.id, 'reasoning override is on but ' + m.id + ' does not advertise reasoning');
        if ((c.outputMode === 'json_object' || c.outputMode === 'json_schema') && sp.length && !sp.includes('response_format') && !sp.includes('structured_outputs'))
          push('json_unsupported', a.id, 'json output is requested but ' + m.id + ' does not advertise response_format');
        if (c.outputMode === 'native_tools' && sp.length && !sp.includes('tools'))
          push('tools_unsupported', a.id, 'native tools are on but ' + m.id + ' does not advertise tools');
      }
      // dynamic provider/quantization routing (OpenRouter)
      if ((c.provider || 'openrouter') === 'openrouter') {
        let pr = null;
        try { pr = typeof c.providerRouting === 'string' ? JSON.parse(c.providerRouting) : (c.providerRouting || null); } catch (e) { pr = null; }
        if (pr && pr.allow_fallbacks === false && Array.isArray(pr.quantizations) && pr.quantizations.length) {
          // fixed provider and quantization: nothing to warn about
        } else {
          if (!pr || pr.allow_fallbacks !== false) push('provider_fallback', a.id, 'allow_fallbacks is not false: the provider may switch endpoint/quantization during the run');
          if (!pr || !Array.isArray(pr.quantizations) || !pr.quantizations.length) push('quantization_unpinned', a.id, 'quantizations is not pinned: the served quantization may change between turns');
        }
        if (!c.providerSort || c.providerSort === 'default') push('provider_sort_unpinned', a.id, 'provider_sort is "default": OpenRouter may route to another provider');
      }
      // limits and memory: the comparison between arms
      const lim = E.limits(), mem = E.memCfg();
      const rl = sc.limits || null, rm = sc.memory || null;
      if (rl && JSON.stringify(rl) !== JSON.stringify(E.limits())) push('limits_mismatch', a.id, 'meta.limits differs between arms');
      // only what the scenario declares is compared, each key against the value the engine resolved:
      // a partial declaration matches the defaults, a declaration the engine did not apply does not
      if (rm && Object.keys(rm).some(k => JSON.stringify(E.memCfg()[k]) !== JSON.stringify(rm[k]))) push('memory_mismatch', a.id, 'meta.memory differs between arms');
    }
    // configuration asymmetry between agents of the same run
    const llms = list.filter(a => (a.controller || {}).type === 'llm');
    const sig = a => { const c = a.controller || {}; return JSON.stringify([c.provider || 'openrouter', c.model || '', c.outputMode || '', c.reasoningMode || 'default', c.maxTokens == null ? null : Number(c.maxTokens), c.temperature == null || c.temperature === '' ? null : Number(c.temperature), c.ctxTurns || 0]); };
    if (llms.length > 1) {
      const first = sig(llms[0]);
      for (const a of llms.slice(1)) if (sig(a) !== first) push('agent_config_mismatch', a.id, 'the LLM configuration of this agent differs from the others in the same run (provider/model/output/reasoning/tokens/ctx)');
    }
    return warns;
  },
  estimatePromptTokens(aid) {
    const E = this.E; if (!E) return 0;
    let chars = 0;
    for (const [h, tx] of Object.entries(E.log.prompts || {})) {
      const call = (E.log.llm || []).find(c => c.system_hash === h && (!aid || c.agent === aid));
      if (!aid || call) chars += String(tx || '').length;
    }
    const obs = [...(E.log.observations || [])].reverse().find(o => !aid || o.agent === aid);
    if (obs) chars += JSON.stringify(obs.obs || {}).length;
    return Math.ceil(chars / 4);
  },
  ensureManifest() {
    const E = this.E; if (!E || E.runManifest) return E.runManifest;
    const prompts = {};
    for (const a of Object.values(E.w.agents)) {
      const c = a.controller || {};
      if (c.type !== 'llm' && c.type !== 'manual') continue;
      try { prompts[a.id] = HL.buildSystemPrompt(E, a, AUTHOR_GUIDE); } catch (e) { prompts[a.id] = null; }
    }
    const warnings = this.checkComparability();
    E.freezeRunManifest({ prompts, comparability_warnings: warnings });
    this.st.comparability = warnings;
    return E.runManifest;
  },
  preflight() {
    const warns = []; const cat = this.st.modelCatalog;
    if (cat) {
      const E = this.E;
      for (const a of Object.values(E.w.agents)) {
        const c = a.controller || {}; if (c.type !== 'llm') continue;
        if ((c.provider || 'openrouter') !== cat.provider) continue;
        const m = cat.models.find(x => x.id === c.model);
        if (!m) { warns.push({ agent: a.id, text: 'model "' + (c.model || '(empty)') + '" is not in the synced ' + cat.provider + ' catalog' }); continue; }
        const sp = m.supported_parameters || [];
        if ((c.outputMode === 'json_object' || (c.outputMode === 'json_schema') || c.jsonMode) && sp.length && !sp.includes('response_format') && !sp.includes('structured_outputs'))
          warns.push({ agent: a.id, text: 'json output is requested but ' + m.id + ' does not advertise response_format' });
        if ((c.reasoningMode === 'effort' || c.reasoningMode === 'disabled') && sp.length && !sp.includes('reasoning'))
          warns.push({ agent: a.id, text: 'reasoning override is on but ' + m.id + ' does not advertise reasoning' });
        if (c.outputMode === 'native_tools' && sp.length && !sp.includes('tools'))
          warns.push({ agent: a.id, text: 'native tools are on but ' + m.id + ' does not advertise tools' });
        if (m.context_length) {
          const obs = [...(E.log.observations || [])].reverse().find(o => o.agent === a.id);
          const pchars = Object.values(E.log.prompts || {}).reduce((s, tx) => s + String(tx || '').length, 0);
          const est = Math.ceil((pchars + (obs ? JSON.stringify(obs.obs).length : 0)) / 4);
          if (est > m.context_length) warns.push({ agent: a.id, text: 'prompt estimate ~' + est + ' tokens exceeds the context_length of ' + m.id + ' (' + m.context_length + ')' });
        }
      }
    }
    this.st.preflight = warns;
    this.renderPreflight();
    return warns;
  },
  renderPreflight() {
    const el = $('#preflightBox'); if (!el) return;
    const w = this.st.preflight || [];
    const cw = this.st.comparability || [];
    let html = '';
    if (w.length) html += '<div class="ev" style="border-color:var(--amber)"><b>PRE-RUN WARNINGS</b><br>' + w.map(x => '\u00b7 ' + esc(this.nameOf(x.agent)) + ': ' + esc(x.text)).join('<br>') + '</div>';
    if (cw.length) {
      const strict = !!(this.E && this.E.w.meta && this.E.w.meta.strictComparability);
      html += '<div class="ev" style="border-color:var(--amber)"><b>COMPARABILITY WARNINGS</b> (' + cw.length + ')' + (strict ? ' — <b>strictComparability: ON</b>' : '') + '<br>'
        + cw.map(x => '\u00b7 ' + (x.agent ? esc(this.nameOf(x.agent)) + ': ' : '') + esc(x.text) + (x.code ? ' <span class="muted">[' + esc(x.code) + ']</span>' : '')).join('<br>') + '</div>';
    }
    const pf = this.E && typeof this.E.preflight === 'function' ? this.E.preflight() : { refusals: [], warnings: [] };
    const line = x => String.fromCharCode(0xb7) + ' ' + esc(this.nameOf(x.agent)) + ' (' + esc(x.mode) + '): ' + esc(x.key);
    if (pf.refusals.length) html += '<div class="ev" style="border-color:var(--red)"><b>THE ENGINE REFUSES TO RUN</b><br>' + pf.refusals.map(line).join('<br>') + '</div>';
    if (pf.warnings.length) html += '<div class="ev" style="border-color:var(--amber)"><b>NO CEILING DECLARED</b> (the engine warns before the run and lets you proceed)<br>' + pf.warnings.map(line).join('<br>') + '</div>';
    if (!html) { el.innerHTML = '<div class="muted">pre-run: no incompatibility detected</div>'; return; }
    el.innerHTML = html;
  },
  // The engine's preflight (decisions D10 and D11), before a run starts.
  //   a refusal: the run is blocked until the user declares what is missing (the size of the vision frame);
  //   a warning: the user is told which ceilings are undeclared, and chooses to proceed or not.
  // The answer is remembered per configuration: the same declarations do not ask twice.
  gateRun() {
    const E = this.E; if (!E || typeof E.preflight !== 'function') return true;
    const dot = String.fromCharCode(0xb7);
    const list = items => items.map(x => this.nameOf(x.agent) + ' (' + x.mode + '): ' + x.key).join('\n' + dot + ' ');
    for (let pass = 0; pass < 8; pass++) {
      const pf = E.preflight(), sig = JSON.stringify(pf);
      if (!pf.refusals.length && (!pf.warnings.length || this.st.ceilingAck === sig)) return true;
      if (pf.refusals.length) {
        const r = pf.refusals[0];
        let v = null;
        v = this.askText('The engine refuses to run: the size of the vision frame is not declared.\n\n' + dot + ' ' + list(pf.refusals) + '\n\nFrame size in pixels for ' + this.nameOf(r.agent) + ' (the native resolution is 112):', '112');
        const n = Number(v);
        if (v === null || v === '' || !Number.isInteger(n) || n < 1) { this.toast('Run blocked: declare the size of the vision frame (AGENTS tab, architecture limits).'); return false; }
        const a = E.w.agents[r.agent], c = Object.assign({}, a.controller), lim = Object.assign({}, c.architectureLimits);
        lim.frameSize = n; c.architectureLimits = lim; E.setController(a.id, c);
        if (typeof this.renderAgents === 'function') this.renderAgents();
        continue;
      }
      const ok = this.askYes('No ceiling is declared for:\n\n' + dot + ' ' + list(pf.warnings) + '\n\nThe engine will run these controllers without ceiling. Proceed?');
      if (!ok) { this.toast('Run blocked: declare the ceilings (AGENTS tab, architecture limits) or proceed without them.'); return false; }
      this.st.ceilingAck = sig;
      return true;
    }
    return false;
  },
  // who: 'user' for the button and the keyboard, 'harness' for a command (a tick the harness started never runs while the user holds).
  // e: the event that reached the control; real input the harness declared (harness.input) is the harness's.
  stepOnce(who, e) { if (who !== 'harness' && this.harnessInput(e)) who = 'harness'; if (this.sim) this.sim.driver = who === 'harness' ? 'harness' : 'user'; if (!this.gateRun()) return false; this.sim.step(); return true; },
  toggleRun(who, e) {
    if (who !== 'harness' && this.harnessInput(e)) who = 'harness';
    if (this.sim.running) {
      this.sim.stop();
      if (who !== 'harness' && this.harnessAttached()) this.harnessHold('the user paused the run');
      return;
    }
    this.startRun(who);
  },
  startRun(who) {
    if (this.sim) this.sim.driver = who === 'harness' ? 'harness' : 'user';
    if (who !== 'harness' && this.harnessAttached()) this.harnessRelease();   // the user runs it again: the harness may drive again
    if (!this.gateRun()) return false;
    const w = this.preflight();
    if (w.length) this.toast('Pre-run warnings: ' + w.length + ' (see AGENTS tab).');
    // EN-10.2.4 (#16): with meta.strictComparability on, the comparability divergences
    // require an explicit confirmation before starting.
    const cw = this.checkComparability();
    this.st.comparability = cw;
    this.renderPreflight();
    if (cw.length && this.E.w.meta && this.E.w.meta.strictComparability) {
      const msg = 'Comparability warnings (' + cw.length + '):\n\n' + cw.map(x => '\u00b7 ' + (x.agent ? this.nameOf(x.agent) + ': ' : '') + x.text).join('\n')
        + '\n\nstrictComparability is ON: run anyway with these asymmetries?';
      if (!this.askYes(msg)) { this.toast('Run blocked: strictComparability requires an explicit confirmation.'); return false; }
    }
    this.sim.run();
    return true;
  },
  onBusy(b) { this.busySince = b ? performance.now() : null; },
  onThinking(ids) { this.view.setThinking(ids); },
  onRunState(r) { const b = $('#btnPlay'); b.textContent = r ? '❚❚ PAUSE' : '▶ RUN'; b.classList.toggle('on', r); },
  onViewMode(m) { $('#vPlan').classList.toggle('on', m === 'plan'); $('#v3d').classList.toggle('on', m === 'iso'); $('#vPov').classList.toggle('on', m === 'pov'); $('#vThird').classList.toggle('on', m === 'third'); $$('#viewModes button').forEach(b => b.classList.toggle('on', b.dataset.view === m)); },
  updateTick() { $('#tickLbl').textContent = 'T ' + pad(this.E.w.meta.tick, 4); },
  updateStatus() {
    const el = $('#status'); if (!this.sim) return;
    const pend = Object.keys(this.sim.pending);
    if (this.st.manualQ.length) { el.textContent = 'waiting for manual reply: ' + this.st.manualQ.map(q => q.agent.name).join(', '); el.className = 'busy'; }
    else if (pend.length) {
      const now = performance.now(), wall = Date.now();
      const one = k => { const p = this.sim.pending[k], g = p.stream, t = ((now - p.t0) / 1000).toFixed(0) + 's';
        if (!g) return this.nameOf(k) + ' ' + t;
        const quiet = g.lastDataAt == null ? 'no data yet' : ((wall - g.lastDataAt) / 1000).toFixed(0) + 's since data';
        return this.nameOf(k) + ' ' + t + ' (reasoning ' + g.reasoning.length + ' · answer ' + g.content.length + ' chars · ' + quiet + ')'; };
      el.textContent = 'waiting for ' + pend.map(one).join(', '); el.className = 'busy';
    }
    else { el.textContent = this.sim.running ? 'running' : 'paused'; el.className = ''; }
  },
  toast(msg) { this.logLine(`<div class="ev legend">◇ ${esc(msg)}</div>`, null); }
});
