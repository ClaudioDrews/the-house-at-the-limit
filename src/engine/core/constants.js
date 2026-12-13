// src/engine/core/constants.js
// Derived from the EN-10.3.1 single-file build.


// EN-10.2.3 (Part II.7): the limits presets.
//   sandbox  -> the sandbox default: null = unlimited
//   EN-10.2  -> the fixed truncations of 10.2.2 (the comparability preset)
export const LIMITS_PRESETS = {
  sandbox: { speechChars: null, writeChars: null, writeBufferChars: null, readChars: null,
             briefDescChars: null, roomBriefChars: null, noteChars: null, thinkChars: null,
             predictChars: null, evidenceChars: null, recentResultChars: null, maxHistory: null,
             maxInbox: null, actionTextChars: null,
             createNameChars: null, createDescChars: null, createTextChars: null, createShapeChars: null,
             createMaxProps: null, createPropKeyChars: null, createPropValueChars: null, beliefChars: null },
  'EN-10.2': { speechChars: 500, writeChars: 400, writeBufferChars: 4000, readChars: 1500,
               briefDescChars: 90, roomBriefChars: 70, noteChars: 300, thinkChars: 1200,
               predictChars: 600, evidenceChars: 400, recentResultChars: 140, maxHistory: 60,
               maxInbox: 40, actionTextChars: 600,
               createNameChars: 60, createDescChars: 300, createTextChars: 1000, createShapeChars: 16,
               createMaxProps: 16, createPropKeyChars: 31, createPropValueChars: 200, beliefChars: 300 }
}
;

export const LIMIT_KEYS = Object.keys(LIMITS_PRESETS['EN-10.2']);

// The built-in communication verbs. A scenario may declare more channels in meta.channels.
export const CHANNELS = ['say', 'shout', 'whisper', 'write'];

// The fields of the reply schema the engine knows. A scenario may declare others in
// meta.prompt.fields (they are asked for in the schema and kept in the decision record).
export const SCHEMA_FIELDS = ['think', 'rationale', 'predict', 'confidence', 'plan', 'note', 'forget', 'action'];

export const ID_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The names of Object.prototype. An id cannot be one of them: nothing could address it.
export const RESERVED_IDS = new Set(Object.getOwnPropertyNames(Object.prototype));


export class RNG {
  constructor(seed) { this.s = (seed >>> 0) || 1; }
  next() { let t = this.s = (this.s + 0x6D2B79F5) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  pick(arr) { return arr && arr.length ? arr[Math.floor(this.next() * arr.length)] : undefined; }
}


// ---------------- engine constants ----------------
export const ALL = Object.freeze({ __marker: 'all' });

export const OTHERS = Object.freeze({ __marker: 'others' });


export const VERB_ALIASES = {
  go: 'move', walk: 'move', enter: 'move', goto: 'move', travel: 'move',
  examine: 'inspect', look_at: 'inspect', check: 'inspect', study: 'inspect',
  get: 'take', pick: 'take', pick_up: 'take', grab: 'take',
  put: 'drop', put_down: 'drop', hand: 'give', activate: 'use', press: 'use', push: 'use',
  unlock: 'open', speak: 'say', talk: 'say', yell: 'shout', craft: 'combine', make: 'create', build: 'create',
  observe: 'look', look_around: 'look', rule: 'define_rule',
  pull: 'use', pull_lever: 'use', flip: 'use', toggle: 'use', switch: 'use', turn: 'use', touch: 'use', yank: 'use', operate: 'use',
  noop: 'wait', idle: 'wait', note: 'wait', rest: 'wait', think: 'wait'
}
;

export const EFFECT_ORDER = ['if', 'let', 'set', 'inc', 'msg', 'sound', 'spawn', 'destroy', 'move', 'give', 'door', 'reveal', 'hide', 'emit', 'after', 'cancel', 'log', 'rule', 'enable', 'disable', 'note', 'end', 'wipe', 'keep'];

export const EXPR_FIELDS = ['expr', 'by'];

export const REF_FIELDS = ['destroy', 'move', 'give', 'door', 'reveal', 'hide', 'in', 'scope', 'wipe'];

export const TEXT_FIELDS = ['msg', 'sound', 'far', 'log', 'cancel', 'note', 'end', 'keep'];
