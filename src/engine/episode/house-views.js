// per-agent views of the episode layer (lab worlds: identical to meta)
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';

Object.assign(Engine.prototype, {

  // ----- per-agent views of the episode layer (lab worlds: identical to meta) -----

  _activeEpisodesFor(aid) { const eps = this.w.episodes; if (!eps) return []; const out = []; for (const k in eps) { const ep = eps[k]; if (ep.status === 'active' && (ep.agents.includes(aid) || ep.npcs.includes(aid))) out.push(ep); } return out; },
  verbsFor(aid) { const base = this.w.meta.verbs || Object.create(null); const eps = this._activeEpisodesFor(aid); if (!eps.length) return base; const o = Object.assign(Object.create(null), base); for (const ep of eps) Object.assign(o, ep.meta.verbs || {}); return o; },
  // A declaration the engine cannot apply is not applied (the linter reports it): a forecast
  // needs an id and a target, a clue is an object. Without them the option is simply off.
  forecastsFor(aid) { const ok = q => !!(q && typeof q === 'object' && typeof q.id === 'string' && q.id && typeof q.target === 'string'); const base = Array.isArray(this.w.meta.forecasts) ? this.w.meta.forecasts.filter(ok) : null; const eps = this._activeEpisodesFor(aid); const extra = []; for (const ep of eps) for (const q of ep.meta.forecasts || []) if (ok(q) && (!q.agents || q.agents.includes(aid))) extra.push(q); if (!extra.length) return base; return (base || []).concat(extra); },
  channelsFor(aid) { const base = this.w.meta.channels || null; const eps = this._activeEpisodesFor(aid).filter(ep => ep.meta.channels && ep.agents.includes(aid)); if (!eps.length) return base; const o = Object.assign(Object.create(null), base || {}); for (const ep of eps) Object.assign(o, ep.meta.channels); return o; },
  meetingFor(aid) { const ok = m => !!(m && typeof m === 'object' && Array.isArray(m.rooms)); for (const ep of this._activeEpisodesFor(aid)) if (ok(ep.meta.meeting) && ep.agents.includes(aid)) return Object.assign({ episode: ep.id }, ep.meta.meeting); return ok(this.w.meta.meeting) ? this.w.meta.meeting : null; },
  cluesFor(aid) { const ok = c => !!(c && typeof c === 'object'); const base = Array.isArray(this.w.meta.clues) ? this.w.meta.clues.filter(ok) : []; const eps = this._activeEpisodesFor(aid); if (!eps.length) return base; const out = base.slice(); for (const ep of eps) for (const c of ep.meta.clues || []) if (ok(c) && c.agent === aid) out.push(c); return out; },
  _episodeJointVar() { const eps = this.w.episodes; if (!eps) return null; for (const k in eps) if (eps[k].status === 'active' && eps[k].meta.joint_effect_var) return eps[k].meta.joint_effect_var; return null; },
  _epSealedFor(id) { this._epSealed = this._epSealed || new Map(); if (!this._epSealed.has(id)) this._epSealed.set(id, new Map()); return this._epSealed.get(id); },
  episodeTick(id) { const ep = this.w.episodes && this.w.episodes[id]; return ep && ep.t0 != null ? this.w.meta.tick - ep.t0 + 1 : null; }
});
