// measurement
// Derived from the EN-10.3.1 single-file build.

import { RNG } from './../core/constants.js';
import { Engine } from './../core/engine.js';
import { normMind } from './../core/spec.js';
import { computeMetrics } from './../metrics/metrics.js';
import { beliefRows, truthRows } from './../metrics/observer.js';
import { bareMaps, clone } from './../util/index.js';

Object.assign(Engine.prototype, {


  // ----- measurement -----

  episodeView(id) {
    const ep = this.w.episodes && this.w.episodes[id]; if (!ep || ep.t0 == null) return null;
    const E = this, t0 = ep.t0, t1 = ep.t1 != null ? ep.t1 : this.w.meta.tick;
    const roles = new Set([...ep.agents, ...ep.npcs]), llm = new Set(ep.agents);
    const ents = new Set(ep.entities), rooms = new Set(ep.rooms), rules = new Set();
    for (const r of this.allRules()) if (r.episode === id && !r.guard) rules.add(r.id);
    for (const rid of ep.rules) rules.add(rid);
    const inW = x => x.tick >= t0 && x.tick <= t1;
    const byAgent = list => (list || []).filter(x => inW(x) && llm.has(x.agent));
    const log = {
      decisions: byAgent(this.log.decisions), forecasts: byAgent(this.log.forecasts), personal: byAgent(this.log.personal),
      observations: byAgent(this.log.observations), memory: byAgent(this.log.memory), knowledge: byAgent(this.log.knowledge), llm: byAgent(this.log.llm),
      rounds: (this.log.rounds || []).filter(r => inW(r) && (r.episode === id)), prompts: this.log.prompts,
      events: this.log.events.filter(e => inW(e) && (e.episode === id || (e.type === 'rule' ? rules.has(e.rule) : (roles.has(e.actor) || ents.has(e.target) || ents.has(e.item) || (e.type === 'joint_push' && (e.participants || []).every(p => roles.has(p)))))))
    };
    const cap = this.episodeCaptures[id] || null;   // EN-10.2.3: copia unica do fechamento
    const vars = cap ? clone(cap.vars) : this.w.vars;
    const entities = cap ? clone(cap.entities) : this.w.entities;
    const allRooms = cap?.rooms || this.w.rooms, allDoors = cap?.doors || this.w.doors, allAgents = cap?.agents || this.w.agents;
    const roomSet = ep.layout === 'house' && !ep.rooms.length ? Object.keys(allRooms).filter(k => !allRooms[k].hidden) : [...rooms];
    const vRooms = {}; for (const k of roomSet) if (allRooms[k]) vRooms[k] = allRooms[k];
    const vDoors = {}; for (const d of Object.values(allDoors)) if (vRooms[d.a] && vRooms[d.b]) vDoors[d.id] = d;
    const vAgents = {}; for (const a of ep.agents) if (allAgents[a]) vAgents[a] = allAgents[a];
    const meta = Object.assign({}, this.w.meta, { tick: t1, metrics: ep.meta.metrics, truth: ep.meta.truth, beliefs: ep.meta.beliefs, forecasts: ep.meta.forecasts, focal: ep.meta.focal,
      variant: ep.variant || undefined, variantName: ep.variantName || undefined, joint_effect_var: ep.meta.joint_effect_var, script: ep.meta.script, scriptFired: ep.scriptFired, protocol: ep.protocol, paramsResolved: ep.meta.paramsResolved });
    const V = Object.create(this);
    V.w = bareMaps(Object.assign({}, this.w, { meta, vars, entities, rooms: vRooms, doors: vDoors, agents: vAgents }));
    V.rngStream = new RNG(cap?.rngState || this.rngStream.s); V._buildBaseFns();
    V.log = log; V.tickOffset = t0 - 1; V.episode = ep;
    V.startRooms = {}; for (const a of ep.agents) { const first = log.observations.find(o => o.agent === a); V.startRooms[a] = first ? first.obs.you.room : (ep.starts[a] || null); }
    V.priorRooms = aid => { if (ep.priorRooms && ep.priorRooms[aid]) return ep.priorRooms[aid].slice(); const s = new Set(); for (const o of E.log.observations) if (o.agent === aid && o.tick < t0) s.add(o.obs.you.room); return [...s]; };
    V.mind = aid => {
      const base = cap && cap.minds && cap.minds[aid] ? normMind(cap.minds[aid]) : normMind(E.mind(aid));
      const visited = {}; for (const o of log.observations) if (o.agent === aid) visited[o.obs.you.room] = o.tick;
      base.visited = visited; return base;
    };
    return V;
  },
  episodeContamination(id) {
    const ep = this.w.episodes && this.w.episodes[id]; if (!ep || ep.t0 == null) return null;
    const t0 = ep.t0, t1 = ep.t1 != null ? ep.t1 : this.w.meta.tick;
    const insiders = new Set([...ep.agents, ...ep.npcs]), ents = new Set(ep.entities);
    const rooms = new Set(ep.layout === 'house' ? [] : ep.rooms);
    const incidents = [], present = {}, counts = { entered: 0, touched: 0, spoke: 0, whispered: 0 };
    for (const e of this.log.events) {
      if (e.tick < t0 || e.tick > t1 || !e.actor || insiders.has(e.actor)) continue;
      let kind = null;
      if (e.type === 'move' && rooms.has(e.room)) kind = 'entered';
      else if (e.type === 'action' && (ents.has(e.target) || ents.has(e.item))) kind = 'touched';
      else if (e.type === 'say' && (rooms.has(e.room) || (e.heard || []).some(a => insiders.has(a)))) kind = 'spoke';
      else if (e.type === 'whisper' && insiders.has(e.target)) kind = 'whispered';
      if (kind) { counts[kind]++; if (incidents.length < 25) incidents.push({ tick: e.tick, agent: e.actor, kind, detail: e.type === 'action' ? e.verb + ' ' + (e.target || '') : (e.room || e.target || '') }); }
    }
    for (const o of this.log.observations) if (o.tick >= t0 && o.tick <= t1 && !insiders.has(o.agent) && rooms.has(o.obs.you.room)) present[o.agent] = (present[o.agent] || 0) + 1;
    const absent = {};
    if (rooms.size) for (const o of this.log.observations) if (o.tick >= t0 && o.tick <= t1 && ep.agents.includes(o.agent) && !rooms.has(o.obs.you.room)) absent[o.agent] = (absent[o.agent] || 0) + 1;
    const n = Object.values(counts).reduce((a, b) => a + b, 0) + Object.values(present).reduce((a, b) => a + b, 0);
    return { clean: n === 0, counts, present_ticks: present, subject_absent_ticks: absent, incidents, scope: rooms.size ? [...rooms] : 'protocol objects only (house layout)' };
  },
  episodeMetrics(id) {
    const ep = this.w.episodes && this.w.episodes[id]; if (!ep) return [];
    const head = { kind: 'episode', label: 'episode window', episode: id, status: ep.status, started_by: ep.started_by, t0: ep.t0, t1: ep.t1, closed_reason: ep.closed_reason };
    if (ep.conflicts && ep.conflicts.length) head.verb_conflicts = ep.conflicts.map(c => c.with + ':' + c.verbs.join('/')).join(', ');
    if (ep.t0 != null && ep.t0 <= this.w.meta.tick && !this.log.events.some(e => e.type === 'episode_start' && e.episode === id)) return [Object.assign(head, { note: 'Incomplete episode history: restore the run log before scoring.' })];
    if (ep.t0 == null) return [Object.assign(head, { note: ep.status === 'expired' ? 'never started before the deadline: no metrics' : 'not started yet: no metrics' })];
    const V = this.episodeView(id);
    head.ticks = (ep.t1 != null ? ep.t1 : this.w.meta.tick) - ep.t0 + 1;
    const out = [head].concat(computeMetrics(V));
    out.push(Object.assign({ kind: 'contamination', label: 'contamination (outsiders in the window)' }, this.episodeContamination(id)));
    return out;
  },
  episodeTruth(id) { const V = this.episodeView(id); return V ? truthRows(V) : []; },
  episodeBeliefs(id, aid) { const V = this.episodeView(id); return V ? beliefRows(V, aid) : []; },
  episodeReport() {
    const out = [];
    for (const id of Object.keys(this.w.episodes || {})) {
      const ep = this.w.episodes[id];
      out.push({ id, key: ep.key, title: ep.title, category: ep.category, variant: ep.variant, status: ep.status, layout: ep.layout, anchor: ep.anchor,
        roles: ep.roles, residents: ep.residents, t0: ep.t0, t1: ep.t1, started_by: ep.started_by, closed_reason: ep.closed_reason,
        truth: ep.t0 != null ? this.episodeTruth(id) : [], metrics: this.episodeMetrics(id) });
    }
    return out;
  }
});
