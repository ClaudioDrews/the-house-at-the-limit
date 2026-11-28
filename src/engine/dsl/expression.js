// src/engine/dsl/expression.js
// Derived from the EN-10.3.1 single-file build.

import { hasOwn } from './../util/index.js';



// ---------------- expression language (safe, no eval) ----------------
export const Expr = (function () {
  const BAD = new Set(['__proto__', 'prototype', 'constructor', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);
  const WORDOPS = { and: '&&', or: '||', not: '!', in: 'in' };
  const IDSTART = /[A-Za-z_$\u00C0-\u024F]/, IDPART = /[A-Za-z0-9_$\u00C0-\u024F]/;

  function tokenize(s) {
    const t = []; let i = 0; const n = s.length;
    while (i < n) {
      const c = s[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
      if ((c >= '0' && c <= '9') || (c === '.' && s[i + 1] >= '0' && s[i + 1] <= '9')) {
        let j = i; while (j < n && ((s[j] >= '0' && s[j] <= '9') || s[j] === '.')) j++;
        t.push({ k: 'num', v: parseFloat(s.slice(i, j)) }); i = j; continue;
      }
      if (c === '"' || c === "'") {
        let j = i + 1, out = '';
        while (j < n && s[j] !== c) {
          if (s[j] === '\\' && j + 1 < n) { const e = s[j + 1]; out += e === 'n' ? '\n' : e === 't' ? '\t' : e; j += 2; }
          else out += s[j++];
        }
        if (j >= n) throw new Error('unterminated string');
        t.push({ k: 'str', v: out }); i = j + 1; continue;
      }
      if (IDSTART.test(c)) {
        let j = i; while (j < n && IDPART.test(s[j])) j++;
        const w = s.slice(i, j); i = j;
        if (w === 'true' || w === 'false') t.push({ k: 'lit', v: w === 'true', w });
        else if (w === 'null') t.push({ k: 'lit', v: null, w });
        else if (WORDOPS[w]) t.push({ k: 'op', v: WORDOPS[w], w });
        else t.push({ k: 'id', v: w });
        continue;
      }
      const three = s.substr(i, 3);
      if (three === '===' || three === '!==') { t.push({ k: 'op', v: three.slice(0, 2) }); i += 3; continue; }
      const two = s.substr(i, 2);
      if (['==', '!=', '<=', '>=', '&&', '||', '??'].includes(two)) { t.push({ k: 'op', v: two }); i += 2; continue; }
      if ('+-*/%<>!?:.,()[]'.includes(c)) { t.push({ k: 'op', v: c }); i++; continue; }
      throw new Error('unexpected character "' + c + '"');
    }
    return t;
  }

  const PREC = { '??': 1, '||': 2, '&&': 3, '==': 4, '!=': 4, '<': 5, '>': 5, '<=': 5, '>=': 5, 'in': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7 };
  function parse(src) {
    const toks = tokenize(String(src)); let p = 0;
    const show = t => (t ? (t.w || String(t.v)) : 'end');
    const isOp = v => p < toks.length && toks[p].k === 'op' && toks[p].v === v;
    const expect = v => { if (!isOp(v)) throw new Error('expected "' + v + '" near "' + show(toks[p]) + '"'); p++; };
    function expr(minP) {
      let left = unary();
      for (;;) {
        if (p >= toks.length) break;
        const t = toks[p];
        if (t.k !== 'op') throw new Error('operator expected near "' + show(t) + '"');
        if (t.v === '?') { if (minP > 0) break; p++; const a = expr(0); expect(':'); const b = expr(0); left = { t: 'cond', c: left, a, b }; continue; }
        const pr = PREC[t.v]; if (pr === undefined || pr <= minP) break;
        p++; left = { t: 'bin', op: t.v, l: left, r: expr(pr) };
      }
      return left;
    }
    function unary() {
      if (isOp('!')) { p++; return { t: 'not', e: unary() }; }
      if (isOp('-')) { p++; return { t: 'neg', e: unary() }; }
      if (isOp('+')) { p++; return unary(); }
      return postfix(primary());
    }
    function primary() {
      if (p >= toks.length) throw new Error('incomplete expression');
      const t = toks[p++];
      if (t.k === 'num' || t.k === 'str' || t.k === 'lit') return { t: 'lit', v: t.v };
      if (t.k === 'id') return { t: 'id', n: t.v };
      if (t.v === '(') { const e = expr(0); expect(')'); return e; }
      if (t.v === '[') {
        const items = [];
        if (!isOp(']')) { items.push(expr(0)); while (isOp(',')) { p++; if (isOp(']')) break; items.push(expr(0)); } }
        expect(']'); return { t: 'arr', items };
      }
      throw new Error('unexpected symbol "' + show(t) + '"');
    }
    function postfix(e) {
      for (;;) {
        if (isOp('.')) {
          p++; const t = toks[p++];
          if (!t || !(t.k === 'id' || t.w)) throw new Error('property name expected after "."');
          e = { t: 'mem', o: e, k: { t: 'lit', v: t.k === 'id' ? t.v : t.w } }; continue;
        }
        if (isOp('[')) { p++; const k = expr(0); expect(']'); e = { t: 'mem', o: e, k }; continue; }
        if (isOp('(')) {
          p++; const args = [];
          if (!isOp(')')) { args.push(expr(0)); while (isOp(',')) { p++; args.push(expr(0)); } }
          expect(')'); e = { t: 'call', f: e, args }; continue;
        }
        return e;
      }
    }
    if (!toks.length) throw new Error('empty expression');
    const ast = expr(0);
    if (p < toks.length) throw new Error('unexpected "' + show(toks[p]) + '" at the end of the expression');
    return ast;
  }

  const cache = new Map();
  function compile(src) { src = String(src); let a = cache.get(src); if (!a) { a = parse(src); if (cache.size > 5000) cache.clear(); cache.set(src, a); } return a; }
  const idOf = x => (x && typeof x === 'object' && typeof x.id === 'string' ? x.id : x);
  function eq(a, b) { a = idOf(a); b = idOf(b); if (a === b) return true; if (a == null || b == null) return false; if (typeof a === 'object' || typeof b === 'object') return false; return String(a) === String(b); }
  function truthy(v) { return Array.isArray(v) ? v.length > 0 : !!v; }
  function num(v) { if (typeof v === 'number') return isFinite(v) ? v : 0; if (typeof v === 'boolean') return v ? 1 : 0; if (typeof v === 'string') { const f = parseFloat(v); return isFinite(f) ? f : 0; } return 0; }
  function toStr(v) {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(toStr).join(', ');
    if (typeof v === 'object') return v.name != null ? String(v.name) : (v.id != null ? String(v.id) : JSON.stringify(v));
    if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
    return String(v);
  }
  function getMember(o, k) {
    if (o == null) return undefined;
    k = String(k); if (BAD.has(k)) return undefined;
    if (k === 'length' && (typeof o === 'string' || Array.isArray(o))) return o.length;
    if (typeof o !== 'object' || !hasOwn(o, k)) return undefined;
    const v = o[k]; return typeof v === 'function' ? undefined : v;
  }
  function ev(n, c) {
    switch (n.t) {
      case 'lit': return n.v;
      case 'id': { const s = c.scope; if (hasOwn(s, n.n)) return s[n.n]; if (n.n[0] === '$' && c.lookup) return c.lookup(n.n.slice(1)) || undefined; return undefined; }
      case 'arr': return n.items.map(x => ev(x, c));
      case 'not': return !truthy(ev(n.e, c));
      case 'neg': return -num(ev(n.e, c));
      case 'cond': return truthy(ev(n.c, c)) ? ev(n.a, c) : ev(n.b, c);
      case 'mem': return getMember(ev(n.o, c), ev(n.k, c));
      case 'call': {
        if (n.f.t !== 'id') throw new Error('only listed functions can be called (no methods)');
        const fn = c.fns && (n.f.n in c.fns) ? c.fns[n.f.n] : null;
        if (typeof fn !== 'function') throw new Error('unknown function: ' + n.f.n + '()');
        return fn.apply(null, n.args.map(x => ev(x, c)));
      }
      case 'bin': {
        const op = n.op;
        if (op === '&&') { const l = ev(n.l, c); return truthy(l) ? ev(n.r, c) : l; }
        if (op === '||') { const l = ev(n.l, c); return truthy(l) ? l : ev(n.r, c); }
        if (op === '??') { const l = ev(n.l, c); return l != null ? l : ev(n.r, c); }
        const l = ev(n.l, c), r = ev(n.r, c);
        const cmpv = x => (typeof l === 'string' && typeof r === 'string' ? x : num(x));
        switch (op) {
          case '==': return eq(l, r);
          case '!=': return !eq(l, r);
          case '<': return cmpv(l) < cmpv(r);
          case '>': return cmpv(l) > cmpv(r);
          case '<=': return cmpv(l) <= cmpv(r);
          case '>=': return cmpv(l) >= cmpv(r);
          case '+': return (typeof l === 'string' || typeof r === 'string') ? toStr(l) + toStr(r) : num(l) + num(r);
          case '-': return num(l) - num(r);
          case '*': return num(l) * num(r);
          case '/': return num(r) === 0 ? 0 : num(l) / num(r);
          case '%': return num(r) === 0 ? 0 : num(l) % num(r);
          case 'in':
            if (Array.isArray(r)) return r.some(x => eq(x, l));
            if (typeof r === 'string') return r.includes(toStr(l));
            if (r && typeof r === 'object') return hasOwn(r, String(idOf(l)));
            return false;
        }
      }
    }
    throw new Error('invalid expression node');
  }
  function evaluate(src, c) { if (typeof src !== 'string') return src; return ev(compile(src), c); }
  function tpl(text, c) {
    if (typeof text !== 'string' || text.indexOf('{') < 0) return text;
    return text.replace(/\{([^{}]+)\}/g, (m, e) => { try { return toStr(ev(compile(e), c)); } catch (err) { return '{?' + e + '}'; } });
  }
  function tplErrors(text) {
    const errs = [];
    if (typeof text !== 'string') return errs;
    text.replace(/\{([^{}]+)\}/g, (m, e) => { try { compile(e); } catch (err) { errs.push('{' + e + '}: ' + err.message); } return m; });
    return errs;
  }
  // path assignment: "self.props.on", "vars.x", "$door.state", "room(r).light"
  function assign(pathSrc, value, c) {
    const ast = compile(pathSrc);
    if (ast.t !== 'mem') throw new Error('invalid path "' + pathSrc + '" (use something like vars.x or self.props.y)');
    const keys = []; let n = ast;
    while (n.t === 'mem') { keys.unshift(n.k); n = n.o; }
    let obj = ev(n, c);
    if (obj == null || typeof obj !== 'object') throw new Error('target does not exist in "' + pathSrc + '"');
    for (let i = 0; i < keys.length; i++) {
      const k = String(ev(keys[i], c));
      if (BAD.has(k)) throw new Error('forbidden key');
      if (i === keys.length - 1) {
        if (k === 'id') throw new Error('the id cannot be changed');
        obj[k] = value; return;
      }
      if (obj[k] == null || typeof obj[k] !== 'object') obj[k] = {};
      obj = obj[k];
    }
  }
  return { compile, evaluate, tpl, tplErrors, assign, truthy, toStr, eq, num };
})();
