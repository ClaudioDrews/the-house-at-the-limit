// management
// Derived from the EN-10.3.1 single-file build.

import { ID_RE, LIMITS_PRESETS, RESERVED_IDS } from './constants.js';
import { Engine } from './engine.js';
import { validateInvariants } from './invariants.js';
import { checkEffects, checkRules, controllerLabel, normAgent, normDoor, normEntity, normMind, normRoom } from './spec.js';
import { Expr } from './../dsl/expression.js';
import { applyDeltaTo, bareMaps, canonicalSerialize, clone, hasOwn, own, sha256, slug, trunc } from './../util/index.js';
import { BEHAVIOUR_HASH_IGNORE, hashBehaviour } from './behaviour-hash.js';
import { archUndeclared } from './../architecture/limits.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- management -----

  addAgent(spec) {
    if (!spec || !ID_RE.test(spec.id || '')) throw new Error('invalid agent id');
    if (RESERVED_IDS.has(spec.id)) throw new Error('reserved agent id: ' + spec.id);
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
    delete this.w.agents[id]; delete this.w.minds[id];
    this.event({ type: 'quit', actor: id, room: a.room, text: a.name });
  },
  setController(id, cfg) { const a = this.w.agents[id]; if (!a) return; a.controller = Object.assign({}, cfg); delete a.controller.apiKey; a.model = controllerLabel(a.controller); if (this.w.meta.tick === 0) this.resetManifest(); },
  // A live patch. Each patch is one transaction: when it cannot be applied, the world, the
  // logs and the random streams are put back exactly as they were and the error is thrown.
  // A list is applied in order and stops at the first failure (what came before stays).
  // The operations are documented in src/engine/schema/world-schema.js (x-patch-ops).
  _patchCheckpoint() {
    const logs = {}, streams = {};
    for (const k of Object.keys(this.log)) if (Array.isArray(this.log[k])) logs[k] = this.log[k].length;
    for (const k of Object.keys(this._rngCache || {})) streams[k] = this._rngCache[k].rng.s;
    const buf = this.tickBuf;   // the buffer of the running tick, when the patch is applied inside one
    return { w: clone(this.w), logs, streams, seq: this.seq, rng: this.rngStream.s, mutations: this.stateMutations || 0, budget: this.effectBudget || 0,
      actors: buf && Array.isArray(buf.actors) ? buf.actors.length : null, rules: buf && Array.isArray(buf.rules) ? buf.rules.length : null };
  },
  _patchRollback(b) {
    this.w = bareMaps(b.w); this.seq = b.seq; this.rngStream.s = b.rng; this.stateMutations = b.mutations; this.effectBudget = b.budget;
    for (const k of Object.keys(b.logs)) if (Array.isArray(this.log[k])) this.log[k].length = b.logs[k];
    const buf = this.tickBuf;
    if (buf) { if (b.actors != null && Array.isArray(buf.actors)) buf.actors.length = b.actors; if (b.rules != null && Array.isArray(buf.rules)) buf.rules.length = b.rules; }
    const cache = this._rngCache;   // streams created by the failed patch are dropped, not kept
    if (cache) for (const k of Object.keys(cache)) { if (hasOwn(b.streams, k)) cache[k].rng.s = b.streams[k]; else delete cache[k]; }
  },
  _patchOp(p) { return p.op || (p.rule ? 'add_rule' : p.entity ? 'add_entity' : p.room ? 'add_room' : p.door ? 'add_door' : p.recipe ? 'add_recipe' : p.agent ? 'add_agent' : p.changes ? 'modify_entity' : p.do ? 'effects' : null); },
  // opts: what the caller declares about the patch. opts.by names who applied it ('human' for a person
  // driving the world); with opts.record the event also carries the patch itself, so that the stimulus
  // is in the record and not only in the state. Without opts the event carries the operation and what
  // it applies to, never the patch itself (an agent may carry a key).
  patch(p, opts) {
    if (Array.isArray(p)) { const out = []; for (const x of p) out.push(this.patch(x, opts)); return out; }
    if (!p || typeof p !== 'object') throw new Error('a patch must be an object or a list');
    p = clone(p);   // the world never shares an object with the caller
    const before = this._patchCheckpoint();
    const rec = opts && opts.record ? clone(p) : null;   // taken before the patch is applied
    try {
      const out = this._applyPatch(p), op = this._patchOp(p);
      const target = typeof out === 'string' ? out : (typeof p.id === 'string' ? p.id : (typeof p.path === 'string' ? p.path : null));
      // the event carries the operation and what it applies to, never the patch itself (an agent may carry
      // a key), unless the caller declares that this patch is an intervention to record (opts.by / opts.record)
      const ev = { type: 'patch', op, target, text: op + (target ? ' ' + target : '') };
      if (opts && opts.by) ev.by = String(opts.by);
      if (rec) ev.patch = rec;
      this.event(ev);
      return out;
    } catch (e) { this._patchRollback(before); throw e; }
  },
  _applyPatch(p) {
    const w = this.w;
    const op = this._patchOp(p);
    let out;
    switch (op) {
      case 'add_rule': out = this.addRule(p.rule, p.scope || null, p.author || 'observer'); break;
      case 'add_entity': {
        const e = Object.assign({ room: this.w.meta.spawn }, p.entity);
        const errs = []; if (!ID_RE.test(e.id || '')) e.id = slug(e.name || 'obj');
        let id = e.id; if (this.get(id) || RESERVED_IDS.has(id)) { let i = 2; while (this.get(id + '_' + i)) i++; id = id + '_' + i; } e.id = id;
        if (e.room && !this.w.rooms[e.room]) throw new Error('room does not exist: ' + e.room);
        checkRules(e.rules, 'entity.rules', errs); if (errs.length) throw new Error(errs.join('; '));
        this.w.entities[id] = normEntity(e); out = id;
        this.event({ type: 'spawn', target: id, room: this.roomOf(this.w.entities[id]), text: this.w.entities[id].name, by: 'patch' }); break;
      }
      case 'modify_entity': {
        const cur = w.entities[p.id]; if (!cur) throw new Error('no object with id ' + p.id);
        const ch = p.changes; if (!ch || typeof ch !== 'object' || Array.isArray(ch)) throw new Error('modify_entity needs "changes" (an object)');
        if (hasOwn(ch, 'id')) throw new Error('modify_entity: the id cannot be changed');
        // the next version is built and checked before anything is touched
        const next = Object.assign({}, cur, ch, { props: Object.assign({}, cur.props, ch.props || {}) });
        if (hasOwn(ch, 'holder')) { if (!next.holder && !hasOwn(ch, 'room')) next.room = cur.room || w.meta.spawn; }
        else if (hasOwn(ch, 'room')) next.holder = null;
        if (next.holder) next.room = null;
        if (next.room && !w.rooms[next.room]) throw new Error('room does not exist: ' + next.room);
        if (next.holder && !w.agents[next.holder]) throw new Error('agent does not exist: ' + next.holder);
        const errs = []; checkRules(next.rules, 'entity.rules', errs); if (errs.length) throw new Error(errs.join('; '));
        w.entities[p.id] = normEntity(next); out = p.id; break;
      }
      case 'add_room': {
        const r = p.room; if (!r || !ID_RE.test(r.id || '') || this.get(r.id)) throw new Error('invalid or duplicate room.id');
        if (RESERVED_IDS.has(r.id)) throw new Error('reserved room.id: ' + r.id);
        const errs = []; checkRules(r.rules, 'room.rules', errs); if (errs.length) throw new Error(errs.join('; '));
        this.w.rooms[r.id] = normRoom(r); out = r.id; this.event({ type: 'room_added', room: r.id, text: r.name || r.id }); break;
      }
      case 'remove_room': {
        const id = p.id; if (!w.rooms[id]) throw new Error('no room with id ' + id);
        const ids = Object.keys(w.rooms); if (ids.length < 2) throw new Error('the last room cannot be removed');
        let to = p.moveTo || null;
        if (to === id) throw new Error('moveTo is the room being removed: ' + id);
        if (to && !w.rooms[to]) throw new Error('room does not exist: ' + to);
        if (!to) to = (w.meta.spawn && w.meta.spawn !== id) ? w.meta.spawn : ids.find(r => r !== id);
        for (const a of Object.values(w.agents)) if (a.room === id) a.room = to;
        for (const e of Object.values(w.entities)) if (!e.holder && e.room === id) e.room = to;
        for (const d of Object.values(w.doors)) if (d.a === id || d.b === id) delete w.doors[d.id];
        delete w.rooms[id];
        if (w.meta.spawn === id) w.meta.spawn = to;
        const mt = w.meta.meeting; if (mt && Array.isArray(mt.rooms)) mt.rooms = mt.rooms.filter(r => r !== id);
        out = id; break;
      }
      case 'add_door': {
        const d = p.door; if (!d || !ID_RE.test(d.id || '') || this.get(d.id)) throw new Error('invalid or duplicate door.id');
        if (RESERVED_IDS.has(d.id)) throw new Error('reserved door.id: ' + d.id);
        if (!this.w.rooms[d.a] || !this.w.rooms[d.b]) throw new Error('door: rooms a/b do not exist');
        this.w.doors[d.id] = normDoor(d); out = d.id; this.event({ type: 'door_added', target: d.id, room: d.a }); break;
      }
      case 'add_recipe': { const r = p.recipe; if (!r || !r.a || !r.b || !r.result) throw new Error('a recipe needs a, b and result'); this.w.recipes.push(Object.assign({ id: 'recipe' + this.w.recipes.length }, r)); out = true; break; }
      case 'add_agent': {
        const a = p.agent; if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error('add_agent needs "agent"');
        if (a.room && !w.rooms[a.room]) throw new Error('room does not exist: ' + a.room);
        out = this.addAgent(a).id; break;
      }
      case 'remove_agent': {
        if (!w.agents[p.id]) throw new Error('no agent with id ' + p.id);
        this.removeAgent(p.id); out = p.id; break;
      }
      case 'set': {
        if (typeof p.path !== 'string' || !p.path) throw new Error('set needs "path" (e.g. vars.x or self.props.on)');
        let base = {};
        if (p.scope) { const x = this.get(p.scope); if (!x) throw new Error('scope does not exist: ' + p.scope); base = { self: x, room: w.rooms[this.roomOf(x)] || null }; }
        Expr.assign(p.path, p.value, this.ctx(base)); out = true; break;
      }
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
      default: throw new Error('unknown operation: ' + op + ' (use add_rule, add_entity, modify_entity, remove, add_room, remove_room, add_door, add_recipe, add_agent, remove_agent, set, effects, message)');
    }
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
    const preset = own(LIMITS_PRESETS, m.limitsPreset) || LIMITS_PRESETS['sandbox'];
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
  // null = no limit at all; 0 = nothing passes.
  lim(name, s) {
    const v = this.limits()[name];
    const str = String(s == null ? '' : s);
    if (v == null || !Number.isFinite(v)) return str;
    return v <= 0 ? '' : trunc(str, v);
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
  // (meta.allowCreate / meta.agentRules / meta.maxInventory); otherwise nothing is
  // restricted. The engine imposes no capability of its own:
  //   allowCreate            true (anyone) | 'author' (agents with canAuthor) | false (nobody)
  //   createAnywhere         true: the created object may go to any existing room
  //   createStructuredProps  true: props may be objects and arrays, not only scalars
  //   allowAgentRules        'all' | 'author' | 'none' — define_rule and objects created with rules
  //   maxInventory           null = unlimited; 0 = an agent can hold nothing
  capabilities() {
    const m = this.w.meta || {};
    const c = (m.capabilities && typeof m.capabilities === 'object') ? m.capabilities : {};
    const pick = k => (c[k] !== undefined ? c[k] : m[k]);
    const create = pick('allowCreate');
    const rules = c.allowAgentRules !== undefined ? c.allowAgentRules : m.agentRules;
    const inv = pick('maxInventory');
    const invN = (inv == null || inv === false || inv === 'off') ? null : Number(inv);
    return {
      allowCreate: create === undefined ? true : (create === 'author' ? 'author' : !!create),
      createAnywhere: c.createAnywhere === undefined ? true : !!c.createAnywhere,
      createStructuredProps: c.createStructuredProps === undefined ? true : !!c.createStructuredProps,
      allowAgentRules: rules === false ? 'none' : ((typeof rules === 'string' && rules) ? rules : 'all'),
      maxInventory: (invN != null && Number.isFinite(invN) && invN >= 0) ? Math.floor(invN) : null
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
      for (const id in pm) if (!hasOwn(cm, id)) out[id] = null;
      if (Object.keys(out).length) d[key] = out;
    }
    if (prev.minds || cur.minds) {
      const pm = prev.minds || {}, cm = cur.minds || {}; const out = {};
      for (const id in cm) if (!pm[id] || cmp(pm[id], cm[id])) out[id] = cm[id];
      if (Object.keys(out).length) d.minds = out;
    }
    const pv = prev.vars || {}, cv = cur.vars || {}; const vv = {};
    for (const k in cv) if (cmp(pv[k], cv[k])) vv[k] = cv[k];
    for (const k in pv) if (!hasOwn(cv, k)) vv[k] = null;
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
  // ----- the behaviour hash (decision D9) -----
  // What is in force: what an experiment set with setBehaviourHash(), else what the world declares
  // in meta.behaviourHash, else off with the default paths.
  behaviourHashConfig() {
    const m = this.w.meta && this.w.meta.behaviourHash;
    const src = this._behaviourHash || (m && typeof m === 'object' && !Array.isArray(m) ? m : (m === true ? { enabled: true } : {}));
    return { enabled: src.enabled === true || src.enabled === 'on', ignore: Array.isArray(src.ignore) ? src.ignore.filter(p => typeof p === 'string' && p) : BEHAVIOUR_HASH_IGNORE };
  },
  // The experiment layer switches the behaviour hash on or off and configures it. null returns to
  // the declaration of the world.
  setBehaviourHash(cfg) {
    const ok = cfg && typeof cfg === 'object' && !Array.isArray(cfg);
    this._behaviourHash = ok ? { enabled: cfg.enabled === true || cfg.enabled === 'on', ignore: Array.isArray(cfg.ignore) ? cfg.ignore.slice() : undefined } : null;
    if (this.w.meta.tick === 0) this.resetManifest();
    return this.behaviourHashConfig();
  },
  // The hash of the state without the paths that are not behaviour. Without options: the paths in
  // force (behaviourHashConfig()); { ignore: [...] } for other paths, { ignore: null } for none.
  behaviourHash(opts) {
    const ignore = opts && opts.ignore === null ? [] : (opts && Array.isArray(opts.ignore) ? opts.ignore : this.behaviourHashConfig().ignore);
    return hashBehaviour(this.snapshot(true), ignore);
  },
  // What the controllers of this world leave undeclared (decisions D10 and D11). A refusal is a
  // declaration without which the engine does not run that controller; a warning is a ceiling the
  // engine will not apply. Proceeding with warnings is allowed: the run is recorded with them.
  preflight() {
    const out = { refusals: [], warnings: [] }, meta = this.w.meta || {};
    for (const a of Object.values(this.w.agents || {})) {
      const c = a.controller || {};
      if (c.type !== 'llm') continue;
      const u = archUndeclared(c, meta);
      for (const key of u.keys) (key === 'frameSize' ? out.refusals : out.warnings).push({ agent: a.id, mode: u.mode, key });
    }
    return out;
  },
  // list of the violated invariants; a structured warning points at the exact tick.
  _recordIntegrity(tick) {
    const m = this.w.meta || {};
    const bh = this.behaviourHashConfig();
    if (bh.enabled) this.log.behaviour_hashes.push({ tick, hash: hashBehaviour(this.snapshot(true), bh.ignore) });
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
    for (const k in pv) if (!hasOwn(cv, k)) changed[k] = null;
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
