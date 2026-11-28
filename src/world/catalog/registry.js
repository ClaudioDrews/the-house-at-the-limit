// src/world/catalog/registry.js
// Derived from the EN-10.3.1 single-file build.



// ---------------- protocol catalog (ported from the experimental m3-3 engine) ----------------
// Each entry returns a complete world. Mechanics live in entity/room/world rules, so a rule only reacts to its own object.
// Nothing under meta.protocol / truth / beliefs / metrics / script notes is shown to agents.
export const CATALOG_INDEX = [];

export const CATALOG = {}
;

export function proto(id, status, title, card, build) {
  const key = 'p' + id.replace('.', '_');
  CATALOG_INDEX.push({ key, id, title, status });
  CATALOG[key] = () => {
    const w = { meta: { lab: key, seed: 1000 + Math.round(Number(id) * 100), allowCreate: false, agentRules: 'none', genericHints: false, limitsPreset: 'EN-10.2', rngMode: 'EN-10.2', name: 'P' + id + ' · ' + title,
      protocol: Object.assign({ id, status }, card) }, vars: {}, rooms: [], doors: [], entities: [], agents: [] };
    build(w);
    return JSON.parse(JSON.stringify(w));
  };
}

export const AG = (id, room, goal, extra) => Object.assign({ id, room, name: id.toUpperCase(), goal, controller: { type: 'bot' } }, extra || {});

export const NPC = (id, room, name) => ({ id, room, name: name || id.toUpperCase(), goal: 'Scripted extra: moves and speaks only through the world script.', controller: { type: 'script' } });

export const RM = (id, name, x, y, desc, extra) => Object.assign({ id, name, grid: [x, y], desc: desc || '' }, extra || {});

export const DR = (a, b, extra) => Object.assign({ id: 'd_' + a + '_' + b, a, b }, extra || {});

export const say = (text, to) => ({ msg: text, to: to || 'actor' });

export const store = (path, expr) => ({ set: path, expr });
