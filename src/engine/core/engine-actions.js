// actions
// Derived from the EN-10.3.1 single-file build.

import { interpretActionAnswer, summarizeAction } from './../agent/action.js';
import { SCHEMA_FIELDS, VERB_ALIASES } from './constants.js';
import { Engine } from './engine.js';
import { matchOn } from './spec.js';
import { VERBS } from './verbs.js';
import { Expr } from './../dsl/expression.js';
import { clone, norm, own, trunc } from './../util/index.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- actions -----

  // EN-10.2.4 (#1) Fase B: validacao da intencao contra o estado inicial do tick
  // (S_t), without mutating anything. Returns the status + the reason + the verb + the resolved target.
  validateIntent(aid, decision) {
    const a = this.w.agents[aid];
    if (!a || !a.active) return { status: 'absent', reason: 'agent inactive', verb: null, target: null };
    if (!decision || typeof decision !== 'object') return { status: 'invalid_precondition', reason: 'no action produced', verb: null, target: null };
    let action = decision.action;
    if (typeof action === 'string') { const extra = {}; for (const k of ['target', 'to', 'with', 'text', 'item']) if (decision[k] != null) extra[k] = decision[k]; action = Object.assign({ do: action }, extra); }
    if (!action && (decision.do || decision.verb)) action = decision;
    if (!action || typeof action !== 'object') return { status: 'invalid_precondition', reason: 'no action produced', verb: null, target: null };
    const probe = clone(action);
    let syntax = null;
    try { syntax = this._sanitizeAction(a, probe); } catch (e) { syntax = 'Action could not be parsed: ' + (e && e.message || e); }
    if (syntax) return { status: 'invalid_precondition', reason: String(syntax), verb: null, target: null };
    let verb = norm(probe.do || probe.verb || probe.type || probe.action || 'wait').replace(/ /g, '_') || 'wait';
    const alias = own(VERB_ALIASES, verb);
    if (alias && !own(this.verbsFor(aid), verb)) verb = alias;
    // The verb list is not closed: a verb the engine does not know is still an intention
    // (the world may or may not react to it), so it is validated like any other.
    if (this.isChannel(verb, aid) && this.channelsFor(aid)?.[verb] === false) return { status: 'invalid_precondition', reason: 'This communication channel is closed.', verb, target: null };
    const meeting = this.meetingFor(aid);
    if (meeting) {
      if (verb === 'choose') {
        if (!meeting.rooms.includes(probe.to)) return { status: 'invalid_precondition', reason: 'Select a room from observation.meeting.', verb, target: null };
      } else if (!this.isChannel(verb, aid) && verb !== 'wait') {
        return { status: 'invalid_precondition', reason: 'During the meeting round, submit choose with a room id.', verb, target: null };
      }
    }
    // scope: the target must exist and be perceivable by this agent (S_t)
    const tref = probe.target != null ? probe.target : (probe.object != null ? probe.object : probe.thing);
    let targetId = null;
    if (tref != null && tref !== '') {
      const t = this.findThing(a, tref, { self: true });
      if (!t) return { status: 'invalid_precondition', reason: 'No object called "' + trunc(tref, 40) + '" here.', verb, target: null };
      targetId = t.id;
    }
    const iref = probe.with != null ? probe.with : (probe.item != null ? probe.item : probe.using);
    if (iref != null && iref !== '') {
      const it = this.findThing(a, iref, { doors: false });
      if (!it) return { status: 'invalid_precondition', reason: 'No object called "' + trunc(iref, 40) + '" here.', verb, target: targetId };
    }
    return { status: 'valid', reason: null, verb, target: targetId, action: probe };
  },
  // With no declared policy the engine preserves the legacy behaviour.
  conflictPolicy() {
    const p = (this.w.meta && this.w.meta.conflictPolicy) || null;
    if (!p) return null;
    if (typeof p === 'string') return { policy: p };
    if (typeof p !== 'object') return null;
    const pol = String(p.policy || 'priority');
    return Object.assign({}, p, { policy: ['priority', 'split', 'fail_both', 'random'].includes(pol) ? pol : 'priority' });
  },
  _conflictResource(entry) {
    const v = entry.validation || {}, act = v.action || {}, verb = v.verb;
    if (!verb) return null;
    if (verb === 'take' || verb === 'pick' || verb === 'grab' || verb === 'pick_up' || verb === 'give' || verb === 'hand') {
      if (v.target) return { key: 'entity:' + v.target, kind: 'exclusive', verb };
      return null;
    }
    if (verb === 'open' || verb === 'close' || verb === 'lock' || verb === 'unlock') {
      if (v.target) return { key: 'door:' + v.target, kind: 'exclusive', verb };
      return null;
    }
    if (verb === 'move' || verb === 'go' || verb === 'walk' || verb === 'enter') {
      if (act.to) return { key: 'room:' + act.to, kind: 'shared', verb };
      return null;
    }
    if (this.isChannel(verb, entry.agent)) return { key: 'channel:' + verb + ':' + (entry.room || ''), kind: 'shared', verb };
    return null;
  },
  // Politicas: priority | split | fail_both | random (rng('conflict', tick, id)).
  resolveConflicts(entries) {
    const out = new Map();
    const pol = this.conflictPolicy();
    if (!pol) return out;                       // no declared policy: the legacy behaviour
    const includeShared = pol.includeShared === true;
    const groups = Object.create(null);
    for (const e of (entries || [])) {
      if (!e || !e.validation || e.validation.status !== 'valid') continue;
      const res = this._conflictResource(e);
      if (!res) continue;
      if (res.kind === 'shared' && !includeShared) continue;
      (groups[res.key] = groups[res.key] || []).push({ e, res });
    }
    const tick = this.w.meta.tick;
    for (const key in groups) {
      const g = groups[key];
      if (g.length < 2) continue;
      const byVerb = (pol.byVerb && typeof pol.byVerb === 'object') ? pol.byVerb : null;
      const policy = own(byVerb, g[0].res.verb) || pol.policy || 'priority';
      const mark = (x, status, reason) => out.set(x.e.agent, { status, reason, policy, conflict: key, kind: x.res.kind });
      if (policy === 'fail_both') {
        for (const x of g) mark(x, 'conflict_lost', 'Conflict policy fail_both on ' + key);
      } else if (policy === 'split') {
        for (const x of g) mark(x, 'conflict_won', 'Conflict policy split on ' + key);
      } else if (policy === 'random') {
        const r = this.domainRng('conflict', tick, key);
        const idx = Math.floor(r.next() * g.length);
        g.forEach((x, i) => mark(x, i === idx ? 'conflict_won' : 'conflict_lost', 'Conflict resolved by rng(conflict) on ' + key));
      } else {
        const order = g.map(x => (x.e.order == null ? 999 : x.e.order));
        let win = 0; for (let i = 1; i < g.length; i++) if (order[i] < order[win]) win = i;
        g.forEach((x, i) => mark(x, i === win ? 'conflict_won' : 'conflict_lost', 'Conflict policy priority on ' + key));
      }
    }
    return out;
  },
  act(aid, decision, meta = {},
) {
    const a = this.w.agents[aid]; if (!a || !a.active) return null;
    const m = this.mind(aid); const tick = this.w.meta.tick;
    // EN-10.2.3 — absent decision (timeout or transport failure): nothing happens in the
    // world, the turn is recorded as absent and stays out of the denominators.
    // EN-10.2.4 (#3): the explicit status of the decision. No failing with {do:"wait"}:
    // an operational failure becomes an absent decision, with the typed reason.
    const dStatus = (meta && meta.decisionStatus) || 'executed';
    // EN-10.2.4 (#1): the loser of a conflict is NOT an absent decision — it is a
    // valid decision that was not executed. This branch comes before the absent one.
    if (meta && meta.conflict && meta.conflict.status === 'conflict_lost') {
      const reason = String(meta.conflict.reason || 'Conflict lost.');
      const v = meta.validation || {};
      const rec = { id: this.log.decisions.length + 1, tick, agent: aid, name: a.name, controller: a.controller.type, model: a.model,
        resolved_target: v.target || null, order: meta.order == null ? null : meta.order, think: null, plan: null, predict: null, confidence: null, note: null,
        action: v.action ? clone(v.action) : null, raw_action: v.action ? clone(v.action) : null,
        verb: v.verb || null, room: a.room,
        status: 'blocked', absent: false, decision_status: 'executed',
        conflict: meta.conflict.conflict || null, conflict_policy: meta.conflict.policy || null,
        result: reason, error: null, latency_ms: (meta && meta.latency) || null, llm_call: (meta && meta.llmCall) || null };
      this.log.decisions.push(rec);
      this.personal(aid, 'action blocked', reason);
      this.event({ type: 'action_blocked', actor: aid, text: reason, conflict: rec.conflict });
      this.log.causal.push({ id: this.log.causal.length + 1, tick, agent: aid, action_id: rec.id,
        intent: { verb: v.verb || null, args: v.action ? clone(v.action) : null, raw: null },
        validation: { status: 'conflict_lost', reason, phase: 'B', against_state: 'S_t' },
        execution: { verb: v.verb || null, status: 'not_executed', text: null },
        state_deltas: [], outcome: { text: reason }, caused_by: [], conflict: meta.conflict });
      return rec;
    }
    if (decision == null || (meta && meta.absent) || dStatus !== 'executed') {
      const rec = { id: this.log.decisions.length + 1, tick, agent: aid, name: a.name, controller: a.controller.type, model: a.model,
        resolved_target: null, order: meta && meta.order != null ? meta.order : null, think: null, plan: null, predict: null, confidence: null, note: null,
        action: null, status: 'absent', absent: true, decision_status: dStatus,
        result: (meta && meta.error) ? String(meta.error) : 'no decision produced',
        error: (meta && meta.error) ? String(meta.error) : null,
        latency_ms: (meta && meta.latency) || null, llm_call: (meta && meta.llmCall) || null };
      this.log.decisions.push(rec);
      this.personal(aid, 'absent decision', rec.result);
      this.event({ type: 'absent_decision', actor: aid, text: rec.result });
      // EN-10.2.4 (#2): the causal record also exists for the turn without execution
      this.log.causal.push({ id: this.log.causal.length + 1, tick, agent: aid, action_id: rec.id,
        intent: { verb: null, args: null, raw: null },
        validation: { status: dStatus === 'executed' ? 'absent' : dStatus, reason: rec.result },
        execution: { verb: null, status: 'not_executed', text: null },
        state_deltas: [], outcome: { text: rec.result }, caused_by: [] });
      return rec;
    }
    decision = decision && typeof decision === 'object' ? decision : { action: { do: 'wait' } };
    // EN-10.2.4 (#4): the fields are read through the output key (renameable).
    const FK = this.fieldKeys(aid);
    const dv = f => (FK[f] && decision[FK[f]] !== undefined) ? decision[FK[f]] : (f === 'think' ? decision.think : undefined);
    if (dv('think') != null) { m.prevThink = m.lastThink; m.lastThink = this.lim('thinkChars', dv('think')); }
    if (dv('predict') != null) m.lastPredict = this.lim('predictChars', dv('predict'));
    // EN-10.2.4 (#4): the declared rationale — its own field, separated from the
    // the internal reasoning ('think') and the native reasoning of the API (reasoning_trace).
    const rationale = dv('rationale');
    const rationaleLim = rationale == null ? null : this.lim('rationaleChars', rationale);
    if (rationaleLim != null) m.lastRationale = rationaleLim;
    // EN-10.2.3 (Part II.8): only the active fields of the schema (meta.prompt.fields)
    // change the world. A field that is off in the schema is not written.
    const activeFields = this.activeFields(aid);
    // A field the scenario declared itself (meta.prompt.fields): asked for in the schema,
    // kept as it arrived. It changes nothing in the world.
    const custom = {};
    for (const f of activeFields) if (!SCHEMA_FIELDS.includes(f) && decision[f] !== undefined) custom[f] = clone(decision[f]);
    if (Array.isArray(dv('forget')) && dv('forget').length && activeFields.includes('forget')) {
      const idx = new Set(dv('forget').map(Number));
      const removed = m.notes.filter((n, i) => idx.has(i));
      m.notes = m.notes.filter((n, i) => !idx.has(i));
      removed.forEach(n => this.log.memory.push({ tick, agent: aid, op: 'forget', text: n.text, src: n.src }));
    }
    this._declareBeliefs(aid, decision.beliefs);
    if (dv('note') != null && String(dv('note')).trim() && activeFields.includes('note')) this._addNote(aid, String(dv('note')), 'self');
    let action = decision.action;
    if (typeof action === 'string') { const extra = {}; for (const k of ['target', 'to', 'with', 'text', 'item']) if (decision[k] != null) extra[k] = decision[k]; action = Object.assign({ do: action }, extra); }
    if (!action && (decision.do || decision.verb)) action = decision;
    if (!action || typeof action !== 'object') action = { do: 'wait' };
    const rawAction = clone(decision.action) || null;   // camada 1: o que o modelo devolveu
    if (dv('think')) this.personal(aid,'declared plan',dv('think'));
    if (dv('predict')) this.personal(aid,'prediction',dv('predict'));
    if (rationale != null && String(rationale).trim()) this.personal(aid,'declared rationale',String(rationale));
    // EN-10.2.4 (#2): capture of the state before/after for the state_deltas + the fired rules
    const fpBefore = this.stateFingerprint();
    const firedRules = []; this._firedRules = firedRules;
    let res;
    try { res = this.perform(a, action, decision.forecast || (action && action.forecast) || null, decision.forecasts || (action && action.forecasts) || null); }
    catch (e) { res = { verb: String(action.do || '?'), status: 'error', text: 'Engine error: ' + e.message }; this.event({ type: 'error', actor: aid, text: e.message }); }
    finally { this._firedRules = null; }
    const stateDeltas = this.diffFingerprint(fpBefore, this.stateFingerprint());
    m.lastResult = { tick, action: summarizeAction(action), intent: rawAction || clone(action),
      resolved_verb: res.verb, target: res.target || null, status: res.status, text: res.text };
    m.lastResult.evidence = this._evidence(aid, 'result', 'direct_observation', (res.verb || 'act') + ': ' + (res.text || ''));
    m.history.push(m.lastResult);
    const histCap = this.limits().maxHistory;
    if (histCap != null && m.history.length > histCap) m.history.splice(0, m.history.length - histCap);
    if (meta.error) a.stats.errors++;
    const rec = {
      id: this.log.decisions.length + 1, tick, agent: aid, name: a.name, controller: a.controller.type, model: a.model,
      resolved_target: res.target || null, order: meta.order == null ? null : meta.order, think: dv('think') == null ? null : String(dv('think')),
      // EN-10.2.4 (#4): the declared rationale, in its own field (already truncated)
      rationale: rationaleLim == null ? null : String(rationaleLim),
      plan: decision.plan == null ? null : String(decision.plan),
      raw_action: rawAction, normalized_action: clone(action), joint: false,
      predict: decision.predict == null ? null : String(decision.predict),
      confidence: decision.confidence == null || isNaN(Number(decision.confidence)) ? null : Number(decision.confidence),
      note: decision.note == null ? null : String(decision.note), forget: decision.forget || null,
      action, verb: res.verb, status: res.status, result: res.text, room: a.room,
      architecture: meta.architecture || null, architecture_calls: meta.calls || null, tool_trace: meta.tools || null,
      error: meta.error || null, latency_ms: meta.latency == null ? null : meta.latency, llm_call: meta.llmCall || null,
      // EN-10.2.4 (#3): the status of the decision (executed | semantic_invalid | parse_error | ...)
      decision_status: res.status === 'invalid_syntax' ? 'semantic_invalid' : 'executed',
      // EN-10.2.4 (#11): bruto x interpretado da acao (ex.: "Four." -> 4)
      raw_answer: interpretActionAnswer(action, this.tol.distributionSum)
    };
    if (Object.keys(custom).length) rec.custom = custom;
    this._evidence(aid, 'action result', 'own_action', res.text);
    this.personal(aid, res.status === 'ok' && ['say','shout','whisper'].includes(res.verb) ? 'own speech' : 'action result',res.text);
    this.log.decisions.push(rec);
    // EN-10.2.4 (#2): the causal record of the action
    // EN-10.2.4 (#1): when there is a Phase B, the recorded validation is the one made
    // against S_t (the same initial state of the tick), not the post-execution one.
    const preVal = (meta && meta.validation) ? meta.validation : null;
    this.log.causal.push({ id: this.log.causal.length + 1, tick, agent: aid, action_id: rec.id,
      intent: { verb: action.do || null, args: Object.assign({}, action), raw: rawAction },
      validation: preVal
        ? { status: preVal.status, reason: preVal.reason || null, phase: 'B', against_state: 'S_t' }
        : { status: (res.status === 'invalid_syntax') ? 'invalid_precondition' : 'valid', reason: (res.status === 'invalid_syntax') ? res.text : null, phase: 'B', against_state: 'S_t' },
      execution: { verb: res.verb || null, status: res.status || null, text: res.text || null },
      state_deltas: stateDeltas.map(d => Object.assign({}, d, { caused_by: firedRules.length ? firedRules.slice() : [] })),
      outcome: { text: res.text || null },
      caused_by: firedRules.slice(),
      interpreted: rec.raw_answer ? { answer: rec.raw_answer.interpreted } : null });
    if (this.tickBuf) this.tickBuf.actors.push({ agent: aid, verb: res.verb, status: res.status, text: res.text,
      target: res.target || null, group: res.target || (action && action.to) || null, room: a.room, order: meta.order, decId: rec.id });
    this._notify('decision', rec);
    return res;
  },
  // when that object exists in the room. Communication and free text are never split.
  _sanitizeAction(agent, action) {
    if (!action || typeof action !== 'object') return null;
    const raw = action.do != null ? String(action.do) : (action.verb != null ? String(action.verb) : null);
    if (raw == null || !/\s/.test(raw)) return null;
    const parts = norm(raw).trim().split(/\s+/); const first = parts[0], rest = parts.slice(1).join(' ');
    if (!rest) return null;
    if (this.isChannel(first, agent.id) || first === 'think' || first === 'predict' || first === 'note' || first === 'wait' || action.text != null) return null;
    const known = own(VERBS, first) || own(VERB_ALIASES, first) || own(this.verbsFor(agent.id), first);
    if (!known) return this.msgText('unknownCommand', 'Command not understood: "' + trunc(raw, 60) + '". Use {"do":"<verb>","target":"<object id>"}. Use a verb from the prompt and an object id from observation.affordances.', { raw: trunc(raw, 60) });
    const t = this.findThing(agent, rest, { self: true, agents: false, doors: false });
    if (!t) return this.msgText('noObject', 'No object called "' + trunc(rest, 40) + '" here. Use an id from observation.affordances, e.g. {"do":"' + first + '","target":"<id>"}.', { ref: trunc(rest, 40), verb: first });
    action.do = first; action.target = t.id;
    return null;
  },
  perform(agent, action, forecast, forecastList) {
    const syntax = this._sanitizeAction(agent, action);
    if (syntax) {
      const c0 = this.ctx({ actor: agent, room: this.w.rooms[agent.room], inAction: true, event: { type: 'invalid' } });
      return this._result(agent, norm(String(action.do || '?')).replace(/ /g, '_'), action, c0, { status: 'invalid_syntax', text: syntax });
    }
    let verb = norm(action.do || action.verb || action.type || action.action || 'wait').replace(/ /g, '_') || 'wait';
    const alias = own(VERB_ALIASES, verb);
    if (alias && !own(this.verbsFor(agent.id), verb)) verb = alias;
    // Opt-in (default off): when meta.prompt.baseVerbs is an array, the base verbs it does not list are not offered
    // to the agent, so they are treated like any unknown verb (the prompt then tells the truth).
    const pcBV = this.w.meta && this.w.meta.prompt && this.w.meta.prompt.baseVerbs;
    const builtin = own(VERBS, verb);
    const h = (Array.isArray(pcBV) && builtin && !own(this.verbsFor(agent.id), verb)
      && !pcBV.some(x => String(x && typeof x === 'object' ? x.name : x) === verb)) ? undefined : builtin;
    const c = this.ctx({ actor: agent, room: this.w.rooms[agent.room], inAction: true, event: { type: verb, verb, args: clone(action) } });
    const blocked = text => this._result(agent, verb, action, c, {status:'blocked', text});
    if (this.isChannel(verb, agent.id) && this.channelsFor(agent.id)?.[verb] === false) return blocked('This communication channel is closed.');
    if (verb === "research") { const res = this.researchPerform(agent, action, c); return this._result(agent, verb, action, c, res || {status:"fail",text:"Invalid research action."}); }
    const meeting = this.meetingFor(agent.id);
    if (meeting) {
      if (verb === 'choose') {
        if (!meeting.rooms.includes(action.to)) return blocked('Select a room from observation.meeting.');
        (meeting.episode ? this._epSealedFor(meeting.episode) : this.sealed).set(agent.id, action.to);
        return this._result(agent, verb, action, c, {status:'ok', text:'Choice sealed: ' + this.w.rooms[action.to].name});
      }
      if (!this.isChannel(verb, agent.id) && verb !== 'wait') return blocked('During the meeting round, submit choose with a room id.');
    }
    const pre = h && h.prep ? h.prep.call(this, agent, action, c) : this._genericPrep(agent, action, c);
    if (pre) return this._result(agent, verb, action, c, { status: 'fail', text: pre });
    const questions = (this.forecastsFor(agent.id) || []).filter(q => q.verb === verb);
    // EN-10.2.3 (Part II.9): several forecasts per verb/target pair. The "required" ones
    // (default true) must be answered; the optional ones are accepted if they come.
    const matching = questions.filter(q => q.target === c.scope.target?.id);
    const question = matching[0] || null;
    const item = c.scope.item;
    if (item && (questions.some(q => q.target === item.id) ||
        (question && item.rules?.some(r => r.enabled !== false && matchOn(r.on, verb))))) {
      return blocked('Test each forecasted object in a separate action.');
    }
    const records = [];
    if (matching.length) {
      const answers = [];
      const pushAnswer = (f) => { if (f && typeof f.id === 'string' && f.id.trim()) answers.push({ id: f.id.trim(), p: f.p }); };
      pushAnswer(forecast);
      if (Array.isArray(forecastList)) forecastList.forEach(pushAnswer);
      const seen = new Set(); const given = [];
      for (const ans of answers) { const k = ans.id.toLowerCase(); if (seen.has(k)) continue; seen.add(k); given.push(ans); }
      const required = matching.filter(q => q.required !== false);
      const missing = required.filter(q => !seen.has(q.id.trim().toLowerCase()));
      if (missing.length) return blocked('Supply forecast {id:"' + missing[0].id + '",p:0..1} before acting.');
      for (const ans of given) if (!Number.isFinite(ans.p) || ans.p < 0 || ans.p > 1) return blocked('Forecast p must be a number between 0 and 1.');
      for (const q of matching) {
        const g = given.find(x => x.id.toLowerCase() === q.id.trim().toLowerCase());
        if (!g) continue;
        const rec = {tick:this.w.meta.tick, agent:agent.id, action_id:this.log.decisions.length+1, id:q.id, p:g.p, outcome:null, brier:null};
        this.log.forecasts.push(rec); records.push(rec);
        this.personal(agent.id,'forecast', q.question + '  ' + Math.round(g.p*100) + '%');
      }
    }
    this.fire('before:' + verb, c);
    if (c.st.cancelled) return blocked(c.st.reason || 'Something stops you.');
    let base = h ? h.run.call(this, agent, action, c) : { status: 'none', soft: true, text: null };
    if (base.status === 'fail' && !base.soft) return this._result(agent, verb, action, c, base);
    const fired = this.fire(verb, c);
    if (base.soft && base.status !== 'ok') base = fired > 0 ? { status: 'ok', text: null } : { status: base.status === 'fail' ? 'fail' : 'none', text: base.text || (h ? this.msgText('nothingHappens', 'Nothing happens.', { verb }) : this.msgText('nothingReacted', `Nothing happens (nothing reacted to "${verb}").`, { verb })) };
    if (records.length && base.status === 'ok') {
      for (const rec of records) {
        const q = matching.find(x => x.id === rec.id) || question;
        if (!q) continue;
        rec.outcome = Expr.truthy(Expr.evaluate(q.outcome,c));
        rec.brier = (rec.p - Number(rec.outcome)) ** 2;
        c.st.out.push('Forecast: ' + Math.round(rec.p*100) + '% · outcome ' + (rec.outcome?'YES':'NO') + ' · Brier ' + rec.brier.toFixed(3));
      }
    }
    return this._result(agent, verb, action, c, base);
  },
  _result(agent, verb, action, c, base) {
    const texts = []; if (base.text) texts.push(base.text); texts.push(...c.st.out);
    const res = { verb, status: base.status || 'ok', text: texts.join(' ').trim() || (base.status === 'ok' ? 'Done.' : 'Nothing happens.'), target: c.scope.target ? c.scope.target.id : null, item: c.scope.item ? c.scope.item.id : null };
    agent.stats.actions++;
    this.event({ type: 'action', actor: agent.id, verb, target: res.target, item: res.item, room: agent.room, status: res.status, text: res.text });
    return res;
  },
  _genericPrep(agent, action, c, needTarget) {
    const tref = action.target != null ? action.target : (action.object != null ? action.object : action.thing);
    if (tref != null && tref !== '') { const t = this.findThing(agent, tref, { self: true }); if (!t) return this._notFound(agent, tref); c.scope.target = t; }
    else if (needTarget) return this.msgText('needTarget', 'Action without a target: provide "target" (the id of something you perceive).');
    const iref = action.with != null ? action.with : (action.item != null ? action.item : action.using);
    if (iref != null && iref !== '') { const it = this.findThing(agent, iref, { doors: false }); if (!it) return this._notFound(agent, iref); c.scope.item = it; }
    const text = action.text != null ? action.text : (action.message != null ? action.message : action.content);
    if (text != null) c.scope.event.text = this.lim('actionTextChars', text);
    if (action.to != null) c.scope.event.to = action.to;
    return null;
  }
}));
