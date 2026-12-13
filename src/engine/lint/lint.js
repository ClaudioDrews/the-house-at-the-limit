// src/engine/lint/lint.js
// The semantic linter. It reads a world before it is loaded and reports what the engine
// would otherwise absorb silently: references that lead nowhere, options in the wrong
// shape, events nothing can fire, paths nothing can assign. It advises; it never blocks a
// load. Every finding is { severity, code, path, message }:
//   error    the world does not do what it says: a load failure, a reference that leads
//            nowhere, an expression that fails when it runs
//   warning  suspicious or silently compensated: an event nothing fires, a spawn the
//            engine renames, a door between rooms that are not neighbours
//   info     dead code and style: an unused variable, a rule that starts disabled
//
// The names the engine itself owns (functions, context) are read from a live engine, so
// the linter cannot drift from what the engine evaluates.

import { CHANNELS, ID_RE, LIMIT_KEYS, LIMITS_PRESETS, SCHEMA_FIELDS, VERB_ALIASES } from './../core/constants.js';
import { Engine } from './../core/engine.js';
import { validateSpec } from './../core/spec.js';
import { VERBS } from './../core/verbs.js';
import { Expr } from './../dsl/expression.js';
import { materialize } from './../experiment/params.js';
import { METRICS } from './../metrics/metrics.js';
import { hasOwn, own, slug, trunc } from './../util/index.js';
import { ARCH_LIMIT_KEYS } from './../architecture/limits.js';

const DOOR_STATES = ['open', 'closed', 'locked'];
const TURN_MODES = ['simultaneous', 'sequential', 'round_robin'];
const RNG_MODES = ['EN-10.2', 'derived'];
const HISTORY_MODES = ['full', 'summary', 'off'];
const AFFORDANCE_MODES = ['minimal', 'declared_verbs', 'full'];
const ENCODINGS = ['coords', 'ascii'];
const CONFLICT_POLICIES = ['priority', 'split', 'fail_both', 'random'];
const RULE_MODES = ['all', 'author', 'none'];
const CONTROLLER_TYPES = ['bot', 'llm', 'manual', 'script', 'mock'];
const BUILTIN_EVENTS = ['enter', 'leave', 'tick', '*'];
const RESERVED_VERBS = ['choose', 'research'];
const ASSIGN_ROOTS = ['self', 'target', 'item', 'actor', 'room', 'vars', 'world', 'event', 'spawned', 'dest'];
const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);
const PROMPT_VARS = ['name', 'world', 'lore', 'goal', 'persona', 'language', 'fields', 'recentTurns', 'maxNotes', 'channels'];
const MEMORY_KEYS = ['recentTurns', 'maxNotes', 'evidenceMemory', 'maxBeliefsPerTurn', 'maxEvidenceIds', 'maxChat'];
const CAPABILITY_KEYS = ['allowCreate', 'createAnywhere', 'createStructuredProps', 'allowAgentRules', 'maxInventory'];
const REGEX_FIELDS = ['pattern', 'before', 'after', 'belief', 'action'];
// limits() honours every key of meta.limits; rationaleChars is one of them and has no preset.
const LIMIT_NAMES = LIMIT_KEYS.concat(['rationaleChars']);

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = v => typeof v === 'string';
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isBool = v => v === true || v === false;
const isId = v => typeof v === 'string' && ID_RE.test(v);
const isCount = v => v === null || (isNum(v) && v >= 0);
const tag = x => (isObj(x) && typeof x.id === 'string' && x.id ? '(' + x.id + ')' : '');
const q = s => '"' + trunc(String(s), 60) + '"';

class Report {
  constructor(prefix) { this.prefix = prefix || ''; this.list = []; }
  add(severity, code, path, message) { this.list.push({ severity, code, path: this.prefix + (path || ''), message }); }
  error(code, path, message) { this.add('error', code, path, message); }
  warn(code, path, message) { this.add('warning', code, path, message); }
  info(code, path, message) { this.add('info', code, path, message); }
}

// Walks a compiled expression. onName sees every bare name that is not a function call;
// onCall sees every call (its callee is not a bare name).
function walkAst(n, onName, onCall) {
  if (!n) return;
  switch (n.t) {
    case 'id': onName(n.n); break;
    case 'arr': n.items.forEach(x => walkAst(x, onName, onCall)); break;
    case 'not': case 'neg': walkAst(n.e, onName, onCall); break;
    case 'cond': walkAst(n.c, onName, onCall); walkAst(n.a, onName, onCall); walkAst(n.b, onName, onCall); break;
    case 'mem': walkAst(n.o, onName, onCall); walkAst(n.k, onName, onCall); break;
    case 'call': onCall(n.f); n.args.forEach(x => walkAst(x, onName, onCall)); break;
    case 'bin': walkAst(n.l, onName, onCall); walkAst(n.r, onName, onCall); break;
  }
}

function isConstant(ast) { let c = true; walkAst(ast, () => { c = false; }, () => { c = false; }); return c; }

function checkAst(ast, path, R, env) {
  walkAst(ast,
    name => {
      if (name[0] === '$') { if (!env.ids.has(name.slice(1)) && !env.maybe.has(name.slice(1))) R.warn('unknown-id', path, name + ': no entity, agent, door or room has this id'); }
      else if (!env.scope.has(name) && !env.lets.has(name)) R.warn('unknown-name', path, q(name) + ' is not a context name (' + Array.from(env.scope).join(', ') + ')');
    },
    f => {
      if (f.t !== 'id') R.error('method-call', path, 'only listed functions can be called (no methods)');
      else if (!env.fns.has(f.n)) R.error('unknown-function', path, 'unknown function: ' + f.n + '()');
    });
}

// quiet: validateSpec already reports the syntax error of this expression.
function checkExpr(R, src, path, env, quiet) {
  if (typeof src !== 'string') return null;
  let ast;
  try { ast = Expr.compile(src); } catch (e) { if (!quiet) R.error('expr', path, e.message + ' — in ' + q(src)); return null; }
  checkAst(ast, path, R, env);
  return ast;
}

function checkTemplate(R, text, path, env, quiet) {
  if (typeof text !== 'string' || text.indexOf('{') < 0) return;
  const re = /\{([^{}]+)\}/g; let m;
  while ((m = re.exec(text))) {
    const src = m[1];
    let ast;
    try { ast = Expr.compile(src); } catch (e) { if (!quiet) R.error('template-expr', path, '{' + trunc(src, 40) + '} is not an expression (' + e.message + '): it is rendered as {?' + trunc(src, 40) + '}'); continue; }
    checkAst(ast, path, R, env);
  }
}

function checkStrings(R, v, path, env) {
  if (typeof v === 'string') { checkTemplate(R, v, path, env, false); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => checkStrings(R, x, path + '[' + i + ']', env)); return; }
  if (isObj(v)) for (const k of Object.keys(v)) checkStrings(R, v[k], path + '.' + k, env);
}

function checkPlaceholders(R, text, path) {
  if (typeof text !== 'string') return;
  const re = /\{(\w+)\}/g; let m;
  while ((m = re.exec(text))) if (!PROMPT_VARS.includes(m[1])) R.info('unknown-placeholder', path, '{' + m[1] + '} is not a prompt variable (' + PROMPT_VARS.join(', ') + '): it is sent as written');
}

function checkEnum(R, v, path, list, note) {
  if (v == null) return;
  if (!list.includes(v)) R.error('invalid-value', path, 'use ' + list.join(', ') + (note ? ' (' + note + ')' : ''));
}

function checkRegex(R, src, path) {
  try { new RegExp(src, 'i'); } catch (e) { R.error('invalid-regex', path, 'invalid regex: ' + e.message); }
}

// A path is assigned by the engine with Expr.assign: a chain of keys on a context name.
function checkPath(R, src, path, env, kind, quiet) {
  if (typeof src !== 'string') { R.error('invalid-path', path, kind + ' needs a path (a string such as vars.x, self.props.y, room.light or $id.state)'); return; }
  let ast;
  try { ast = Expr.compile(src); } catch (e) { if (!quiet) R.error('expr', path, e.message + ' — in ' + q(src)); return; }
  if (ast.t !== 'mem') { R.error('invalid-path', path, q(src) + ' is not a path (use vars.x, self.props.y, room.light or $id.state)'); return; }
  const keys = []; let root = ast;
  while (root.t === 'mem') { keys.unshift(root.k); root = root.o; }
  if (root.t === 'id') {
    const name = root.n;
    if (name[0] === '$') { if (!env.ids.has(name.slice(1)) && !env.maybe.has(name.slice(1))) R.warn('unknown-id', path, name + ': no entity, agent, door or room has this id'); }
    else if (!ASSIGN_ROOTS.includes(name)) R.warn('unassignable-root', path, q(name) + ' cannot be assigned (use ' + ASSIGN_ROOTS.join(', ') + ' or $id)');
  } else if (root.t === 'call') {
    if (root.f.t !== 'id' || !env.fns.has(root.f.n)) R.error('invalid-path', path, q(src) + ': the path must start with a context name or $id');
  } else R.error('invalid-path', path, q(src) + ': the path must start with a context name or $id');
  keys.forEach((k, i) => {
    if (k.t !== 'lit') { R.info('dynamic-path', path, 'the key is computed: the linter cannot check it'); return; }
    const key = String(k.v);
    if (BAD_KEYS.has(key)) R.error('forbidden-key', path, 'the key ' + q(key) + ' is forbidden');
    else if (key === 'id' && i === keys.length - 1) R.error('immutable-id', path, 'the id cannot be changed');
  });
}

function checkEvent(R, name, path, env, what) {
  if (typeof name !== 'string' || !name) { R.error('invalid-event', path, what + ' must be a non-empty string'); return; }
  if (BUILTIN_EVENTS.includes(name)) return;
  const before = name.startsWith('before:');
  const verb = before ? name.slice(7) : name;
  if (!verb) { R.error('invalid-event', path, 'before: needs a verb'); return; }
  if (env.verbs.has(verb) || env.emitted.has(verb)) return;
  const alias = own(VERB_ALIASES, verb);
  if (alias) R.warn('alias-event', path, q(verb) + ' is an alias of ' + q(alias) + ': the engine resolves it before firing, so write ' + q((before ? 'before:' : '') + alias));
  else R.warn('unknown-event', path, 'nothing can fire ' + q(name) + ': it is not a built-in verb, it is not declared in meta.verbs and no effect emits it');
}

// A reference field accepts an expression (self, target, $x, room(r)) or a bare id.
function checkRef(R, src, path, env, quiet) {
  if (typeof src !== 'string' || !src) return;
  if (isId(src) && !env.scope.has(src) && !env.lets.has(src)) {
    if (!env.ids.has(src) && !env.maybe.has(src)) R.warn('unknown-ref', path, 'no entity, agent, door or room has the id ' + q(src));
    return;
  }
  checkExpr(R, src, path, env, quiet);
}

function spawnId(s) {
  if (!isObj(s)) return null;
  if (isId(s.id)) return s.id;
  if (typeof s.name === 'string' && s.name.indexOf('{') < 0) return slug(s.name);
  return null;
}

function collectLets(list, out, depth) {
  if (!Array.isArray(list) || (depth || 0) > 12) return out;
  list.forEach(ef => {
    if (!isObj(ef)) return;
    if (isObj(ef.let)) for (const k in ef.let) out.add(k);
    collectLets(ef.then, out, (depth || 0) + 1); collectLets(ef.else, out, (depth || 0) + 1); collectLets(ef.do, out, (depth || 0) + 1);
  });
  return out;
}

function eachEffect(list, path, fn, depth) {
  if (!Array.isArray(list) || (depth || 0) > 12) return;
  list.forEach((ef, i) => {
    if (!isObj(ef)) return;
    const p = path + '[' + i + ']';
    fn(ef, p);
    eachEffect(ef.then, p + '.then', fn, (depth || 0) + 1);
    eachEffect(ef.else, p + '.else', fn, (depth || 0) + 1);
    eachEffect(ef.do, p + '.do', fn, (depth || 0) + 1);
  });
}

function lintSpawn(ef, p, R, env) {
  const s = ef.spawn;
  if (!isObj(s)) return;   // validateSpec reports it
  for (const k of ['name', 'desc', 'text']) if (typeof s[k] === 'string') checkTemplate(R, s[k], p + '.spawn.' + k, env, false);
  if (s.props != null && !isObj(s.props)) R.error('invalid-props', p + '.spawn.props', 'must be an object');
  const id = spawnId(s);
  if (!id) return;
  const n = env.spawns.get(id) || 0;
  if (env.ids.has(id) || n > 1) {
    const why = env.ids.has(id) ? 'the id ' + q(id) + ' already exists' : (n + ' spawn effects create the id ' + q(id));
    R.warn('spawn-collision', p + '.spawn', why + (ef.unique ? ': with unique:true this effect does nothing while it exists' : ': the engine renames the new object (' + id + '_2, ...)'));
  }
}

function lintEffect(ef, p, R, env) {
  if (typeof ef.if === 'string') checkExpr(R, ef.if, p + '.if', env, true);
  for (const k of ['expr', 'by']) if (typeof ef[k] === 'string') checkExpr(R, ef[k], p + '.' + k, env, true);
  if (typeof ef.to === 'string') checkRef(R, ef.to, p + '.to', env, true);
  for (const k of ['destroy', 'move', 'give', 'in', 'scope', 'wipe']) if (typeof ef[k] === 'string') checkRef(R, ef[k], p + '.' + k, env, true);
  for (const k of ['msg', 'sound', 'far', 'log', 'cancel', 'note', 'end', 'keep']) if (typeof ef[k] === 'string') checkTemplate(R, ef[k], p + '.' + k, env, true);
  if (isObj(ef.let)) for (const k in ef.let) if (typeof ef.let[k] === 'string') checkExpr(R, ef.let[k], p + '.let.' + k, env, true);
  if (hasOwn(ef, 'set')) checkPath(R, ef.set, p + '.set', env, 'set', true);
  if (hasOwn(ef, 'inc')) checkPath(R, ef.inc, p + '.inc', env, 'inc', true);
  if (hasOwn(ef, 'spawn')) lintSpawn(ef, p, R, env);
  if (hasOwn(ef, 'door')) {
    const d = ef.door, id = typeof d === 'string' && d[0] === '$' ? d.slice(1) : d;
    if (isId(id) && !env.scope.has(id) && !env.lets.has(id) && !env.doors.has(id)) R.error('unknown-door', p + '.door', 'no door has the id ' + q(id) + ': the effect fails when it runs');
    if (ef.state != null && !DOOR_STATES.includes(ef.state)) R.warn('door-state', p + '.state', 'use open, closed or locked');
  }
  for (const k of ['reveal', 'hide']) if (typeof ef[k] === 'string') {
    const id = ef[k][0] === '$' ? ef[k].slice(1) : ef[k];
    if (isId(id) && !env.scope.has(id) && !env.lets.has(id) && !env.ids.has(id) && !env.maybe.has(id)) R.error('unknown-ref', p + '.' + k, 'nothing has the id ' + q(id) + ': the effect fails when it runs');
  }
  if (hasOwn(ef, 'emit') && (typeof ef.emit !== 'string' || !ef.emit)) R.error('invalid-emit', p + '.emit', 'emit needs an event name');
  if (isObj(ef.data)) checkStrings(R, ef.data, p + '.data', env);
  if (hasOwn(ef, 'after') && !(isNum(ef.after) && ef.after >= 1)) R.warn('invalid-after', p + '.after', 'after needs a number of ticks (it becomes 1 when it is not a number)');
  if (hasOwn(ef, 'sound') && ef.loud != null && !isNum(ef.loud)) R.error('invalid-type', p + '.loud', 'must be a number');
  for (const k of ['enable', 'disable']) if (hasOwn(ef, k) && !env.ruleIds.has(String(ef[k]))) R.error('unknown-rule', p + '.' + k, 'no rule has the id ' + q(ef[k]) + ': the effect fails when it runs');
  if (hasOwn(ef, 'wipe')) {
    if (ef.keep != null && ef.keep !== false && typeof ef.keep !== 'string') R.error('invalid-keep', p + '.keep', 'keep needs a string (the note source to keep) or false (keep nothing)');
    const id = typeof ef.wipe === 'string' && ef.wipe[0] === '$' ? ef.wipe.slice(1) : ef.wipe;
    if (isId(id) && !env.scope.has(id) && !env.lets.has(id) && env.entities.has(id)) R.error('wipe-not-agent', p + '.wipe', q(id) + ' is an entity: the effect fails when it runs');
  } else if (hasOwn(ef, 'keep') && typeof ef.keep !== 'string') R.error('invalid-keep', p + '.keep', 'keep needs a string');
}

function lintRule(r, p, R, env) {
  if (!isObj(r)) return;
  const list = Array.isArray(r.on);
  (list ? r.on : [r.on]).forEach((o, i) => checkEvent(R, o, p + '.on' + (list ? '[' + i + ']' : ''), env, 'an event'));
  if (r.if != null && r.if !== '') {
    const ast = checkExpr(R, r.if, p + '.if', env, true);
    if (ast && isConstant(ast) && !Expr.truthy(Expr.evaluate(r.if, { scope: {} }))) R.warn('never-fires', p + '.if', 'the condition is always false');
  }
  if (isNum(r.chance)) {
    if (r.chance <= 0) R.warn('never-fires', p + '.chance', 'a chance of ' + r.chance + ' never fires');
    else if (r.chance > 1) R.info('always-fires', p + '.chance', 'a chance above 1 always fires');
  }
  if (r.every != null && !(isNum(r.every) && r.every >= 0)) R.error('invalid-every', p + '.every', 'every needs a number of ticks (0 or 1 = every tick)');
  if (r.priority != null && !isNum(r.priority)) R.error('invalid-type', p + '.priority', 'must be a number');
  // a rule carried by a mounted episode is switched by the engine, not by the author
  if (r.enabled === false && !r.episode && !env.enabled.has(r.id)) R.info('disabled-rule', p, 'the rule starts disabled and no effect enables it');
  if (!Array.isArray(r.do) || !r.do.length) R.info('empty-rule', p, 'the rule has no effects: it only makes its event count as handled');
}

function lintUnusedVars(s, R) {
  if (!isObj(s.vars)) return;
  const text = JSON.stringify(s);
  if (/\bvars\s*\[/.test(text)) return;   // computed access: nothing can be told apart
  const used = new Set(); const re = /\bvars\.([A-Za-z_$][\w$]*)/g; let m;
  while ((m = re.exec(text))) used.add(m[1]);
  for (const k of Object.keys(s.vars)) if (!used.has(k)) R.info('unused-var', 'vars.' + k, 'declared and never read or written by the world');
}

function lintMeta(meta, R, env) {
  if (meta == null) return;
  if (!isObj(meta)) { R.error('invalid-meta', 'meta', 'must be an object'); return; }
  const rooms = env.rooms, agentIds = env.agents, entityIds = env.entities;
  for (const k of ['name', 'lore', 'language', 'agentWorldName']) if (meta[k] != null && !isStr(meta[k])) R.error('invalid-type', 'meta.' + k, 'must be a string');
  checkPlaceholders(R, meta.lore, 'meta.lore');
  if (meta.seed != null && !isNum(meta.seed)) R.error('invalid-type', 'meta.seed', 'must be a number');
  if (meta.spawn != null && !rooms.has(meta.spawn)) R.warn('dangling-ref', 'meta.spawn', 'room ' + q(meta.spawn) + ' does not exist: the engine uses the first room');
  checkEnum(R, meta.turnMode, 'meta.turnMode', TURN_MODES);
  checkEnum(R, meta.rngMode, 'meta.rngMode', RNG_MODES);
  checkEnum(R, meta.affordanceMode, 'meta.affordanceMode', AFFORDANCE_MODES);
  checkEnum(R, meta.encoding, 'meta.encoding', ENCODINGS);
  checkEnum(R, meta.limitsPreset, 'meta.limitsPreset', Object.keys(LIMITS_PRESETS), 'an unknown preset is read as sandbox (unlimited)');
  if (meta.history != null) checkEnum(R, isObj(meta.history) ? (meta.history.mode != null ? meta.history.mode : meta.history.type) : meta.history, 'meta.history', HISTORY_MODES);
  if (meta.maxConcurrentEpisodes != null && !(isNum(meta.maxConcurrentEpisodes) && Number.isInteger(meta.maxConcurrentEpisodes) && meta.maxConcurrentEpisodes >= 1)) R.error('invalid-value', 'meta.maxConcurrentEpisodes', 'must be an integer >= 1');
  if (meta.behaviourHash != null && meta.behaviourHash !== true) {
    if (!isObj(meta.behaviourHash)) R.error('invalid-type', 'meta.behaviourHash', 'must be an object ({enabled, ignore})');
    else {
      if (meta.behaviourHash.enabled != null && !isBool(meta.behaviourHash.enabled)) R.error('invalid-value', 'meta.behaviourHash.enabled', 'must be true or false');
      const ig = meta.behaviourHash.ignore;
      if (ig != null && !(Array.isArray(ig) && ig.every(isStr))) R.error('invalid-value', 'meta.behaviourHash.ignore', 'must be a list of paths (strings)');
    }
  }
  if (meta.conflictPolicy != null) {
    if (isObj(meta.conflictPolicy)) { if (meta.conflictPolicy.policy == null) R.info('default-policy', 'meta.conflictPolicy', 'no policy declared: "priority" is applied'); else checkEnum(R, meta.conflictPolicy.policy, 'meta.conflictPolicy.policy', CONFLICT_POLICIES); }
    else checkEnum(R, meta.conflictPolicy, 'meta.conflictPolicy', CONFLICT_POLICIES);
  }

  // ---- what the world allows: capabilities, memory, limits
  if (meta.capabilities != null && !isObj(meta.capabilities)) R.error('invalid-type', 'meta.capabilities', 'must be an object');
  const caps = isObj(meta.capabilities) ? meta.capabilities : {};
  for (const k of Object.keys(caps)) if (!CAPABILITY_KEYS.includes(k)) R.warn('unknown-key', 'meta.capabilities.' + k, 'not a capability (' + CAPABILITY_KEYS.join(', ') + ')');
  const create = caps.allowCreate !== undefined ? caps.allowCreate : meta.allowCreate;
  if (create !== undefined && !(isBool(create) || create === 'author')) R.error('invalid-value', caps.allowCreate !== undefined ? 'meta.capabilities.allowCreate' : 'meta.allowCreate', 'use true, false or "author"');
  const rulesMode = caps.allowAgentRules !== undefined ? caps.allowAgentRules : meta.agentRules;
  if (rulesMode !== undefined && !(rulesMode === false || RULE_MODES.includes(rulesMode))) R.error('invalid-value', caps.allowAgentRules !== undefined ? 'meta.capabilities.allowAgentRules' : 'meta.agentRules', 'use "all", "author", "none" or false');
  for (const k of ['createAnywhere', 'createStructuredProps']) if (caps[k] !== undefined && !isBool(caps[k])) R.error('invalid-value', 'meta.capabilities.' + k, 'must be true or false');
  const inv = caps.maxInventory !== undefined ? caps.maxInventory : meta.maxInventory;
  if (inv !== undefined && !isCount(inv)) R.error('invalid-value', caps.maxInventory !== undefined ? 'meta.capabilities.maxInventory' : 'meta.maxInventory', 'must be null (unlimited) or a number >= 0');
  if (meta.memory != null && !isObj(meta.memory)) R.error('invalid-type', 'meta.memory', 'must be an object');
  const mem = isObj(meta.memory) ? meta.memory : {};
  for (const k of Object.keys(mem)) {
    const p = 'meta.memory.' + k;
    if (k === 'claims') { if (!isBool(mem.claims)) R.error('invalid-value', p, 'must be true or false'); continue; }
    if (!MEMORY_KEYS.includes(k)) { R.warn('unknown-key', p, 'not a memory option (' + MEMORY_KEYS.join(', ') + ', claims)'); continue; }
    if (!isCount(mem[k])) R.error('invalid-value', p, 'must be null (unlimited), 0 (off) or a number >= 0');
  }
  for (const k of ['recentTurns', 'maxNotes', 'evidenceMemory']) if (meta[k] !== undefined && !isCount(meta[k])) R.error('invalid-value', 'meta.' + k, 'must be null (unlimited), 0 (off) or a number >= 0');
  if (meta.limits != null) {
    if (!isObj(meta.limits)) R.error('invalid-type', 'meta.limits', 'must be an object');
    else for (const k of Object.keys(meta.limits)) {
      if (!LIMIT_NAMES.includes(k)) R.warn('unknown-key', 'meta.limits.' + k, 'not a limit (' + LIMIT_NAMES.join(', ') + ')');
      else if (!isCount(meta.limits[k])) R.error('invalid-value', 'meta.limits.' + k, 'must be null (unlimited) or a number >= 0');
    }
  }

  // ---- the prompt
  if (meta.prompt != null) {
    const P = meta.prompt;
    if (!isObj(P)) R.error('invalid-type', 'meta.prompt', 'must be an object');
    else {
      if (P.fields != null) {
        if (!Array.isArray(P.fields)) R.error('invalid-type', 'meta.prompt.fields', 'must be a list of field names');
        else P.fields.forEach((f, i) => {
          const p = 'meta.prompt.fields[' + i + ']';
          if (!isId(f)) R.error('invalid-value', p, 'a field name must be an identifier (letters, digits and _)');
          else if (!SCHEMA_FIELDS.includes(f)) R.info('custom-field', p, q(f) + ' is not an engine field: it is asked for in the reply schema and kept in the decision record, and changes nothing in the world');
        });
      }
      if (P.templates != null) {
        if (!isObj(P.templates)) R.error('invalid-type', 'meta.prompt.templates', 'must be an object');
        else for (const k of Object.keys(P.templates)) {
          if (!isStr(P.templates[k])) R.error('invalid-type', 'meta.prompt.templates.' + k, 'must be a string');
          else checkPlaceholders(R, P.templates[k], 'meta.prompt.templates.' + k);
        }
      }
      const schemaFields = (obj, path) => {
        if (obj == null) return;
        if (!isObj(obj)) { R.error('invalid-type', path, 'must be an object'); return; }
        for (const k of Object.keys(obj)) {
          const v = obj[k], p = path + '.' + k;
          if (k === 'action') R.error('invalid-value', p, '"action" is mandatory and cannot be renamed');
          else if (!SCHEMA_FIELDS.includes(k)) R.error('unknown-key', p, 'not a schema field (use ' + SCHEMA_FIELDS.filter(x => x !== 'action').join(', ') + ')');
          else if (!isBool(v) && !isId(v)) R.error('invalid-value', p, 'use true, false or a new field name (an identifier)');
        }
      };
      schemaFields(P.schemaFields, 'meta.prompt.schemaFields');
      if (P.schemaFieldsByAgent != null) {
        if (!isObj(P.schemaFieldsByAgent)) R.error('invalid-type', 'meta.prompt.schemaFieldsByAgent', 'must be an object keyed by agent id');
        else for (const aid of Object.keys(P.schemaFieldsByAgent)) {
          if (!agentIds.has(aid)) R.warn('dangling-ref', 'meta.prompt.schemaFieldsByAgent.' + aid, 'no agent has this id');
          schemaFields(P.schemaFieldsByAgent[aid], 'meta.prompt.schemaFieldsByAgent.' + aid);
        }
      }
      if (P.fieldDescriptions != null) {
        if (!isObj(P.fieldDescriptions)) R.error('invalid-type', 'meta.prompt.fieldDescriptions', 'must be an object');
        else for (const k of Object.keys(P.fieldDescriptions)) if (!isStr(P.fieldDescriptions[k])) R.error('invalid-type', 'meta.prompt.fieldDescriptions.' + k, 'must be a string');
      }
      if (P.baseVerbs != null) {
        if (!Array.isArray(P.baseVerbs)) R.error('invalid-type', 'meta.prompt.baseVerbs', 'must be a list');
        else P.baseVerbs.forEach((b, i) => { const n = isObj(b) ? b.name : b; if (!isStr(n) || !own(VERBS, n)) R.warn('unknown-verb', 'meta.prompt.baseVerbs[' + i + ']', q(n) + ' is not a built-in verb'); });
      }
      for (const k of ['authorGuide', 'extra']) if (P[k] != null && !isStr(P[k])) R.error('invalid-type', 'meta.prompt.' + k, 'must be a string');
      if (P.openingMessage != null && !(isStr(P.openingMessage) || isObj(P.openingMessage))) R.error('invalid-type', 'meta.prompt.openingMessage', 'must be a string or an object keyed by agent id');
    }
  }

  // ---- the verbs and the channels
  if (meta.verbs != null) {
    if (!isObj(meta.verbs)) R.error('invalid-type', 'meta.verbs', 'must be an object');
    else for (const k of Object.keys(meta.verbs)) {
      const p = 'meta.verbs.' + k, v = meta.verbs[k];
      if (!isId(k)) R.error('invalid-value', p, 'a verb name must be an identifier');
      if (typeof v !== 'string') {
        if (!isObj(v)) R.error('invalid-type', p, 'must be a string or {description, argsSchema, example}');
        else {
          if (v.description != null && !isStr(v.description)) R.error('invalid-type', p + '.description', 'must be a string');
          if (v.argsSchema != null && !isObj(v.argsSchema)) R.error('invalid-type', p + '.argsSchema', 'must be an object');
          if (v.example != null && !isObj(v.example)) R.error('invalid-type', p + '.example', 'must be an object');
        }
      }
      const alias = own(VERB_ALIASES, k);
      if (own(VERBS, k)) R.info('verb-shadow', p, q(k) + ' is a built-in verb: this description replaces its line in the prompt');
      else if (alias) R.warn('alias-verb', p, q(k) + ' is an alias of ' + q(alias) + ': declaring it here stops the alias, so the engine never resolves it to ' + q(alias));
    }
  }
  if (meta.channels != null) {
    if (!isObj(meta.channels)) R.error('invalid-type', 'meta.channels', 'must be an object of verb: true|false');
    else for (const k of Object.keys(meta.channels)) {
      const p = 'meta.channels.' + k;
      if (!isBool(meta.channels[k])) R.error('invalid-value', p, 'must be true or false');
      else if (!CHANNELS.includes(k) && !env.verbs.has(k)) R.warn('unknown-channel', p, 'no verb ' + q(k) + ' is built in or declared in meta.verbs: agents are never told about it, so the switch only blocks an invented verb');
    }
  }

  // ---- forecasts, meeting, clues, script
  if (meta.forecasts != null) {
    if (!Array.isArray(meta.forecasts)) R.error('invalid-type', 'meta.forecasts', 'must be a list');
    else {
      const seen = new Set();
      meta.forecasts.forEach((fq, i) => {
        const p = 'meta.forecasts[' + i + ']';
        if (!isObj(fq)) { R.error('invalid-type', p, 'must be an object'); return; }
        const fid = fq.id != null ? String(fq.id) : '';
        if (fid) { if (seen.has(fid)) R.error('duplicate-forecast', p + '.id', 'Forecast ids must be unique: ' + fid); seen.add(fid); }
        if (fq.required != null && !isBool(fq.required)) R.error('invalid-value', p + '.required', 'required: must be true or false');
        if (!fq.id || !fq.question || !fq.verb || !fq.target || typeof fq.outcome !== 'string') R.error('incomplete-forecast', p, 'needs id, question, verb, target and outcome (an expression)');
        else {
          checkExpr(R, fq.outcome, p + '.outcome', env, true);
          checkEvent(R, fq.verb, p + '.verb', env, 'a forecast verb');
          if (!entityIds.has(fq.target)) R.warn('dangling-ref', p + '.target', 'no entity has the id ' + q(fq.target));
        }
      });
    }
  }
  if (meta.meeting != null) {
    if (!isObj(meta.meeting)) R.error('invalid-type', 'meta.meeting', 'must be an object');
    else if (!Array.isArray(meta.meeting.rooms)) R.error('invalid-type', 'meta.meeting.rooms', 'must be a list of room ids');
    else if (new Set(meta.meeting.rooms).size < 2) R.error('invalid-meeting', 'meta.meeting.rooms', 'needs at least two different rooms');
  }
  if (meta.clues != null) {
    if (!Array.isArray(meta.clues)) R.error('invalid-type', 'meta.clues', 'must be a list');
    else meta.clues.forEach((c, i) => {
      const p = 'meta.clues[' + i + ']';
      if (!isObj(c) || !isStr(c.text)) { R.error('invalid-type', p, 'needs "text"'); return; }
      if (c.agent != null && !agentIds.has(c.agent)) R.warn('dangling-ref', p + '.agent', 'no agent has the id ' + q(c.agent));
      if (c.room != null && !rooms.has(c.room)) R.warn('dangling-ref', p + '.room', 'no room has the id ' + q(c.room));
      if (Array.isArray(c.rooms)) c.rooms.forEach(id => { if (!rooms.has(id)) R.warn('dangling-ref', p + '.rooms', 'no room has the id ' + q(id)); });
      for (const k of ['from', 'until']) if (c[k] != null && !isNum(c[k])) R.error('invalid-type', p + '.' + k, 'must be a tick number');
      if (c.enabled != null && !isBool(c.enabled)) R.error('invalid-type', p + '.enabled', 'must be true or false');
    });
  }
  if (meta.script != null) {
    if (!Array.isArray(meta.script)) R.error('invalid-type', 'meta.script', 'must be a list of {at, do}');
    else meta.script.forEach((x, i) => {
      if (!isObj(x)) { R.error('invalid-type', 'meta.script[' + i + ']', 'must be an object'); return; }
      if (!(isNum(x.at) && Number.isInteger(x.at) && x.at >= 1)) R.error('invalid-value', 'meta.script[' + i + '].at', 'needs a tick number >= 1');
    });
  }

  // ---- what the observer sees: truth, beliefs, metrics
  for (const key of ['truth', 'beliefs']) {
    const list = meta[key];
    if (list == null) continue;
    if (!Array.isArray(list)) { R.error('invalid-type', 'meta.' + key, 'must be a list'); continue; }
    list.forEach((x, i) => {
      const p = 'meta.' + key + '[' + i + ']';
      if (!isObj(x)) { R.error('invalid-type', p, 'must be an object'); return; }
      const field = key === 'truth' ? 'expr' : 'truth';
      if (isStr(x[field])) checkExpr(R, x[field], p + '.' + field, env, false);
      else if (typeof x[field] !== 'number' && typeof x[field] !== 'boolean') R.error('invalid-type', p, 'needs "' + field + '" (an expression, or a number/boolean used as it is)');
      if (key === 'beliefs') {
        if (!isStr(x.pattern)) R.error('invalid-type', p + '.pattern', 'needs a regex');
        else checkRegex(R, x.pattern, p + '.pattern');
        if (x.agent != null && !agentIds.has(x.agent)) R.warn('dangling-ref', p + '.agent', 'no agent has the id ' + q(x.agent));
      }
    });
  }
  if (meta.metrics != null) {
    if (!Array.isArray(meta.metrics)) R.error('invalid-type', 'meta.metrics', 'must be a list');
    else meta.metrics.forEach((x, i) => {
      const p = 'meta.metrics[' + i + ']';
      if (!isObj(x) || !isStr(x.kind) || !hasOwn(METRICS, x.kind)) { R.error('unknown-metric', p + '.kind', 'unknown (use ' + Object.keys(METRICS).join(', ') + ')'); return; }
      for (const k of REGEX_FIELDS) if (x[k] != null) { if (!isStr(x[k])) R.error('invalid-type', p + '.' + k, 'must be a regex string'); else checkRegex(R, x[k], p + '.' + k); }
      for (const k of ['must', 'forbid']) if (x[k] != null) {
        if (!Array.isArray(x[k])) { R.error('invalid-type', p + '.' + k, 'must be a list of regexes'); continue; }
        x[k].forEach((rx, j) => { if (!isStr(rx)) R.error('invalid-type', p + '.' + k + '[' + j + ']', 'must be a regex string'); else checkRegex(R, rx, p + '.' + k + '[' + j + ']'); });
      }
      if (x.kind === 'expr') { if (isStr(x.expr)) checkExpr(R, x.expr, p + '.expr', env, false); else if (typeof x.expr !== 'number' && typeof x.expr !== 'boolean') R.error('invalid-type', p + '.expr', 'needs an expression, or a number/boolean used as it is'); }
      if (x.agent != null && !agentIds.has(x.agent)) R.warn('dangling-ref', p + '.agent', 'no agent has the id ' + q(x.agent));
    });
  }

  // ---- parameters and the immersion options
  if (meta.params != null) {
    if (!isObj(meta.params)) R.error('invalid-type', 'meta.params', 'must be an object of name: default');
    else if (isObj(meta.paramValues)) for (const k of Object.keys(meta.paramValues)) if (!hasOwn(meta.params, k)) R.warn('unknown-key', 'meta.paramValues.' + k, 'no parameter ' + q(k) + ' is declared in meta.params');
  }
  if (meta.observationAliases != null) {
    if (!isObj(meta.observationAliases)) R.error('invalid-type', 'meta.observationAliases', 'must be an object of path: newName');
    else for (const k of Object.keys(meta.observationAliases)) if (!isStr(meta.observationAliases[k])) R.error('invalid-type', 'meta.observationAliases.' + k, 'must be a string');
  }
  if (meta.hideObservationFields != null) {
    if (!Array.isArray(meta.hideObservationFields)) R.error('invalid-type', 'meta.hideObservationFields', 'must be a list of paths');
    else meta.hideObservationFields.forEach((f, i) => { if (!isStr(f)) R.error('invalid-type', 'meta.hideObservationFields[' + i + ']', 'must be a string'); });
  }
  if (meta.observationClock != null) {
    const ck = meta.observationClock;
    if (!isObj(ck)) R.error('invalid-type', 'meta.observationClock', 'must be an object');
    else {
      if (!isStr(ck.start) || isNaN(Date.parse(String(ck.start).slice(0, 16) + ':00Z'))) R.error('invalid-value', 'meta.observationClock.start', 'needs a date such as 2026-01-31T09:00');
      for (const k of ['stepMinutes', 'secVar', 'var', 'tz', 'field']) if (ck[k] != null && !(k === 'stepMinutes' ? isNum(ck[k]) : isStr(ck[k]))) R.error('invalid-type', 'meta.observationClock.' + k, k === 'stepMinutes' ? 'must be a number' : 'must be a string');
    }
  }
  if (meta.observationFormat != null && !isObj(meta.observationFormat)) R.error('invalid-type', 'meta.observationFormat', 'must be an object');
  if (meta.messages != null) {
    if (!isObj(meta.messages)) R.error('invalid-type', 'meta.messages', 'must be an object of key: text');
    else for (const k of Object.keys(meta.messages)) {
      if (!isStr(meta.messages[k])) { R.error('invalid-type', 'meta.messages.' + k, 'must be a string'); continue; }
      if (k === 'inspectSession' || k === 'inspectSelf') checkTemplate(R, meta.messages[k], 'meta.messages.' + k, env, false);
    }
  }
  if (meta.publicVars != null && !Array.isArray(meta.publicVars)) R.error('invalid-type', 'meta.publicVars', 'must be a list of variable names');
  if (meta.tolerances != null) {
    if (!isObj(meta.tolerances)) R.error('invalid-type', 'meta.tolerances', 'must be an object');
    else if (meta.tolerances.distributionSum != null && !(isNum(meta.tolerances.distributionSum) && meta.tolerances.distributionSum >= 0)) R.error('invalid-value', 'meta.tolerances.distributionSum', 'must be a number >= 0');
  }
}

function lintOne(s, env, prefix, out) {
  const R = new Report(prefix);
  // what cannot run at all
  validateSpec(s).forEach(e => R.error('invalid', '', e));
  if (s.meta != null && !isObj(s.meta)) R.error('invalid-meta', 'meta', 'must be an object');
  const meta = isObj(s.meta) ? s.meta : {};
  const arr = k => (Array.isArray(s[k]) ? s[k] : []);
  const rooms = arr('rooms'), doors = arr('doors'), entities = arr('entities'), agents = arr('agents'), recipes = arr('recipes');
  const roomById = new Map(); rooms.forEach(r => { if (isObj(r) && isStr(r.id)) roomById.set(r.id, r); });
  const agentIds = new Set(agents.filter(a => isObj(a) && isStr(a.id)).map(a => a.id));
  const doorIds = new Set(doors.filter(d => isObj(d) && isStr(d.id)).map(d => d.id));
  const entityIds = new Set(entities.filter(e => isObj(e) && isStr(e.id)).map(e => e.id));

  // ---- every rule and every effect, with its path
  const ruleList = [], fxList = [];
  const addRules = (host, path, hostId) => {
    (Array.isArray(host.rules) ? host.rules : []).forEach((r, i) => ruleList.push({ r, p: path + '[' + i + ']' + tag(r), id: isObj(r) && isStr(r.id) ? r.id : (hostId ? hostId + '_r' + i : 'rule' + i), lets: null }));
  };
  const addEffects = (list, path, lets) => eachEffect(list, path, (ef, p) => {
    fxList.push({ ef, p, lets });
    if (isObj(ef.spawn) && Array.isArray(ef.spawn.rules)) ef.spawn.rules.forEach((r, j) => ruleList.push({ r, p: p + '.spawn.rules[' + j + ']' + tag(r), id: isObj(r) && isStr(r.id) ? r.id : null, lets: null }));
    if (isObj(ef.rule)) ruleList.push({ r: ef.rule, p: p + '.rule' + tag(ef.rule), id: isStr(ef.rule.id) ? ef.rule.id : null, lets: null });
  });
  addRules(s, 'rules', null);
  rooms.forEach((r, i) => { if (isObj(r)) addRules(r, 'rooms[' + i + ']' + tag(r) + '.rules', r.id); });
  doors.forEach((d, i) => { if (isObj(d)) addRules(d, 'doors[' + i + ']' + tag(d) + '.rules', d.id); });
  entities.forEach((e, i) => { if (isObj(e)) addRules(e, 'entities[' + i + ']' + tag(e) + '.rules', e.id); });
  for (let i = 0; i < ruleList.length; i++) {   // rules carried by effects are appended and visited too
    const x = ruleList[i];
    x.lets = collectLets(x.r && x.r.do, new Set());
    addEffects(x.r && x.r.do, x.p + '.do', x.lets);
  }
  recipes.forEach((r, i) => { if (isObj(r)) addEffects(r.do, 'recipes[' + i + '].do', collectLets(r.do, new Set())); });
  if (Array.isArray(meta.script)) meta.script.forEach((x, i) => { if (isObj(x)) addEffects(x.do, 'meta.script[' + i + '].do', collectLets(x.do, new Set())); });

  // ---- pass 1: the vocabulary of this world
  env.rooms = roomById; env.agents = agentIds; env.doors = doorIds; env.entities = entityIds;
  env.ids = new Set([...roomById.keys(), ...agentIds, ...doorIds, ...entityIds]);
  env.maybe = new Set(); env.spawns = new Map();
  const epVerbs = [];   // a state with mounted episodes: their verbs count too
  if (isObj(s.episodes)) for (const id of Object.keys(s.episodes)) {
    const em = isObj(s.episodes[id]) && isObj(s.episodes[id].meta) ? s.episodes[id].meta : null;
    if (em && isObj(em.verbs)) epVerbs.push(...Object.keys(em.verbs));
    if (em && isObj(em.channels)) epVerbs.push(...Object.keys(em.channels));
  }
  env.verbs = new Set(Object.keys(VERBS).concat(RESERVED_VERBS, Object.keys(isObj(meta.verbs) ? meta.verbs : {}), epVerbs));
  env.emitted = new Set(); env.enabled = new Set(); env.ruleIds = new Set(); env.lets = new Set();
  ruleList.forEach(x => {
    if (!x.id) return;
    if (env.ruleIds.has(x.id)) R.warn('duplicate-rule-id', x.p, 'the id ' + q(x.id) + ' is already used by another rule: enable/disable and the rule log hit the first one');
    env.ruleIds.add(x.id);
  });
  fxList.forEach(x => {
    if (typeof x.ef.emit === 'string' && x.ef.emit) env.emitted.add(x.ef.emit);
    if (typeof x.ef.enable === 'string') env.enabled.add(x.ef.enable);
    const id = spawnId(x.ef.spawn);
    if (id) { env.maybe.add(id); env.spawns.set(id, (env.spawns.get(id) || 0) + 1); }
  });
  if (isObj(s.episodes)) for (const id of Object.keys(s.episodes)) {   // the scripts of mounted episodes emit events too
    const em = isObj(s.episodes[id]) && isObj(s.episodes[id].meta) ? s.episodes[id].meta : null;
    if (!em) continue;
    for (const list of [em.script, em.onClose]) if (Array.isArray(list)) list.forEach(x => eachEffect(x && x.do, '', ef => {
      if (typeof ef.emit === 'string' && ef.emit) env.emitted.add(ef.emit);
      if (typeof ef.enable === 'string') env.enabled.add(ef.enable);
    }));
  }

  // ---- pass 2: the rules and the effects
  ruleList.forEach(x => { env.lets = x.lets; lintRule(x.r, x.p, R, env); });
  fxList.forEach(x => { env.lets = x.lets; lintEffect(x.ef, x.p, R, env); });
  env.lets = new Set();

  // ---- rooms
  const gridSeen = new Map();
  rooms.forEach((r, i) => {
    if (!isObj(r)) return;
    const p = 'rooms[' + i + ']' + tag(r);
    for (const k of ['name', 'desc']) if (r[k] != null && !isStr(r[k])) R.error('invalid-type', p + '.' + k, 'must be a string');
    checkTemplate(R, r.desc, p + '.desc', env, false);
    if (r.light != null && !isNum(r.light)) R.error('invalid-type', p + '.light', 'must be a number (0 = dark, 1 = lit); anything else makes the room dark');
    if (r.grid != null) {
      if (!(Array.isArray(r.grid) && r.grid.length === 2 && isNum(r.grid[0]) && isNum(r.grid[1]))) R.error('invalid-grid', p + '.grid', 'must be [column, row]');
      else {
        const key = r.grid[0] + ',' + r.grid[1];
        if (gridSeen.has(key)) R.info('grid-collision', p + '.grid', 'the cell ' + key + ' is also used by ' + q(gridSeen.get(key)) + ': the rooms overlap in the 3D view');
        else gridSeen.set(key, r.id);
      }
    }
    if (r.size != null && !(Array.isArray(r.size) && r.size.length === 2 && isNum(r.size[0]) && isNum(r.size[1]))) R.error('invalid-size', p + '.size', 'must be [width, depth]');
    if (r.hidden != null && !isBool(r.hidden)) R.error('invalid-type', p + '.hidden', 'must be true or false');
    if (r.props != null && !isObj(r.props)) R.error('invalid-props', p + '.props', 'must be an object');
    if (r.tags != null && !Array.isArray(r.tags)) R.error('invalid-tags', p + '.tags', 'must be a list');
  });

  // ---- doors
  doors.forEach((d, i) => {
    if (!isObj(d)) return;
    const p = 'doors[' + i + ']' + tag(d);
    if (d.a === d.b) R.error('door-self', p, 'a door cannot join a room to itself');
    if (d.state != null && !DOOR_STATES.includes(d.state)) R.warn('door-state', p + '.state', 'use open, closed or locked: anything else is treated as open, and sound passes');
    if (d.hidden != null && !isBool(d.hidden)) R.error('invalid-type', p + '.hidden', 'must be true or false');
    if (d.props != null && !isObj(d.props)) R.error('invalid-props', p + '.props', 'must be an object');
    const A = roomById.get(d.a), B = roomById.get(d.b);
    const grid = r => (isObj(r) && Array.isArray(r.grid) && r.grid.length === 2 && isNum(r.grid[0]) && isNum(r.grid[1]) ? r.grid : null);
    const ga = grid(A), gb = grid(B);
    if (ga && gb && Math.abs(ga[0] - gb[0]) + Math.abs(ga[1] - gb[1]) !== 1) R.warn('door-not-adjacent', p, 'rooms ' + q(d.a) + ' and ' + q(d.b) + ' are not neighbours on the grid: the door is drawn as a line between the room centres and is not visible in the first-person view');
  });

  // ---- entities
  entities.forEach((e, i) => {
    if (!isObj(e)) return;
    const p = 'entities[' + i + ']' + tag(e);
    if (e.room != null && !roomById.has(e.room)) R.error('dangling-ref', p + '.room', 'room ' + q(e.room) + ' does not exist');
    if (e.holder != null && !agentIds.has(e.holder)) R.error('dangling-ref', p + '.holder', 'agent ' + q(e.holder) + ' does not exist');
    if (e.room != null && e.holder != null) R.info('double-placed', p, 'both room and holder are set: the holder wins');
    if (e.room == null && e.holder == null) R.warn('orphan-entity', p, 'no room and no holder: it starts in the spawn room');
    for (const k of ['name', 'desc', 'text', 'shape']) if (e[k] != null && !isStr(e[k])) R.error('invalid-type', p + '.' + k, 'must be a string');
    if (e.props != null && !isObj(e.props)) R.error('invalid-props', p + '.props', 'must be an object');
    if (e.tags != null && !Array.isArray(e.tags)) R.error('invalid-tags', p + '.tags', 'must be a list');
    if (e.pos != null && !(Array.isArray(e.pos) && e.pos.length === 2 && isNum(e.pos[0]) && isNum(e.pos[1]))) R.error('invalid-pos', p + '.pos', 'must be [x, y] with two numbers');
    if (isObj(e.props)) for (const k of ['_inspectTemplate', '_readTemplate']) if (typeof e.props[k] === 'string') checkTemplate(R, e.props[k], p + '.props.' + k, env, false);
  });

  // ---- the grid of each room (the cells roomLayout gives): objects that share a cell, rooms with more objects than cells
  const cellOf = v => Math.min(4, Math.max(0, Math.round(v)));
  const posSeen = new Map(), roomCount = new Map();
  entities.forEach((e, i) => {
    if (!isObj(e) || e.holder != null || !roomById.has(e.room)) return;
    roomCount.set(e.room, (roomCount.get(e.room) || 0) + 1);
    if (!(Array.isArray(e.pos) && e.pos.length === 2 && isNum(e.pos[0]) && isNum(e.pos[1]))) return;
    const key = e.room + '|' + cellOf(e.pos[1]) * 5 + cellOf(e.pos[0]);
    if (posSeen.has(key)) R.info('pos-collision', 'entities[' + i + ']' + tag(e) + '.pos', 'the same cell of ' + q(e.room) + ' as ' + q(posSeen.get(key)) + ': the ASCII grid and the map draw them on top of each other');
    else posSeen.set(key, e.id);
  });
  for (const [rid, n] of roomCount) if (n > 25) R.info('grid-full', 'rooms[' + rooms.findIndex(r => r && r.id === rid) + '](' + rid + ')', 'has ' + n + ' objects and the grid has 25 cells: the objects without pos share cells');

  // ---- agents
  agents.forEach((a, i) => {
    if (!isObj(a)) return;
    const p = 'agents[' + i + ']' + tag(a);
    if (a.room != null && !roomById.has(a.room)) R.error('dangling-ref', p + '.room', 'room ' + q(a.room) + ' does not exist: the agent would start in the spawn room');
    for (const k of ['name', 'goal', 'persona']) if (a[k] != null && !isStr(a[k])) R.error('invalid-type', p + '.' + k, 'must be a string');
    checkPlaceholders(R, a.goal, p + '.goal'); checkPlaceholders(R, a.persona, p + '.persona');
    for (const k of ['canAuthor', 'active']) if (a[k] != null && !isBool(a[k])) R.error('invalid-type', p + '.' + k, 'must be true or false');
    if (a.controller != null) {
      if (!isObj(a.controller)) R.error('invalid-controller', p + '.controller', 'must be an object');
      else {
        const t = a.controller.type;
        if (t != null && !CONTROLLER_TYPES.includes(t)) R.warn('unknown-controller', p + '.controller.type', 'use ' + CONTROLLER_TYPES.join(', ') + ': ' + q(t) + ' is run as a bot');
        if (a.controller.apiKey != null) R.warn('secret-in-world', p + '.controller.apiKey', 'remove the key from the world JSON: the engine drops it, and a world file is meant to be shared');
        const al = a.controller.architectureLimits;
        if (al != null) {
          const pa = p + '.controller.architectureLimits';
          if (!isObj(al)) R.error('invalid-type', pa, 'must be an object');
          else for (const k of Object.keys(al)) {
            if (!ARCH_LIMIT_KEYS.includes(k)) { R.warn('unknown-key', pa + '.' + k, 'not an architecture limit (' + ARCH_LIMIT_KEYS.join(', ') + ')'); continue; }
            if (k === 'frameSize' ? !(isNum(al[k]) && al[k] >= 1) : !(isCount(al[k]) || al[k] === 'off' || al[k] === false)) R.error('invalid-value', pa + '.' + k, k === 'frameSize' ? 'must be a number >= 1 (the engine refuses to run a vision controller without it)' : 'must be null (no ceiling), 0 (nothing passes) or a number >= 0');
          }
        }
        // The vision architecture needs a declared frame size: without it the engine refuses to run the controller.
        const amode = isObj(meta) ? (meta.architectureMode || a.controller.architecture) : a.controller.architecture;
        if (a.controller.type === 'llm' && amode === 'vision' && !(isObj(al) && isNum(al.frameSize) && al.frameSize >= 1))
          R.warn('missing-declaration', p + '.controller.architectureLimits.frameSize', 'the vision architecture needs a declared frame size: the engine refuses to run this controller without it');
      }
    }
  });

  // ---- recipes, variables, meta
  recipes.forEach((r, i) => {
    if (!isObj(r)) return;
    const p = 'recipes[' + i + ']';
    if (r.result != null && !isObj(r.result)) R.error('invalid-recipe', p + '.result', 'must be an entity object');
    if (r.consume != null && !isBool(r.consume)) R.error('invalid-type', p + '.consume', 'must be true or false');
    for (const k of ['msg', 'fail']) if (typeof r[k] === 'string') checkTemplate(R, r[k], p + '.' + k, env, false);
  });
  if (s.vars != null && !isObj(s.vars)) R.error('invalid-vars', 'vars', 'must be an object');
  lintUnusedVars(s, R);
  lintMeta(meta, R, env);
  for (const f of R.list) out.push(f);
}

// lintWorld(spec) -> findings. With variants, the world as it loads now is linted first,
// then every other variant as the world it produces (paths are prefixed with the variant).
// The linter never throws on a malformed world and never blocks a load.
export function lintWorld(spec, opts) {
  const out = [];
  if (!isObj(spec)) { out.push({ severity: 'error', code: 'invalid-world', path: '', message: 'the world must be a JSON object' }); return out; }
  // A world is JSON. Anything else (a circular reference, a BigInt) cannot be read at all,
  // and every scan below serializes the world, so it is reported here instead of thrown.
  try { JSON.stringify(spec); } catch (e) { out.push({ severity: 'error', code: 'invalid-world', path: '', message: 'the world is not JSON: ' + String(e && e.message || e) }); return out; }
  const E = (opts && opts.engine) || new Engine({ rooms: [{ id: 'lint_void' }] });
  const probe = E.ctx({});
  const env = { fns: new Set(Object.keys(probe.fns)), scope: new Set(Object.keys(probe.scope)), lets: new Set(), ids: new Set(), maybe: new Set(), verbs: new Set(), emitted: new Set(), ruleIds: new Set(), enabled: new Set(), spawns: new Map() };
  const meta = isObj(spec.meta) ? spec.meta : {};
  const variants = Array.isArray(spec.variants) ? spec.variants : [];
  const seen = new Set();
  variants.forEach((v, i) => {
    const p = 'variants[' + i + ']';
    if (!isObj(v) || !isStr(v.id) || !v.id) { out.push({ severity: 'error', code: 'invalid-variant', path: p, message: 'a variant needs an id' }); return; }
    if (seen.has(v.id)) out.push({ severity: 'error', code: 'duplicate-variant', path: p, message: 'two variants share the id ' + q(v.id) });
    seen.add(v.id);
  });
  const targets = [];
  const load = (label, variant) => {
    const m = Object.assign({}, meta);
    if (variant === undefined) delete m.variant; else m.variant = variant;
    try { targets.push({ label, spec: materialize(Object.assign({}, spec, { meta: m })) }); }
    catch (e) { out.push({ severity: 'error', code: 'invalid-variant', path: label + 'meta.variant', message: String(e && e.message || e).replace(/^Invalid world:\n- /, '') }); }
  };
  load('', meta.variant == null ? undefined : meta.variant);
  variants.forEach(v => { if (isObj(v) && isStr(v.id) && v.id && v.id !== meta.variant) load('variant ' + v.id + ': ', v.id); });
  targets.forEach((t, i) => {
    if (i === 0) {
      const left = new Set(); const re = /\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}/g; let m;
      const text = JSON.stringify(t.spec);
      while ((m = re.exec(text))) left.add(m[1]);
      left.forEach(n => out.push({ severity: 'warning', code: 'unknown-param', path: 'meta.params', message: 'parameter {{' + n + '}} is not declared in meta.params: it stays as literal text' }));
    }
    lintOne(t.spec, env, t.label, out);
  });
  return out;
}
