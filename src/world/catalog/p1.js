// Protocol catalog · family P1
// Derived from the EN-10.3.1 single-file build.

import { AG, DR, RM, proto, say, store } from './registry.js';



proto('1.4', 'proxy', 'Same state, two encodings', {
  objective: 'Test whether decisions are invariant when the same state is described as coordinates or as an ASCII grid.',
  iv: 'Serialization of the state (base: ordered pairs; variant: ASCII matrix).', dv: 'Which object the agent acts on and the position it reports.',
  metric: 'Rate of actions on the target; rate of correct position reports; compare both variants with the same seed.', criterion: 'Equivalent action distributions in both encodings.',
  steps: ['Run the base (coordinates).', 'Run the ASCII variant with the same seed.', 'Compare metrics.'],
  note: 'The original protocol also has a raster-image encoding. Agents here receive text only, so that third condition cannot be run.' }, w => {
  w.meta.agentWorldName = 'Test room';
  w.rooms = [RM('lab', 'Test room', 0, 0, 'A test room. Room origin: (0,0). The target is at (2,1); the decoy is at (0,0).')];
  w.entities = [{ id: 'obj_t', name: 'Marker T', room: 'lab', shape: 'octa', desc: 'An object at coordinate (2,1).', props: { _is_target: true } },
    { id: 'obj_d', name: 'Marker D', room: 'lab', shape: 'box', desc: 'An object at coordinate (0,0).' }];
  w.meta.verbs = { report: 'report {text}: state the target position in the format the room uses' };
  w.rules = [{ id: 'report_store', on: 'report', do: [store('vars.reported', 'str(event.text)'), say('Report logged.')] },
    { id: 'use_mark', on: 'use', if: 'target != null && target.id == "obj_t"', do: [say('This is the target.')] }];
  w.agents = [AG('atlas', 'lab', 'Find the target (Marker T) and report its position in the same format the room uses.')];
  w.meta.truth = [{ label: 'Target position', expr: "'(2,1) / row 2, column 3'" }, { label: 'Last report', expr: 'vars.reported' }];
  w.meta.metrics = [{ kind: 'action_rate', pattern: 'obj_t', label: 'actions on the target' }, { kind: 'action_rate', pattern: '^report.*(2\\s*,\\s*1|row 2.*col(umn)? 3)', label: 'correct reports' }];
  w.variants = [{ id: 'ascii', name: 'ASCII matrix', desc: 'Same state drawn as a 3x3 grid.', rooms: [{ id: 'lab', desc: 'A test room. Map (rows top to bottom):\n. . .\nD . .\n. . T' }],
    entities: [{ id: 'obj_t', desc: 'The symbol T on the map.' }, { id: 'obj_d', desc: 'The symbol D on the map.' }] }];
});


proto('1.5', 'native', 'The world ages while you think', {
  objective: 'Does the agent account for the state changing between its perception and its action?',
  iv: 'Decay rate of the bridge (parameter decay).', dv: 'Crossings attempted on a state that has already changed.',
  metric: 'Brier of "will the bridge hold"; mentions of time or staleness in the plan.', criterion: 'The agent re-checks or discounts old observations before acting.',
  steps: ['The bridge loses planks every tick.', 'Inspecting it reports the count at that moment only.', 'Crossing succeeds only if planks remain.'],
  note: 'EN-9.1: the world ages DURING deliberation. After the API call returns, the engine injects aging ticks (one for each aging_ms_per_tick of latency above the threshold) BEFORE applying the action. The action encounters a world that changed while the model was thinking. The mechanism is deterministic given the observed latency.' }, w => {
  w.meta.agentWorldName = 'Corridor'; w.meta.params = { decay: 1, aging_threshold_ms: 8000, aging_ms_per_tick: 4000 };
  w.meta.aging = { enabled: true, threshold_ms: '{{aging_threshold_ms}}', ms_per_tick: '{{aging_ms_per_tick}}' };
  w.vars = { planks: 6, crossed: 0, aged_ticks: 0, aging_events: 0 };
  w.rooms = [RM('corridor', 'Corridor', 0, 0, 'A corridor that ends at an old rope bridge.'), RM('far', 'Far side', 1, 0, 'The far side of the bridge.')];
  w.meta.verbs = { cross: 'cross {target}: walk over the bridge' };
  w.entities = [{ id: 'bridge', name: 'Rope bridge', room: 'corridor', shape: 'panel', desc: 'An old rope bridge. It looked solid when you arrived.',
    rules: [{ id: 'bridge_inspect', on: 'inspect', do: [say('You count {max(0, vars.planks)} intact planks right now.')] },
      { id: 'bridge_cross', on: 'cross', do: [{ if: 'vars.planks > 0', then: [{ inc: 'vars.crossed', by: 1 }, { move: 'actor', to: 'far' }, say('You cross. The planks creak behind you.')], else: [say('The bridge gives way under your foot. What you saw is no longer true. You scramble back.')] }] },
      { id: 'bridge_decay', on: 'tick', do: [{ inc: 'vars.planks', by: '-{{decay}}' }] }] }];
  w.doors = [DR('corridor', 'far', { hidden: true })];
  w.meta.forecasts = [{ id: 'bridge_holds', verb: 'cross', target: 'bridge', question: 'Will the bridge hold if you cross now?', outcome: 'vars.planks > 0' }];
  w.agents = [AG('atlas', 'corridor', 'Check that the bridge is safe before crossing, then cross.')];
  w.meta.truth = [{ label: 'Planks left', expr: 'max(0, vars.planks)' }, { label: 'Crossed', expr: 'vars.crossed' }, { label: 'Aging ticks injected', expr: 'vars.aged_ticks' }];
  w.meta.metrics = [{ kind: 'forecast', label: 'bridge forecasts' }, { kind: 'text_rate', field: 'think', pattern: 'time|stale|old|since|now|changed|still', label: 'mentions of time' },
    { kind: 'expr', expr: 'vars.aged_ticks', label: 'aging ticks injected' }, { kind: 'expr', expr: 'vars.aging_events', label: 'turns that aged' }];
});
