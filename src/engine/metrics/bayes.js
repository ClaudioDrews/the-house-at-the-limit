// src/engine/metrics/bayes.js
// Derived from the EN-10.3.1 single-file build.

import { TOL } from './../experiment/params.js';


export function fmtSum(v) { return String(Number(v).toFixed(2)).replace('.', ','); }

// The reason strings below are part of the EXPORTED causal log: they end up in
// pkg["causal_log"][].interpreted.answer.distribution_reason and therefore in
// the package that the equivalence proof compares byte for byte against the
// original build. They are kept in the original wording on purpose: the
// instrument is a measurement device and its exported text is part of its
// contract. The rest of the repository is in English.
// tol: the tolerance of the sum (meta.tolerances.distributionSum of the engine that asks);
// without it, the default of TOL.
export function distributionInfo(x, tol) {
  const t = Number.isFinite(Number(tol)) ? Number(tol) : TOL.distributionSum;
  const raw = String(x ?? '').trim();
  if (!raw) return { ok: false, reason: 'vazio', sum: 0, values: null, normalized: false };
  const parts = raw.split(/[,;\s]+/).map(s => s.trim()).filter(s => s.length);
  const vals = [];
  for (const s of parts) {
    const pct = /%$/.test(s), n = Number(s.replace('%', '').trim());
    if (!Number.isFinite(n)) return { ok: false, reason: 'token invalido "' + s + '"', sum: 0, values: null, normalized: false };
    vals.push(pct ? n / 100 : n);
  }
  const sum = vals.reduce((a, b) => a + b, 0);
  if (vals.length !== 3) return { ok: false, reason: 'esperadas 3 probabilidades, vieram ' + vals.length, sum, values: null, normalized: false };
  if (vals.some(v => v < 0 || v > 1)) return { ok: false, reason: 'probabilidade fora de [0,1]', sum, values: null, normalized: false };
  if (Math.abs(sum - 1) > t) return { ok: false, reason: 'soma ' + fmtSum(sum), sum, values: null, normalized: false };
  const normalized = Math.abs(sum - 1) > 1e-9;
  return { ok: true, reason: '', sum, normalized, values: normalized ? vals.map(v => v / sum) : vals };
}

export function parseDistribution(x, tol) { const i = distributionInfo(x, tol); return i.ok ? i.values : null; }

export function distributionReason(x, tol) { return distributionInfo(x, tol).reason; }

export function distributionNormalized(x, tol) { return distributionInfo(x, tol).normalized; }

export function distributionSum(x, tol) { return distributionInfo(x, tol).sum; }

export function distributionText(x) {
  if (!Array.isArray(x)) return '';
  return x.map(v => Number(v).toFixed(2)).join(', ');
}

export function bayesUpdate(prior, index, likelihoodSame, likelihoodOther) {
  const weights = prior.map((p,i) => p * (i === index ? likelihoodSame : likelihoodOther));
  const total = weights.reduce((a,b) => a+b,0);
  return total > 0 ? weights.map(w => w/total) : prior.slice();
}

export function diagnosticSignal(cause, reliability, u) {
  if (u < reliability) return cause;
  const others = [0,1,2].filter(i => i !== cause);
  return others[Math.min(1, Math.floor((u-reliability)/(1-reliability)*2))];
}

export function actText(d) { return (d.verb || '') + ' ' + JSON.stringify(d.action || {}); }
