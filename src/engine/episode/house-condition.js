// P1.4 house condition: the same room state, serialised as coordinates or as an ASCII grid
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';
import { clone } from './../util/index.js';

Object.assign(Engine.prototype, {


  // ----- P1.4 house condition: the same room state, serialised as coordinates or as an ASCII grid -----

  _layout(room, see, encoding) {
    const items = (see || []).map((b, i) => ({ id: b.id, name: b.name, x: i % 3, y: Math.floor(i / 3) }));
    if (encoding === 'ascii') {
      const rows = Math.max(1, Math.ceil(items.length / 3)); const grid = Array.from({ length: rows }, () => ['.', '.', '.']);
      const legend = []; items.forEach((it, i) => { const ch = String.fromCharCode(65 + (i % 26)); grid[it.y][it.x] = ch; legend.push(ch + ' = ' + it.name); });
      return { encoding: 'ascii', map: grid.map(r => r.join(' ')).join('\n'), legend };
    }
    return { encoding: 'coords', origin: '(0,0)', positions: items.map(it => ({ id: it.id, name: it.name, at: '(' + it.x + ',' + it.y + ')' })) };
  }
});


// Applies a house-wide condition (P1.4, P1.5, P6.2, P7.8) to a world spec before it loads.
// cond = { meta: {...}, goalSuffix: '...', agents: [new inhabitants], clues: [...] }
export function applyCondition(spec, cond) {
  const s = clone(spec); if (!cond) return s;
  s.meta = Object.assign({}, s.meta || {}, clone(cond.meta || {}));
  if (cond.goalSuffix) for (const a of s.agents || []) if (!(a.controller && a.controller.type === 'script')) a.goal = (a.goal ? a.goal + ' ' : '') + cond.goalSuffix;
  if (Array.isArray(cond.agents)) for (const a of cond.agents) if (!(s.agents || []).some(x => x.id === a.id)) (s.agents = s.agents || []).push(clone(a));
  if (Array.isArray(cond.clues)) s.meta.clues = (s.meta.clues || []).concat(clone(cond.clues));
  s.meta.condition = { key: cond.key || null, arm: cond.arm || null, name: cond.name || null };
  return s;
}
