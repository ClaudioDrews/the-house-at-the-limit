// management
// Derived from the EN-10.3.1 single-file build.

import { ID_RE, LIMITS_PRESETS } from './constants.js';
import { Engine } from './engine.js';
import { validateInvariants } from './invariants.js';
import { checkEffects, checkRules, controllerLabel, normAgent, normDoor, normEntity, normMind, normRoom } from './spec.js';
import { Expr } from './../dsl/expression.js';
import { applyDeltaTo, canonicalSerialize, clone, sha256, slug, trunc } from './../util/index.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- management -----

  addAgent(spec) {
    if (!spec || !ID_RE.test(spec.id || '')) throw new Error('invalid agent id');
    if (this.get(spec.id)) throw new Error('id already exists: ' + spec.id);
    const a = normAgent(spec, this.w.meta, this.w.rooms); a.stats.born = this.w.meta.tick;
    this.w.agents[a.id] = a; this.w.minds[a.id] = normMind();
    for (const o of this.agentsIn(a.room)) if (o !== a) this.perceive(o.id, `${a.name} appeared in the room.`, 'move');
    this.event({ type: 'join', actor: a.id, room: a.room, text: a.name });
    return a;
  },
  removeAgent(id) {
    const a = this.w.agents[id]; if (!a) return;
    for (const e of this.inventory(id)) { e.holder = null; e.room = a.room; }
    delete this.w.agents[id];
    this.event({ type: 'quit', actor: id, room: a.room, text: a.name });
  },
  setController(id, cfg) { const a = this.w.agents[id]; if (!a) return; a.controller = Object.assign({}, cfg); delete a.controller.apiKey; a.model = controllerLabel(a.controller); if (this.w.meta.tick === 0) this.resetManifest(); },
  patch(p) {
    if (Array.isArray(p)) return p.map(x => this.patch(x));
    if (!p || typeof p !== 'object') throw new Error('a patch must be an object or a list');
    const op = p.op || (p.rule ? 'add_rule' : p.entity ? 'add_entity' : p.room ? 'add_room' : p.door ? 'add_door' : p.recipe ? 'add_recipe' : p.do ? 'effects' : null);
    let out;
    switch (op) {
      case 'add_rule': out = this.addRule(p.rule, p.scope || null, p.author || 'observer'); break;
      case 'add_entity': {
        const e = Object.assign({ room: this.w.meta.spawn }, p.entity);
        const errs = []; if (!ID_RE.test(e.id || '')) e.id = slug(e.name || 'obj');
        let id = e.id; if (this.get(id)) { let i = 2; while (this.get(id + '_' + i)) i++; id = id + '_' + i; } e.id = id;
        if (e.room && !this.w.rooms[e.room]) throw new Error('room does not exist: ' + e.room);
        checkRules(e.rules, 'entity.rules', errs); if (errs.length) throw new Error(errs.join('; '));
        this.w.entities[id] = normEntity(e); out = id;
        this.event({ type: 'spawn', target: id, room: this.roomOf(this.w.entities[id]), text: this.w.entities[id].name, by: 'patch' }); break;
      }
      case 'add_room': {
        const r = p.room; if (!r || !ID_RE.test(r.id || '') || this.get(r.id)) throw new Error('invalid or duplicate room.id');
        const errs = []; checkRules(r.rules, 'room.rules', errs); if (errs.length) throw new Error(errs.join('; '));
        this.w.rooms[r.id] = normRoom(r); out = r.id; this.event({ type: 'room_added', room: r.id, text: r.name || r.id }); break;
      }
      case 'add_door': {
        const d = p.door; if (!d || !ID_RE.test(d.id || '') || this.get(d.id)) throw new Error('invalid or duplicate door.id');
        if (!this.w.rooms[d.a] || !this.w.rooms[d.b]) throw new Error('door: rooms a/b do not exist');
        this.w.doors[d.id] = normDoor(d); out = d.id; this.event({ type: 'door_added', target: d.id, room: d.a }); break;
      }
      case 'add_recipe': { const r = p.recipe; if (!r || !r.a || !r.b || !r.result) throw new Error('a recipe needs a, b and result'); this.w.recipes.push(Object.assign({ id: 'recipe' + this.w.recipes.length }, r)); out = true; break; }
      case 'set': { const c = this.ctx({}); Expr.assign(p.path, p.value, c); out = true; break; }
      case 'effects': {
        const errs = []; checkEffects(p.do, 'do', errs); if (errs.length) throw new Error(errs.join('; '));
        const actor = p.actor ? this.w.agents[p.actor] : null;
        const c = this.ctx({ actor, room: p.room ? this.w.rooms[p.room] : (actor ? this.w.rooms[actor.room] : null) });
        this.runEffects(p.do, c, 0); out = true; break;
      }
      case 'message': { const c = this.ctx({}); for (const a of this._recipients(p.to || 'all', c)) this.perceive(a.id, String(p.text || ''), 'notice'); out = true; break; }
      case 'remove': {
        const id = p.id; const w = this.w;
        if (w.entities[id]) delete w.entities[id];
        else if (w.doors[id]) delete w.doors[id];
        else { let found = false; const strip = arr => { const i = arr.findIndex(r => r.id === id); if (i >= 0) { arr.splice(i, 1); found = true; } };
          strip(w.rules); for (const x of [...Object.values(w.rooms), ...Object.values(w.doors), ...Object.values(w.entities)]) strip(x.rules);
          if (!found) throw new Error('nothing with id ' + id); }
        out = true; break;
      }
      default: throw new Error('unknown operation: ' + op + ' (use add_rule, add_entity, add_room, add_door, add_recipe, set, effects, message, remove)');
    }
    this.event({ type: 'patch', text: op + (typeof out === 'string' ? ' ' + out : '') });
    return out;
  },
  //   'full'    (default): the complete base every N ticks (50) + deltas on the intermediate ticks.
  //              Reconstrucao exata e ramificacao em qualquer tick.
  //   'summary': the full state only at the start/end of each episode, every N ticks and at the
  //              closing, plus a light summary per tick (positions, changed vars,
  //              episode status and the state hash).
  //   'off'    : no world history per tick.
  //   recordHistory: true|false continua aceito (true -> full, false -> off).
  // The logs, the metrics and the closing state of the episodes stay identical in the 3 modes.
  historyMode() {
    const m = this.w.meta || {};
    const h = m.history;
    const raw = (h && typeof h === 'object') ? (h.mode != null ? h.mode : h.type) : h;
    const s = String(raw == null ? '' : raw).trim().toLowerCase();
    if (s === 'off' || s === 'desligado' || s === 'none' || s === 'false' || s === '0') return 'off';
    if (s === 'summary' || s === 'resumido' || s === 'compact' || s === 'light') return 'summary';
    if (m.recordHistory === false) return 'off';
    if (m.recordHistory === true) return 'full';
    return 'full';
  },
  // Precedence: meta.limits.<field> (null = unlimited) over the meta.limitsPreset preset.
  limits() {
    const m = this.w.meta || {};
    const preset = LIMITS_PRESETS[m.limitsPreset] || LIMITS_PRESETS['sandbox'];
    const out = Object.assign({}, preset);
    const over = (m.limits && typeof m.limits === 'object') ? m.limits : {};
    for (const k of Object.keys(over)) {
      const v = over[k];
      if (v === null || v === 'off' || v === false) { out[k] = null; continue; }
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) out[k] = Math.floor(n);
    }
    return out;
  },
  lim(name, s) {
    const v = this.limits()[name];
    const str = String(s == null ? '' : s);
    return (v == null || !Number.isFinite(v)) ? str : trunc(str, v);
  },
  // null = the legacy schema (unchanged). An object maps field -> true | false | 'newName'.
  schemaFieldConfig(agentId) {
    const p = this.w.meta && this.w.meta.prompt;
    if (!p || typeof p !== 'object') return null;
    let cfg = null;
    if (p.schemaFields && typeof p.schemaFields === 'object' && !Array.isArray(p.schemaFields)) cfg = Object.assign({}, p.schemaFields);
    const byAgent = p.schemaFieldsByAgent;
    if (agentId && byAgent && typeof byAgent === 'object' && !Array.isArray(byAgent) && byAgent[agentId] && typeof byAgent[agentId] === 'object') {
      cfg = Object.assign(cfg || {}, byAgent[agentId]);
    }
    return cfg;
  },
  // EN-10.2.4 (#4): when meta.prompt.schemaFields exists, it starts to apply (per
  // scenario and per agent) and the 'think' field is replaced by the declared
  // justification 'rationale' — with no arbitrary word limit.
  activeFields(agentId) {
    const p = this.w.meta && this.w.meta.prompt;
    const cf = this.schemaFieldConfig(agentId);
    if (!cf) {
      const f = p && Array.isArray(p.fields) ? p.fields : null;
      return (f && f.length) ? f.slice() : ['think', 'predict', 'confidence', 'plan', 'note', 'forget', 'action'];
    }
    const order = ['rationale', 'think', 'predict', 'confidence', 'plan', 'note', 'forget'];
    const out = [];
    for (const f of order) {
      const v = Object.prototype.hasOwnProperty.call(cf, f) ? cf[f] : undefined;
      if (v === false) continue;
      if (v === undefined) {
        // 'rationale' replaces 'think' by default when the schema is configured
        if (f === 'rationale') continue;
        out.push(f);
        continue;
      }
      if (v === true || typeof v === 'string') out.push(f);
    }
    if (!out.includes('action')) out.push('action');
    return out;
  },
  fieldKeys(agentId) {
    const cf = this.schemaFieldConfig(agentId);
    const out = {};
    for (const f of this.activeFields(agentId)) {
      if (f === 'action') { out.action = 'action'; continue; }
      const v = cf ? cf[f] : undefined;
      out[f] = (typeof v === 'string' && v.trim()) ? v.trim() : f;
    }
    return out;
  },
  // Precedence: meta.capabilities.<field> when defined; otherwise the legacy key
  // (meta.allowCreate / meta.agentRules / meta.maxInventory).
  capabilities() {
    const m = this.w.meta || {};
    const c = (m.capabilities && typeof m.capabilities === 'object') ? m.capabilities : {};
    const rules = c.allowAgentRules != null ? c.allowAgentRules : m.agentRules;
    const inv = c.maxInventory != null ? Number(c.maxInventory) : Number(m.maxInventory);
    return {
      allowCreate: c.allowCreate != null ? !!c.allowCreate : (m.allowCreate !== false),
      createAnywhere: !!c.createAnywhere,
      createStructuredProps: !!c.createStructuredProps,
      allowAgentRules: rules || 'author',
      maxInventory: (Number.isFinite(inv) && inv > 0) ? Math.floor(inv) : 4
    };
  },
  historyEvery() {
    const m = this.w.meta || {}, h = m.history;
    const n = (h && typeof h === 'object') ? (h.every != null ? h.every : h.interval) : (m.historyEvery != null ? m.historyEvery : 50);
    const v = Number(n);
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 50;
  },
  diffSnapshot(prev, cur) {
    const d = {};
    if (!prev) return { full: true };
    const keyed = arr => { const m = {}; for (const x of (arr || [])) if (x && x.id != null) m[x.id] = x; return m; };
    const cmp = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
    for (const key of ['rooms', 'doors', 'entities', 'agents']) {
      const pm = keyed(prev[key]), cm = keyed(cur[key]); const out = {};
      for (const id in cm) if (!pm[id] || cmp(pm[id], cm[id])) out[id] = cm[id];
      for (const id in pm) if (!(id in cm)) out[id] = null;
      if (Object.keys(out).length) d[key] = out;
    }
    if (prev.minds || cur.minds) {
      const pm = prev.minds || {}, cm = cur.minds || {}; const out = {};
      for (const id in cm) if (!pm[id] || cmp(pm[id], cm[id])) out[id] = cm[id];
      if (Object.keys(out).length) d.minds = out;
    }
    const pv = prev.vars || {}, cv = cur.vars || {}; const vv = {};
    for (const k in cv) if (cmp(pv[k], cv[k])) vv[k] = cv[k];
    for (const k in pv) if (!(k in cv)) vv[k] = null;
    if (Object.keys(vv).length) d.vars = vv;
    for (const key of ['rules', 'recipes', 'scheduled', 'episodes']) if (cmp(prev[key], cur[key])) d[key] = cur[key];
    const pmeta = prev.meta || {}, cmeta = cur.meta || {}; const mm = {};
    for (const k in cmeta) if (cmp(pmeta[k], cmeta[k])) mm[k] = cmeta[k];
    if (Object.keys(mm).length) d.meta = mm;
    return d;
  },
  applyDelta(base, d) { return applyDeltaTo(base, d); },
  stateHash() {
    // EN-10.2.4 (#8): the SHA-256 hash of the canonical serialisation of the world state
    try { return sha256(canonicalSerialize(this.snapshot(true))); } catch (e) { return '0'; }
  },
  // list of the violated invariants; a structured warning points at the exact tick.
  _recordIntegrity(tick) {
    const m = this.w.meta || {};
    if (m.integrity === false) return;
    const hash = this.stateHash();
    let violations = [];
    try { violations = validateInvariants(this) || []; } catch (e) { violations = [{ code: 'validator_error', id: null, detail: String(e && e.message || e) }]; }
    this.log.hashes.push({ tick, hash });
    this.log.invariants.push({ tick, violations });
    if (violations.length) {
      this.event({ type: 'integrity_violation', tick, violations, text: 'Integrity: ' + violations.length + ' violation(s) at tick ' + tick });
    }
  },
  recordCheckpoint() {
    const mode = this.historyMode();
    if (mode === 'off') return;
    const tick = this.w.meta.tick;
    const snapshot = this.snapshot(true);
    const last = this.checkpoints.at(-1);
    const replaceLast = (entry) => { if (last && last.tick === tick) this.checkpoints[this.checkpoints.length-1] = entry; else this.checkpoints.push(entry); };
    if (mode === 'full') {
      const every = this.historyEvery();
      const base = this.checkpoints.filter(c => c.kind === 'base' || c.kind == null).at(-1);
      const needBase = !base || base.tick === tick || (tick - base.tick) >= every;
      // EN-10.2.4 (#5): o cabecalho do checkpoint carrega o manifest_hash do run.
      if (needBase) { replaceLast({ tick, kind: 'base', snapshot, delta: null, manifest_hash: this.manifestHash || null }); this._lastSnap = snapshot; return; }
      const d = this.diffSnapshot(this._lastSnap, snapshot);
      if (!d || d.full || !Object.keys(d).length) { this._lastSnap = snapshot; return; }
      replaceLast({ tick, kind: 'delta', snapshot: null, delta: d });
      this._lastSnap = snapshot;
      return;
    }
    // summary: the full state at key points + a light summary per tick
    const full = last && last.tick === tick ? last : null;
    const eps = Object.values(this.w.episodes || {}).map(e => ({ id: e.id, status: e.status, t0: e.t0 == null ? null : e.t0, t1: e.t1 == null ? null : e.t1 }));
    const pv = this._lastVars || {}, cv = this.w.vars || {}; const changed = {};
    for (const k in cv) if (JSON.stringify(pv[k]) !== JSON.stringify(cv[k])) changed[k] = cv[k];
    for (const k in pv) if (!(k in cv)) changed[k] = null;
    const summary = {
      tick,
      positions: Object.values(this.w.agents || {}).map(a => ({ id: a.id, room: a.room })),
      vars: changed, episodes: eps, hash: this.stateHash()
    };
    const every = this.historyEvery();
    const base = this.checkpoints.filter(c => c.kind === 'base' || c.kind == null).at(-1);
    const needBase = !base || base.tick === tick || (tick - base.tick) >= every;
    if (needBase) replaceLast({ tick, kind: 'base', snapshot, delta: null, summary });
    else replaceLast({ tick, kind: 'summary', snapshot: null, delta: null, summary });
    this._lastVars = clone(this.w.vars);
    this._lastSnap = snapshot;
  },
  restoreHistory(log, checkpoints) {
    if (log) for (const key of Object.keys(this.log)) if (log[key]) this.log[key] = clone(log[key]);
    this.seq = this.log.events.reduce((max, e) => Math.max(max, e.seq || 0), 0);
    if (Array.isArray(checkpoints)) this.checkpoints = clone(checkpoints);
    this.recordCheckpoint();
  },
  restoreBundle(bundle) {
    if (!bundle || bundle.format !== 'house-at-the-limit/run@2' || !bundle.final_state || bundle.final_tick !== this.w.meta.tick) throw new Error('Invalid EN-10.1 run bundle or tick mismatch');
    const log = { personal: bundle.personal, forecasts: bundle.forecasts, rounds: bundle.rounds, events: bundle.events, decisions: bundle.decisions, observations: bundle.observations, llm: bundle.llm_calls, prompts: bundle.prompts, memory: bundle.memory_ops, knowledge: bundle.knowledge };
    if (Array.isArray(bundle.causal)) log.causal = bundle.causal;
    for (const [key, value] of Object.entries(log)) {
      if (key === 'prompts' ? !value || typeof value !== 'object' || Array.isArray(value) : !Array.isArray(value)) throw new Error('Run bundle is missing log ' + key);
    }
    if (!Array.isArray(bundle.checkpoints)) throw new Error('Run bundle is missing checkpoints');
    this.restoreHistory(log, bundle.checkpoints);
    this.initialSpec = clone(bundle.initial_spec || bundle.final_state);
    if (typeof bundle.run_id === 'string') this.runId = bundle.run_id;
    if (typeof bundle.started_at === 'string') this.startedAt = bundle.started_at;
  },
  stateAt(tick) {
    const list = this.checkpoints.filter(c => c.tick <= tick);
    if (!list.length) throw new Error('No recorded checkpoint at tick ' + tick);
    const exact = list.find(c => c.tick === tick);
    if (exact && exact.snapshot) return clone(exact.snapshot);
    if (this.historyMode() === 'summary') {
      const base = list.filter(c => c.snapshot).at(-1);
      if (!base) throw new Error('History is in summary mode: no full state at or before tick ' + tick);
      return clone(base.snapshot);
    }
    const base = list.filter(c => c.snapshot).at(-1);
    if (!base) throw new Error('No base snapshot at or before tick ' + tick);
    let state = clone(base.snapshot);
    for (const c of list) if (c.tick > base.tick && c.delta) state = this.applyDelta(state, c.delta);
    return state;
  },
  snapshot(withMinds = true) {
    const w = this.w;
    return clone({
      meta: Object.assign({}, w.meta, { rngState: this.rngStream.s }), vars: w.vars,
      rooms: Object.values(w.rooms), doors: Object.values(w.doors), entities: Object.values(w.entities),
      agents: Object.values(w.agents), rules: w.rules, recipes: w.recipes, scheduled: w.scheduled,
      minds: withMinds ? w.minds : undefined,
      episodes: w.episodes && Object.keys(w.episodes).length ? w.episodes : undefined
    });
  }
}));
