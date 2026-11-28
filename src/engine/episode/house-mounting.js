// mounting
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';
import { checkEffects, checkRules, normDoor, normEntity, normRoom, normRule } from './../core/spec.js';
import { RESIDENT_LINES, buildEpisode } from './episode.js';
import { clone, hasOwn } from './../util/index.js';

Object.assign(Engine.prototype, {


  // ----- mounting -----

  mountEpisode(src, opts = {},
) {
    // EN-10.2.3 (Part II.14): the ceiling of simultaneous episodes (meta.maxConcurrentEpisodes).
    // Without the declared limit there is no ceiling (the UI's RUN ARMS builds one episode per arm).
    const maxEp = (this.w.meta && Number(this.w.meta.maxConcurrentEpisodes)) || 0;
    const activeNow = Object.values(this.w.episodes || {}).filter(e => e && e.status !== 'closed').length;
    if (maxEp > 0 && activeNow >= maxEp) throw new Error('meta.maxConcurrentEpisodes=' + maxEp + ': there is already an active episode (' + activeNow + '). Close it or raise the limit.');
    const { rec, pieces } = buildEpisode(this, src, opts);
    const w = this.w, hidden = rec.presence !== 'resident', ns = rec.id;
    const errs = [];
    checkRules(pieces.rules, 'episode.rules', errs); checkRules(pieces.roomRules, 'episode.roomRules', errs);
    for (const e of pieces.entities) checkRules(e.rules, 'episode.entities(' + e.id + ')', errs);
    for (const r of pieces.rooms) checkRules(r.rules, 'episode.rooms(' + r.id + ')', errs);
    for (const sc of rec.meta.script) checkEffects(sc.do, 'episode.script', errs);
    if (errs.length) throw new Error('episode ' + ns + ' is invalid:\n- ' + errs.join('\n- '));
    for (const k in pieces.vars) if (hasOwn(w.vars, k) && !rec.globalVars.includes(k)) throw new Error('episode ' + ns + ': variable already exists: ' + k);
    // rooms (wing) — tagged, hidden until the window opens
    for (const r of pieces.rooms) { const nr = normRoom(Object.assign({}, r, { hidden: hidden ? true : !!r.hidden })); nr.props.episode = ns; w.rooms[nr.id] = nr; if (hidden && !r.hidden) rec.concealed.rooms.push(nr.id); }
    for (const d of pieces.doors) { if (!w.rooms[d.a] || !w.rooms[d.b]) throw new Error('episode ' + ns + ': door ' + d.id + ' joins unknown rooms'); w.doors[d.id] = normDoor(d); w.doors[d.id].props.episode = ns; }
    if (rec.layout === 'wing' && rec.gateMode !== false) {
      let gid = ns + '_gate'; while (this.get(gid)) gid += 'g';
      w.doors[gid] = normDoor({ id: gid, a: rec.anchor, b: rec.entry, state: 'closed', hidden: hidden, name: 'Passage', desc: 'A passage that was not there before.' });
      w.doors[gid].props.episode = ns; rec.gate = gid; rec.doors.push(gid); if (hidden) rec.concealed.doors.push(gid);
    }
    for (const e of pieces.entities) {
      const ne = normEntity(e); ne.props.episode = ns;
      if (ne.room && !w.rooms[ne.room]) throw new Error('episode ' + ns + ': entity ' + ne.id + ' is in unknown room ' + ne.room);
      if (ne.holder && !w.agents[ne.holder]) throw new Error('episode ' + ns + ': entity ' + ne.id + ' is held by unknown agent ' + ne.holder);
      for (const r of ne.rules) { if (r.episode === ns && hidden && !r.guard) r.enabled = false; }
      if (hidden && !ne.props.hidden) { ne.props.hidden = true; rec.concealed.entities.push(ne.id); }
      w.entities[ne.id] = ne;
    }
    for (const r of pieces.rules) { const nr = normRule(r, r.id); if (hidden) nr.enabled = false; w.rules.push(nr); rec.rules.push(nr.id); }
    if (pieces.roomRules.length) { const host = w.rooms[rec.anchor]; for (const r of pieces.roomRules) { const nr = normRule(r, r.id); if (hidden) nr.enabled = false; host.rules.push(nr); rec.rules.push(nr.id); } }
    for (const r of Object.values(w.rooms)) if (r.props.episode === ns) for (const x of r.rules) { if (hidden) x.enabled = false; rec.rules.push(x.id); }
    for (const e of pieces.entities) for (const x of w.entities[e.id].rules) if (!x.guard) rec.rules.push(x.id);
    for (const rc of pieces.recipes) { w.recipes.push(rc); rec.recipes.push(rc.id); }
    for (const k in pieces.vars) { if (rec.globalVars.includes(k) && hasOwn(w.vars, k)) continue; w.vars[k] = clone(pieces.vars[k]); }
    // scripted extras become residents of the world (they live here from the mount on)
    for (const a of pieces.residents) {
      const ex = w.agents[a.id];
      if (ex) { ex.props.resident = true; rec.residents.push(a.id); continue; }
      const home = (opts.residentHome && w.rooms[opts.residentHome]) ? opts.residentHome : (w.meta.spawn || Object.keys(w.rooms)[0]);
      const ag = this.addAgent({ id: a.id, name: a.name, room: home, goal: 'Resident of the house.', controller: { type: 'script' },
        props: Object.assign({ resident: true, walkEvery: 5, chatEvery: 9, lines: RESIDENT_LINES.slice() }, (src.adapter && src.adapter.residentProps && src.adapter.residentProps[a.id]) || {}) });
      ag.props.resident = true; rec.residents.push(ag.id);
    }
    w.episodes[ns] = rec;
    this.event({ type: 'episode_mount', episode: ns, text: rec.title + ' (' + rec.layout + (rec.anchor ? ' @ ' + rec.anchor : '') + ')' });
    return ns;
  },
  startEpisode(id) { const ep = this.w.episodes[id]; if (!ep) throw new Error('no episode ' + id); if (ep.status !== 'armed') throw new Error('episode ' + id + ' is ' + ep.status); ep.manualStart = true; return true; },
  closeEpisode(id, text) { const ep = this.w.episodes[id]; if (!ep) throw new Error('no episode ' + id); if (ep.status !== 'active') throw new Error('episode ' + id + ' is ' + ep.status); this._requestEpisodeClose(id, 'manual', text || null); return true; },
  _requestEpisodeClose(id, reason, text) { const ep = this.w.episodes[id]; if (!ep || ep.status !== 'active') return; if (!ep.pending) ep.pending = { reason, text: text || null, tick: this.w.meta.tick }; }
});
