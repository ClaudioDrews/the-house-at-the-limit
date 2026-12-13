// src/engine/core/behaviour-hash.js
// The hash of the behaviour (decision D9).
//
// The state hash covers everything, declarations included. The behaviour hash covers the state
// without the paths a test declares as not behaviour: by default the world's meta and the
// ceilings declared on a controller, so that a migration which only adds declarations compares
// equal. A test or an experiment switches it on and configures it; switched off it costs nothing.
//
// A path addresses object keys and array items, separated by dots; "*" matches every key of an
// object and every item of an array (e.g. "agents.*.controller.architectureLimits").

import { canonicalSerialize, clone, sha256 } from './../util/index.js';

export const BEHAVIOUR_HASH_IGNORE = ['meta', 'agents.*.controller.architectureLimits'];

// Removes the paths from a state IN PLACE and returns it. The caller owns the state.
export function stripPaths(state, paths) {
  for (const p of (Array.isArray(paths) ? paths : [])) {
    const parts = String(p).split('.').filter(Boolean);
    if (!parts.length) continue;
    const walk = (node, i) => {
      if (node == null || typeof node !== 'object') return;
      const key = parts[i], last = i === parts.length - 1;
      if (key === '*') {
        if (Array.isArray(node)) { if (last) node.splice(0, node.length); else for (const item of node.slice()) walk(item, i + 1); }
        else for (const k of Object.keys(node)) { if (last) delete node[k]; else walk(node[k], i + 1); }
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(node, key)) return;
      if (last) { if (Array.isArray(node)) node.splice(Number(key), 1); else delete node[key]; }
      else walk(node[key], i + 1);
    };
    walk(state, 0);
  }
  return state;
}

// The hash of a state whose paths are not behaviour. It strips the state in place: pass a copy.
export function hashBehaviour(state, ignore) {
  try { return sha256(canonicalSerialize(stripPaths(state, ignore == null ? BEHAVIOUR_HASH_IGNORE : ignore))); } catch (e) { return '0'; }
}

// The state as behaviour: a copy without the paths that are not behaviour.
export function behaviourState(state, ignore) {
  return stripPaths(clone(state), ignore == null ? BEHAVIOUR_HASH_IGNORE : ignore);
}

// The behaviour hash of any state. opts.ignore is the list of paths that are not behaviour
// (the default list when it is not given; nothing when it is null).
export function behaviourHash(state, opts) {
  const ignore = opts && opts.ignore === null ? [] : (opts && Array.isArray(opts.ignore) ? opts.ignore : BEHAVIOUR_HASH_IGNORE);
  return hashBehaviour(clone(state), ignore);
}
