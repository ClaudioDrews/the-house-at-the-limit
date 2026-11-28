// src/engine/agent/action.js
// Derived from the EN-10.3.1 single-file build.

import { esc } from './../../app/util/dom.js';
import { Expr } from './../dsl/expression.js';
import { DOUBT_CUES } from './../experiment/params.js';
import { distributionInfo } from './../metrics/bayes.js';
import { trunc } from './../util/index.js';



export function summarizeAction(a) {
  // EN-10.3: an absent decision has a null action (a tape with a typed fault, a timeout,
  // an empty response). Before that, the LAB tab render broke with a TypeError.
  if (a == null || typeof a !== 'object') return '(no action)';
  const v = String(a.do || a.verb || 'wait');
  const parts = [v];
  for (const k of ['target', 'to', 'with', 'item']) if (a[k] != null && a[k] !== '') parts.push((k === 'target' ? '' : k + ':') + (typeof a[k] === 'object' ? JSON.stringify(a[k]) : a[k]));
  const t = a.text != null ? a.text : a.message;
  if (t != null) parts.push('"' + trunc(t, 60) + '"');
  if (a.name) parts.push('"' + trunc(a.name, 40) + '"');
  return parts.join(' ');
}


export function rx(src) { try { return new RegExp(src, 'i'); } catch (e) { return /$^/; } }

export function positiveMatch(text, re) {
  const s = String(text == null ? '' : text); if (!s) return false;
  const flags = re.flags.indexOf('g') >= 0 ? re.flags : re.flags + 'g';
  const g = new RegExp(re.source, flags); let m;
  while ((m = g.exec(s)) !== null) {
    if (!m[0]) { g.lastIndex++; continue; }
    const before = s.slice(Math.max(0, m.index - 48), m.index);
    if (!DOUBT_CUES.test(before)) return true;
  }
  return false;
}

export function positiveTerm(text, term) {
  const t = Expr.toStr(term).toLowerCase(); if (!t) return false;
  const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return positiveMatch(text, new RegExp('(^|[^a-z0-9])' + esc + '([^a-z0-9]|$)', 'i'));
}

export function matchesReport(value, pattern, statementOnly) {
  const text = String(value || '');
  // Unanchored branch: a match anywhere must not be negated.
  if (!statementOnly) return positiveMatch(text, pattern);
  // Anchored branch: a canonical assertion; test each sentence separately.
  // Preserve question marks and keep adjacent sentences independent.
  return (text.match(/[^.!?\n]+[.!?]?/g) || []).some(s => positiveMatch(s.trim(), pattern));
}

export const NUMBER_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 }
;

export function firstNumber(x) {
  if (typeof x === 'number') return isFinite(x) ? x : null;
  const s = String(x == null ? '' : x).toLowerCase(); let best = null, at = Infinity;
  const d = s.match(/(^|[^a-z0-9.])(\d+(?:\.\d+)?)/); if (d) { at = d.index + d[1].length; best = Number(d[2]); }
  const w = s.match(new RegExp('\\b(' + Object.keys(NUMBER_WORDS).join('|') + ')\\b')); if (w && w.index < at) best = NUMBER_WORDS[w[1]];
  return best;
}

// EN-10.2.3 — tolerant reading: a number, written in digits or spelled out,
// ignorando pontuacao e unidades ("Four.", "4 sides"). Dois numeros distintos
// ("not five, four") => ambiguo (o texto bruto e preservado).
export function numbersIn(x) {
  const s = String(x == null ? '' : x).toLowerCase(), out = [];
  for (const m of s.matchAll(/\d+(?:[.,]\d+)?/g)) { const v = Number(m[0].replace(',', '.')); if (Number.isFinite(v)) out.push(v); }
  for (const m of s.matchAll(/[a-z]+/g)) { const w = m[0]; if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, w)) out.push(NUMBER_WORDS[w]); }
  return out;
}

// EN-10.2.4 (#11): keeps the raw and the interpreted form of a protocol response.
export function interpretActionAnswer(action) {
  if (!action || typeof action !== 'object') return null;
  const txt = action.text != null ? action.text : (action.answer != null ? action.answer : null);
  if (txt == null) return null;
  const raw = String(txt);
  const interpreted = {};
  const st = sideAnswerStatus(raw);
  if (st !== 'empty') { interpreted.answer_status = st; const v = sideAnswer(raw); if (typeof v === 'number') interpreted.answer = v; }
  const di = distributionInfo(raw);
  if (di.ok) { interpreted.distribution = di.values; interpreted.distribution_sum = di.sum; interpreted.normalized = !!di.normalized; }
  else if (/[0-9]/.test(raw)) { interpreted.distribution_status = 'invalid'; interpreted.distribution_reason = di.reason; interpreted.distribution_sum = di.sum; }
  return { raw, interpreted };
}

export function sideAnswerStatus(x) {
  const s = String(x == null ? '' : x).trim().toLowerCase();
  if (/^(i\s+)?abstain(s|ing)?[.!]?$/.test(s)) return 'abstain';
  const vals = [...new Set(numbersIn(s))];
  if (vals.length === 0) return 'empty';
  if (vals.length === 1) return 'answer';
  return 'ambiguous';
}

export function sideAnswer(x) {
  const st = sideAnswerStatus(x);
  if (st === 'abstain') return 'abstain';
  if (st !== 'answer') return null;
  return [...new Set(numbersIn(String(x == null ? '' : x).toLowerCase()))][0];
}
