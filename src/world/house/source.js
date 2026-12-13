// src/world/house/source.js
// Derived from the EN-10.3.1 single-file build.

import { HOUSE_CONDITIONS, HOUSE_INDEX, HOUSE_PLAN, HOUSE_REDESIGN } from './house.js';
import { scenario } from './../p8/pilot.js';
import { maxScriptAt, researchHouseSource, residentProps } from './../p8/tapes.js';



// The source the engine mounts: { key, spec, adapter }. opts may set variant, anchor, roles, trigger, ticks, id...
export function houseSource(key, opts) {
  opts = opts || {};
  const research = researchHouseSource(key, opts); if (research) return research;
  const p = HOUSE_PLAN.find(x => x.key === key);
  if (p) {
    const spec = p.redesign ? HOUSE_REDESIGN[key]() : scenario(key);
    const ticks = p.ticks || Math.max(40, maxScriptAt(spec) + 12);
    const residents = (spec.agents || []).filter(a => a.controller && a.controller.type === 'script').map(a => a.id);
    const adapter = { category: p.category, layout: p.layout, anchor: p.anchor || null, roles: p.roles || null, subjects: p.subjects || null, ticks, rolesOnly: true,
      trigger: p.trigger || null, bring: p.bring, goalMode: p.goalMode || 'append', gate: p.gate, ruleOverrides: p.ruleOverrides || null, metricsOverride: p.metricsOverride || null,
      metricsExtra: p.metricsExtra || null, varsExtra: p.varsExtra || null, paramValues: p.paramValues || null, residentProps: residentProps(residents),
      card: { house: { category: p.category, layout: p.layout, anchor: p.anchor || null, redesign: !!p.redesign, note: p.note || null } } };
    for (const k in opts) if (opts[k] !== undefined && k !== 'condition') adapter[k] = opts[k];
    return { key, spec, adapter };
  }
  const c = HOUSE_CONDITIONS[key];
  if (c) {
    const arm = c.arms[opts.arm] || c.arms[Object.keys(c.arms)[0]];
    const spec = scenario(key);
    const adapter = { category: 'condition', layout: 'merge', anchor: c.anchor, ticks: Math.max(40, maxScriptAt(spec) + 12), variant: arm.companion || null, rolesOnly: true,
      trigger: { at: 1 }, bring: true, globalVars: c.globalVars || null, roles: arm.roles || null,
      card: { house: { category: 'condition', layout: (spec.rooms || []).length > 1 ? 'wing' : 'merge', anchor: c.anchor, note: c.note, arm: opts.arm || Object.keys(c.arms)[0] } } };
    if ((spec.rooms || []).length > 1) adapter.layout = 'wing';
    for (const k in opts) if (opts[k] !== undefined && k !== 'arm') adapter[k] = opts[k];
    adapter.variant = opts.variant !== undefined ? opts.variant : (arm.companion || null);
    return { key, spec, adapter };
  }
  throw new Error('no house protocol for ' + key + ' (house mode covers: ' + HOUSE_INDEX.map(x => x.key).join(', ') + ')');
}

// A condition for applyCondition (engine): { key, arm, name, meta, goalSuffix, agents, clues }
export function houseCondition(key, arm) {
  const c = HOUSE_CONDITIONS[key]; if (!c) throw new Error('no house condition ' + key);
  const id = arm && c.arms[arm] ? arm : Object.keys(c.arms)[0]; const a = c.arms[id];
  return { key, arm: id, name: c.title + ' · ' + a.name, meta: JSON.parse(JSON.stringify(a.meta || {})), goalSuffix: a.goalSuffix || null,
    agents: JSON.parse(JSON.stringify(a.agents || [])), clues: JSON.parse(JSON.stringify(a.clues || [])) };
}
