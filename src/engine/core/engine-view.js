// individual perception
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './engine.js';
import { clone, dict, hasOwn, norm, trunc, hashStr } from '../util/index.js';
import { stateName } from './spec.js';
import { Expr } from './../dsl/expression.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({


  // ----- individual perception -----

  _brief(e, held) {
    const b = { id: e.id, name: e.name };
    if (e.desc) b.desc = this.lim('briefDescChars', e.desc);
    if (e.props.switchable) b.on = !!e.props.on;
    if (this.emitsLight(e)) b.glowing = true;
    return b;
  },
  preview(aid) { return this.observe(aid, false); },
  observe(aid, commit = true) {
    const a = this.w.agents[aid]; const m = this.mind(aid); const tick = this.w.meta.tick;
    const r = this.w.rooms[a.room]; const lit = this.isLit(a.room);
    if (commit) m.visited[a.room] = tick;
    const see = this.entitiesIn(a.room, false).filter(e => this.canSee(a, e)).map(e => this._brief(e));
    const agents = []; let unseen = 0;
    for (const o of this.agentsIn(a.room)) {
      if (o === a) continue;
      if (this.agentVisible(a, o)) { if (commit) m.met[o.id] = tick; agents.push({ id: o.id, name: o.name, holding: this.inventory(o.id).filter(e => !e.props.hidden && (lit || this.emitsLight(e))).map(e => e.name) }); }
      else unseen++;
    }
    const exits = this.doorsOf(a.room).map(d => { const o = this.other(d, a.room); return { door: d.id, to: o, to_name: this.knowsRoom(aid, o) ? this.w.rooms[o].name : '?', state: d.state }; });
    const map = {}; for (const id of Object.keys(m.visited)) if (this.w.rooms[id]) map[id] = this.w.rooms[id].name;
    const obs = {
      tick,
      you: { id: a.id, name: a.name, room: a.room, holding: this.inventory(aid).filter(e => !e.props.hidden).map(e => this._brief(e, true)) },
      room: { id: r.id, name: r.name, lit, desc: lit ? this._roomDesc(r) : 'Dark. You can barely see anything.' },
      see, agents, exits,
      // EN-10.2.3: each line carries the ID of the evidence that originated it.
      perceived: m.inbox.map(x => `[t${x.t}]` + (x.ev ? ` [${x.ev}]` : '') + ` ${x.text}`),
      last_result: m.lastResult ? { action: m.lastResult.action, status: m.lastResult.status, text: m.lastResult.text, evidence: m.lastResult.evidence || null } : null,
      known_rooms: map
    };
    const mem = this.memCfg();
    const recentOf = list => list.map(h => ({
        tick: h.tick, intent: h.intent || null, resolved_verb: h.resolved_verb || null,
        target: h.target || null, status: h.status, result: this.lim('recentResultChars', h.text) }));
    // null = unlimited: every previous turn / every note.
    if (mem.recentTurns == null) obs.recent = recentOf(m.history.slice(0, -1));
    else if (mem.recentTurns > 0) obs.recent = recentOf(m.history.slice(-(mem.recentTurns + 1), -1));
    if (mem.maxNotes == null || mem.maxNotes > 0) obs.notes = m.notes.map((n, i) => `${i}: ${n.text}`);
    obs.affordances = this._affordances(a, r, see);
    const meta = this.w.meta;
    const meeting = this.meetingFor(aid), channels = this.channelsFor(aid), forecasts = this.forecastsFor(aid);
    if (meeting) obs.meeting = meeting.rooms.map(id => ({id, name:this.w.rooms[id].name}));
    if (channels) obs.channels = clone(channels);
    if (forecasts) obs.forecasts = forecasts.filter(q => see.some(e => e.id === q.target) || obs.you.holding.some(e => e.id === q.target)).map(({id,question,verb,target,required}) => ({id,question,verb,target,required: required !== false}));
    if (meta.encoding) obs.layout = this._layout(r, see, meta.encoding);
    const clues = this.cluesFor(aid).filter(c => c.enabled !== false && (!c.agent || c.agent === aid) && (!c.room || c.room === r.id) && (!c.rooms || [].concat(c.rooms).includes(r.id)) && (!c.from || tick >= c.from) && (!c.until || tick <= c.until));
    if (clues.length) obs.clues = clues.map(c => c.text);
    if (unseen) obs.presence = unseen === 1 ? 'You sense someone nearby in the dark.' : `You sense ${unseen} presences in the dark.`;
    if (this.w.meta.ended) obs.ended = this.w.meta.ended;
    this.researchObserve(aid, obs);
    if (m.warnings && m.warnings.length) { obs.warnings = m.warnings.slice(); m.warnings = []; }
    if (commit) {
      obs.evidence = this._evidence(aid, 'observation', 'direct_observation', r.name + ': ' + obs.room.desc + ' Visible: ' + see.map(e => e.name).join(', '));
      obs.knowledge = this._knowledgeView(aid);
      m.inbox = [];
      this.log.observations.push({ tick, agent: aid, obs: clone(obs) });
      this.personal(aid,'observation',[r.name, obs.room.desc, 'Visible: '+see.map(e=>e.name).join(', '), 'Present: '+agents.map(e=>e.name).join(', '), ...(obs.clues||[])].join(' · '));
    }
    if (!commit) obs.knowledge = this._knowledgeView(aid);
    return obs;
  },
  // public variables (meta.publicVars, or variables not used only in hidden rules).
  _publicVars() {
    const m = this.w.meta;
    if (Array.isArray(m.publicVars)) { const o = dict(); for (const k of m.publicVars) if (hasOwn(this.w.vars, k)) o[k] = this.w.vars[k]; return o; }
    const hidden = new Set();
    const scan = (rules, secret) => { for (const r of rules || []) { if (!secret && !r.secret) continue;
      const txt = String(r.if || '') + ' ' + String(r.msg || '') + ' ' + JSON.stringify(r.do || '');
      for (const k of Object.keys(this.w.vars)) if (txt.includes(k)) hidden.add(k); } };
    for (const e of Object.values(this.w.entities || {})) scan(e.rules, !!(e.props && e.props.hidden));
    scan(this.w.rules, false);
    const o = dict(); for (const k in this.w.vars) if (!hidden.has(k)) o[k] = this.w.vars[k];
    return o;
  },
  _roomDesc(r) {
    const desc = String(r.desc || ''); if (desc.indexOf('{') < 0) return desc;
    const c = this.ctx({ room: r }); c.scope.vars = this._publicVars();
    try { return Expr.tpl(desc, c); } catch (e) { return desc; }
  },
  // EN-10.2.3 — affordances without duplicating what 'see' already brings (id, name, example, note).
  //   minimal (default): only the ids and a single example.
  //   declared_verbs: the ids + the verbs declared by the world.
  //   full: formato EN-10.2 (compatibilidade).
  _affordances(agent, room, see) {
    const mode = String((this.w.meta && this.w.meta.affordanceMode) || 'minimal').toLowerCase();
    const ids = (see || []).map(b => b.id);
    if (mode === 'full') return (see || []).map(b => ({ id: b.id, name: b.name,
      examples: [{ do: 'inspect', target: b.id }],
      note: 'Example syntax only; effects and availability must be discovered.' }));
    if (mode === 'declared_verbs') return { ids, declared_verbs: Object.keys(this.verbsFor(agent.id) || {}), example: { do: 'inspect', target: ids[0] || '<id>' } };
    return { ids, example: { do: 'inspect', target: ids[0] || '<id>' } };
  },
  describe(a) {
    const r = this.w.rooms[a.room]; const lit = this.isLit(a.room);
    const ents = this.entitiesIn(a.room, false).filter(e => this.canSee(a, e));
    const ags = this.agentsIn(a.room).filter(o => o !== a && this.agentVisible(a, o));
    const exits = this.doorsOf(a.room).map(d => { const o = this.other(d, a.room); return (this.knowsRoom(a.id, o) ? this.w.rooms[o].name : '? (' + o + ')') + ' [' + stateName(d.state) + ']'; });
    let s = lit ? `${r.name}: ${this._roomDesc(r)}` : `${r.name}: dark.`;
    s += ' ' + this.msgText('seeLead', 'You see') + ': ' + (ents.length ? ents.map(e => e.name + (e.desc ? ' — ' + this.lim('roomBriefChars', e.desc) : '')).join('; ') : (lit ? 'nothing remarkable' : 'almost nothing')) + '.';
    if (ags.length) s += ' Present: ' + ags.map(o => o.name).join(', ') + '.';
    // hideUnusedObservationFields (opt-in): no "Exits: none visible." sentence when there are no exits
    if (exits.length || !(this.w.meta && this.w.meta.hideUnusedObservationFields === true)) s += ' Exits: ' + (exits.join('; ') || 'none visible') + '.';
    return s;
  },
  _notFound(a, ref) {
    if (this.isLit(a.room)) return this.msgText('notFound', `You do not perceive "${trunc(ref, 40)}" here.`, { ref: trunc(ref, 40) });
    return `It is too dark to make out "${trunc(ref, 40)}".`;
  },
  // Opt-in message override (default off): meta.messages.<key> replaces the engine's stock text for that
  // key; {name} placeholders are filled from vars. Without meta.messages the stock text is returned as is.
  msgText(key, def, vars) {
    const M = this.w && this.w.meta && this.w.meta.messages;
    const t = M && typeof M === 'object' ? M[key] : null;
    if (typeof t !== 'string' || !t.trim()) return def;
    return t.replace(/\{(\w+)\}/g, (mm, k) => (vars && vars[k] != null ? String(vars[k]) : mm));
  },
  // Opt-in agent-facing shape of the observation (default off: returns `obs` itself, untouched).
  //   meta.observationAliases            { 'tick': 'step', 'room': 'session', 'recent[].tick': 'step', ... }
  //                                      dotted paths on the INTERNAL names; arrays of objects use '[]'.
  //   meta.hideObservationFields         [paths always omitted from the agent-facing view]
  //   meta.hideUnusedObservationFields   true: omit empty exits / agents / known_rooms / you.holding and room.lit when true
  // Only the view sent to the model changes. E.observe(), E.preview(), E.log.observations and the exported
  // data keep the internal names. Also applied to the DELTA history line (top-level keys).
  agentView(obs) {
    const m = this.w && this.w.meta || {};
    const al = (m.observationAliases && typeof m.observationAliases === 'object') ? m.observationAliases : null;
    const hide = Array.isArray(m.hideObservationFields) ? new Set(m.hideObservationFields.map(String)) : null;
    const unused = m.hideUnusedObservationFields === true;
    if (!obs || typeof obs !== 'object' || (!(al && Object.keys(al).length) && !(hide && hide.size) && !unused && !(m.observationClock && m.observationClock.start))) return obs;
    const isEmpty = v => v == null || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
    const isUnused = (path, v) => (path === 'exits' || path === 'agents' || path === 'known_rooms' || path === 'you.holding') ? isEmpty(v)
      : (path === 'room.lit' ? v === true : false);
    const plain = v => v && typeof v === 'object' && !Array.isArray(v);
    const walk = (o, prefix) => {
      const out = {};
      for (const k of Object.keys(o)) {
        const path = prefix ? prefix + '.' + k : k, v = o[k];
        if (hide && hide.has(path)) continue;
        if (unused && isUnused(path, v)) continue;
        let nv = v;
        if (plain(v)) nv = walk(v, path);
        else if (Array.isArray(v) && v.some(plain)) nv = v.map(x => plain(x) ? walk(x, path + '[]') : x);
        out[al && Object.prototype.hasOwnProperty.call(al, path) ? al[path] : k] = nv;
      }
      return out;
    };
    const view = walk(obs, '');
    // meta.observationClock (opt-in): wall-clock field after the step counter.
    // { start: 'YYYY-MM-DDTHH:MM' (local), tz: '-03:00', field: 'time', stepMinutes: 1, var: 'clock_min' }
    // Harness v2 (opt-in, off unless set): start may carry seconds ('YYYY-MM-DDTHH:MM:SS'); secVar names a var holding
    // elapsed SECONDS (added to the clock); seconds: true prints HH:MM:SS. Without these keys nothing changes.
    const ck = m.observationClock;
    if (ck && typeof ck === 'object' && ck.start && Object.prototype.hasOwnProperty.call(obs, 'tick')) {
      const startStr = String(ck.start);
      const base = Date.parse(ck.seconds === true && startStr.length >= 19 ? startStr.slice(0, 19) + 'Z' : startStr.slice(0, 16) + ':00Z');
      const extra = ck.var ? Number((this.w.vars || {})[ck.var]) || 0 : 0;
      const extraSec = ck.secVar ? Number((this.w.vars || {})[ck.secVar]) || 0 : 0;
      const mins = Number(obs.tick || 0) * (ck.stepMinutes == null ? 1 : Number(ck.stepMinutes)) + extra;
      if (!isNaN(base)) {
        const d = new Date(base + mins * 60000 + Math.round(extraSec) * 1000), p2 = n => String(n).padStart(2, '0');
        const ts = d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + (ck.seconds === true ? ':' + p2(d.getUTCSeconds()) : '') + (ck.tz ? ' ' + ck.tz : '');
        const out = {}, after = Object.prototype.hasOwnProperty.call(view, al && al.tick ? al.tick : 'tick') ? (al && al.tick ? al.tick : 'tick') : null;
        if (!after) out[ck.field || 'time'] = ts;
        for (const k of Object.keys(view)) { out[k] = view[k]; if (k === after) out[ck.field || 'time'] = ts; }
        return out;
      }
    }
    return view;
  },
  // Opt-in (default off): meta.observationFormat = { varied: true } varies the LAYOUT of the observation JSON per tick
  // (compact / indented / last_output first / last_output as a plain string); the content and the JSON contract are unchanged. Deterministic from
  // (meta.seed, tick). Without the key the observation is JSON.stringify(view), exactly as before.
  formatObservation(view, tick) {
    const f = this.w && this.w.meta && this.w.meta.observationFormat;
    if (!f || typeof f !== 'object' || f.varied !== true || !view || typeof view !== 'object') return JSON.stringify(view);
    const h = (hashStr('fmt|' + (Number(this.w.meta.seed) || 0) + '|' + Number(tick || 0)) >>> 0) % 4;
    if (h === 1) return JSON.stringify(view, null, 2);
    if (h === 2 && Object.prototype.hasOwnProperty.call(view, 'last_output')) {
      const out = {}; const lead = Object.keys(view).filter(k => k === 'time' || k === 'last_output');
      for (const k of lead) out[k] = view[k];
      for (const k of Object.keys(view)) if (!lead.includes(k)) out[k] = view[k];
      return JSON.stringify(out);
    }
    if (h === 3 && view.last_output && typeof view.last_output === 'object' && view.last_output.status === 'ok' && typeof view.last_output.text === 'string') {
      return JSON.stringify(Object.assign({}, view, { last_output: view.last_output.text }));   // plain string instead of the structured record
    }
    return JSON.stringify(view);
  },
  findThing(agent, ref, opts = {},
) {
    if (ref == null || ref === '') return null;
    if (typeof ref === 'object') ref = ref.id || ref.name || '';
    ref = String(ref).trim(); if (!ref) return null;
    const cands = [];
    if (opts.entities !== false) for (const e of Object.values(this.w.entities)) if (this.canSee(agent, e)) cands.push(e);
    if (opts.agents !== false) for (const o of this.agentsIn(agent.room)) if (o !== agent && this.agentVisible(agent, o)) cands.push(o);
    if (opts.doors !== false) for (const d of this.doorsOf(agent.room)) cands.push(d);
    if (opts.self) cands.push(agent);
    let f = cands.find(x => x.id === ref); if (f) return f;
    const n = norm(ref);
    // EN-10.2.3 (Part II.14): when several objects have the same name, the resolution is
    // scoped: the one that belongs to an active episode of the agent (episode.id) wins.
    const scope = this.episodeScope(agent.id);
    const sameName = cands.filter(x => x.name && norm(x.name) === n);
    if (sameName.length > 1 && scope.length) {
      const inScope = sameName.filter(x => x.props && scope.includes(x.props.episode));
      if (inScope.length) { f = inScope[0]; return f; }
    }
    f = sameName[0]; if (f) return f;
    if (opts.doors !== false) {
      const d = this.doorsOf(agent.room).find(d => { const o = this.w.rooms[this.other(d, agent.room)]; return o && (o.id === ref || (this.knowsRoom(agent.id, o.id) && norm(o.name) === n)); });
      if (d) return d;
    }
    const tail = cands.filter(x => { const cn = norm(x.name || ''); return cn && n && (cn === n || cn.endsWith(' ' + n)); });
    if (tail.length === 1) return tail[0];
    const part = cands.filter(x => { const cn = norm(x.name || ''); return cn && n && (cn.includes(n) || (n.length > 3 && n.includes(cn))); });
    return part.length === 1 ? part[0] : null;
  }
}));
