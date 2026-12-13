#!/usr/bin/env node
// build/bundle.mjs — a tiny, dependency-free ES module bundler.
//
// It bundles the ES modules under src/ into a single classic script, so the
// published artifact stays one HTML file with zero external resources.
//
// Supported syntax (a deliberately small subset — the bundler refuses
// anything else instead of guessing):
//   import { a, b as c } from './x.js';
//   import * as ns from './x.js';
//   import './x.js';
//   export const|let|var|function|class ...
//   export { a, b as c };
//   export { a, b as c } from './x.js';
//   export * from './x.js';
//
// Not supported (and reported as an error): default exports, dynamic import,
// `export * as ns from`, live-binding mutation of an exported `let`.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { posix as posixpath } from 'node:path';

const IMPORT_NAMED = /^[ \t]*import[ \t]+\{([^}]*)\}[ \t]+from[ \t]+['"]([^'"]+)['"][ \t]*;?[ \t]*$/gm;
const IMPORT_STAR = /^[ \t]*import[ \t]+\*[ \t]+as[ \t]+([A-Za-z_$][\w$]*)[ \t]+from[ \t]+['"]([^'"]+)['"][ \t]*;?[ \t]*$/gm;
const IMPORT_BARE = /^[ \t]*import[ \t]+['"]([^'"]+)['"][ \t]*;?[ \t]*$/gm;
const EXPORT_FROM = /^[ \t]*export[ \t]+\{([^}]*)\}[ \t]+from[ \t]+['"]([^'"]+)['"][ \t]*;?[ \t]*$/gm;
const EXPORT_STAR = /^[ \t]*export[ \t]+\*[ \t]+from[ \t]+['"]([^'"]+)['"][ \t]*;?[ \t]*$/gm;
const EXPORT_LIST = /^[ \t]*export[ \t]+\{([^}]*)\}[ \t]*;?[ \t]*$/gm;
const EXPORT_DECL = /^([ \t]*)export[ \t]+(?=(?:async[ \t]+)?(?:function|class|const|let|var)\b)/gm;

const RESERVED = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'export', 'extends', 'finally', 'for', 'function',
  'if', 'import', 'in', 'instanceof', 'new', 'return', 'super', 'switch', 'this',
  'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'let',
  'static', 'await', 'async', 'enum', 'null', 'true', 'false',
]);

function fail(msg) {
  const err = new Error(msg);
  err.isBundleError = true;
  throw err;
}

/** Split `a, b as c` into [{local, imported}] */
function parseSpecifiers(raw) {
  return raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      const m = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(s);
      if (!m) fail(`cannot parse specifier "${s}"`);
      return { imported: m[1], local: m[2] || m[1] };
    });
}

/** Collect every .js file under dir, skipping vendor and node_modules. */
export function collectSources(dir, { skip = ['vendor'] } = {}) {
  const out = [];
  const walk = d => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        if (skip.includes(name) || name === 'node_modules') continue;
        walk(p);
      } else if (name.endsWith('.js')) {
        out.push(p);
      }
    }
  };
  walk(dir);
  return out;
}

/** The names a declaration statement introduces. */
/**
 * Split `text` on a separator that appears at nesting depth 0.
 * String literals are skipped so a comma inside a string never splits.
 */
function splitTopLevel(text, sep) {
  const out = [];
  let depth = 0, cur = '', quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === '\\') { cur += text[++i] ?? ''; }
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** Index of the first `ch` at nesting depth 0, or -1. */
function topLevelIndex(text, ch) {
  let depth = 0, quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ch && depth === 0) return i;
  }
  return -1;
}

/**
 * The names bound by a binding pattern: an identifier, an object pattern
 * `{ a, b: c, d = 1, ...rest }` or an array pattern `[a, , b]`.
 */
function bindingNames(pattern) {
  const src = pattern.trim();
  const names = [];
  const simple = name => {
    const m = /^([A-Za-z_$][\w$]*)$/.exec(name.trim());
    if (m) names.push(m[1]);
  };
  if (src.startsWith('{') && src.endsWith('}')) {
    for (const prop of splitTopLevel(src.slice(1, -1), ',')) {
      const p = prop.trim();
      if (!p) continue;
      if (p.startsWith('...')) { names.push(...bindingNames(p.slice(3))); continue; }
      const colon = topLevelIndex(p, ':');
      if (colon >= 0) { names.push(...bindingNames(p.slice(colon + 1))); continue; }
      const eq = topLevelIndex(p, '=');
      simple(eq >= 0 ? p.slice(0, eq) : p);
    }
  } else if (src.startsWith('[') && src.endsWith(']')) {
    for (const el of splitTopLevel(src.slice(1, -1), ',')) {
      const e = el.trim();
      if (!e) continue;
      if (e.startsWith('...')) { names.push(...bindingNames(e.slice(3))); continue; }
      const eq = topLevelIndex(e, '=');
      simple(eq >= 0 ? e.slice(0, eq) : e);
    }
  } else {
    simple(src);
  }
  return names;
}

/** The names declared by an exported/declared statement body. */
function declaredNames(rest) {
  const fn = /^(?:async[ \t]+)?(?:function[ \t]*\*?[ \t]*|class[ \t]+)([A-Za-z_$][\w$]*)/.exec(rest);
  if (fn) return [fn[1]];
  const dv = /^(?:const|let|var)[ \t]+(.*)$/s.exec(rest);
  if (!dv) return [];
  const names = [];
  for (const decl of splitTopLevel(dv[1], ',')) {
    const eq = topLevelIndex(decl, '=');
    const pattern = (eq >= 0 ? decl.slice(0, eq) : decl).trim();
    if (!pattern) continue;
    names.push(...bindingNames(pattern));
  }
  return names;
}

/**
 * Replace comments, string literals, template literals and regular
 * expressions with spaces, keeping every offset so that line numbers stay
 * meaningful.
 *
 * This is a small lexer rather than a regex pass: template literals nest
 * (`${ ... `inner` ... }`), and a regex literal can contain a quote, so the
 * scanner keeps a stack of contexts instead of guessing from the characters
 * alone. A `/` starts a regular expression after an operator, an opening
 * bracket or a keyword, and is a division after an identifier or a closing
 * bracket.
 */
function blankOutLiterals(code) {
  const REGEX_KEYWORDS = new Set([
    'return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void',
    'instanceof', 'do', 'else', 'yield', 'await',
  ]);
  let out = '';
  let i = 0;
  const n = code.length;
  let prev = '';        // last significant character
  let word = '';        // the word being read right now
  const stack = [{ kind: 'code', depth: 0, template: false }];
  const startsRegex = () => {
    if (word && REGEX_KEYWORDS.has(word)) return true;
    if (!prev) return true;
    return '(,=:[!&|?{};+-*%~^<>'.includes(prev);
  };
  while (i < n) {
    const ctx = stack[stack.length - 1];
    const ch = code[i];

    if (ctx.kind === 'template') {
      if (ch === '\\') { out += '  '; i += 2; continue; }
      if (ch === '`') { out += ' '; i++; stack.pop(); continue; }
      if (ch === '$' && code[i + 1] === '{') {
        out += '  '; i += 2;
        stack.push({ kind: 'code', depth: 0, template: true });
        continue;
      }
      out += ch === '\n' ? '\n' : ' ';
      i++;
      continue;
    }

    if (ch === '{') { ctx.depth++; out += ch; i++; prev = '{'; word = ''; continue; }
    if (ch === '}') {
      if (ctx.template && ctx.depth === 0) { out += ' '; i++; stack.pop(); continue; }
      ctx.depth--;
      out += ch; i++; prev = '}'; word = '';
      continue;
    }
    if (ch === '/' && code[i + 1] === '/') {
      while (i < n && code[i] !== '\n') { out += ' '; i++; }
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      out += '  '; i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) { out += code[i] === '\n' ? '\n' : ' '; i++; }
      out += '  '; i += 2;
      continue;
    }
    if (ch === '/' && startsRegex()) {
      out += '  '; i += 2;
      let inClass = false;
      while (i < n) {
        const c = code[i];
        if (c === '\\') { out += '  '; i += 2; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) { out += ' '; i++; break; }
        out += c === '\n' ? '\n' : ' ';
        i++;
      }
      while (i < n && /[a-z]/i.test(code[i])) { out += ' '; i++; }   // flags
      prev = '/'; word = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      out += ' '; i++;
      while (i < n) {
        const c = code[i];
        if (c === '\\') { out += '  '; i += 2; continue; }
        if (c === q) { out += ' '; i++; break; }
        out += c === '\n' ? '\n' : ' ';
        i++;
      }
      prev = q; word = '';
      continue;
    }
    if (ch === '`') {
      out += ' '; i++;
      stack.push({ kind: 'template' });
      prev = '`'; word = '';
      continue;
    }

    out += ch;
    if (!/\s/.test(ch)) {
      prev = ch;
      word = /[A-Za-z0-9_$]/.test(ch) ? word + ch : '';
    }
    i++;
  }
  return out;
}

/**
 * Every identifier that is the target of an assignment in `code`
 * (`x =`, `x +=`, `x++`, `for (x of ...)`). Member writes (`o.x =`) and
 * comparisons (`x ==`, `x =>`) are not assignments.
 */
function assignedIdentifiers(code) {
  const src = blankOutLiterals(code);
  const names = new Set();
  const rx = /(?<![.\w$])([A-Za-z_$][\w$]*)\s*(?:\+\+|--|(?:<<|>>|\*\*|[+\-*/%&|^])?=(?![=>]))/g;
  let m;
  while ((m = rx.exec(src)) !== null) names.add(m[1]);
  const fr = /for\s*\(\s*(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s+(?:of|in)\s/g;
  while ((m = fr.exec(src)) !== null) names.add(m[1]);
  return names;
}

/**
 * Every name declared somewhere in `code` (variables, functions, classes,
 * parameters, catch bindings). A declaration shadows an import of the same
 * name, so a shadowed name must not be reported as an illegal assignment.
 */
function locallyDeclared(code) {
  const src = blankOutLiterals(code);
  const names = new Set();
  const add = n => { if (n) names.add(n); };

  const dv = /\b(?:const|let|var)\s+([^;]+)/g;
  let m;
  while ((m = dv.exec(src)) !== null) {
    for (const decl of splitTopLevel(m[1], ',')) {
      const eq = topLevelIndex(decl, '=');
      const pattern = (eq >= 0 ? decl.slice(0, eq) : decl).trim();
      if (!pattern) continue;
      if (pattern.startsWith('{') || pattern.startsWith('[')) {
        for (const n of bindingNames(pattern)) add(n);
      } else {
        add(/^([A-Za-z_$][\w$]*)/.exec(pattern)?.[1]);
      }
    }
  }
  const fn = /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)/g;
  while ((m = fn.exec(src)) !== null) add(m[1]);
  const cl = /\bclass\s+([A-Za-z_$][\w$]*)/g;
  while ((m = cl.exec(src)) !== null) add(m[1]);
  const ct = /\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g;
  while ((m = ct.exec(src)) !== null) add(m[1]);
  // parameter lists of functions and arrow functions
  const pr = /\(([^()]*)\)\s*(?:=>|\{)/g;
  while ((m = pr.exec(src)) !== null) {
    for (const n of bindingNames(m[1])) add(n);
  }
  return names;
}

/**
 * The imported names a module never references in its body.
 *
 * A name the module exports (`export { a }`) is used: the bundler emits it
 * after the body. Comments, strings and regular expressions are blanked out first,
 * so a name that only appears in prose does not count. A name that appears
 * only as a property key (`{ esc: x }`) or as a local declaration does count:
 * the check errs towards silence instead of failing a build over a guess.
 */
function unusedImports(mod) {
  const out = [];
  const code = blankOutLiterals(mod.body);
  const exported = new Set([...mod.exports.values()].map(info => info.local));
  for (const imp of mod.imports) {
    const locals = imp.kind === 'named' ? imp.specifiers.map(s => s.local)
      : (imp.kind === 'star' && imp.local ? [imp.local] : []);
    for (const name of locals) {
      if (exported.has(name)) continue;
      // a member access (o.name, o?.name) is not a use; a spread (...name) is
      if (!new RegExp(`(?<![\\w$])(?<!\\.(?<!\\.\\.))${name}(?![\\w$])`).test(code)) out.push({ name, source: imp.source });
    }
  }
  return out;
}

/** Parse one module: its imports, its exports and its body. */
function parseModule(file, id, code) {
  const imports = [];
  const exports = new Map();          // exported name -> local name
  let body = code;

  // Each handler rewrites `body` itself; `take` only drives the scan.
  const take = (re, handler) => {
    const rx = new RegExp(re.source, re.flags);
    let m;
    while ((m = rx.exec(body)) !== null) {
      const before = body.length;
      handler(m);
      if (body.length === before) {
        body = body.slice(0, m.index) + body.slice(m.index + m[0].length);
      }
      rx.lastIndex = 0;
    }
  };

  take(IMPORT_NAMED, m => {
    imports.push({ kind: 'named', specifiers: parseSpecifiers(m[1]), source: m[2] });
  });
  take(IMPORT_STAR, m => {
    imports.push({ kind: 'star', local: m[1], source: m[2] });
  });
  take(IMPORT_BARE, m => {
    imports.push({ kind: 'bare', source: m[1] });
  });
  take(EXPORT_FROM, m => {
    // `export { a, b } from './x.js'` is a *dependency*: x.js is evaluated
    // before this module's body, exactly like an import.
    imports.push({ kind: 'reexport', source: m[2] });
    for (const s of parseSpecifiers(m[1])) {
      exports.set(s.local, { from: m[2], imported: s.imported });
    }
  });
  take(EXPORT_STAR, m => {
    imports.push({ kind: 'star', local: null, source: m[2], reexport: true });
  });
  take(EXPORT_LIST, m => {
    for (const s of parseSpecifiers(m[1])) {
      exports.set(s.local, { local: s.imported });
    }
  });
  take(EXPORT_DECL, m => {
    // `export const x = ...` -> `const x = ...`, and remember the name(s)
    const rest = body.slice(m.index + m[0].length);
    for (const name of declaredNames(rest)) exports.set(name, { local: name });
    body = body.slice(0, m.index) + m[1] + body.slice(m.index + m[0].length);
  });

  // nothing else may look like an import/export at the top level
  const leftover = /(^|\n)[ \t]*(import|export)\b/.exec(body);
  if (leftover) {
    fail(`${file}: unsupported module syntax near "${body.slice(leftover.index, leftover.index + 60).trim()}"`);
  }
  if (/\bexport\s+default\b/.test(code)) fail(`${file}: default exports are not supported`);

  // Guard: an imported binding is read-only in ESM. This bundler binds imports
  // to a snapshot, so `x = ...` on an imported name would silently write to a
  // copy and never reach the exporting module — a bug that only shows up at
  // runtime. Refuse to build instead.
  const importedLocals = new Set();
  for (const imp of imports) {
    if (imp.kind === 'named') for (const s of imp.specifiers) importedLocals.add(s.local);
    else if (imp.kind === 'star' && imp.local) importedLocals.add(imp.local);
  }
  if (importedLocals.size) {
    const declared = locallyDeclared(body);
    const assigned = assignedIdentifiers(body);
    for (const name of importedLocals) {
      if (declared.has(name)) continue;            // a local binding shadows it
      if (!assigned.has(name)) continue;
      fail(`${file}: cannot assign to the imported binding "${name}" — ` +
           'imports are read-only; use a setter exported by the owning module');
    }
  }

  return { id, file, imports, exports, body };
}

/** Resolve an import specifier to a module id. */
function resolveSpec(fromId, spec, files) {
  let id = posixpath.normalize(posixpath.join(posixpath.dirname(fromId), spec));
  if (!id.endsWith('.js')) id += '.js';
  if (!files.has(id)) fail(`cannot resolve "${spec}" from ${fromId}`);
  return id;
}

/**
 * Bundle the modules under `srcRoot` into one classic script.
 * `entry` is a module id relative to srcRoot (e.g. "main.js").
 */
export function bundle({ srcRoot, entry, banner = '' }) {
  const abs = collectSources(srcRoot).filter(f => !f.endsWith(sep + 'vendor' + sep + 'three.min.js'));
  const files = new Map();
  for (const f of abs) {
    const id = relative(srcRoot, f).split(sep).join('/');
    files.set(id, f);
  }
  if (!files.has(entry)) fail(`entry module "${entry}" not found under ${srcRoot}`);

  const modules = new Map();
  for (const [id, file] of files) {
    modules.set(id, parseModule(file, id, readFileSync(file, 'utf8')));
  }

  // resolve every specifier to a module id
  for (const m of modules.values()) {
    for (const imp of m.imports) {
      imp.resolved = resolveSpec(m.id, imp.source, files);
    }
  }

  // Layering: engine/ and world/ are the instrument, app/ is the interface
  // around it. An instrument module that imports the interface can never run
  // without a DOM and drags UI code into the engine, so the build refuses it.
  const layerOf = id => id.split('/')[0];
  const layered = [];
  for (const m of modules.values()) {
    const from = layerOf(m.id);
    if (from !== 'engine' && from !== 'world') continue;
    for (const imp of m.imports) {
      if (layerOf(imp.resolved) === 'app') layered.push(`${m.id} imports app/ ("${imp.source}")`);
    }
  }
  if (layered.length) {
    fail(`layering violation: engine/ and world/ must not import app/:\n  ${layered.join('\n  ')}`);
  }

  // An import nobody uses is dead weight in the artifact and a dependency
  // kept alive for no reason. Report every one of them in a single failure.
  const unused = [];
  for (const m of modules.values()) {
    for (const u of unusedImports(m)) unused.push(`${m.id}: "${u.name}" from "${u.source}"`);
  }
  if (unused.length) {
    fail(`unused import(s):\n  ${unused.join('\n  ')}`);
  }

  // expand `export *` into concrete names
  const starExports = new Map();       // id -> [{name, sourceId}]
  for (const m of modules.values()) {
    const list = [];
    for (const imp of m.imports) {
      if (imp.kind === 'star' && imp.reexport) {
        const target = modules.get(imp.resolved);
        for (const [name] of target.exports) list.push({ name, sourceId: imp.resolved });
      }
    }
    if (list.length) starExports.set(m.id, list);
  }
  // resolve transitively: a module that re-exports * also exposes the target's stars
  for (let pass = 0; pass < 10; pass++) {
    let changed = false;
    for (const [id, list] of starExports) {
      for (const item of list) {
        const extra = starExports.get(item.sourceId) || [];
        for (const e of extra) {
          if (!list.some(x => x.name === e.name)) { list.push(e); changed = true; }
        }
      }
    }
    if (!changed) break;
  }

  // dependency edges
  const deps = new Map();
  for (const m of modules.values()) {
    const set = new Set();
    for (const imp of m.imports) set.add(imp.resolved);
    deps.set(m.id, set);
  }

  // topological order (post-order DFS) with cycle detection
  const order = [];
  const state = new Map();
  const stack = [];
  const visit = id => {
    const st = state.get(id);
    if (st === 'done') return;
    if (st === 'visiting') {
      const cycle = stack.slice(stack.indexOf(id)).concat(id);
      fail(`import cycle: ${cycle.join(' -> ')}`);
    }
    state.set(id, 'visiting');
    stack.push(id);
    for (const d of deps.get(id) || []) visit(d);
    stack.pop();
    state.set(id, 'done');
    order.push(id);
  };
  visit(entry);

  if (process.env.HAL_DEBUG) {
    for (const m of modules.values()) {
      console.error(`[${m.id}] body=${m.body.length} tape=${m.body.includes('P8_TAPE_WAIT')} imports: ${m.imports.map(i => i.resolved || i.source).join(', ')}`);
    }
  }
  // A module that nothing imports never runs: its side effects (prototype
  // mixins, catalog registrations, UI panels) would silently disappear.
  if (process.env.HAL_DEBUG) {
    console.error('visited:', [...state.keys()].length, 'modules:', modules.size);
    console.error('order:', order.join(' '));
  }
  const orphans = [...modules.keys()].filter(id => !state.has(id)).sort();
  if (orphans.length) {
    fail(`these modules are never imported and would never run:\n  ${orphans.join('\n  ')}`);
  }

  // emit
  const parts = [];
  parts.push(banner);
  parts.push('(function () {');
  parts.push("'use strict';");
  parts.push('var __modules = {};');
  parts.push('var __cache = {};');
  parts.push('function __require(id) {');
  parts.push('  if (__cache[id]) return __cache[id].exports;');
  parts.push('  var m = { exports: {} };');
  parts.push('  __cache[id] = m;');
  parts.push('  __modules[id](m.exports, __require);');
  parts.push('  return m.exports;');
  parts.push('}');

  for (const id of order) {
    const m = modules.get(id);
    const lines = [];
    const reexportVars = new Map();     // resolved id -> local variable
    let reexportSeq = 0;
    lines.push(`__modules[${JSON.stringify(id)}] = function (__exports, __require) {`);
    lines.push("'use strict';");
    for (const imp of m.imports) {
      const spec = JSON.stringify(imp.resolved);
      if (imp.kind === 'bare') {
        lines.push(`__require(${spec});`);
      } else if (imp.kind === 'reexport' || (imp.kind === 'star' && imp.reexport)) {
        // the module is a dependency: require it once, before the body runs
        if (!reexportVars.has(imp.resolved)) {
          const v = `__re${reexportSeq++}`;
          reexportVars.set(imp.resolved, v);
          lines.push(`var ${v} = __require(${spec});`);
        }
      } else if (imp.kind === 'star') {
        lines.push(`var ${imp.local} = __require(${spec});`);
      } else {
        const parts2 = imp.specifiers.map(s =>
          s.imported === s.local ? s.local : `${s.imported}: ${s.local}`);
        lines.push(`var { ${parts2.join(', ')} } = __require(${spec});`);
      }
    }
    lines.push(m.body.replace(/^\n+/, '').replace(/\s+$/, ''));
    // publish the exports
    const tail = [];
    for (const [name, info] of m.exports) {
      if (info.from) {
        const src = resolveSpec(m.id, info.from, files);
        const v = reexportVars.get(src);
        if (!v) fail(`${m.id}: export from "${info.from}" was not required`);
        tail.push(`__exports[${JSON.stringify(name)}] = ${v}[${JSON.stringify(info.imported)}];`);
      } else {
        tail.push(`__exports[${JSON.stringify(name)}] = ${info.local};`);
      }
    }
    for (const item of starExports.get(id) || []) {
      const v = reexportVars.get(item.sourceId);
      if (!v) fail(`${m.id}: star export from "${item.sourceId}" was not required`);
      tail.push(`__exports[${JSON.stringify(item.name)}] = ${v}[${JSON.stringify(item.name)}];`);
    }
    if (tail.length) lines.push(tail.join('\n'));
    lines.push('};');
    parts.push(lines.join('\n'));
  }

  parts.push(`__require(${JSON.stringify(entry)});`);
  parts.push('})();');
  return parts.join('\n') + '\n';
}
