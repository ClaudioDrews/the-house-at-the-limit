// src/engine/core/invariants.js
// Derived from the EN-10.3.1 single-file build.



// EN-10.2.4 (#8): the state invariants — referential integrity, conservation of the
// inventory, the domain of the variables and the consistency of the episodes.
export function validateInvariants(E) {
  const w = E.w || {}, v = [];
  const rooms = new Set(Object.keys(w.rooms || {}));
  for (const id in w.agents || {}) { const a = w.agents[id]; if (!rooms.has(a.room)) v.push({ code: 'agent_room_missing', id, detail: String(a.room) }); }
  for (const id in w.entities || {}) {
    const e = w.entities[id];
    if (e.holder && !(w.agents || {})[e.holder]) v.push({ code: 'holder_missing', id, detail: String(e.holder) });
    if (!e.holder && e.room && !rooms.has(e.room)) v.push({ code: 'entity_room_missing', id, detail: String(e.room) });
    if (e.holder && e.room) v.push({ code: 'entity_double_placed', id, detail: e.holder + '/' + e.room });
    for (const k in e.props || {}) { const p = e.props[k]; if (typeof p === 'number' && !isFinite(p)) v.push({ code: 'prop_not_finite', id, detail: k }); }
  }
  for (const id in w.doors || {}) { const d = w.doors[id]; if (!rooms.has(d.a) || !rooms.has(d.b)) v.push({ code: 'door_room_missing', id, detail: d.a + '/' + d.b }); }
  for (const k in w.vars || {}) { const x = w.vars[k]; if (typeof x === 'number' && !isFinite(x)) v.push({ code: 'var_not_finite', id: k, detail: String(x) }); }
  for (const id in w.episodes || {}) {
    const e = w.episodes[id];
    if (!['armed', 'active', 'closed', 'failed'].includes(e.status)) v.push({ code: 'episode_status', id, detail: String(e.status) });
    if (e.status === 'closed' && e.t1 == null) v.push({ code: 'episode_close_without_t1', id });
  }
  return v;
}
