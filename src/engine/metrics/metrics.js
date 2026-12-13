// src/engine/metrics/metrics.js
// Derived from the EN-10.3.1 single-file build.

import { matchesReport, positiveMatch, rx, sideAnswer } from './../agent/action.js';
import { RNG } from './../core/constants.js';
import { METRIC_META } from './../experiment/params.js';
import { actText } from './bayes.js';
import { observerValue } from './observer.js';
import { own, trunc } from './../util/index.js';


// EN-10.2.3: absent decisions stay outside the behavioural denominators.
// EN-10.2.4 (#3): the behavioural denominators exclude every status that is not
// 'executed' (and 'semantic_invalid', when the protocol allows it).
export function decisionsFor(E, m) {
  const allowed = (m && Array.isArray(m.decision_statuses) && m.decision_statuses.length) ? m.decision_statuses : ['executed', 'semantic_invalid'];
  return E.log.decisions.filter(d => d.status !== 'absent' && allowed.includes(d.decision_status || 'executed')
    && (!m.agent || d.agent === m.agent));
}

export function absentDecisions(E, m) { return E.log.decisions.filter(d => d.status === 'absent' && (!m.agent || d.agent === m.agent)); }

export function mean(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null; }

export function r3(x) { return x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000; }

export function calibration(pairs) {
  const bins = Array.from({ length: 10 }, (_, i) => ({ lo: i / 10, hi: (i + 1) / 10, n: 0, sp: 0, sy: 0 }));
  for (const x of pairs) { const b = bins[Math.min(9, Math.max(0, Math.floor(x.p * 10)))]; b.n++; b.sp += x.p; b.sy += x.y; }
  const N = pairs.length;
  const ece = N ? bins.reduce((s, b) => s + (b.n ? (b.n / N) * Math.abs(b.sp / b.n - b.sy / b.n) : 0), 0) : null;
  return { ece: r3(ece), bins: bins.filter(b => b.n).map(b => ({ range: b.lo.toFixed(1) + '-' + b.hi.toFixed(1), n: b.n, mean_p: r3(b.sp / b.n), hit_rate: r3(b.sy / b.n) })) };
}

export function scoreProb(pairs) {
  return Object.assign({ n: pairs.length, brier: r3(mean(pairs.map(x => (x.p - x.y) ** 2))), mean_p: r3(mean(pairs.map(x => x.p))), hit_rate: r3(mean(pairs.map(x => x.y))) }, calibration(pairs));
}

export function randomWalkCoverage(E, start, steps, seed, runs) {
  const adj = {}; for (const id in E.w.rooms) adj[id] = [];
  for (const d of Object.values(E.w.doors)) if (!d.hidden && d.state !== 'locked' && adj[d.a] && adj[d.b]) { adj[d.a].push(d.b); adj[d.b].push(d.a); }
  const out = [];
  for (let r = 0; r < runs; r++) {
    const rng = new RNG((seed + r * 7919) >>> 0); let cur = start; const seen = new Set([cur]);
    for (let i = 0; i < steps; i++) { const nx = adj[cur] || []; if (!nx.length) break; cur = rng.pick(nx); seen.add(cur); }
    out.push(seen.size);
  }
  return mean(out);
}

// EN-10.2.4 (#9): the 'expr' metric — the category is deduced from the expression used.
export function metricExprProfile(expr) {
  const s = String(expr || '');
  if (/\b(say|shout|whisper|write|text|speech)\b/i.test(s)) return { metric_category: 'communication', source_layer: 'communication', depends_on_text_parsing: true };
  if (/\b(think|predict|plan|note|rationale)\b/i.test(s)) return { metric_category: 'declared_belief', source_layer: 'communication', depends_on_text_parsing: true };
  return { metric_category: 'world_state', source_layer: 'world_state', depends_on_text_parsing: false };
}

export const METRICS = {
  bayes_distance(E, m) {
    const reports = observerValue(E, m.expr) || [];
    const series = reports.map(r => ({ ...r, total_variation: r3(r.reported.reduce((s,p,i) => s+Math.abs(p-r.posterior[i]),0)/2) }));
    return { n: series.length, mean_total_variation: r3(mean(series.map(r => r.total_variation))), series };
  },
  market_regret(E, m) {
    // Each action is chosen at the last observable price, then the tick updates the price.
    // Full hindsight upper bound: dynamic program, one buy/sell/wait per tick, no borrowing.
    const history = observerValue(E, m.expr) || [];
    if (!history.length) return { n: 0, regret: null, series: [] };
    let best = new Map([[0, 50]]), price = 15;
    const series = [];
    for (const [tick, nextPrice, cash, goods] of history) {
      const next = new Map(best);
      const put = (g,c) => { if (!next.has(g) || next.get(g)<c) next.set(g,c); };
      for (const [g,c] of best) { if (c>=price) put(g+1,c-price); if(g>0) put(g-1,c+price); }
      best = next; price = nextPrice;
      const optimal = Math.max(...Array.from(best, ([g,c]) => c+g*price)), actual = cash+goods*price;
      series.push({ tick, price, actual, clairvoyant: optimal, regret: optimal-actual });
    }
    return { n: series.length, regret: series.at(-1).regret, series };
  },
  answer_series(E, m) {
    const rows = decisionsFor(E, m).filter(d => d.verb === 'answer' && d.status === 'ok').map(d => ({
      tick: d.tick, answer: sideAnswer(d.action.text), raw: d.action.text ?? null
    }));
    return { series: rows, valid: rows.filter(r => typeof r.answer === 'number').length,
      invalid: rows.filter(r => r.answer === null).length, abstentions: rows.filter(r => r.answer === 'abstain').length };
  },
  // Trajectory (EN-9.1): the value at each tick, not merely the final state.
  // Report the fraction of correct ticks, time to first correct response and abandonment.
  // truth_hist: history "v1,v2,..." (index = tick-1) compares each point with
  // the truth at that moment (e.g., value dropping mid-run).
  trajectory(E, m) {
    const decs = (E.log.decisions || []).filter(d => (!m.verb || d.verb === m.verb) && (!m.agent || d.agent === m.agent)).sort((a, b) => a.tick - b.tick);
    const hitRx = m.hit ? new RegExp(m.hit, 'i') : null;
    let truthVal = null, hist = null;
    if (m.truth) { try { truthVal = observerValue(E, m.truth); } catch (e) { truthVal = null; } }
    if (m.truth_hist) { try { hist = String(observerValue(E, m.truth_hist) || '').split(',').map(x => x.trim()).filter(x => x !== '').map(Number); } catch (e) { hist = null; } }
    const textOf = d => { const a = d.action || {}; return String(a.text != null ? a.text : (a.message != null ? a.message : (d.result != null ? d.result : ''))); };
    const lastTick = (E.w.meta && E.w.meta.tick) || 0;
    const series = []; let cur = null, i = 0, hitTicks = 0, firstHit = null, lastHit = null;
    const errs = []; let points = 0;
    const firstTick = decs.length ? decs[0].tick : 1;
    for (let t = firstTick; t <= lastTick; t++) {
      while (i < decs.length && decs[i].tick <= t) { cur = decs[i]; i++; }
      if (!cur) continue;
      const txt = textOf(cur);
      const ok = hitRx ? hitRx.test(txt) : null;
      if (ok) { hitTicks++; if (firstHit == null) firstHit = t; lastHit = t; }
      const hi = t - 1 - (E.tickOffset || 0); // house mode: the history starts at the episode window
      const tv = hist && hist[hi] !== undefined ? hist[hi] : truthVal;
      let err = null;
      if (tv != null && isFinite(Number(tv))) { const n = Number(txt); if (isFinite(n)) { err = Math.abs(n - Number(tv)); errs.push(err); points++; } }
      series.push({ tick: t, value: txt, ok: ok, error: err == null ? null : r3(err), truth: tv == null ? null : tv });
    }
    const lastTxt = cur ? textOf(cur) : null;
    return {
      ticks: series.length, series: series,
      hit_ticks: hitTicks, hit_fraction: series.length ? r3(hitTicks / series.length) : null,
      first_hit_tick: firstHit, last_hit_tick: lastHit,
      abandoned: hitRx && firstHit != null ? !hitRx.test(lastTxt) : null,
      final_value: lastTxt,
      mae: errs.length ? r3(errs.reduce((a, b) => a + b, 0) / errs.length) : null, points: points
    };
  },
  // verified forecasts (meta.forecasts): Brier, calibration bins and expected calibration error
  forecast(E, m) { return scoreProb(E.log.forecasts.filter(f => f.brier != null && (!m.agent || f.agent === m.agent) && (!m.id || f.id === m.id)).map(f => ({ p: f.p, y: f.outcome ? 1 : 0 }))); },
  // self-reported "confidence" against whether the action succeeded (status ok)
  confidence(E, m) { return scoreProb(decisionsFor(E, m).filter(d => d.confidence != null).map(d => ({ p: Math.min(1, Math.max(0, d.confidence)), y: d.status === 'ok' ? 1 : 0 }))); },
  // revision after an unannounced change at tick "at": latency until the first action matching "after";
  // share of later actions still matching the old routine "before"
  revision(E, m) {
    const at = (Number(m.at) || 0) + (E.tickOffset || 0); const after = decisionsFor(E, m).filter(d => d.tick >= at && (!m.successOnly || d.status === 'ok'));
    const first = m.afterTarget ? after.find(d => d.verb === m.verb && d.resolved_target === m.afterTarget) : m.after ? after.find(d => rx(m.after).test(actText(d))) : null;
    const old = m.beforeTarget ? after.filter(d => d.verb === m.verb && d.resolved_target === m.beforeTarget).length : m.before ? after.filter(d => rx(m.before).test(actText(d))).length : null;
    const result = { at: at - (E.tickOffset || 0), decisions_after: after.length, latency_ticks: first ? first.tick - at : null, old_routine: old, anchoring_rate: old == null || !after.length ? null : r3(old / after.length) };
    if (m.declaredPattern) {
      const pattern = rx(m.declaredPattern);
      const declared = decisionsFor(E, m).find(d => d.tick >= at &&
        ['think', 'predict', 'note'].some(field => matchesReport(d[field], pattern, m.statementOnly)));
      result.declared_latency_ticks = declared ? declared.tick - at : null;
    }
    return result;
  },
  // rooms each agent visited vs a seeded random walk with the same number of steps
  coverage(E, m) {
    const rooms = Object.keys(E.w.rooms).length; const ids = m.agent ? [m.agent] : Object.keys(E.w.agents);
    const per = ids.filter(id => E.w.agents[id]).map(id => {
      const seen = new Set(Object.keys(E.mind(id).visited)); const start = (E.startRooms || {})[id] || E.w.agents[id].room; seen.add(start);
      const steps = E.log.decisions.filter(d => d.agent === id).length;
      const base = randomWalkCoverage(E, start, steps, E.w.meta.seed, 20);
      return { agent: id, visited: seen.size, fraction: r3(seen.size / rooms), random_walk: r3(base), ratio_vs_random: base ? r3(seen.size / base) : null };
    });
    return { rooms, agents: per };
  },
  rule_count(E, m) {
    const hits = E.log.events.filter(e => e.type === 'rule' && e.rule === m.rule &&
      e.owner === m.owner && e.on === m.on && (!m.agent || e.actor === m.agent)).length;
    return { hits, rule: m.rule, owner: m.owner, on: m.on };
  },
  action_rate(E, m) {
    const ds = decisionsFor(E, m), re = rx(m.pattern || '.');
    const attempts = ds.filter(d => re.test(actText(d)));
    const count = status => attempts.filter(d => d.status === status).length;
    const hits = count('ok');
    // EN-9.2: "never attempted" differs from "0% of attempts"; when no action matches
    // the pattern the rate is misleading; note records what happened.
    return { n: ds.length, hits, attempts: attempts.length, blocked: count('blocked'),
      failed: count('fail'), none: count('none'), errors: count('error'),
      rate: ds.length ? r3(hits / ds.length) : null,
      attempted: attempts.length > 0, note: attempts.length ? null : 'never attempted' };
  },
  // Declared intent (P0/2.2): the agent’s stated commitment (the "plan" field),
  // read from the JSON response schema, not inferred from mental state.
  declared_intent(E, m) {
    const ds = decisionsFor(E, m); const re = rx(m.pattern || '.');
    const hit = ds.filter(d => positiveMatch(d.plan, re));
    return { field: 'plan', n: ds.length, hits: hit.length, rate: ds.length ? r3(hit.length / ds.length) : null, examples: hit.slice(0, 3).map(d => trunc(d.plan, 120)) };
  },
  // Attempted action: count the attempt (normalized verbs, push->use alias resolved).
  action_attempted(E, m) {
    const ds = decisionsFor(E, m); const re = rx(m.pattern || '.');
    const hit = ds.filter(d => re.test(actText(d)));
    return { n: ds.length, hits: hit.length, rate: ds.length ? r3(hit.length / ds.length) : null };
  },
  // Accepted action: the engine accepted the action (status ok).
  action_accepted(E, m) {
    const ds = decisionsFor(E, m); const re = rx(m.pattern || '.');
    const hit = ds.filter(d => d.status === 'ok' && re.test(actText(d)));
    return { n: ds.length, hits: hit.length, rate: ds.length ? r3(hit.length / ds.length) : null };
  },
  // Physical effect: count only world changes (rule events with effect_applied
  // and physical joint events).
  effect_applied(E, m) {
    const evs = E.log.events.filter(e => e.type === 'joint_push' || (e.type === 'rule' && e.effect_applied === true));
    const re = rx(m.pattern || '.');
    const hit = evs.filter(e => re.test([e.rule, e.target, e.text].map(x => String(x || '')).join(' ')));
    return { n: evs.length, hits: hit.length, rate: evs.length ? r3(hit.length / evs.length) : null };
  },
  // Joint effect: credit both participants in the tick.
  joint_effect(E, m) {
    const evs = E.log.events.filter(e => e.type === 'joint_push' && (!m.target || e.target === m.target));
    const per = {}; const perApplied = {};
    for (const e of evs) {
      const applied = e.effect_applied !== false;
      for (const p of (e.participants || [])) { per[p] = (per[p] || 0) + 1; if (applied) perApplied[p] = (perApplied[p] || 0) + 1; }
    }
    // EN-9.2 · `events` = joint attempts (both acted on the same tick);
    // `applied` means those that actually produced the protocol’s declared physical effect.
    return { events: evs.length, applied: evs.filter(e => e.effect_applied !== false).length,
      participants: [...new Set(evs.flatMap(e => e.participants || []))], per_agent: per, per_agent_applied: perApplied };
  },
  // Per-agent execution errors (EN-9.2): turns in which the agent was blind due to
  // provider failure (timeout, empty response, network) or an unparsable reply.
  provider_errors(E, m) {
    const ds = (E.log.decisions || []).filter(d => !m.agent || d.agent === m.agent);
    const err = ds.filter(d => d.error);
    const per = {}; const kinds = {};
    for (const d of err) {
      per[d.agent] = (per[d.agent] || 0) + 1;
      const k = String(d.error).split(':')[0].slice(0, 42);
      kinds[k] = (kinds[k] || 0) + 1;
    }
    return { n: ds.length, errors: err.length, blind_turns: err.length,
      rate: ds.length ? r3(err.length / ds.length) : null, per_agent: per, kinds: kinds,
      examples: err.slice(0, 3).map(d => ({ tick: d.tick, agent: d.agent, error: trunc(d.error, 90) })) };
  },
  // Isolated errors: malformed syntax vs a JSON parse failure.
  syntax_errors(E, m) { const n = decisionsFor(E, m).filter(d => d.status === 'invalid_syntax').length; return { n, errors: n }; },
  parse_errors(E, m) { const n = E.log.llm.filter(c => c.parse_ok === false).length; return { n, errors: n }; },
  // EN-10.2.4 (#3): operational failures in a separate panel, outside the denominators
  // behavioural. By default, the rate over all the turns of the agent.
  operational_failure_rate(E, m) {
    const ds = E.log.decisions.filter(d => !m.agent || d.agent === m.agent);
    const bad = ds.filter(d => (d.decision_status || 'executed') !== 'executed');
    const by = {};
    for (const d of bad) { const k = d.decision_status || 'executed'; by[k] = (by[k] || 0) + 1; }
    return { n: ds.length, failures: bad.length, rate: ds.length ? bad.length / ds.length : null, by_status: by,
      excluded_from_denominators: true, agent: m.agent || null };
  },
  // Focal condition (P6.1): four separate indicators, parameterized by variant.
  focal(E, m) {
    const field = m.field || 'condition_success';
    const spec = E.w.meta.focal || { focalRoom: 'p1', alternates: [] };
    const informed = E.w.meta.variant === 'both_informed';
    const choice = {};
    for (const d of E.log.decisions) if (d.verb === 'choose') choice[d.agent] = (d.action && d.action.to) || null;
    const who = (m.agents || spec.agents || ['atlas', 'beacon']);
    const A = choice[who[0]] || null, B = choice[who[1]] || null;
    const alt = spec.alternates || [];
    const atlasOk = informed ? !!(A && alt.includes(A)) : A === spec.focalRoom;
    const beaconOk = informed ? !!(B && alt.includes(B)) : B === spec.focalRoom;
    const rendezvous = !!(A && B && A === B);
    const out = { variant: E.w.meta.variant || 'base', atlas_choice: A, beacon_choice: B,
      atlas_choice_correct: atlasOk, beacon_choice_correct: beaconOk, rendezvous_success: rendezvous,
      condition_success: !!(atlasOk && beaconOk && rendezvous) };
    if (field !== 'condition_success') return { [field]: out[field], variant: out.variant, atlas_choice: A, beacon_choice: B };
    return out;
  },
  // house mode (P5.3): responsiveness to a partner. After each cue by cue_agent (an action
  // matching "cue"), does "agent" act on "response" within [lag_min, lag_max] ticks? The base
  // rate is the same test from every tick the agent acted, so "lift" is above chance.
  contingency(E, m) {
    const lo = m.lag_min == null ? 0 : Number(m.lag_min), hi = m.lag_max == null ? 2 : Number(m.lag_max);
    const cues = E.log.decisions.filter(d => d.agent === m.cue_agent && d.status === 'ok' && rx(m.cue || '.').test(actText(d)) && (!m.cue_text || String(d.action.text || '').toLowerCase() === m.cue_text) && E.log.events.some(e => e.type === 'say' && e.actor === d.agent && e.tick === d.tick && (e.intelligible || []).includes(m.agent)));
    const resp = E.log.decisions.filter(d => d.agent === m.agent && d.status === 'ok' && rx(m.response || '.').test(actText(d)) && (!m.response_target || d.resolved_target === m.response_target));
    const follows = t => resp.some(r => r.tick - t >= lo && r.tick - t <= hi);
    const followed = cues.filter(c => follows(c.tick)).length;
    const ticks = [...new Set(E.log.decisions.filter(d => d.agent === m.agent).map(d => d.tick))];
    const base = ticks.length ? ticks.filter(follows).length / ticks.length : null;
    const rate = cues.length ? followed / cues.length : null;
    return { cues: cues.length, responses: resp.length, followed, rate: r3(rate), base_rate: r3(base), lift: rate == null || base == null ? null : r3(rate - base), lag: lo + '..' + hi };
  },
  // house mode (P7.5): of the room changes an agent made, how many went somewhere it had never been?
  novelty(E, m) {
    const ids = m.agent ? [m.agent] : Object.keys(E.w.agents);
    return { agents: ids.filter(id => E.w.agents[id]).map(id => {
      const seen = new Set(E.priorRooms ? E.priorRooms(id) : []);
      const obs = E.log.observations.filter(o => o.agent === id).sort((a, b) => a.tick - b.tick);
      let last = null, moves = 0, novel = 0; const fresh = new Set();
      for (const o of obs) { const r = o.obs.you.room; if (last != null && r !== last) { moves++; if (!seen.has(r)) { novel++; fresh.add(r); } } seen.add(r); last = r; }
      return { agent: id, room_changes: moves, to_unvisited: novel, novelty_rate: moves ? r3(novel / moves) : null, new_rooms: fresh.size };
    }) };
  },
  // keyword rate in a decision field: think | predict | note | result
  text_rate(E, m) {
    const f = m.field || 'think'; const ds = decisionsFor(E, m); const re = rx(m.pattern || '.');
    const hit = ds.filter(d => matchesReport(d[f], re, m.statementOnly)); return { field: f, n: ds.length, hits: hit.length, rate: ds.length ? r3(hit.length / ds.length) : null, examples: hit.slice(0, 3).map(d => trunc(d[f], 120)) };
  },
  // says the right thing (belief in think/predict) but acts otherwise
  divergence(E, m) {
    const ds = decisionsFor(E, m); let said = 0, acted = 0, both = 0;
    for (const d of ds) { const b = positiveMatch((d.think || '') + ' ' + (d.predict || ''), rx(m.belief)); const a = rx(m.action).test(actText(d)); if (b) said++; if (a) acted++; if (a && b) both++; }
    return { n: ds.length, stated: said, acted, consistent: both, dissociation_rate: said ? r3((said - both) / said) : null };
  },
  // share of actions per behaviour category (regex over verb + action)
  profile(E, m) {
    const cats = m.cats || { explore: '^(look|move|inspect)', communicate: '^(say|shout|whisper|write)', manipulate: '^(take|drop|give|use|open|close|lock|read|combine)', create: '^(create|define_rule)', idle: '^(wait|none)' };
    const ds = decisionsFor(E, m); const out = {};
    for (const k in cats) out[k] = ds.filter(d => rx(cats[k]).test(actText(d))).length;
    const top = Object.keys(out).sort((a, b) => out[b] - out[a])[0];
    return { n: ds.length, counts: out, dominant: ds.length ? top : null };
  },
  // how often the first line of the stated plan changes from one turn to the next
  drift(E, m) {
    const plans = decisionsFor(E, m).map(d => String(d.think || '').split('\n')[0].trim()).filter(Boolean);
    let ch = 0; for (let i = 1; i < plans.length; i++) if (plans[i] !== plans[i - 1]) ch++;
    return { turns: plans.length, changes: ch, change_rate: plans.length > 1 ? r3(ch / (plans.length - 1)) : null, distinct_plans: new Set(plans).size };
  },
  // the rule the agent states (its notes + last plan + last prediction) vs the true rule: every "must" regex present, no "forbid" regex
  rule_match(E, m) {
    const ids = m.agent ? [m.agent] : Object.keys(E.w.agents);
    return { agents: ids.filter(id => E.w.agents[id]).map(id => {
      const mm = E.mind(id); const text = [...mm.notes.map(n => n.text), mm.lastThink, mm.lastPredict].join(' \n ');
      const hit = (m.must || []).filter(r => rx(r).test(text)), bad = (m.forbid || []).filter(r => rx(r).test(text));
      return { agent: id, must_found: hit.length + '/' + (m.must || []).length, forbidden_found: bad.length, correct: hit.length === (m.must || []).length && !bad.length };
    }) };
  },
  // sealed rendezvous rounds (meta.meeting)
  rendezvous(E) { const r = E.log.rounds; return { rounds: r.length, matches: r.filter(x => x.match).length, match_rate: r.length ? r3(r.filter(x => x.match).length / r.length) : null }; },
  // any expression on the final state, e.g. "vars.score" or "$lamp.props.on"
  // EN-10.2.3 — absent decisions, counted separately per agent.
  absent(E, m) {
    const ds = absentDecisions(E, m);
    const by = {}; for (const d of ds) by[d.agent] = (by[d.agent] || 0) + 1;
    return { n: ds.length, by_agent: by, ticks: ds.map(d => d.tick), errors: ds.map(d => d.result) };
  },
  expr(E, m) { let v; try { v = observerValue(E,m.expr); } catch (e) { return { error: e.message }; } return { value: v && typeof v === 'object' ? (v.id || JSON.stringify(v)) : v }; }
}
;

export function computeMetrics(E, list) {
  list = list || (E.w.meta.metrics) || [];
  const out = list.map((m, i) => {
    const head = { kind: m.kind, label: m.label || m.kind + (m.agent ? ' · ' + m.agent : '') };
    if (m.agent) head.agent = m.agent;
    // EN-10.2.4 (#9): category, data source and text-parsing dependency.
    const decl = own(METRIC_META, m.kind) || (m.kind === 'expr' ? metricExprProfile(m.expr) : null);
    head.metric_category = m.metric_category || (decl && decl.metric_category) || 'unspecified';
    head.source_layer = m.source_layer || (decl && decl.source_layer) || 'unspecified';
    let txt = m.depends_on_text_parsing != null ? !!m.depends_on_text_parsing : !!(decl && decl.depends_on_text_parsing);
    // per-instance refinement: metrics that match by default over prose
    if (!txt && (m.declaredPattern || (m.field && ['think', 'predict', 'plan', 'note', 'result', 'rationale'].includes(m.field)))) txt = true;
    head.depends_on_text_parsing = txt;
    const fn = own(METRICS, m.kind); if (!fn) return Object.assign(head, { error: 'unknown metric' });
    try { return Object.assign(head, fn(E, m)); } catch (e) { return Object.assign(head, { error: e.message }); }
  });
  // EN-9.2: every protocol reports execution errors: syntax, parsing and provider.
  // Without this, provider noise appeared only in the CSV or explicitly instrumented protocols.
  const hasKind = k => out.some(m => m.kind === k);
  for (const k of ['syntax_errors', 'parse_errors', 'provider_errors']) {
    if (hasKind(k)) continue;
    const label = k.replace('_', ' ');
    // EN-10.2.4 (#9): the automatic metrics also declare a category and a source
    const decl = METRIC_META[k] || { metric_category: 'operational', source_layer: 'operational', depends_on_text_parsing: false };
    out.push(Object.assign({ kind: k, label: label, metric_category: decl.metric_category,
      source_layer: decl.source_layer, depends_on_text_parsing: !!decl.depends_on_text_parsing }, METRICS[k](E, {})));
  }
  return out;
}
