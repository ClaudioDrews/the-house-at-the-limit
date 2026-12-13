// events / perception
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './engine.js';
import { clone, dict } from './../util/index.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- events / perception -----

  // State mutation counter (P0/2.1): distinguish a rule firing from a world change.
  _mut(path, before, after) { this.stateMutations = (this.stateMutations || 0) + 1; if (this.mutLog) this.mutLog.push({ path: String(path), before, after }); },
  // state_deltas of the causal record (what actually changed with the action).
  stateFingerprint() {
    const f = { vars: dict(), entities: dict(), rooms: dict(), doors: dict(), agents: dict() };
    for (const k in this.w.vars) f.vars[k] = clone(this.w.vars[k]);
    for (const id in this.w.entities) { const e = this.w.entities[id]; f.entities[id] = { room: e.room || null, holder: e.holder || null, props: clone(e.props || {}), text: e.text == null ? null : String(e.text) }; }
    for (const id in this.w.rooms) { const r = this.w.rooms[id]; f.rooms[id] = { lit: r.lit == null ? null : !!r.lit, props: clone(r.props || {}) }; }
    for (const id in this.w.doors) f.doors[id] = { state: this.w.doors[id].state || null };
    for (const id in this.w.agents) f.agents[id] = { room: this.w.agents[id].room };
    return f;
  },
  diffFingerprint(before, after) {
    const out = [];
    const cmp = (scope, id, path, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ scope, id, path, old_value: a === undefined ? null : a, new_value: b === undefined ? null : b }); };
    for (const scope of ['vars', 'entities', 'rooms', 'doors', 'agents']) {
      const A = before[scope] || {}, B = after[scope] || {};
      const ids = new Set([...Object.keys(A), ...Object.keys(B)]);
      for (const id of ids) {
        const a = A[id], b = B[id];
        if (a === undefined || b === undefined) { cmp(scope, id, '*', a === undefined ? null : a, b === undefined ? null : b); continue; }
        for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
          const av = a ? a[k] : undefined, bv = b ? b[k] : undefined;
          if (JSON.stringify(av) !== JSON.stringify(bv)) out.push({ scope, id, path: k, old_value: av === undefined ? null : av, new_value: bv === undefined ? null : bv });
        }
      }
    }
    return out;
  },
  event(ev) { ev.seq = ++this.seq; ev.tick = this.w.meta.tick; this.log.events.push(ev); this._notify('event', ev); return ev; },
  personal(agent, kind, text) {
    const entry = { seq: this.log.personal.length + 1, tick: this.w.meta.tick, agent, kind, text: String(text) };
    this.log.personal.push(entry);
    this._notify('personal', entry);
  },
  _evidence(aid, kind, source, text) {
    const k = this.mind(aid).knowledge; const tick = this.w.meta.tick;
    const serial = k.nextId = (Number(k.nextId) || 0) + 1;
    const item = { id: 'evidence-' + aid + '-' + serial, tick, kind, source, text: this.lim('evidenceChars', text) };
    k.evidence.push(item); this.log.knowledge.push({ agent: aid, op: 'evidence', ...clone(item) });
    const cfg = this.memCfg();
    if (cfg.maxNotes != null) k.evidence = k.evidence.slice(-Math.max(1, cfg.maxNotes));
    // EN-10.2.3: every evidence ID received since the last memory wipe
    // stays valid for citation (not only the ones of the last observation).
    if (!Array.isArray(k.evidenceIds)) k.evidenceIds = [];
    if (!k.evidenceIds.includes(item.id)) { k.evidenceIds.push(item.id); if (cfg.maxEvidenceIds != null && k.evidenceIds.length > cfg.maxEvidenceIds) k.evidenceIds.splice(0, k.evidenceIds.length - cfg.maxEvidenceIds); }
    return item.id;
  },
  // Status: 'valid' | 'evidence_missing' | 'malformed'.
  _declareBeliefs(aid, beliefs) {
    if (!Array.isArray(beliefs)) return;
    const k = this.mind(aid).knowledge;
    const cfg = this.memCfg();
    const known = new Set(k.evidenceIds || []);   // ids valid since the last memory wipe
    for (const b of (cfg.maxBeliefsPerTurn == null ? beliefs : beliefs.slice(0, cfg.maxBeliefsPerTurn))) {
      const malformed = !b || typeof b !== 'object' || typeof b.id !== 'string' || !/^[a-zA-Z0-9_-]{1,60}$/.test(b.id) || typeof b.statement !== 'string' || !b.statement.trim() || !Number.isFinite(b.confidence) || b.confidence < 0 || b.confidence > 1 || !Array.isArray(b.evidence);
      if (malformed) {
        this.log.knowledge.push({ agent: aid, op: 'declaration', status: 'malformed', tick: this.w.meta.tick, raw: clone(b) });
        this._queueWarning(aid, 'A belief declaration was malformed (id, statement, confidence 0..1 and an evidence array are required) and was not recorded as a valid claim.');
        continue;
      }
      const cited = [...new Set(b.evidence)];
      const missing = cited.filter(id => !known.has(id));
      const status = missing.length ? 'evidence_missing' : 'valid';
      const claim = { id: b.id, statement: this.lim('beliefChars', b.statement), confidence: b.confidence, evidence: cited, tick: this.w.meta.tick, source: 'self-declaration', status,
        origin: ['inference','hypothesis','direct_observation','communication'].includes(b.origin) ? b.origin : (b.evidence.length ? 'inference' : 'hypothesis') };
      k.claims = k.claims.filter(c => c.id !== claim.id).concat([claim]);
      if (cfg.maxNotes != null) k.claims = k.claims.slice(-Math.max(1, cfg.maxNotes));
      // EN-10.2.4 (#11): raw = what the agent declared; interpreted = what the verifier
      this.log.knowledge.push({ agent: aid, op: 'declaration', ...clone(claim),
        raw: { statement: String(b.statement), evidence: cited.slice(), confidence: b.confidence, origin: b.origin == null ? null : String(b.origin) },
        interpreted: { status, resolved_at: this.w.meta.tick, missing_evidence: missing.slice() } });
      if (missing.length) {
        this.log.knowledge.push({ agent: aid, op: 'confabulation', tick: this.w.meta.tick, claim: claim.id, missing });
        this._queueWarning(aid, 'You cited evidence that does not exist (' + missing.join(', ') + '). The claim was recorded with status evidence_missing.');
      }
    }
  },
  perceive(aid, text, kind = 'notice') {
    this.personal(aid, kind, text);
    const m = this.mind(aid); m.inbox.push({ t: this.w.meta.tick, kind, text: String(text) });
    const ev = this._evidence(aid, kind, kind === 'whisper' || kind === 'speech' ? 'communication' : kind === 'move' || kind === 'sound' ? 'direct_observation' : 'received perception', text);
    m.inbox[m.inbox.length - 1].ev = ev;   // EN-10.2.3: the ID travels with the line
    const inboxCap = this.limits().maxInbox;
    if (inboxCap != null && m.inbox.length > inboxCap) m.inbox.splice(0, m.inbox.length - inboxCap);
  },
  _deliver(agent, text, c) { if (c && c.st.inAction && agent.id === c.st.actorId) c.st.out.push(text); else this.perceive(agent.id, text); },
  _addNote(aid, text, src) {
    const m = this.mind(aid), max = this.memCfg().maxNotes, tick = this.w.meta.tick;
    text = this.lim('noteChars', String(text).trim()); if (!text) return;
    m.notes.push({ t: tick, text, src });
    this.log.memory.push({ tick, agent: aid, op: 'note', text, src });
    if (max != null) while (m.notes.length > max) { const n = m.notes.shift(); this.log.memory.push({ tick, agent: aid, op: 'overflow', text: n.text, src: n.src }); }
  },
  propagate(origin, loud, text, opt = {},
 c = null) {
    const dist = { [origin]: 0 }, via = {}; const q = [origin];
    while (q.length) {
      const r = q.shift();
      for (const d of this.doorsOf(r)) {
        const o = this.other(d, r); const nd = dist[r] + (d.state === 'closed' || d.state === 'locked' ? 2 : 1);
        if (nd < loud && (dist[o] === undefined || nd < dist[o])) { dist[o] = nd; via[o] = r; q.push(o); }
      }
    }
    const heard = [];
    for (const rid in dist) {
      const dd = dist[rid];
      for (const a of this.agentsIn(rid)) {
        if (opt.exclude && opt.exclude.includes(a.id)) continue;
        const from = via[rid];
        const dirName = dd === 0 ? '' : (this.knowsRoom(a.id, from) ? this.w.rooms[from].name : 'a neighbouring room');
        const margin = loud - dd;
        let msg;
        if (opt.fmt) msg = opt.fmt(a, dd, dirName, margin);
        else if (dd === 0) msg = text;
        else msg = margin >= 2 ? `From ${dirName} comes: ${opt.far || text}` : `You hear something muffled from ${dirName}.`;
        if (!msg) continue;
        if (opt.communication) this.perceive(a.id, msg, 'speech'); else if (c) this._deliver(a, msg, c); else this.perceive(a.id, msg, 'sound');
        heard.push(a.id);
      }
    }
    return heard;
  },
  _moveAgent(a, rid, how, viaDoor) {
    const from = a.room; if (from === rid) return;
    for (const o of this.agentsIn(from)) if (o !== a && this.agentVisible(o, a))
      this.perceive(o.id, `${a.name} left${viaDoor ? ' toward ' + (this.knowsRoom(o.id, rid) ? this.w.rooms[rid].name : 'another room') : ''}.`, 'move');
    a.room = rid;
    for (const o of this.agentsIn(rid)) if (o !== a) {
      if (this.agentVisible(o, a)) this.perceive(o.id, `${a.name} came in${from ? ' from ' + (this.knowsRoom(o.id, from) ? this.w.rooms[from].name : 'another room') : ''}.`, 'move');
      else this.perceive(o.id, 'You hear footsteps entering the room.', 'move');
    }
    this.event({ type: 'move', actor: a.id, room: rid, from, door: viaDoor ? viaDoor.id : null, how });
  }
}));
