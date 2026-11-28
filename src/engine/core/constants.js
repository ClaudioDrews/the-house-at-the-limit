// src/engine/core/constants.js
// Derived from the EN-10.3.1 single-file build.


// EN-10.2.3 (Part II.7): the limits presets.
//   sandbox  -> the sandbox default: null = unlimited
//   EN-10.2  -> the fixed truncations of 10.2.2 (the comparability preset)
export const LIMITS_PRESETS = {
  sandbox: { speechChars: null, writeChars: null, writeBufferChars: null, readChars: null,
             briefDescChars: null, roomBriefChars: null, noteChars: null, thinkChars: null,
             predictChars: null, evidenceChars: null, recentResultChars: null, maxHistory: null,
             maxInbox: null, actionTextChars: null },
  'EN-10.2': { speechChars: 500, writeChars: 400, writeBufferChars: 4000, readChars: 1500,
               briefDescChars: 90, roomBriefChars: 70, noteChars: 300, thinkChars: 1200,
               predictChars: 600, evidenceChars: 400, recentResultChars: 140, maxHistory: 60,
               maxInbox: 40, actionTextChars: 600 }
}
;

export const LIMIT_KEYS = Object.keys(LIMITS_PRESETS['EN-10.2']);

export const CHANNELS = ['say', 'shout', 'whisper', 'write'];

export const ID_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;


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
