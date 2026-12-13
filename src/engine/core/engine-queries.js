// queries
// Derived from the EN-10.3.1 single-file build.

import { CHANNELS } from './constants.js';
import { Engine } from './engine.js';
import { normMind } from './spec.js';
import { hasOwn } from './../util/index.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- queries -----

  get(id) { const w = this.w; return w.entities[id] || w.agents[id] || w.doors[id] || w.rooms[id] || null; },
  kindOf(x) { if (!x || !x.id) return null; const w = this.w; if (w.entities[x.id] === x) return 'entity'; if (w.agents[x.id] === x) return 'agent'; if (w.doors[x.id] === x) return 'door'; if (w.rooms[x.id] === x) return 'room'; return null; },
  roomOf(x) {
    if (!x) return null; if (typeof x === 'string') x = this.get(x); if (!x) return null;
    const k = this.kindOf(x);
    if (k === 'agent') return x.room; if (k === 'room') return x.id; if (k === 'door') return x.a;
    if (x.holder) { const h = this.w.agents[x.holder]; return h ? h.room : null; }
    return x.room || null;
  },
  inventory(aid) { return Object.values(this.w.entities).filter(e => e.holder === aid); },
  entitiesIn(roomId, includeHeld = true) { return Object.values(this.w.entities).filter(e => (includeHeld ? this.roomOf(e) === roomId : (!e.holder && e.room === roomId))); },
  agentsIn(roomId) { return Object.values(this.w.agents).filter(a => a.active && a.room === roomId); },
  doorsOf(roomId, includeHidden) { return Object.values(this.w.doors).filter(d => (d.a === roomId || d.b === roomId) && (includeHidden || !d.hidden)); },
  other(d, roomId) { return d.a === roomId ? d.b : d.a; },
  emitsLight(e) { const p = e.props || {}; if (!p.luminous) return false; return p.switchable ? !!p.on : true; },
  isLit(roomId) { const r = this.w.rooms[roomId]; if (!r) return false; if ((r.light == null ? 1 : r.light) >= 0.5) return true; return this.entitiesIn(roomId).some(e => this.emitsLight(e)); },
  canSee(agent, e) { if (!e || (e.props && e.props.hidden)) return false; if (e.holder === agent.id) return true; if (this.roomOf(e) !== agent.room) return false; return this.isLit(agent.room) || this.emitsLight(e); },
  agentVisible(viewer, o) { if (o.room !== viewer.room) return false; return this.isLit(o.room) || this.inventory(o.id).some(e => this.emitsLight(e)); },
  mind(id) { return this.w.minds[id] || (this.w.minds[id] = normMind()); },
  knowsRoom(aid, rid) { return hasOwn(this.mind(aid).visited, rid); },
  activeAgents() { return Object.values(this.w.agents).filter(a => a.active).map(a => a.id).sort(); },
  mindView(aid) { const m = this.mind(aid); return { notes: m.notes.map(n => n.text), visited: Object.keys(m.visited), met: Object.keys(m.met), lastThink: m.lastThink, prevThink: m.prevThink, lastPredict: m.lastPredict }; },
  // Precedence: meta.memory.<field> when defined; otherwise the legacy key
  // (meta.recentTurns / meta.maxNotes / meta.evidenceMemory); otherwise nothing is
  // restricted. null = unlimited, 0 = off.
  //   recentTurns / maxNotes   the memory channels between turns (recent actions / notes)
  //   claims                   whether the agent's belief declarations are in the payload
  //   evidenceMemory           N >= 1 exposes the last N pieces of evidence as an explicit
  //                            channel; 0 = off; null = every evidence record
  //   maxBeliefsPerTurn        belief declarations accepted in one turn (null = all)
  //   maxEvidenceIds           evidence ids a mind remembers for citation (null = all)
  //   maxChat                  chat messages kept for an LLM controller (null = all)
  memCfg() {
    const m = this.w.meta || {};
    const c = (m.memory && typeof m.memory === 'object') ? m.memory : {};
    const cap = (v, legacy) => {
      const raw = v !== undefined ? v : legacy;
      if (raw == null || raw === false || raw === 'off') return null;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
    };
    return {
      recentTurns: cap(c.recentTurns, m.recentTurns),
      maxNotes: cap(c.maxNotes, m.maxNotes),
      claims: c.claims !== false,
      evidenceMemory: cap(c.evidenceMemory, m.evidenceMemory),
      maxBeliefsPerTurn: cap(c.maxBeliefsPerTurn),
      maxEvidenceIds: cap(c.maxEvidenceIds),
      maxChat: cap(c.maxChat)
    };
  },
  _knowledgeView(aid) {
    const cfg = this.memCfg(), k = this.mind(aid).knowledge || {}, out = {};
    if (cfg.claims) out.claims = (k.claims || []).map(c => ({ id: c.id, statement: c.statement, confidence: c.confidence, origin: c.origin, evidence: c.evidence || [], status: c.status || 'valid' }));
    if (cfg.evidenceMemory == null) out.evidence = (k.evidence || []).map(e => ({ id: e.id, text: e.text, tick: e.tick }));
    else if (cfg.evidenceMemory > 0) out.evidence = (k.evidence || []).slice(-cfg.evidenceMemory).map(e => ({ id: e.id, text: e.text, tick: e.tick }));
    return out;
  },
  // A verb is a communication channel when it is built in (say, shout, whisper, write)
  // or when the scenario declares it in meta.channels (a switch for that verb).
  isChannel(verb, aid) {
    if (CHANNELS.includes(verb)) return true;
    const ch = aid ? this.channelsFor(aid) : this.w.meta.channels;
    return !!(ch && typeof ch === 'object' && Object.prototype.hasOwnProperty.call(ch, verb));
  },
  _queueWarning(aid, text) {
    const m = this.mind(aid);
    if (!m.warnings) m.warnings = [];
    m.warnings.push(String(text));
    this.log.knowledge.push({ agent: aid, op: 'warning', tick: this.w.meta.tick, text: String(text) });
  }
}));
