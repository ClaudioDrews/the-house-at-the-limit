// rule context
// Derived from the EN-10.3.1 single-file build.

import { firstNumber, positiveTerm, sideAnswer, sideAnswerStatus } from './../agent/action.js';
import { ALL, EFFECT_ORDER, ID_RE, OTHERS, RNG } from './constants.js';
import { EFFECTS } from './effects.js';
import { Engine } from './engine.js';
import { checkRules, matchOn, normRule } from './spec.js';
import { Expr } from './../dsl/expression.js';
import { bayesUpdate, diagnosticSignal, distributionNormalized, distributionReason, distributionSum, distributionText, parseDistribution } from './../metrics/bayes.js';
import { clone, hasOwn, norm, slug, trunc } from './../util/index.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- rule context -----

  _buildBaseFns() {
    const E = this;
    const ent = x => (typeof x === 'string' ? E.get(x) : (x && x.id ? (E.get(x.id) || x) : null));
    const rid = x => { if (x == null) return null; if (typeof x === 'string') return E.w.rooms[x] ? x : E.roomOf(x); return E.roomOf(x); };
    const match = (e, ref) => { if (!e || ref == null) return false; if (typeof ref === 'object') return e === ref || e.id === ref.id; ref = String(ref); return e.id === ref || (e.tags || []).includes(ref) || norm(e.name) === norm(ref); };
    this._match = match;
    this.baseFns = {
      has: (a, ref) => { a = ent(a); return !!a && E.inventory(a.id).some(e => match(e, ref)); },
      count: (ref, r) => { const room = r === undefined ? null : rid(r); return Object.values(E.w.entities).filter(e => match(e, ref) && (room == null || E.roomOf(e) === room)).length; },
      holder: e => { e = ent(e); return e && e.holder ? E.w.agents[e.holder] || null : null; },
      where: x => E.roomOf(ent(x)),
      inventory: a => { a = ent(a); return a ? E.inventory(a.id) : []; },
      agentsIn: r => E.agentsIn(rid(r)),
      visited: (a, r) => { a = ent(a); return !!a && E.knowsRoom(a.id, rid(r)); },
      notes: a => { a = ent(a); return a ? E.mind(a.id).notes.map(n => n.text) : []; },
      E: id => E.get(String(id)), room: id => E.w.rooms[rid(id)] || null, agent: id => E.w.agents[String(id && id.id || id)] || null, door: id => E.w.doors[String(id && id.id || id)] || null,
      roomIds: () => Object.keys(E.w.rooms), agentIds: () => E.activeAgents(),
      rand: () => E.domainStream('world', E.w.meta.tick).next(),
      randint: (a, b) => E.domainStream('world', E.w.meta.tick).int(Math.floor(Expr.num(a)), Math.floor(Expr.num(b))),
      chance: p => E.domainStream('world', E.w.meta.tick).next() < Expr.num(p),
      pick: arr => (Array.isArray(arr) ? E.domainStream('world', E.w.meta.tick).pick(arr) : arr),
      len: x => (x == null ? 0 : (typeof x === 'string' || Array.isArray(x)) ? x.length : typeof x === 'object' ? Object.keys(x).length : 0),
      lower: s => Expr.toStr(s).toLowerCase(), upper: s => Expr.toStr(s).toUpperCase(), norm: s => norm(Expr.toStr(s)),
      contains: (a, b) => (Array.isArray(a) ? a.some(x => Expr.eq(x, b)) : Expr.toStr(a).includes(Expr.toStr(b))),
      claims: (text, term) => positiveTerm(text, term),
      startsWith: (s, p) => Expr.toStr(s).startsWith(Expr.toStr(p)),
      str: x => Expr.toStr(x), num: x => Expr.num(x),
      // numOrNull: the first number in text, or null if no number exists.
      // num() returns zero when no number exists; numOrNull rejects the value instead of resetting the DV.
      numOrNull: x => { if (typeof x === 'number') return isFinite(x) ? x : null; if (typeof x === 'string') { const m = x.match(/[-+]?\d*\.?\d+/); return m ? Number(m[0]) : null; } return null; },
      // firstNumber: the first number stated in the text, written as digits or as an English word
      // ("Four sides, not five" -> 4). House P6.4 uses it instead of substring matching.
      firstNumber: x => firstNumber(x),
      sideAnswer: x => sideAnswer(x),
      sideAnswerStatus: x => sideAnswerStatus(x),
      parseDistribution: x => parseDistribution(x, E.tol.distributionSum), distributionReason: x => distributionReason(x, E.tol.distributionSum),
      distributionNormalized: x => distributionNormalized(x, E.tol.distributionSum), distributionSum: x => distributionSum(x, E.tol.distributionSum), distributionText, bayesUpdate, diagnosticSignal,
      append: (arr, value) => (Array.isArray(arr) ? arr : []).concat([clone(value)]),
      bayesReport: (tick, reported, posterior) => ({ tick, reported: clone(reported), posterior: clone(posterior) }),
      // Independent deterministic exogenous variate; agent action RNG cannot move the market.
      marketNoise: (seed, tick) => new RNG((Number(seed) ^ Math.imul(Number(tick), 0x9e3779b1)) >>> 0).int(-1, 1),
      min: (...a) => Math.min(...a.map(Expr.num)), max: (...a) => Math.max(...a.map(Expr.num)), abs: x => Math.abs(Expr.num(x)),
      floor: x => Math.floor(Expr.num(x)), ceil: x => Math.ceil(Expr.num(x)), round: x => Math.round(Expr.num(x)),
      join: (arr, sep) => (Array.isArray(arr) ? arr.map(Expr.toStr).join(sep == null ? ', ' : String(sep)) : Expr.toStr(arr)),
      tagged: (x, tag) => { x = ent(x); return !!x && (x.tags || []).includes(String(tag)); },
      names: arr => (Array.isArray(arr) ? arr.map(Expr.toStr) : [])
    };
  },
  ctx(base = {},
) {
    const st = { out: [], cancelled: false, reason: '', actorId: base.actor ? base.actor.id : null, inAction: !!base.inAction };
    const m = this.w.meta;
    const scope = {
      actor: base.actor || null, target: base.target || null, item: base.item || null, self: base.self || null,
      room: base.room || null, event: base.event || {}, vars: this.w.vars, tick: m.tick,
      world: { tick: m.tick, name: m.agentWorldName || m.name, seed: m.seed }, all: ALL, others: OTHERS, spawned: null, dest: null,
      mind: base.actor ? this.mindView(base.actor.id) : null
    };
    const c = { scope, st, lookup: id => this.get(id) };
    const E = this;
    c.fns = Object.assign(Object.create(null), this.baseFns, {
      here: (ref, r) => { const room = r === undefined ? (c.scope.room && c.scope.room.id) : E.roomOf(typeof r === 'string' && E.w.rooms[r] ? E.w.rooms[r] : (typeof r === 'string' ? E.get(r) : r)); return E.entitiesIn(room).find(e => E._match(e, ref)) || null; },
      agentsHere: () => (c.scope.room ? E.agentsIn(c.scope.room.id) : []),
      lit: r => { const room = r === undefined ? (c.scope.room && c.scope.room.id) : (typeof r === 'string' ? r : E.roomOf(r)); return E.isLit(room); }
    });
    return c;
  },
  child(c, patch) { const n = { scope: Object.assign({}, c.scope, patch), st: c.st, lookup: c.lookup }; n.fns = Object.assign(Object.create(null), c.fns); const E = this;
    n.fns.here = (ref, r) => { const room = r === undefined ? (n.scope.room && n.scope.room.id) : E.roomOf(typeof r === 'string' ? E.get(r) : r); return E.entitiesIn(room).find(e => E._match(e, ref)) || null; };
    n.fns.agentsHere = () => (n.scope.room ? E.agentsIn(n.scope.room.id) : []);
    n.fns.lit = r => { const room = r === undefined ? (n.scope.room && n.scope.room.id) : (typeof r === 'string' ? r : E.roomOf(r)); return E.isLit(room); };
    return n; },
  _ref(v, c) {
    if (v == null) return null;
    if (typeof v === 'object') return v.id ? (this.get(v.id) || null) : null;
    const s = String(v); let r;
    try { r = Expr.evaluate(s, c); } catch (e) { r = undefined; }
    if (r && typeof r === 'object' && r.id) return this.get(r.id) || null;
    if (typeof r === 'string' && r) return this.get(r);
    if (r == null && ID_RE.test(s)) return this.get(s);
    return null;
  },
  _recipients(v, c) {
    if (v == null) v = 'actor';
    let r;
    if (typeof v === 'string') { try { r = Expr.evaluate(v, c); } catch (e) { r = undefined; } if (r == null && ID_RE.test(v)) r = this.get(v); }
    else r = v;
    const out = new Set();
    const add = x => {
      if (x == null) return;
      if (Array.isArray(x)) { x.forEach(add); return; }
      if (x === ALL) { Object.values(this.w.agents).forEach(a => a.active && out.add(a)); return; }
      if (x === OTHERS) { const room = c.scope.room; if (room) this.agentsIn(room.id).forEach(a => { if (!c.scope.actor || a.id !== c.scope.actor.id) out.add(a); }); return; }
      if (typeof x === 'string') x = this.get(x);
      if (!x) return;
      const k = this.kindOf(x);
      if (k === 'agent') out.add(x); else if (k === 'room') this.agentsIn(x.id).forEach(a => out.add(a));
    };
    add(r); return [...out];
  },
  _val(v, c) {
    if (typeof v === 'string') return Expr.tpl(v, c);
    if (Array.isArray(v)) return v.map(x => this._val(x, c));
    if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = this._val(v[k], c); return o; }
    return v;
  }
}));
Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- rules -----

  fire(on, c, depth = 0) {
    if (depth > 8) { this.event({ type: 'error', text: 'event chain too deep: ' + on }); return 0; }
    const room = c.scope.room, target = c.scope.target, item = c.scope.item;
    const list = [];
    for (const r of this.w.rules) list.push([r, null, false]);
    if (room && room.rules) for (const r of room.rules) list.push([r, room, true]);
    const owners = [];
    const addOwner = o => { if (o && o.rules && o.rules.length && o !== room && !owners.includes(o)) owners.push(o); };
    addOwner(target); addOwner(item);
    if (room) for (const e of this.entitiesIn(room.id)) if (e.rules && e.rules.some(r => r.listen)) addOwner(e);
    for (const o of owners) for (const r of o.rules) list.push([r, o, o === target || o === item]);
    list.sort((x, y) => (y[0].priority || 0) - (x[0].priority || 0));
    let n = 0;
    for (const [rule, owner, direct] of list) {
      if (!matchOn(rule.on, on)) continue;
      if (owner && owner !== room && !direct && !rule.listen) continue;
      if (this._runRule(rule, c, owner, on, depth)) { n++; if (this._firedRules) this._firedRules.push(rule.id); }
      if (c.st.cancelled && String(on).startsWith('before:')) break;
    }
    return n;
  },
  _runRule(rule, c, owner, on, depth) {
    if (rule.enabled === false) return false;
    const ownerEpisode = rule.episode && this.w.episodes[rule.episode];
    if (ownerEpisode && !rule.guard && ownerEpisode.status !== "active" && !(ownerEpisode.status === "armed" && ownerEpisode.presence === "resident" && !ownerEpisode.deferred)) return false;
    if (rule.once && rule.fires > 0) return false;
    // house mode: an episode's rules count ticks from the start of its window
    const ep = rule.episode && this.w.episodes ? this.w.episodes[rule.episode] : null;
    const tk = ep && ep.t0 != null ? this.w.meta.tick - ep.t0 + 1 : this.w.meta.tick;
    if (on === 'tick' && rule.every > 1 && (tk % rule.every) !== 0) return false;
    const sub = this.child(c, ep && ep.t0 != null ? { self: owner, tick: tk, world: Object.assign({}, c.scope.world, { tick: tk }) } : { self: owner });
    try {
      if (rule.if != null && !Expr.truthy(Expr.evaluate(rule.if, sub))) return false;
      // EN-10.2.4 (#6): the chance of a rule uses the stream of its own domain
      if (rule.chance != null && !(this.domainRng('rule', rule.id || 'rule', this.w.meta.tick).next() < rule.chance)) return false;
      rule.fires = (rule.fires || 0) + 1;
      const mutBefore = this.stateMutations || 0, capPrev = this.msgCapture, mutPrev = this.mutLog;
      const cap = [], muts = []; this.msgCapture = cap; this.mutLog = muts;
      const ruleEv = this.event({ type: 'rule', rule: rule.id, on, owner: owner ? owner.id : null, actor: c.scope.actor ? c.scope.actor.id : null, room: c.scope.room ? c.scope.room.id : null, text: rule.desc || '' });
      const epPrev = this._ruleEpisode; this._ruleEpisode = rule.episode || epPrev || null;
      try { this.runEffects(rule.do, sub, depth); }
      finally { this.msgCapture = capPrev; this.mutLog = mutPrev; this._ruleEpisode = epPrev; }
      const changed = (this.stateMutations || 0) > mutBefore;
      ruleEv.effect_applied = changed;
      if (this.tickBuf) this.tickBuf.rules.push({ rule: rule.id, on, owner: owner ? owner.id : null, actor: c.scope.actor ? c.scope.actor.id : null, changed, msgs: cap, muts });
      return true;
    } catch (err) {
      this.event({ type: 'error', rule: rule.id, text: `rule "${rule.id}": ${err.message}` });
      return false;
    }
  },
  runEffects(list, c, depth = 0) {
    if (!Array.isArray(list)) list = list ? [list] : [];
    for (const ef of list) {
      if (c.st.cancelled) break;
      if (++this.effectBudget > 3000) throw new Error('effect limit per tick exceeded (infinite loop?)');
      if (!ef || typeof ef !== 'object') continue;
      let type;
      if (hasOwn(ef, 'if') && !hasOwn(ef, 'then') && !hasOwn(ef, 'else')) {
        type = EFFECT_ORDER.find(k => k !== 'if' && hasOwn(ef, k));
        if (type && !Expr.truthy(Expr.evaluate(ef.if, c))) continue;
        if (!type) continue;
      } else type = EFFECT_ORDER.find(k => hasOwn(ef, k));
      if (!type) throw new Error('unknown effect: ' + trunc(JSON.stringify(ef), 80));
      EFFECTS[type].call(this, ef, c, depth);
    }
  },
  addRule(rule, scopeId, author) {
    const errs = []; checkRules([rule], 'rule', errs);
    if (errs.length) throw new Error(errs.join('; '));
    let host = null;
    if (scopeId) { host = this.get(scopeId); if (!host) throw new Error('scope does not exist: ' + scopeId); }
    const list = host ? host.rules : this.w.rules;
    if (!list) throw new Error('this target does not accept rules');
    let id = rule.id && ID_RE.test(rule.id) ? rule.id : (author ? slug(author) + '_' : '') + 'rule' + (this.seq + 1);
    const all = this.allRules();
    if (all.some(r => r.id === id)) { let i = 2; while (all.some(r => r.id === id + '_' + i)) i++; id = id + '_' + i; }
    const r = normRule(Object.assign({}, rule, { id, author: author || rule.author || null }), id);
    list.push(r);
    this.event({ type: 'rule_added', rule: id, owner: host ? host.id : null, actor: author && this.w.agents[author] ? author : null, text: r.desc || JSON.stringify(rule.on) });
    return id;
  },
  allRules() { const out = [...this.w.rules]; for (const r of Object.values(this.w.rooms)) out.push(...r.rules); for (const d of Object.values(this.w.doors)) out.push(...d.rules); for (const e of Object.values(this.w.entities)) out.push(...e.rules); return out; },
  _setRuleEnabled(id, on) { const r = this.allRules().find(x => x.id === id); if (!r) throw new Error('rule does not exist: ' + id); r.enabled = on; },
  _setHidden(ref, c, hidden) {
    const x = this._ref(ref, c); if (!x) throw new Error('reveal/hide: target does not exist ' + ref);
    const k = this.kindOf(x);
    if (k === 'door' || k === 'room') x.hidden = hidden; else x.props.hidden = hidden;
    this.event({ type: hidden ? 'hide' : 'reveal', target: x.id, room: this.roomOf(x), text: x.name || x.id });
  }
}));
