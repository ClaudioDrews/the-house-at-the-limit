// tick hooks
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';
import { Expr } from './../dsl/expression.js';
import { clone, hasOwn } from './../util/index.js';

Object.assign(Engine.prototype, {


  // ----- tick hooks -----

  _episodesBegin() {
    const eps = this.w.episodes;
    this._epSealed = null;
    if (eps) for (const id of Object.keys(eps)) {
      const ep = eps[id];
      if (ep.status === 'armed') {
        const queued = !!ep.deferred;
        const why = ep.deferred || this._episodeTriggered(ep);
        const due = ep.deadline != null && this.w.meta.tick - ep.mounted_at >= ep.deadline;
        const requested = why || (due && ep.fallback === 'bring' ? 'fallback' : null);
        if (requested) {
          if (Object.values(eps).some(o => o !== ep && o.status === 'active')) {
            if (!ep.deferred) this.event({ type: 'episode_deferred', episode: id, text: 'Queued until the active episode closes.' });
            ep.deferred = requested;
          } else {
            delete ep.deferred;
            // Contact before a queued window is prior exposure, not the first measured tick.
            this._startEpisode(ep, why === 'touch' && queued ? 'queued_touch' : requested, requested === 'fallback');
          }
        } else if (due) { ep.status = 'expired'; this.event({ type: 'episode_expire', episode: id, text: ep.title }); }
      } else if (ep.status === 'active') this._runEpisodeScript(ep);
    }
    this._residentsTick();
  },
  _episodesEnd() {
    const eps = this.w.episodes; if (!eps) return;
    for (const id of Object.keys(eps)) {
      const ep = eps[id]; if (ep.status !== 'active') continue;
      if (ep.meta.meeting) this._resolveEpisodeMeeting(ep);
      if (!ep.pending && ep.ticks > 0 && this.w.meta.tick - ep.t0 + 1 >= ep.ticks) ep.pending = { reason: 'duration', text: null, tick: this.w.meta.tick };
      if (ep.pending) this._closeEpisode(ep);
    }
  },
  _episodeTriggered(ep) {
    if (ep.manualStart) return 'manual';
    const t = ep.trigger || {}, tick = this.w.meta.tick, subj = ep.subjects.length ? ep.subjects : ep.agents;
    if (t.manual) return null;
    if (t.at != null && tick - ep.mounted_at >= Number(t.at)) return 'at';
    if (t.enter) { const rooms = [].concat(t.enter); if (subj.some(a => this.w.agents[a] && rooms.includes(this.w.agents[a].room))) return 'enter'; }
    if (t.touch) { const ents = new Set(ep.entities); const prev = tick - 1; for (let i = this.log.events.length - 1; i >= 0; i--) { const e = this.log.events[i]; if (e.tick < prev) break; if (e.type === 'action' && subj.includes(e.actor) && (ents.has(e.target) || ents.has(e.item))) return 'touch'; } }
    if (t.when) { try { if (Expr.truthy(Expr.evaluate(String(t.when), this.ctx({})))) return 'when'; } catch (e) { } }
    return null;
  },
  _startEpisode(ep, why, forceBring) {
    const w = this.w, tick = w.meta.tick;
    // a touch happened in the previous tick: that tick is the first tick of the window
    ep.priorRooms = Object.fromEntries(ep.agents.map(a => [a, Object.keys(this.mind(a).visited)]));
    ep.saved.doors = Object.fromEntries((ep.meta.restoreDoors || []).filter(id => w.doors[id]).map(id => [id, w.doors[id].state]));
    ep.status = 'active'; ep.t0 = why === 'touch' ? tick - 1 : tick; ep.started_by = why;
    for (const id of ep.concealed.entities) if (w.entities[id]) w.entities[id].props.hidden = false;
    for (const id of ep.concealed.rooms) if (w.rooms[id]) w.rooms[id].hidden = false;
    for (const id of ep.concealed.doors) if (w.doors[id]) w.doors[id].hidden = false;
    for (const r of this.allRules()) if (r.episode === ep.id && !r.guard) r.enabled = true;
    const ctxClues = []; for (const c of ep.meta.clues) { const o = Object.assign({}, c); if (c.from) o.from = tick + Number(c.from) - 1; if (c.until) o.until = tick + Number(c.until) - 1; ctxClues.push(o); }
    ep.meta.clues = ctxClues;
    for (const aid of ep.agents) {
      const a = w.agents[aid]; if (!a) continue;
      ep.saved.goals[aid] = a.goal; (ep.saved.personas = ep.saved.personas || {})[aid] = a.persona;
      const g = ep.goals[aid] || '';
      if (ep.goalMode === 'replace') a.goal = g;
      else if (ep.goalMode === 'append' && g) a.goal = (a.goal ? a.goal + ' ' : '') + 'CURRENT TASK: ' + g;
      for (const n of ep.briefings[aid] || []) this._addNote(aid, n.text, n.src || 'briefing');
    }
    const bring = forceBring || ep.bring;
    for (const aid of [...ep.agents, ...ep.npcs]) {
      const a = w.agents[aid]; const to = ep.starts[aid]; if (!a || !to || !w.rooms[to]) continue;
      if (ep.npcs.includes(aid)) { a.props.busy = ep.id; if (a.room !== to) this._moveAgent(a, to, 'episode', null); continue; }
      if (bring && a.room !== to) { this._moveAgent(a, to, 'episode_bring', null); this.mind(aid).visited[to] = tick; this.perceive(aid, 'You find yourself in ' + w.rooms[to].name + '.', 'move'); }
    }
    // two windows open at once for the same inhabitant must not share a custom verb: both
    // protocols would react to it. The engine still runs, and says so in both reports.
    const mine = Object.keys(ep.meta.verbs || {});
    for (const o of Object.values(w.episodes)) {
      if (o === ep || o.status !== 'active') continue;
      const shared = mine.filter(v => o.meta.verbs && hasOwn(o.meta.verbs, v));
      const people = ep.agents.filter(a => o.agents.includes(a));
      if (shared.length && people.length) {
        (ep.conflicts = ep.conflicts || []).push({ with: o.id, verbs: shared, agents: people });
        (o.conflicts = o.conflicts || []).push({ with: ep.id, verbs: shared, agents: people });
        this.event({ type: 'error', episode: ep.id, text: 'episodes ' + ep.id + ' and ' + o.id + ' share the verb(s) ' + shared.join(', ') + ' for ' + people.join(', ') + ': both react to it' });
      }
    }
    this.event({ type: 'episode_start', episode: ep.id, text: ep.title + ' · started by ' + why });
    this._runEpisodeScript(ep);
  },
  _runEpisodeScript(ep) {
    const rel = this.w.meta.tick - ep.t0 + 1;
    (ep.meta.script || []).forEach((s, i) => {
      if (ep.scriptFired.includes(i) || !(Number(s.at) <= rel)) return;
      ep.scriptFired.push(i);
      const c = this.ctx({ room: s.room ? this.w.rooms[s.room] || null : null, event: { type: 'script', index: i, episode: ep.id } });
      c.scope.tick = rel; c.scope.world = Object.assign({}, c.scope.world, { tick: rel });
      this.event({ type: 'script', index: i, episode: ep.id, room: s.room || null, text: s.note || ('episode ' + ep.id + ' script ' + i + ' (at ' + s.at + ')') });
      const prev = this._ruleEpisode; this._ruleEpisode = ep.id;
      try { this.runEffects(s.do, c, 0); } catch (e) { this.event({ type: 'error', episode: ep.id, text: 'episode ' + ep.id + ' script[' + i + ']: ' + e.message }); }
      finally { this._ruleEpisode = prev; }
    });
  },
  _resolveEpisodeMeeting(ep) {
    const sealed = this._epSealedFor(ep.id), ids = ep.agents.filter(a => this.w.agents[a] && this.w.agents[a].active);
    if (!sealed.size) return;
    if (!ids.every(id => sealed.has(id))) { ids.forEach(id => this.perceive(id, 'Round incomplete. Choose again next turn.', 'round')); sealed.clear(); return; }
    const choices = Object.fromEntries(sealed); const match = new Set(Object.values(choices)).size === 1;
    for (const id of ids) { const a = this.w.agents[id]; this._moveAgent(a, choices[id], 'meeting', null); a.stats.moves++; }
    const summary = match ? 'Rendezvous successful.' : 'Different rooms chosen.';
    for (const id of ids) this.perceive(id, summary + ' Your room: ' + this.w.rooms[choices[id]].name, 'round');
    this.log.rounds.push({ tick: this.w.meta.tick, choices, match, episode: ep.id });
    this.event({ type: 'log', episode: ep.id, text: summary + ' ' + ids.map(id => this.w.agents[id].name + ' → ' + this.w.rooms[choices[id]].name).join(' · ') });
    sealed.clear(); this._requestEpisodeClose(ep.id, 'end', summary);
  },
  _closeEpisode(ep) {
    const w = this.w, tick = w.meta.tick, p = ep.pending || { reason: 'duration' };
    ep.t1 = tick; ep.closed_reason = p.reason; ep.end_text = p.text || null; ep.pending = null;
    // capture the state the metrics will read (vars, protocol objects, the roles' minds)
    const cap = { rngState: this.rngStream.s, vars: clone(w.vars), entities: clone(w.entities), rooms: clone(w.rooms), doors: clone(w.doors), agents: clone(w.agents), minds: {}, goals: {} };
    for (const k of ep.vars) if (hasOwn(w.vars, k)) cap.vars[k] = clone(w.vars[k]);
    for (const id of ep.entities) if (w.entities[id]) cap.entities[id] = clone(w.entities[id]);
    for (const aid of ep.agents) { const m = this.mind(aid); cap.minds[aid] = clone({ notes: m.notes, lastThink: m.lastThink, prevThink: m.prevThink, lastPredict: m.lastPredict, inspected: m.inspected, met: m.met }); cap.goals[aid] = w.agents[aid] ? w.agents[aid].goal : null; }
    // EN-10.2.3: the closing copy lives exactly once (outside the per-tick snapshot).
    this.episodeCaptures[ep.id] = cap; ep.captureRef = { tick, stored: true };
    for (const r of this.allRules()) if (r.episode === ep.id && !r.guard) r.enabled = false;
    w.scheduled = w.scheduled.filter(s => s.episode !== ep.id);
    // Undo only the controlled manipulation; do not reset unrelated house state.
    for (const [id, state] of Object.entries(ep.saved.doors || {})) if (w.doors[id]) w.doors[id].state = state;
    // undo what the protocol may have changed in the house itself
    if (ep.meta.onClose && ep.meta.onClose.length) { const c = this.ctx({ event: { type: 'episode_close', episode: ep.id } }); try { this.runEffects(ep.meta.onClose, c, 0); } catch (e) { this.event({ type: 'error', episode: ep.id, text: 'episode ' + ep.id + ' onClose: ' + e.message }); } }
    for (const aid of ep.agents) if (w.agents[aid] && hasOwn(ep.saved.goals, aid)) { w.agents[aid].goal = ep.saved.goals[aid]; if (ep.saved.personas && hasOwn(ep.saved.personas, aid)) w.agents[aid].persona = ep.saved.personas[aid]; }
    for (const aid of ep.npcs) if (w.agents[aid] && w.agents[aid].props.busy === ep.id) delete w.agents[aid].props.busy;
    if (ep.wing.length) {
      for (const a of Object.values(w.agents)) if (ep.wing.includes(a.room)) { this._moveAgent(a, ep.anchor, 'episode_return', null); if (!ep.npcs.includes(a.id)) this.perceive(a.id, 'The passage folds away behind you. You are back in ' + w.rooms[ep.anchor].name + '.', 'move'); }
      // protocol objects stay in the sealed wing, even if someone was carrying one out
      for (const id of ep.entities) { const e = w.entities[id]; if (e && e.holder) { e.holder = null; e.room = ep.entry || ep.wing[0]; } }
      for (const id of ep.wing) if (w.rooms[id]) w.rooms[id].hidden = true;
      if (ep.gate && w.doors[ep.gate]) { w.doors[ep.gate].hidden = true; w.doors[ep.gate].state = 'locked'; }
    } else if (ep.layout !== 'house' || ep.presence !== 'resident') {
      for (const id of ep.entities) { const e = w.entities[id]; if (e && !e.holder) e.props.hidden = true; else if (e && e.holder) { e.holder = null; e.room = ep.anchor || ep.rooms[0] || w.meta.spawn; e.props.hidden = true; } }
    }
    ep.meta.clues = [];
    ep.status = 'closed';
    if (ep.end_text) for (const aid of ep.agents) this.perceive(aid, ep.end_text, 'notice');
    this.event({ type: 'episode_close', episode: ep.id, reason: ep.closed_reason, text: ep.title + ' · ' + ep.closed_reason + ' (t' + ep.t0 + '–t' + ep.t1 + ')', capture: clone(cap) });
  }
});
