// src/app/sim/sim.js
// Derived from the EN-10.3.1 single-file build.

import { AUTHOR_GUIDE, Bot, HL, buildSystemPrompt, hashStr, parseDecision } from './../api.js';
import { callLLM } from './../llm/client.js';
import { providers } from './../llm/providers.js';
import { newLlmCall, outputSchemaOf, resolveTapeDecision } from './simulation.js';
import { sleep } from './../util/dom.js';


// What a failed call still carries (src/app/llm/client.js attaches it to the error): the reasoning
// trace, the finish reason, the usage and the cost. Without it a reasoning that spent the output
// ceiling is recorded as a blank "empty response", with no way to see why.
function keepFailureDetails(rec, e) {
  if (!e || typeof e !== 'object') return;
  if (e.reasoningTrace) { rec.reasoning_trace = e.reasoningTrace;
    rec.raw = { content: '', reasoning: e.reasoningTrace.reasoning || null, reasoning_details: e.reasoningTrace.reasoning_details || null,
      usage: { tokens_in: e.tin ?? null, tokens_out: e.tout ?? null, cost: e.cost ?? null }, finish_reason: e.finishReason || null, model: e.effectiveModel || null }; }
  if (e.finishReason !== undefined) { rec.finish_reason = e.finishReason || null; rec.response_truncated = e.truncated === true; }
  if (e.tin != null) rec.tokens_in = e.tin;
  if (e.tout != null) rec.tokens_out = e.tout;
  if (e.reasoningTokens != null) rec.reasoning_tokens = e.reasoningTokens;
  if (e.cost != null) rec.cost = e.cost;
  if (e.effectiveProvider) rec.effective_provider = e.effectiveProvider;
  if (e.effectiveModel) rec.effective_model = e.effectiveModel;
  if (e.requestMeta && rec.request_payload) rec.request_payload.request = e.requestMeta;
  if (e.stream) rec.stream = e.stream;
  if (e.partialContent) { rec.partial_content = e.partialContent; if (rec.raw) rec.raw.content = e.partialContent; }
}
// The error text of a cut call: a silent stream says so; the total timeout stays 'timeout'.
const failureText = (e) => e && e.name === 'AbortError' ? (e.idle ? String(e.message) : 'timeout') : String((e && e.message) || e);

export class Sim {
  constructor(app) { this.app = app; this.running = false; this.busy = false; this.bots = {}; this.gen = 0; this.delay = 600; this.pending = {}; this.driver = 'user'; }
  setEngine(E, botStates) { this.E = E; this.bots = {}; this.gen++; this.busy = false; this.pending = {}; if (botStates) for (const k in botStates) this.bots[k] = new Bot(k, E.w.meta.seed, E.agentRng(k)).restore(botStates[k]); }
  bot(id) { return this.bots[id] || (this.bots[id] = new Bot(id, this.E.w.meta.seed, this.E.agentRng(id))); }
  async decide(aid, obs) {
    const a = this.E.w.agents[aid]; const ctl = a.controller || { type: 'bot' };
    // EN-10.2.4 (#14): the no-LLM mode. 'mock://tape' reads recorded decisions (JSONL)
    // indexed by (tick, agent_id); 'mock://scripted' runs fixed policies.
    const provMock = (ctl.provider && providers[ctl.provider] && /^mock:\/\//.test(String(providers[ctl.provider].baseUrl || '')))
      ? String(providers[ctl.provider].baseUrl) : null;
    const mockKind = (ctl.provider && /^mock:\/\//.test(String(ctl.provider))) ? String(ctl.provider)
      : (provMock ? provMock : (ctl.type === 'mock' ? 'mock://' + String(ctl.mock || 'scripted') : null));
    if (mockKind) return this.mockDecide(aid, obs, mockKind);
    if (obs.research?.policy?.startsWith('scripted')) return {decision:{action:{do:'wait'}},meta:{decisionStatus:'executed'}};
    if (ctl.type === 'llm') { const mode=this.E.w.meta.architectureMode || ctl.architecture; return mode && mode!=='legacy' ? this.decideArchitecture(a,obs,mode) : this.decideLLM(a, obs); }
    if (ctl.type === 'manual') return this.app.manualTurn(a, obs, buildSystemPrompt(this.E, a, AUTHOR_GUIDE));
    if (ctl.type === 'script') return { decision: { think: '(scripted extra: acts only through the world script)', action: { do: 'wait' } }, meta: { decisionStatus: 'executed' } };
    if (this.E.w.meta.lab === 'whisper') {
      const action = aid === 'atlas' ? {do:'whisper',to:'echo',text:'Silver comet'} : {do:'wait'};
      return {decision:{think:aid==='atlas'?'I will tell ECHO privately.':'I will listen.', action},meta:{}};
    }
    return { decision: HL.researchBot(obs) || this.bot(aid).decide(obs), meta: { decisionStatus: 'executed' } };
  }
  async decideArchitecture(a,obs,mode) {
    const E=this.E, ctl=a.controller, prov=providers[ctl.provider||'openrouter'];
    const t0=performance.now(); const ids=[];
    const result=await HL.architectureDecide(E,a.id,obs,mode,async(messages,role,sent)=>{
      const sys=messages[0].content,sh=hashStr(sys).toString(36);E.log.prompts[sh]=sys;
      const rec=newLlmCall(E,ctl,{agent:a.id,systemHash:sh,user:JSON.stringify(messages.slice(1)),architecture:mode,role,chatMode:'stateless'});
      // EN-10.2.4 (#15): pacote exato da chamada (arquitetura).
      rec.request_payload = { system_prompt: sys, observation_json: null,
        observation_sent: sent ? sent.observation : null,   // exactly what this call received
        history: messages.slice(1, -1).map(m => ({ role: m.role, content: m.content })),
        history_turns: Math.max(0, messages.length - 2), chat_mode: 'stateless',
        output_schema: outputSchemaOf(ctl), request: null, architecture_messages: messages.length };
      E.log.llm.push(rec);ids.push(rec.id);const start=performance.now();
      const ac=new AbortController(),timeout=setTimeout(()=>ac.abort(),(Number(ctl.timeout)||300)*1000);
      try {
        if(!prov?.baseUrl||!ctl.model)throw Error('Configure a provider and model.');
        if(!prov.key&&!/localhost|127\.0\.0\.1/.test(prov.baseUrl))throw Error('API key is empty.');
        const r=await callLLM(prov,ctl,messages,ac.signal);
        if (rec.request_payload) rec.request_payload.request = r.request_meta || null;
        if (r.reasoning_tokens != null) rec.reasoning_tokens = r.reasoning_tokens;
        Object.assign(rec,{response:r.text,tokens_in:r.tin??null,tokens_out:r.tout??null,cost:r.cost??null,effective_model:r.effective_model||r.model||ctl.model,effective_provider:r.effective_provider??null,finish_reason:r.finish_reason??null,requested_max_tokens:r.requested_max_tokens??null,token_limit_source:r.token_limit_source??null,reasoning_trace:r.reasoning_trace??null,response_truncated:r.truncated===true,
          raw:{content:r.text,reasoning:(r.reasoning_trace&&r.reasoning_trace.reasoning)||null,reasoning_details:(r.reasoning_trace&&r.reasoning_trace.reasoning_details)||null,usage:{tokens_in:r.tin??null,tokens_out:r.tout??null,cost:r.cost??null},finish_reason:r.finish_reason||null,model:r.effective_model||r.model||ctl.model},
          interpreted:{parse_ok:true,decision_status:'executed',verb:null,normalized:false}});
        // A specialist recommendation need not be a final action; parse validation is separate.
        try{parseDecision(r.text);rec.parse_ok=true;}catch(e){rec.error='parse: '+e.message;}
        return r;
      }catch(e){rec.error=failureText(e);keepFailureDetails(rec,e);
        rec.decision_status = e.name==='AbortError' ? 'timeout' : (/empty_content_with_reasoning/.test(rec.error) ? 'empty_response' : 'transport_error');
        throw e;}
      finally{clearTimeout(timeout);rec.latency_ms=Math.round(performance.now()-start);}
    },AUTHOR_GUIDE);
    result.meta.latency=Math.round(performance.now()-t0);result.meta.llmCall=ids.at(-1)||null;
    return result;
  }
  async decideLLM(a, obs) {
    const E = this.E, ctl = a.controller, prov = providers[ctl.provider || 'openrouter'];
    const sys = buildSystemPrompt(E, a, AUTHOR_GUIDE); const sh = hashStr(sys).toString(36); E.log.prompts[sh] = sys;
    // opt-in agent-facing shape (meta.observationAliases etc.); identical to `obs` when not configured
    const view = E.agentView(obs);
    const user = 'OBSERVATION:\n' + E.formatObservation(view, obs && obs.tick);
    const mind = E.mind(a.id); const turns = Math.max(0, Math.floor(Number(ctl.ctxTurns) || 0));
    const hist0 = turns > 0 ? mind.chat.slice(-turns * 2) : [];
    // Opt-in (default off): meta.prompt.openingMessage (a string, or {agentId: string}) is a first user message
    // written by a person. It always opens the conversation: it is prepended to the earliest user turn that is
    // sent (the oldest history line, or this observation when there is no history). Unset = stock messages.
    const PCm = (E.w.meta && E.w.meta.prompt && typeof E.w.meta.prompt === 'object') ? E.w.meta.prompt : {};
    const OM = PCm.openingMessage;
    const opening = typeof OM === 'string' ? OM : (OM && typeof OM === 'object' && typeof OM[a.id] === 'string' ? OM[a.id] : '');
    let hist = hist0, userSent = user;
    if (opening && opening.trim()) {
      if (!hist0.length) userSent = opening + '\n\n' + user;
      else if (hist0[0].role === 'user') hist = [{ role: 'user', content: opening + '\n\n' + hist0[0].content }].concat(hist0.slice(1));
      else hist = [{ role: 'user', content: opening }].concat(hist0);
    }
    const messages = [{ role: 'system', content: sys }, ...hist, { role: 'user', content: userSent }];
    const call = newLlmCall(E, ctl, { agent: a.id, systemHash: sh, user: userSent, historyTurns: hist0.length / 2,
      chatMode: ctl.chatMode || (turns > 0 ? 'delta' : 'stateless') });
    // EN-10.2.4 (#15): the exact payload assembled for the call in this turn.
    call.request_payload = {
      system_prompt: sys,
      observation_json: obs,
      history: hist.map(m => ({ role: m.role, content: m.content })),
      history_turns: hist0.length / 2,
      chat_mode: ctl.chatMode || (turns > 0 ? 'delta' : 'stateless'),
      output_schema: outputSchemaOf(ctl),
      request: null
    };
    if (view !== obs) call.request_payload.observation_sent = view;   // exactly what the model received
    E.log.llm.push(call);
    const t0 = performance.now();
    try {
      if (!prov) throw new Error('unknown provider: ' + ctl.provider);
      if (!prov.baseUrl) throw new Error('provider URL is empty (AGENTS tab)');
      if (!ctl.model) throw new Error('model not set (AGENTS tab)');
      if (!prov.key && !/localhost|127\.0\.0\.1/.test(prov.baseUrl)) throw new Error('API key is empty for ' + prov.label + ' (AGENTS tab)');
      const ac = new AbortController(); const to = setTimeout(() => ac.abort(), (Number(ctl.timeout) || 300) * 1000);
      this.pending[a.id] = { t0, model: ctl.model || null, stream: null };
      // The stream is watched while it arrives: the page and the harness read this.pending[id].stream.
      const watch = pg => { const p = this.pending[a.id]; if (p) p.stream = pg; };
      let r; try { r = await callLLM(prov, ctl, messages, ac.signal, watch); } finally { clearTimeout(to); }
      if (r.stream) call.stream = r.stream;
      call.response = r.text; call.tokens_in = r.tin == null ? null : r.tin; call.tokens_out = r.tout == null ? null : r.tout; call.latency_ms = Math.round(performance.now() - t0);
      if (call.request_payload) call.request_payload.request = r.request_meta || null;
      call.requested_max_tokens = r.requested_max_tokens ?? null; call.token_limit_source = r.token_limit_source ?? null;
      call.finish_reason = r.finish_reason || null; call.effective_provider = r.effective_provider || null;
      call.response_truncated = r.truncated === true;
      call.cost = r.cost == null ? null : r.cost;
      call.effective_model = r.effective_model || r.model || null;
      call.reasoning_trace = r.reasoning_trace || null;
      if (r.reasoning_tokens != null) call.reasoning_tokens = r.reasoning_tokens;
      // EN-10.2.4 (#11): the raw response payload stays intact, separated from the interpreted
      call.raw = { content: r.text, reasoning: (r.reasoning_trace && r.reasoning_trace.reasoning) || null,
        reasoning_details: (r.reasoning_trace && r.reasoning_trace.reasoning_details) || null,
        usage: { tokens_in: r.tin == null ? null : r.tin, tokens_out: r.tout == null ? null : r.tout, cost: r.cost == null ? null : r.cost },
        finish_reason: r.finish_reason || null, model: r.effective_model || r.model || null };
      let d;
      try { d = parseDecision(r.text); call.parse_ok = true; }
      catch (e) {
        call.error = (call.response_truncated ? 'parse: response truncated (finish_reason=' + call.finish_reason + '): ' : 'parse: ') + e.message;
        // EN-10.2.4 (#3): an unusable response does NOT become {do:"wait"} — it is an absent
        // decision with the status 'parse_error' (or 'empty_response').
        const emptyReason = /empty_content_with_reasoning/.test(e.message);
        call.decision_status = emptyReason ? 'empty_response' : 'parse_error';
        d = null;
      }
      call.interpreted = { parse_ok: call.parse_ok, decision_status: call.decision_status || 'executed',
        verb: d && d.action ? (d.action.do || null) : null, normalized: false };
      // EN-10.2.3 — chatMode: 'stateless' (ctxTurns=0), 'delta' (only the new events/actions
      // + the response; it does not resend the full observation snapshot) and 'full'.
      const chatMode = ctl.chatMode || (turns > 0 ? 'delta' : 'stateless');
      if (turns > 0) {
        if (chatMode === 'delta') {
          const delta = { tick: obs.tick, room: obs.you && obs.you.room,
            perceived: (obs.perceived || []).slice(-3), result: obs.last_result || null,
            notes: (obs.notes || []).slice(-2), action: r.text };
          // Opt-in (default off): meta.prompt.templates.deltaPrefix replaces the 'DELTA: ' label of the history line.
          const TT = (PCm.templates && typeof PCm.templates === 'object') ? PCm.templates : {};
          const dp = (typeof TT.deltaPrefix === 'string' && TT.deltaPrefix.trim()) ? TT.deltaPrefix : 'DELTA: ';
          mind.chat.push({ role: 'user', content: dp + JSON.stringify(E.agentView(delta)) }, { role: 'assistant', content: r.text });
        } else {
          mind.chat.push({ role: 'user', content: user }, { role: 'assistant', content: r.text });
        }
        const maxChat = E.memCfg().maxChat;
        if (maxChat != null && mind.chat.length > maxChat) mind.chat.splice(0, mind.chat.length - maxChat);
      }
      if (!d) return { decision: null, meta: { latency: call.latency_ms, llmCall: call.id, absent: true,
        decisionStatus: call.decision_status || 'parse_error', error: call.error } };
      return { decision: d, meta: { latency: call.latency_ms, llmCall: call.id, error: call.parse_ok ? null : call.error, decisionStatus: 'executed' } };
    } catch (e) {
      call.error = failureText(e); call.latency_ms = Math.round(performance.now() - t0);
      keepFailureDetails(call, e);
      if (/Failed to fetch|NetworkError|Load failed/i.test(call.error)) call.error += ' (network/CORS — see HELP)';
      // EN-10.2.3/10.2.4: a timeout or a transport error does not become an action {do:'wait'}: it is an
      // ABSENT DECISION, outside the behavioural denominators, with the typed status.
      call.absent = true;
      const st = e.name === 'AbortError' ? 'timeout'
        : (/empty_content_with_reasoning/.test(call.error) ? 'empty_response' : 'transport_error');
      call.decision_status = st;
      return { decision: null, meta: { absent: true, decisionStatus: st, error: call.error, llmCall: call.id, latency: call.latency_ms } };
    } finally { delete this.pending[a.id]; }
  }
  // EN-10.2.4 (#14): deterministic decision without an LLM.
  mockDecide(aid, obs, kind) {
    const E = this.E;
    if (kind === 'mock://tape') {
      const tape = this.app.mockTape || [];
      const tick = Number(obs && obs.tick) || 0;
      const rec = tape.find(r => Number(r.tick) === tick && String(r.agent) === String(aid));
      if (rec) {
        // EN-10.3: the tape can simulate a typed operational fault.
        if (rec.fault) {
          const msg = 'mock tape fault: ' + String(rec.fault);
          this.mockLlmCall(aid, null, String(rec.fault), msg);
          return { decision: null, meta: { absent: true, decisionStatus: String(rec.fault), mock: 'tape', error: msg } };
        }
        const dec = (rec.decision && typeof rec.decision === 'object') ? rec.decision : rec;
        const resolved = resolveTapeDecision(E, dec);
        this.mockLlmCall(aid, resolved, 'executed', null);
        return { decision: resolved, meta: { decisionStatus: 'executed', mock: 'tape' } };
      }
      return { decision: null, meta: { absent: true, decisionStatus: 'absent', mock: 'tape', error: 'no tape entry for tick ' + tick + ' / ' + aid } };
    }
    // mock://scripted — politicas fixas sobre a observacao
    const seen = Object.keys((obs && obs.known_rooms) || {});
    const exits = ((obs && obs.exits) || []).slice().sort((x, y) => String(x.to).localeCompare(String(y.to)));
    const unvisited = exits.find(e => e.to && !seen.includes(e.to));
    if (unvisited) return { decision: { action: { do: 'move', to: unvisited.to } }, meta: { decisionStatus: 'executed', mock: 'scripted' } };
    const holding = ((obs && obs.you && obs.you.holding) || []).map(h => h.id);
    const see = ((obs && obs.see) || []).slice().sort((x, y) => String(x.id).localeCompare(String(y.id)));
    const grab = see.find(e => !holding.includes(e.id) && !/^(door|container)/i.test(String(e.kind || '')));
    if (grab) return { decision: { action: { do: 'take', target: grab.id } }, meta: { decisionStatus: 'executed', mock: 'scripted' } };
    if (holding.length) return { decision: { action: { do: 'drop', target: holding[0] } }, meta: { decisionStatus: 'executed', mock: 'scripted' } };
    return { decision: { action: { do: 'say', text: 'I have seen all I can.' } }, meta: { decisionStatus: 'executed', mock: 'scripted' } };
  }
  // EN-10.3: the mock://tape enters the call log with the same format as
  // a real call — so the exported package has the same shape with a tape and
  // with a model, and the post-run analysis pipeline reads both the same way.
  mockLlmCall(aid, decision, status, error) {
    const E = this.E; if (!E) return;
    const content = decision ? JSON.stringify(decision) : null;
    const st = String(status || 'executed');
    const call = {
      id: E.log.llm.length + 1, tick: E.w.meta.tick, agent: aid || null,
      provider: 'mock://tape', model: 'tape', requested_model: 'tape',
      system_hash: null, user: null, history_turns: 0,
      response: content, parse_ok: st === 'executed', latency_ms: 0,
      tokens_in: null, tokens_out: null, error: error || null,
      requested_max_tokens: null, native_sampling: true, requested_temperature: null,
      native_reasoning: false, requested_reasoning: null, chat_mode: 'stateless',
      architecture: null, role: 'decision', cost: null, effective_model: 'tape',
      reasoning_trace: null, requested_provider_sort: 'default', requested_api_seed: null,
      finish_reason: st === 'executed' ? 'stop' : null, effective_provider: 'mock',
      response_truncated: false, absent: st !== 'executed',
      decision_status: st,
      raw: { content: content, reasoning: (decision && decision.think) || null, reasoning_details: null,
             usage: { tokens_in: null, tokens_out: null, cost: null }, finish_reason: st === 'executed' ? 'stop' : null, model: 'tape' },
      interpreted: { parse_ok: st === 'executed', decision_status: st,
                    verb: (decision && decision.action && decision.action.do) || null, normalized: false }
    };
    E.log.llm.push(call);
  }
  // EN-9.1: the world ages while the model deliberates.
  // When deliberation crosses the threshold, aging ticks are injected BEFORE
  // applying actions: they encounter a world that changed while the agent deliberated.
  applyAging(E, results) {
    const aging = E.w.meta && E.w.meta.aging;
    if (!aging || !aging.enabled) return;
    const maxLat = Math.max(0, ...results.map(r => (r && r.meta && r.meta.latency) || 0));
    const thr = Number(aging.threshold_ms) || 0;
    const per = Number(aging.ms_per_tick) || thr || 1;
    if (thr > 0 && maxLat > thr) {
      const n = Math.max(1, Math.floor((maxLat - thr) / per) + 1);
      for (let k = 0; k < n; k++) { E.beginTick(); E.endTick(); if (E.w.meta.ended) break; }
      E.w.vars.aged_ticks = (E.w.vars.aged_ticks || 0) + n;
      E.w.vars.aging_events = (E.w.vars.aging_events || 0) + 1;
      E.event({ type: 'aging', ticks: n, latency_ms: maxLat, threshold_ms: thr });
    }
  }
  async step() {
    if (this.busy || !this.E) return;
    // Phase 1g: a tick the harness started never runs while the user holds the house.
    if (this.driver === 'harness' && this.app.harnessHeld()) { this.stop(); return; }
    const E = this.E, gen = this.gen;
    if (E.w.meta.ended) { this.stop(); return; }
    this.busy = true; this.app.onBusy(true);
    try {
      // EN-10.2.4 (#5): the manifest is created/frozen before tick 0.
      this.app.ensureManifest();
      E.beginTick();
      const ids = E.activeAgents();
      // EN-10.2.3 (Parte II.10): meta.turnMode
      //   simultaneous  (default): everyone observes the same state and acts together
      //   sequential: one at a time; each observes the world ALREADY changed by the previous one
      //   round_robin: like sequential, with the order rotating every tick
      const turnMode = E.turnMode();
      if (turnMode === 'simultaneous') {
        // EN-10.2.4 (#1) Phase A (Collection): every agent observes the SAME S_t.
        const obs = {};
        for (const id of ids) obs[id] = E.observe(id);
        this.app.onThinking(ids.filter(id => (E.w.agents[id].controller || {}).type !== 'bot'));
        const results = await Promise.all(ids.map(id => this.decide(id, obs[id]).catch(e => ({ decision: { action: { do: 'wait' } }, meta: { error: String(e && e.message || e) } }))));
        if (gen !== this.gen) return;
        this.applyAging(E, results);
        if (!E.w.meta.ended) {
          const order = E.turnOrder(ids);
          // EN-10.2.4 (#1) Phase B (Validation): every intention is validated against the
          // same S_t, without mutating the world.
          const entries = ids.map((id, i) => ({
            agent: id, order: order.indexOf(id), room: (E.w.agents[id] || {}).room || null,
            decision: results[i] ? results[i].decision : null, meta: results[i] ? results[i].meta : null,
            validation: null
          }));
          for (const e of entries) e.validation = E.validateIntent(e.agent, e.decision);
          // EN-10.2.4 (#1) Fase C (Resolucao e Aplicacao): o resolvedor decide os
          // conflicts over S_t; only then are the deltas applied, in a batch.
          const conflicts = E.resolveConflicts(entries);
          order.forEach((id, k) => {
            if (!E.w.agents[id]) return;
            const r = results[ids.indexOf(id)];
            const entry = entries[ids.indexOf(id)];
            const cf = conflicts.get(id) || null;
            const m2 = Object.assign({ order: k }, r.meta || {});
            if (entry && entry.validation) m2.validation = entry.validation;
            if (cf) m2.conflict = cf;
            if (cf && cf.status === 'conflict_lost') {
              this.app.beginAct(); try { E.act(id, null, m2); } finally { this.app.endAct(); }
              return;
            }
            this.app.beginAct(); try { E.act(id, r.decision, m2); } finally { this.app.endAct(); }
          });
        }
      } else {
        const order = E.turnOrder(ids);
        for (let k = 0; k < order.length; k++) {
          const id = order[k];
          if (!E.w.agents[id] || !E.w.agents[id].active) continue;
          const o = E.observe(id);
          this.app.onThinking([id].filter(x => (E.w.agents[x].controller || {}).type !== 'bot'));
          const r = await this.decide(id, o).catch(e => ({ decision: { action: { do: 'wait' } }, meta: { error: String(e && e.message || e) } }));
          if (gen !== this.gen) return;
          this.applyAging(E, [r]);
          if (!E.w.meta.ended) {
            this.app.beginAct(); try { E.act(id, r.decision, Object.assign({ order: k }, r.meta)); } finally { this.app.endAct(); }
          }
        }
        this.app.onThinking([]);
      }
      E.endTick();
    } catch (e) { console.error(e); this.app.toast('Tick error: ' + e.message); }
    finally {
      if (gen === this.gen) { this.busy = false; this.app.onThinking([]); this.app.onBusy(false); this.app.afterTick(); }
    }
  }
  async run() {
    if (this.running) return; this.running = true; this.app.onRunState(true);
    while (this.running) { const t0 = performance.now(); await this.step(); if (!this.running) break; await sleep(Math.max(30, this.delay - (performance.now() - t0))); }
  }
  stop() { this.running = false; this.app.onRunState(false); }
}
;
