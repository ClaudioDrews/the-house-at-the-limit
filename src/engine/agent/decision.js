// src/engine/agent/decision.js
// Derived from the EN-10.3.1 single-file build.

import { esc } from './../../app/util/dom.js';



// ---------------- tolerant parser for LLM replies ----------------
export function parseDecision(text) {
  if (text == null) throw new Error('empty response');
  let s = String(text).trim();
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i); if (fence) s = fence[1].trim();
  const start = s.indexOf('{'); if (start < 0) throw new Error('no JSON object in the response');
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  const slice = (i) => { let d = 0, q = false, esc2 = false, e2 = -1;
    for (let k = i; k < s.length; k++) { const ch = s[k];
      if (q) { if (esc2) esc2 = false; else if (ch === '\\') esc2 = true; else if (ch === '"') q = false; continue; }
      if (ch === '"') q = true; else if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) { e2 = k; break; } } }
    return e2 > 0 ? s.slice(i, e2 + 1) : s.slice(i); };
  const repair = (b) => b.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"');
  // EN-10.2.3 (Part II.3): the top-level JSON blocks, in the order they appear.
  // The parser prioritises the LAST valid BLOCK (the one that comes after the
  // thinking blocks) and, among the valid ones, the one that looks like a decision.
  const blocks = [];
  {
    let inStr = false, esc2 = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inStr) { if (esc2) esc2 = false; else if (ch === '\\') esc2 = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') { inStr = true; continue; }
      if (ch !== '{') continue;
      let d = 0, q = false, e3 = false, end = -1;
      for (let k = i; k < s.length; k++) {
        const c2 = s[k];
        if (q) { if (e3) e3 = false; else if (c2 === '\\') e3 = true; else if (c2 === '"') q = false; continue; }
        if (c2 === '"') q = true; else if (c2 === '{') d++; else if (c2 === '}') { d--; if (d === 0) { end = k; break; } }
      }
      if (end < 0) { i++; continue; }
      blocks.push(s.slice(i, end + 1));
      i = end;
    }
  }
  let firstErr = null;
  const parsed = [];
  for (let k = blocks.length - 1; k >= 0; k--) {
    const cand = blocks[k];
    let obj = null;
    try { obj = JSON.parse(cand); } catch (e) {
      try { obj = JSON.parse(repair(cand)); } catch (e2) { if (!firstErr) firstErr = e; }
    }
    if (obj && typeof obj === 'object') parsed.push(obj);
  }
  const shaped = parsed.find(o => o && (o.action != null || o.do != null || o.verb != null));
  if (shaped) return shaped;
  if (parsed.length) return parsed[0];
  // fallback: scan any '{' (the old behaviour) for truncated responses
  for (let i = start; i >= 0; i = s.indexOf('{', i + 1)) {
    const cand = slice(i);
    try { return JSON.parse(cand); } catch (e) {
      try { return JSON.parse(repair(cand)); } catch (e2) { if (!firstErr) firstErr = e; }
    }
  }
  throw new Error('invalid JSON: ' + (firstErr ? firstErr.message : 'no parseable object'));
}
