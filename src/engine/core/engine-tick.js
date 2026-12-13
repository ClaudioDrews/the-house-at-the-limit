// tick cycle
// Derived from the EN-10.3.1 single-file build.

import { RNG } from './constants.js';
import { Engine } from './engine.js';
import { matchOn } from './spec.js';
import { deriveRng, hashStr } from './../util/index.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- tick cycle -----

  beginTick() {
    // The engine refuses to run a vision controller whose frame size is not declared (decision D10):
    // nothing happens in the tick until the user specifies it.
    const pf = this.preflight();
    if (pf.refusals.length) throw new Error('The engine refuses to run: the size of the vision frame is not declared for ' + pf.refusals.map(r => r.agent + ' (' + r.mode + ')').join(', ') + '. Declare controller.architectureLimits.frameSize.');
    // EN-10.2.4 (#6): the per-domain streams are recreated on every tick
    this._rngCache = {}; this.recordCheckpoint(); this.sealed.clear(); this.w.meta.tick++; this.effectBudget = 0; this.tickBuf = { actors: [], rules: [] }; this._episodesBegin(); this._runScript(); this.researchBegin(); this._notify('tick_begin', this.w.meta.tick); },
  _runScript() {
    const m = this.w.meta; if (!Array.isArray(m.script) || !m.script.length) return;
    const fired = m.scriptFired || (m.scriptFired = []);
    m.script.forEach((s, i) => {
      if (fired.includes(i) || !(Number(s.at) <= m.tick)) return;
      fired.push(i);
      const c = this.ctx({ room: s.room ? this.w.rooms[s.room] || null : null, event: { type: 'script', index: i } });
      this.event({ type: 'script', index: i, room: s.room || null, text: s.note || ('script entry ' + i + ' (at ' + s.at + ')') });
      try { this.runEffects(s.do, c, 0); } catch (e) { this.event({ type: 'error', text: 'script[' + i + ']: ' + e.message }); }
    });
  },
  endTick() {
    const tick = this.w.meta.tick;
    if (this.w.meta.meeting) this.resolveMeeting();
    const due = this.w.scheduled.filter(s => s.at <= tick);
    this.w.scheduled = this.w.scheduled.filter(s => s.at > tick);
    for (const s of due) {
      const c = this.ctx({ actor: this.w.agents[s.actor] || null, target: s.target ? this.get(s.target) : null, item: s.item ? this.get(s.item) : null, self: s.self ? this.get(s.self) : null, room: this.w.rooms[s.room] || null, event: s.event || {} });
      const epPrev = this._ruleEpisode; this._ruleEpisode = s.episode || null;
      try { this.runEffects(s.do, c, 0); } catch (e) { this.event({ type: 'error', text: 'scheduled effect: ' + e.message }); }
      finally { this._ruleEpisode = epPrev; }
    }
    const c0 = this.ctx({ event: { type: 'tick' } });
    for (const r of [...this.w.rules]) if (matchOn(r.on, 'tick')) this._runRule(r, c0, null, 'tick', 0);
    for (const room of Object.values(this.w.rooms)) for (const r of [...room.rules]) if (matchOn(r.on, 'tick')) this._runRule(r, this.ctx({ room, event: { type: 'tick' } }), room, 'tick', 0);
    for (const e of Object.values(this.w.entities)) {
      for (const r of [...e.rules]) {
        if (!this.w.entities[e.id]) break;
        if (matchOn(r.on, 'tick')) this._runRule(r, this.ctx({ room: this.w.rooms[this.roomOf(e)] || null, self: e, event: { type: 'tick' } }), e, 'tick', 0);
      }
    }
    this._resolveJointFeedback();
    this._recordIntegrity(tick);
    this.researchEnd();
    this._episodesEnd();
    this.recordCheckpoint();
    this._notify('tick_end', tick);
  },
  // tick and a rule changed the state, the last effectful rule supplies the
  // tick verdict; all participants receive it in their own decision record.
  _resolveJointFeedback() {
    const buf = this.tickBuf; if (!buf || !buf.actors.length) return;
    const groups = Object.create(null);
    for (const a of buf.actors) { const k = a.group || ('_room:' + a.room); (groups[k] = groups[k] || []).push(a); }
    for (const key in groups) {
      // Group only actors whose action was accepted (status ok) with the same verb:
      // blocked actors do not contribute to the joint effect; do not mix verbs.
      const g = groups[key].filter(a => a.status === 'ok');
      if (g.length < 2) continue;
      const verbs = new Set(g.map(x => x.verb));
      if (verbs.size !== 1) continue;
      const verb = [...verbs][0];
      const ids = new Set(g.map(x => x.agent));
      let last = null;
      for (const r of buf.rules) if (r.changed && r.msgs && r.msgs.length && ids.has(r.actor) && r.on === verb) last = r;
      if (!last) continue;
      const joint = last.msgs.map(m => m.text).filter(Boolean).join(' ');
      if (!joint) continue;
      const participants = [...ids];
      for (const a of g) {
        const d = this.log.decisions.find(x => x.id === a.decId);
        if (d) { d.result = joint; d.joint = true; d.joint_text = joint; }
        const mind = this.mind(a.agent);
        if (mind && mind.lastResult && mind.lastResult.tick === this.w.meta.tick) { mind.lastResult.text = joint; mind.lastResult.joint = true; }
        const ev = this.log.events.find(x => x.type === 'action' && x.actor === a.agent && x.tick === this.w.meta.tick);
        if (ev) ev.text = joint;
      }
      const muts = (last.muts || []).filter(m => m && m.path);
      // EN-9.2: the protocol declares which variable establishes a physical effect
      // (meta.joint_effect_var). Without a declaration, retain the legacy behavior.
      const evVar = (this.w.meta && this.w.meta.joint_effect_var) || this._episodeJointVar() || null;
      const evMut = evVar ? muts.find(m => m.path === evVar) : null;
      const pos = (evMut || muts.find(m => /pos|position/i.test(m.path))) || muts[0] || null;
      const effectApplied = evVar ? !!(evMut && evMut.before !== evMut.after) : true;
      this.event({ type: 'joint_push', tick: this.w.meta.tick, target: key.replace(/^_room:/, ''),
        participants, effect_applied: effectApplied, text: joint, rule: last.rule, effect_var: evVar,
        position_before: (effectApplied && pos) ? pos.before : null, position_after: (effectApplied && pos) ? pos.after : null,
        mutations: muts.map(m => ({ path: m.path, before: m.before, after: m.after })) });
    }
  },
  resolveMeeting() {
    const ids = this.activeAgents(), choices = Object.fromEntries(this.sealed);
    if (!ids.length || !ids.every(id => this.sealed.has(id))) {
      ids.forEach(id => this.perceive(id, 'Round incomplete. Choose again next turn.', 'round'));
      this.sealed.clear(); return;
    }
    const match = new Set(Object.values(choices)).size === 1;
    // All destinations take effect together. No intermediate arrival messages.
    for (const id of ids) { const a = this.w.agents[id]; a.room = choices[id]; a.stats.moves++; }
    const summary = match ? 'Rendezvous successful.' : 'Different rooms chosen.';
    for (const id of ids) this.perceive(id, summary + ' Your room: ' + this.w.rooms[choices[id]].name, 'round');
    this.log.rounds.push({tick:this.w.meta.tick, choices, match});
    this.event({type:'log', text: summary + ' ' + ids.map(id => this.w.agents[id].name + ' → ' + this.w.rooms[choices[id]].name).join(' · ')});
    this.w.meta.ended = summary; this.sealed.clear();
  },
  // domain is derived only from (the world seed, the domain, ...parts), so that
  // comparing two models does not depend on the number of agents nor on the order of the calls.
  //   rng('world', tick) | rng('order', tick) | rng('rule', ruleId, tick) | rng('agent', aid, tick)
  rng(domain, ...parts) {
    const m = this.w.meta || {};
    const key = [String(domain), ...parts.map(p => String(p))].join('|');
    const seed = (((Number(m.seed) || 0) >>> 0) ^ (hashStr(key) >>> 0)) >>> 0;
    return new RNG(seed || 1);
  },
  // (corpus compatibility); 'derived' uses isolated per-domain streams.
  rngMode() { const m = String((this.w.meta && this.w.meta.rngMode) || 'derived'); return m === 'EN-10.2' ? 'EN-10.2' : 'derived'; },
  // sequence, however many times it is asked for. Used by 'order', 'rule' and 'conflict':
  // the value is a function of the key, not of how many times the key was consulted.
  domainRng(domain, ...parts) {
    if (this.rngMode() === 'EN-10.2') return this.rngStream;
    return deriveRng(this.w.meta.seed, domain, ...parts);
  },
  // by the world ('world'), where every draw needs a different number.
  domainStream(domain, ...parts) {
    if (this.rngMode() === 'EN-10.2') return this.rngStream;
    this._rngCache = this._rngCache || {};
    const key = [String(domain), ...parts.map(p => String(p))].join('|');
    let e = this._rngCache[key];
    if (!e) { e = { rng: deriveRng(this.w.meta.seed, domain, ...parts) }; this._rngCache[key] = e; }
    return e.rng;
  },
  agentRng(aid) {
    if (this.rngMode() === 'EN-10.2') return new RNG((hashStr(aid) ^ (this.w.meta.seed >>> 0)) >>> 0);
    return deriveRng(this.w.meta.seed, 'agent', aid);
  },
  turnMode() { const t = String((this.w.meta && this.w.meta.turnMode) || 'simultaneous').toLowerCase(); return ['simultaneous', 'sequential', 'round_robin'].includes(t) ? t : 'simultaneous'; },
  turnOrder(ids) {
    const a = [...ids];
    // meta.rngMode 'EN-10.2' keeps the order consuming the world's stream (comparability
    // with the corpus of 43 protocols); in sandbox mode the order uses the domain's sub-PRNG
    // 'order', which does not shift the world's stream.
    const legacy = this.rngMode() === 'EN-10.2';
    const R = legacy ? this.rngStream : this.domainRng('order', this.w.meta.tick);
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (this.turnMode() === 'round_robin' && a.length) { const k = this.w.meta.tick % a.length; return a.slice(k).concat(a.slice(0, k)); }
    return a;
  },
  episodeScope(aid) {
    const eps = this.w.episodes || {};
    const out = [];
    for (const id of Object.keys(eps)) { const ep = eps[id]; if (!ep || ep.status === 'closed') continue; if (!ep.agents || !ep.agents.includes(aid)) continue; out.push(id); }
    return out;
  }
}));
