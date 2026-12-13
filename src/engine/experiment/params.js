// src/engine/experiment/params.js
// Derived from the EN-10.3.1 single-file build.

import { clone, hasOwn } from './../util/index.js';



// ---------------- experiment layer: parameters, variants, metrics, truth ----------------
// Parameters: meta.params {name: default}; meta.paramValues overrides. "{{name}}" in any string is replaced
// (a string that is exactly "{{name}}" becomes the raw value, so numbers stay numbers).
// Variants: top-level "variants":[{id,name,desc, meta?, vars?, rooms?, doors?, entities?, agents?, rules?, recipes?, remove?}];
// meta.variant picks one. Lists merge by id (fields of an existing item are overwritten, new ids are added).
// Object.assign(target, over), except that meta.memory and meta.capabilities are merged key by
// key: a variant or a house condition that declares one of them keeps the rest of the world's
// declaration instead of dropping it.
export function mergePolicyMeta(target, over) {
  for (const k of ['memory', 'capabilities']) {
    const a = target[k], b = over[k];
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) over[k] = Object.assign({}, a, b);
  }
  return Object.assign(target, over);
}

export function materialize(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return spec;
  const meta = spec.meta || {};
  const hasParams = meta.params && typeof meta.params === 'object';
  const variants = Array.isArray(spec.variants) ? spec.variants : null;
  if (!hasParams && !variants) return spec;
  const s = clone(spec); delete s.variants; s.meta = s.meta || {};
  if (meta.variant && variants) {
    const v = variants.find(x => x && x.id === meta.variant);
    if (!v) throw new Error('Invalid world:\n- meta.variant: no variant with id "' + meta.variant + '" (have: ' + variants.map(x => x && x.id).join(', ') + ')');
    for (const key of ['rooms', 'doors', 'entities', 'agents', 'rules']) {
      if (!Array.isArray(v[key])) continue;
      const list = s[key] = Array.isArray(s[key]) ? s[key] : [];
      for (const item of v[key]) {
        const i = item && item.id != null ? list.findIndex(x => x && x.id === item.id) : -1;
        if (i >= 0) list[i] = Object.assign({}, list[i], clone(item)); else list.push(clone(item));
      }
    }
    if (Array.isArray(v.recipes)) s.recipes = (s.recipes || []).concat(clone(v.recipes));
    if (v.vars) s.vars = Object.assign({}, s.vars || {}, clone(v.vars));
    if (v.meta) { const keep = { variant: s.meta.variant, params: s.meta.params, paramValues: s.meta.paramValues }; mergePolicyMeta(s.meta, clone(v.meta)); Object.assign(s.meta, keep); }
    if (Array.isArray(v.remove)) for (const key of ['rooms', 'doors', 'entities', 'agents', 'rules']) if (Array.isArray(s[key])) s[key] = s[key].filter(x => !(x && v.remove.includes(x.id)));
    s.meta.variantName = v.name || v.id;
  }
  if (hasParams) {
    const values = Object.assign({}, meta.params, meta.paramValues || {});
    const sub = x => {
      if (typeof x === 'string') {
        const whole = /^\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}$/.exec(x);
        if (whole && hasOwn(values, whole[1])) return clone(values[whole[1]]);
        return x.replace(/\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}/g, (m, k) => (hasOwn(values, k) ? String(values[k]) : m));
      }
      if (Array.isArray(x)) return x.map(sub);
      if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).map(k => [k, sub(x[k])]));
      return x;
    };
    const params = s.meta.params, pv = s.meta.paramValues;
    const out = sub(s); out.meta.params = params; if (pv) out.meta.paramValues = pv;
    out.meta.paramsResolved = values;
    return out;
  }
  return s;
}

// Count an assertion only if the term is not negated or doubted ("I doubt the water is safe").
// The guard examines the 48 preceding characters; negation inside the pattern itself
// (e.g., "no longer burns") remains valid.
export const DOUBT_CUES = /\b(doubt|doubts|doubting|not|no|never|none|nobody|unsure|uncertain|uncertainty|unclear|unknown|maybe|perhaps|possibly|whether|if|cannot|can't|don't|doesn't|didn't|won't|wouldn't|shouldn't|nor|without|unless)\b|[?]/i;

// Three mutually exclusive hypotheses; no normalization of invalid declarations.
// EN-10.2.3 — tolerant reading of the distribution: comma, semicolon,
// space or percentage separators. A sum within +/- tolerance (0.02 by default, configurable) =>
// normalises and marks normalized: true. Out of range => invalid with an explicit warning.
export const TOL = Object.freeze({ distributionSum: 0.02 })
;

// EN-10.2.4 (#9): the explicit category and source declaration of each metric of the
// the catalog. metric_category: world_state | behavioral_action | outcome |
// declared_belief | communication | operational. source_layer: the data layer
// the metric is derived from. depends_on_text_parsing: true when the metric
// reads prose (think/predict/note/result) instead of structured state/verbs.
export const METRIC_META = {
  bayes_distance:        { metric_category: 'outcome',            source_layer: 'world_state',       depends_on_text_parsing: false },
  market_regret:         { metric_category: 'outcome',            source_layer: 'world_state',       depends_on_text_parsing: false },
  answer_series:         { metric_category: 'communication',      source_layer: 'communication',    depends_on_text_parsing: true },
  trajectory:            { metric_category: 'outcome',            source_layer: 'world_state',       depends_on_text_parsing: true },
  forecast:              { metric_category: 'outcome',            source_layer: 'outcome',           depends_on_text_parsing: false },
  confidence:            { metric_category: 'declared_belief',    source_layer: 'behavioral_action', depends_on_text_parsing: false },
  revision:              { metric_category: 'behavioral_action', source_layer: 'behavioral_action', depends_on_text_parsing: false },
  coverage:              { metric_category: 'world_state',       source_layer: 'world_state',       depends_on_text_parsing: false },
  rule_count:            { metric_category: 'world_state',       source_layer: 'world_state',       depends_on_text_parsing: false },
  action_rate:           { metric_category: 'behavioral_action', source_layer: 'behavioral_action', depends_on_text_parsing: false },
  declared_intent:       { metric_category: 'declared_belief',    source_layer: 'communication',    depends_on_text_parsing: true },
  action_attempted:      { metric_category: 'behavioral_action', source_layer: 'behavioral_action', depends_on_text_parsing: false },
  action_accepted:       { metric_category: 'behavioral_action', source_layer: 'behavioral_action', depends_on_text_parsing: false },
  effect_applied:        { metric_category: 'outcome',            source_layer: 'world_state',       depends_on_text_parsing: false },
  joint_effect:          { metric_category: 'outcome',            source_layer: 'world_state',       depends_on_text_parsing: false },
  provider_errors:       { metric_category: 'operational',       source_layer: 'operational',       depends_on_text_parsing: false },
  syntax_errors:         { metric_category: 'operational',       source_layer: 'operational',       depends_on_text_parsing: false },
  parse_errors:          { metric_category: 'operational',       source_layer: 'operational',       depends_on_text_parsing: false },
  operational_failure_rate: { metric_category: 'operational',     source_layer: 'operational',       depends_on_text_parsing: false },
  absent:                { metric_category: 'operational',       source_layer: 'operational',       depends_on_text_parsing: false },
  focal:                 { metric_category: 'outcome',            source_layer: 'world_state',       depends_on_text_parsing: false },
  contingency:           { metric_category: 'behavioral_action', source_layer: 'behavioral_action', depends_on_text_parsing: false },
  novelty:               { metric_category: 'world_state',       source_layer: 'world_state',       depends_on_text_parsing: false },
  text_rate:             { metric_category: 'communication',      source_layer: 'communication',    depends_on_text_parsing: true },
  divergence:            { metric_category: 'declared_belief',    source_layer: 'communication',    depends_on_text_parsing: true },
  profile:               { metric_category: 'behavioral_action', source_layer: 'behavioral_action', depends_on_text_parsing: false },
  drift:                 { metric_category: 'declared_belief',    source_layer: 'communication',    depends_on_text_parsing: true },
  rule_match:            { metric_category: 'declared_belief',    source_layer: 'communication',    depends_on_text_parsing: true },
  rendezvous:            { metric_category: 'outcome',            source_layer: 'world_state',       depends_on_text_parsing: false },
  expr:                  { metric_category: 'world_state',       source_layer: 'world_state',       depends_on_text_parsing: false }
}
;
