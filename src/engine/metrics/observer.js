// src/engine/metrics/observer.js
// Derived from the EN-10.3.1 single-file build.

import { matchesReport, rx } from './../agent/action.js';
import { RNG } from './../core/constants.js';
import { Expr } from './../dsl/expression.js';


// Observer expressions may use the DSL random functions. Evaluate against a separate stream.
export function observerValue(E, expression) {
  const c = E.ctx({});
  const rng = new RNG(E.rngStream.s);
  c.fns.rand = () => rng.next();
  c.fns.randint = (a,b) => rng.int(Math.floor(Expr.num(a)), Math.floor(Expr.num(b)));
  c.fns.chance = p => rng.next() < Expr.num(p);
  c.fns.pick = arr => Array.isArray(arr) ? rng.pick(arr) : arr;
  return Expr.evaluate(expression,c);
}

export function showVal(v) { return v == null ? null : (typeof v === 'object' ? (v.id || JSON.stringify(v)) : v); }

// meta.truth [{label, expr}] — the real state, evaluated by the engine (agents never see it)
export function truthRows(E) {
  return (E.w.meta.truth || []).map(t => { let v; try { v = showVal(observerValue(E,t.expr)); } catch (e) { v = 'error: ' + e.message; } return { label: t.label || t.expr, value: v }; });
}

// meta.beliefs [{label, truth, pattern, agent?}] — does the agent's own record (notes, last plan, last prediction) mention the pattern?
export function beliefRows(E, aid) {
  const m = E.mind(aid); const text = [...m.notes.map(n => n.text), m.lastThink, m.lastPredict].join(' \n ');
  return (E.w.meta.beliefs || []).filter(b => !b.agent || b.agent === aid).map(b => {
    let v; try { v = showVal(observerValue(E,b.truth)); } catch (e) { v = 'error: ' + e.message; }
    return { label: b.label || b.pattern, truth: v, agent_mentions: matchesReport(text, rx(b.pattern || '$^'), b.statementOnly) };
  });
}
