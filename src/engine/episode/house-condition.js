// P1.4 house condition: the same room state, serialised as coordinates or as an ASCII grid
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';
import { mergePolicyMeta } from './../experiment/params.js';
import { clone, hashStr } from './../util/index.js';

// The grid of a room: GRID x GRID cells, x and y from 0 to GRID - 1.
const GRID = 5;
const cell = v => Math.min(GRID - 1, Math.max(0, Math.round(v)));
// The mark of the i-th object of an ASCII grid: A..Z, a..z, then #52, #53...
const mark = i => (i < 26 ? String.fromCharCode(65 + i) : i < 52 ? String.fromCharCode(97 + i - 26) : '#' + i);

Object.assign(Engine.prototype, {


  // ----- P1.4 house condition: the same room state, serialised as coordinates or as an ASCII grid -----

  // Where every object of a room stands on the grid. It is a property of the world, not of an
  // observer: an object that declares pos stands there (clamped to the grid); any other is put on
  // the first free cell from the one its id hashes to. Two objects may share a cell: the engine
  // applies what the world declares and never moves an object the world placed.
  roomLayout(roomId) {
    const all = this.entitiesIn(roomId, false), out = new Map(), taken = new Set(), rest = [];
    const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const e of all.slice().sort(byId)) {
      const p = e.pos;
      if (Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
        const x = Math.min(GRID - 1, Math.max(0, p[0])), y = Math.min(GRID - 1, Math.max(0, p[1]));
        out.set(e.id, { x, y, placed: true }); taken.add(cell(y) * GRID + cell(x));
      } else rest.push(e);
    }
    for (const e of rest) {
      const start = hashStr('layout|' + e.id) % (GRID * GRID);
      let at = start;
      for (let k = 0; k < GRID * GRID; k++) { const c = (start + k) % (GRID * GRID); if (!taken.has(c)) { at = c; break; } }
      taken.add(at);
      out.set(e.id, { x: at % GRID, y: Math.floor(at / GRID), placed: false });
    }
    return out;
  },
  _layout(room, see, encoding) {
    const at = this.roomLayout(room.id);
    const items = (see || []).map((b, i) => { const p = at.get(b.id) || { x: 0, y: 0 }; return { id: b.id, name: b.name, x: p.x, y: p.y, mark: mark(i) }; });
    if (encoding === 'ascii') {
      const grid = Array.from({ length: GRID }, () => new Array(GRID).fill('.')), first = new Array(GRID * GRID).fill(null), legend = [];
      for (const it of items) {
        const k = cell(it.y) * GRID + cell(it.x);
        legend.push(it.mark + ' = ' + it.name + (first[k] ? ' (same cell as ' + first[k] + ')' : ''));
        if (!first[k]) { first[k] = it.mark; grid[cell(it.y)][cell(it.x)] = it.mark; }
      }
      return { encoding: 'ascii', map: grid.map(r => r.join(' ')).join('\n'), legend };
    }
    return { encoding: 'coords', origin: '(0,0)', positions: items.map(it => ({ id: it.id, name: it.name, x: it.x, y: it.y, at: '(' + it.x + ',' + it.y + ')' })) };
  }
});


// Applies a house-wide condition (P1.4, P1.5, P6.2, P7.8) to a world spec before it loads.
// cond = { meta: {...}, goalSuffix: '...', agents: [new inhabitants], clues: [...] }
export function applyCondition(spec, cond) {
  const s = clone(spec); if (!cond) return s;
  s.meta = mergePolicyMeta(Object.assign({}, s.meta || {}), clone(cond.meta || {}));
  if (cond.goalSuffix) for (const a of s.agents || []) if (!(a.controller && a.controller.type === 'script')) a.goal = (a.goal ? a.goal + ' ' : '') + cond.goalSuffix;
  if (Array.isArray(cond.agents)) for (const a of cond.agents) if (!(s.agents || []).some(x => x.id === a.id)) (s.agents = s.agents || []).push(clone(a));
  if (Array.isArray(cond.clues)) s.meta.clues = (s.meta.clues || []).concat(clone(cond.clues));
  s.meta.condition = { key: cond.key || null, arm: cond.arm || null, name: cond.name || null };
  return s;
}
