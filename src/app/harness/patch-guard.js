// src/app/harness/patch-guard.js
// What a patch of the harness may not do: change a character of the user. The commands that apply a
// patch (world.patch, experiment.patch and what goes through it) refuse such a patch; the user does
// anything with their own character. It is a guard on the patch as it is written, not a sandbox:
// harness.eval runs any code and is not guarded.

import { App } from '../app.js';
import { H } from './core.js';

const AGENT_PATH = /^(agents|minds)(?:\.([^.[\]]+)|\[\s*['"]?([^'"\]]+)['"]?\s*\])/;
const MAX_DEPTH = 24;

// Every object of the patch, depth first (a patch is a transaction: nothing of it is applied when it is refused).
function walk(node, fn, depth) {
  if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return null;
  if (Array.isArray(node)) { for (const x of node) { const why = walk(x, fn, depth + 1); if (why) return why; } return null; }
  const why = fn(node);
  if (why) return why;
  for (const k of Object.keys(node)) { const w = walk(node[k], fn, depth + 1); if (w) return w; }
  return null;
}

// An effect that acts on an inhabitant: move, give, spawn (to), wipe, set / inc (a path into agents or minds), rule (scope).
function effectTouches(o, mine) {
  const ref = v => (typeof v === 'string' && mine.indexOf(v) >= 0 ? v : null);
  let id;
  if ((id = ref(o.move))) return 'moves ' + id;
  if ((id = ref(o.to)) && (o.give != null || o.spawn != null || o.move != null)) return 'gives something to ' + id;
  if ((id = ref(o.wipe))) return 'wipes the mind of ' + id;
  for (const k of ['set', 'inc']) {
    if (typeof o[k] === 'string') { const m = AGENT_PATH.exec(o[k]); if (m && ref(m[2] || m[3])) return k + 's ' + o[k]; }
  }
  if (o.rule != null && (id = ref(o.scope))) return 'adds a rule to ' + id;
  return null;
}

function touches(p, mine) {
  const op = p.op || (p.rule ? 'add_rule' : p.entity ? 'add_entity' : p.room ? 'add_room' : p.door ? 'add_door' : p.recipe ? 'add_recipe' : p.agent ? 'add_agent' : p.changes ? 'modify_entity' : p.do ? 'effects' : null);
  const is = v => typeof v === 'string' && mine.indexOf(v) >= 0;
  if (op === 'remove_agent' && is(p.id)) return 'removes ' + p.id;
  if (op === 'set') {
    if (is(p.scope)) return 'sets something on ' + p.scope;
    if (typeof p.path === 'string') { const m = AGENT_PATH.exec(p.path); if (m && is(m[2] || m[3])) return 'sets ' + p.path; }
  }
  if (op === 'effects' && is(p.actor)) return 'acts for ' + p.actor;
  if (op === 'add_rule' && is(p.scope)) return 'adds a rule to ' + p.scope;
  if (op === 'modify_entity' && p.changes && is(p.changes.holder)) return 'puts an object in the hands of ' + p.changes.holder;
  if (op === 'remove_room') {
    const inside = mine.filter(id => { const a = App.E && App.E.w.agents[id]; return a && a.room === p.id; });
    if (inside.length) return 'removes the room of ' + inside.join(', ');
  }
  return walk(p, o => effectTouches(o, mine), 0);
}

/** Throws refused when the patch (one or a list) would change a character of the user. */
export function guardPatch(patch) {
  const mine = H.humanIds();
  if (!mine.length) return;
  for (const p of (Array.isArray(patch) ? patch : [patch])) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) continue;   // the engine refuses it
    const why = touches(p, mine);
    if (why) throw H.fail('refused', 'the patch ' + why + ': ' + mine.join(', ') + (mine.length > 1 ? ' are' : ' is') + ' the character of the user, whom the harness does not change');
  }
}
