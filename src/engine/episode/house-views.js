// per-agent views of the episode layer (lab worlds: identical to meta)
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';

Object.assign(Engine.prototype, {

  // ----- per-agent views of the episode layer (lab worlds: identical to meta) -----

  _activeEpisodesFor(aid) { const eps = this.w.episodes; if (!eps) return []; const out = []; for (const k in eps) { const ep = eps[k]; if (ep.status === 'active' && (ep.agents.includes(aid) || ep.npcs.includes(aid))) out.push(ep); } return out; },
  verbsFor(aid) { const base = this.w.meta.verbs || {}; const eps = this._activeEpisodesFor(aid); if (!eps.length) return base; const o = Object.assign({}, base); for (const ep of eps) Object.assign(o, ep.meta.verbs || {}); return o; },
  forecastsFor(aid) { const base = this.w.meta.forecasts || null; const eps = this._activeEpisodesFor(aid); const extra = []; for (const ep of eps) for (const q of ep.meta.forecasts || []) if (!q.agents || q.agents.includes(aid)) extra.push(q); if (!extra.length) return base; return (base || []).concat(extra); },
  channelsFor(aid) { const base = this.w.meta.channels || null; const eps = this._activeEpisodesFor(aid).filter(ep => ep.meta.channels && ep.agents.includes(aid)); if (!eps.length) return base; const o = Object.assign({}, base || {}); for (const ep of eps) Object.assign(o, ep.meta.channels); return o; },
  meetingFor(aid) { for (const ep of this._activeEpisodesFor(aid)) if (ep.meta.meeting && ep.agents.includes(aid)) return Object.assign({ episode: ep.id }, ep.meta.meeting); return this.w.meta.meeting || null; },
  cluesFor(aid) { const base = this.w.meta.clues || []; const eps = this._activeEpisodesFor(aid); if (!eps.length) return base; const out = base.slice(); for (const ep of eps) for (const c of ep.meta.clues || []) if (c.agent === aid) out.push(c); return out; },
  _episodeJointVar() { const eps = this.w.episodes; if (!eps) return null; for (const k in eps) if (eps[k].status === 'active' && eps[k].meta.joint_effect_var) return eps[k].meta.joint_effect_var; return null; },
  _epSealedFor(id) { this._epSealed = this._epSealed || new Map(); if (!this._epSealed.has(id)) this._epSealed.set(id, new Map()); return this._epSealed.get(id); },
  episodeTick(id) { const ep = this.w.episodes && this.w.episodes[id]; return ep && ep.t0 != null ? this.w.meta.tick - ep.t0 + 1 : null; }
});
