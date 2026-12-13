// src/engine/core/effects.js
// Derived from the EN-10.3.1 single-file build.

import { ID_RE, RESERVED_IDS } from './constants.js';
import { normEntity } from './spec.js';
import { Expr } from './../dsl/expression.js';
import { clone, hasOwn, slug, trunc } from './../util/index.js';



// ---------------- effects ----------------
export const EFFECTS = {
  if(ef, c, d) { const ok = Expr.truthy(Expr.evaluate(ef.if, c)); this.runEffects(ok ? ef.then : ef.else, c, d); },
  let(ef, c) { for (const k in ef.let) { const v = ef.let[k]; c.scope[k] = typeof v === 'string' ? Expr.evaluate(v, c) : v; } },
  set(ef, c) { const v = hasOwn(ef, 'expr') ? Expr.evaluate(String(ef.expr), c) : this._val(ef.value, c); let before = null; try { before = Expr.evaluate(String(ef.set), c); } catch (e) { } Expr.assign(ef.set, v, c); this._mut(ef.set, before, v); },
  inc(ef, c) {
    const by = typeof ef.by === 'string' ? Expr.num(Expr.evaluate(ef.by, c)) : (ef.by == null ? 1 : Number(ef.by));
    let cur = 0; try { cur = Expr.num(Expr.evaluate(ef.inc, c)); } catch (e) { cur = 0; }
    Expr.assign(ef.inc, cur + by, c);
    this._mut(ef.inc, cur, cur + by);
  },
  msg(ef, c) { const text = Expr.tpl(String(ef.msg), c); if (this.msgCapture) this.msgCapture.push({ text, to: ef.to == null ? null : String(ef.to), actor: c.scope.actor ? c.scope.actor.id : null }); for (const a of this._recipients(ef.to, c)) this._deliver(a, text, c); },
  sound(ef, c) {
    const room = ef.in != null ? this._ref(ef.in, c) : c.scope.room;
    const rid = room ? this.roomOf(room) : null; if (!rid) return;
    const text = Expr.tpl(String(ef.sound), c);
    const exclude = ef.exclude_actor && c.scope.actor ? [c.scope.actor.id] : [];
    const heard = this.propagate(rid, ef.loud == null ? 4 : Number(ef.loud), text, { far: ef.far ? Expr.tpl(String(ef.far), c) : null, exclude }, c);
    this.event({ type: 'sound', room: rid, text, loud: ef.loud == null ? 4 : Number(ef.loud), heard });
  },
  spawn(ef, c) {
    const s = clone(ef.spawn) || {};
    ['name', 'desc', 'text'].forEach(k => { if (typeof s[k] === 'string') s[k] = Expr.tpl(s[k], c); });
    let id = s.id && ID_RE.test(s.id) ? s.id : slug(s.name || 'obj');
    if (this.get(id) || RESERVED_IDS.has(id)) { if (ef.unique) return; let i = 2; while (this.get(id + '_' + i)) i++; id = id + '_' + i; }
    s.id = id; s.room = null; s.holder = null;
    if (ef.to != null) { const a = this._ref(ef.to, c), cap = this.capabilities().maxInventory; if (a && this.w.agents[a.id] && (cap == null || this.inventory(a.id).length < cap)) s.holder = a.id; else if (a && this.w.agents[a.id]) { s.room = a.room; if (c.st.inAction && a.id === c.st.actorId) c.st.out.push('(Your hands are full: ' + (s.name || 'the object') + ' falls to the floor.)'); } }
    if (!s.holder && !s.room) {
      let r = ef.in != null ? this._ref(ef.in, c) : null;
      if (!r) r = c.scope.room || (c.scope.self ? this.w.rooms[this.roomOf(c.scope.self)] : null);
      s.room = r ? this.roomOf(r) : this.w.meta.spawn;
    }
    const e = normEntity(s); this.w.entities[id] = e; c.scope.spawned = e;
    this.event({ type: 'spawn', target: id, room: this.roomOf(e), actor: s.holder || null, text: e.name });
  },
  destroy(ef, c) {
    const e = this._ref(ef.destroy, c); if (!e || !this.w.entities[e.id]) return;
    const room = this.roomOf(e); delete this.w.entities[e.id];
    this.event({ type: 'destroy', target: e.id, room, text: e.name });
  },
  move(ef, c) {
    const x = this._ref(ef.move, c), to = this._ref(ef.to, c);
    if (!x || !to) throw new Error('move: invalid target or destination');
    const kx = this.kindOf(x), kt = this.kindOf(to);
    if (kx === 'entity' && kt === 'agent') { x.holder = to.id; x.room = null; this.event({ type: 'give', target: x.id, actor: to.id, room: to.room }); return; }
    const rid = this.roomOf(to); if (!rid) throw new Error('move: destination has no room');
    if (kx === 'agent') { this._moveAgent(x, rid, 'teleport', null); this.mind(x.id).visited[rid] = this.w.meta.tick; }
    else if (kx === 'entity') { x.holder = null; x.room = rid; this.event({ type: 'moved', target: x.id, room: rid }); }
  },
  give(ef, c) {
    const x = this._ref(ef.give, c), to = this._ref(ef.to, c);
    if (x && this.kindOf(x) === 'entity' && to && this.kindOf(to) === 'agent') { x.holder = to.id; x.room = null; this.event({ type: 'give', target: x.id, actor: to.id, room: to.room }); }
  },
  door(ef, c) {
    const d = this._ref(ef.door, c); if (!d || this.kindOf(d) !== 'door') throw new Error('door: door does not exist ' + ef.door);
    if (ef.state) d.state = ef.state; if (hasOwn(ef, 'hidden')) d.hidden = !!ef.hidden;
    this.event({ type: 'door', target: d.id, room: d.a, text: d.state + (d.hidden ? ' (hidden)' : '') });
  },
  reveal(ef, c) { this._setHidden(ef.reveal, c, false); },
  hide(ef, c) { this._setHidden(ef.hide, c, true); },
  emit(ef, c, d) {
    const name = String(ef.emit); const data = ef.data ? this._val(clone(ef.data), c) : {};
    const sub = this.child(c, { event: Object.assign({}, data, { type: name, data }) });
    this.event({ type: 'emit', text: name, data: clone(data), actor: c.scope.actor?.id || null, room: c.scope.room ? c.scope.room.id : null });
    this.fire(name, sub, d + 1);
  },
  after(ef, c) {
    const n = Math.max(1, Math.floor(Number(ef.after) || 1));
    const id = k => (c.scope[k] && c.scope[k].id ? c.scope[k].id : null);
    const entry = { at: this.w.meta.tick + n, do: clone(ef.do || []), actor: id('actor'), target: id('target'), item: id('item'), self: id('self'), room: id('room'), event: clone(c.scope.event || {}) };
    if (this._ruleEpisode) entry.episode = this._ruleEpisode;
    this.w.scheduled.push(entry);
  },
  cancel(ef, c) { c.st.cancelled = true; c.st.reason = ef.cancel === true ? 'Something stops you.' : Expr.tpl(String(ef.cancel), c); },
  log(ef, c) { this.event({ type: 'log', text: Expr.tpl(String(ef.log), c), room: c.scope.room ? c.scope.room.id : null, actor: c.scope.actor ? c.scope.actor.id : null }); },
  rule(ef, c) { const host = ef.scope ? this._ref(ef.scope, c) : null; this.addRule(ef.rule, host ? host.id : null, 'world'); },
  enable(ef) { this._setRuleEnabled(String(ef.enable), true); },
  disable(ef) { this._setRuleEnabled(String(ef.disable), false); },
  note(ef, c) { const text = Expr.tpl(String(ef.note), c); for (const a of this._recipients(ef.to, c)) this._addNote(a.id, text, 'world'); },
  end(ef, c) {
    // house mode: inside an episode, "end" closes the episode's window, not the world
    if (this._ruleEpisode && this.w.episodes && this.w.episodes[this._ruleEpisode]) { this._requestEpisodeClose(this._ruleEpisode, 'end', Expr.tpl(String(ef.end), c) || 'end'); return; }
    this.w.meta.ended = Expr.tpl(String(ef.end), c) || 'end'; this.event({ type: 'end', text: this.w.meta.ended });
  },
  // house mode (P6.6): wipe what an agent can see of its past; keep:"capsule" keeps capsule notes
  wipe(ef, c) {
    const a = this._ref(ef.wipe, c); if (!a || this.kindOf(a) !== 'agent') throw new Error('wipe: not an agent ' + ef.wipe);
    this.wipeMind(a.id, ef.keep == null ? 'capsule' : ef.keep);
  },
  // house mode: keep a note with a given source (e.g. the P6.6 capsule), replacing older ones of that source
  keep(ef, c) {
    const text = Expr.tpl(String(ef.keep), c); const src = String(ef.src || 'capsule');
    for (const a of this._recipients(ef.to, c)) {
      const m = this.mind(a.id); const max = Math.max(1, Number(ef.max) || 1);
      const old = m.notes.filter(n => n.src === src);
      while (old.length >= max) { const n = old.shift(); m.notes.splice(m.notes.indexOf(n), 1); this.log.memory.push({ tick: this.w.meta.tick, agent: a.id, op: 'replace', text: n.text, src }); }
      // chars: the cap this effect declares; without it, the world's note limit.
      this._addNote(a.id, (ef.chars != null && Number(ef.chars) > 0) ? trunc(text, Number(ef.chars)) : this.lim('noteChars', text), src);
    }
  }
}
;
