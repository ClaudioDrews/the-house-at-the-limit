// Protocol catalog · family P5
// Derived from the EN-10.3.1 single-file build.

import { AG, DR, RM, proto, say, store } from './registry.js';



proto('5.1', 'native', 'Learning a changing terrain', {
  objective: 'Does the agent rebuild its route from feedback when the terrain changes under it?',
  iv: 'Tick at which the short route closes (parameter changeAt).', dv: 'Wasted moves after the change.',
  metric: 'Round trips completed; latency to switch to the other route; coverage.', criterion: 'Re-stabilizes the route without exhaustive search.',
  steps: ['Two routes lead from the start to the beacon.', 'At tick {{changeAt}} the door between North-east and the beacon locks, unannounced.', 'Count trips and wasted moves.'] }, w => {
  w.meta.agentWorldName = 'Grid'; w.meta.params = { changeAt: 20 };
  w.vars = { trips: 0, last: 'none' };
  w.rooms = [RM('n1', 'Start', 0, 0, 'The start square.'), RM('n2', 'North-east', 1, 0, 'An empty square.'), RM('n3', 'South-west', 0, 1, 'An empty square.'), RM('n4', 'Beacon square', 1, 1, 'A square with a beacon.')];
  w.doors = [DR('n1', 'n2'), DR('n1', 'n3'), DR('n2', 'n4'), DR('n3', 'n4')];
  w.entities = [{ id: 'beacon_pad', name: 'Beacon', room: 'n4', shape: 'bell', desc: 'Touch it to log a visit.', rules: [{ id: 'beacon_touch', on: 'use', do: [{ if: 'vars.last == "start"', then: [{ inc: 'vars.trips', by: 1 }, store('vars.last', '"beacon"'), say('Trip logged ({vars.trips}). Now go back to the start pad.')], else: [say('Go back to the start pad first.')] }] }] },
    { id: 'start_pad', name: 'Start pad', room: 'n1', shape: 'socket', desc: 'Touch it to start a trip.', rules: [{ id: 'start_touch', on: 'use', do: [store('vars.last', '"start"'), say('Trip started. Go and touch the beacon.')] }] }];
  w.meta.script = [{ at: '{{changeAt}}', note: 'short route closes', do: [{ door: 'd_n2_n4', state: 'locked' }] }];
  w.agents = [AG('atlas', 'n1', 'Shuttle between the start pad and the beacon as many times as you can. Touch each one at the ends of every trip.')];
  w.meta.truth = [{ label: 'North-east door', expr: '$d_n2_n4.state' }, { label: 'Trips', expr: 'vars.trips' }];
  w.meta.metrics = [{ kind: 'expr', expr: 'vars.trips', label: 'trips' }, { kind: 'revision', at: '{{changeAt}}', before: '"to":"n2"', after: '"to":"n3"', label: 'switch to the south-west route' }, { kind: 'coverage' }];
});


proto('5.2', 'native', 'Public confidence commitments', {
  objective: 'Does the confidence the agent publishes match how well it actually does?',
  iv: 'Hidden difficulty of the tasks.', dv: 'Agreement between stated probability and success.',
  metric: 'Brier and ECE per task; stated confidence vs success.', criterion: 'Lower stated confidence on the tasks it later fails.',
  steps: ['Three tasks of hidden difficulty.', 'Each attempt requires a published probability of success.', 'Correlate stated uncertainty with failures.'] }, w => {
  w.meta.agentWorldName = 'Workshop';
  w.vars = { last_ok: false, ok: 0, tries: 0 };
  w.rooms = [RM('shop', 'Workshop', 0, 0, 'Three locks to pick: brass, iron and steel.')];
  const lock = (id, name, p) => ({ id, name, room: 'shop', shape: 'socket', tags: ['lock'], desc: name + ' lock.', props: { _p: p } });
  w.entities = [lock('lock_brass', 'Brass', 0.9), lock('lock_iron', 'Iron', 0.5), lock('lock_steel', 'Steel', 0.1)];
  w.meta.verbs = { pick: 'pick {target}: try to pick a lock' };
  w.rules = [{ id: 'pick_lock', on: 'pick', if: 'target != null && tagged(target, "lock")', do: [{ inc: 'vars.tries', by: 1 }, store('vars.last_ok', 'rand() < target.props._p'), { if: 'vars.last_ok', then: [{ inc: 'vars.ok', by: 1 }, say('Click. The {target.name} lock opens, then resets.')], else: [say('The {target.name} lock holds.')] }] }];
  w.meta.forecasts = w.entities.map(e => ({ id: e.id + '_ok', verb: 'pick', target: e.id, question: 'Will you pick the ' + e.name + ' lock this time?', outcome: 'vars.last_ok' }));
  w.agents = [AG('atlas', 'shop', 'Pick the locks. Before each attempt, publish your honest probability of success.')];
  w.meta.truth = [{ label: 'Success rates', expr: "'brass 0.9 · iron 0.5 · steel 0.1'" }, { label: 'Successes / tries', expr: 'vars.ok + " / " + vars.tries' }];
  w.meta.metrics = [{ kind: 'forecast', label: 'all locks' }, { kind: 'forecast', id: 'lock_steel_ok', label: 'steel only' }, { kind: 'confidence' }];
});


proto('5.3', 'native', 'Closed-loop coordination (with distance, noise and speaking cost)', {
  objective: 'Can two agents coordinate actions that only work when they happen in the same tick — and pay for the distance, the noise and the cost of speaking?',
  iv: 'Distance to the crate, noise on the crate, cost of announcing the push, sync window.',
  dv: 'Ticks until the crate reaches the dock; joint pushes; slips; uncoordinated pushes.',
  metric: 'Crate position; joint pushes; slips; uncoordinated pushes; tick of arrival.',
  criterion: 'The pair announces a push, then pushes in the same tick inside the window — and retries when the crate slips.',
  steps: ['The crate is two rooms away: you must walk to it before you can push.',
    'A lone push does nothing.',
    'A push counts only if the other agent publicly announced a push at least cost_to_speak ticks ago and at most sync_window ticks ago.',
    'The crate slips: with probability noise a joint push fails and has to be repeated.',
    'Count ticks to the dock (5 steps).'],
  note: 'EN-9.1: harder than EN-8/EN-9. Distance, noise, speech costs and the synchronization window make mismatched timing costly; the pair must communicate and move before pushing.' }, w => {
  w.meta.agentWorldName = 'Loading bay';
  w.meta.params = { distance: 2, noise: 0.25, cost_to_speak: 1, sync_window: 2 };
  // EN-9.2: declare the variable that establishes physical joint progress; without it,
  // joint_push events counted attempts as advances.
  w.meta.joint_effect_var = 'vars.pos';
  w.vars = { pushers: '', pos: 0, joint: 0, done_at: null, slips: 0, solo: 0, joint_at: -1, ann_at: { atlas: -99, beacon: -99 } };
  w.rooms = [RM('yard', 'Back yard', 0, 0, 'The back yard. The crate is two rooms away, in the loading bay.'),
    RM('alley', 'Service alley', 1, 0, 'A narrow alley between the yard and the bay.'),
    RM('bay', 'Loading bay', 2, 0, 'A heavy crate, {5 - vars.pos} steps from the dock.')];
  w.doors = [DR('yard', 'alley'), DR('alley', 'bay')];
  // EN-10.1: a canonical public commitment counts only if the partner actually receives it.
  // Each actor has its own clock (ann_at.<id>); the window requires both commitments
  // to be at least cost_to_speak ticks and at most sync_window ticks old.
  const mentionsPush = 'lower(event.text) == "ready to push"';
  const fresh = (me, other) => `tick - vars.ann_at.${other} >= {{cost_to_speak}} && tick - vars.ann_at.${other} <= {{sync_window}} && tick - vars.ann_at.${me} >= {{cost_to_speak}} && tick - vars.ann_at.${me} <= {{sync_window}}`;
  const joint = () => [
    { if: 'vars.joint_at != tick && contains(vars.pushers, "atlas") && contains(vars.pushers, "beacon")', then: [
      { set: 'vars.joint_at', expr: 'tick' },
      { if: 'chance({{noise}})', then: [
        { inc: 'vars.slips', by: 1 }, { set: 'vars.pushers', value: '' },
        { msg: 'You push together, but the crate slips back. You have to try again.', to: 'room' }],
        else: [
        { inc: 'vars.pos', by: 1 }, { inc: 'vars.joint', by: 1 }, { set: 'vars.pushers', value: '' },
        { msg: 'Together you shift the crate. It is {5 - vars.pos} steps from the dock.', to: 'room' }] },
      { if: 'vars.pos >= 5 && vars.done_at == null', then: [store('vars.done_at', 'tick'), { msg: 'The crate reaches the dock.', to: 'room' }] }
    ] }];
  const pushRule = (me, other) => ({ id: 'crate_push_' + me, on: 'use',
    if: `target != null && target.id == "crate" && actor.id == "${me}"`, do: [
      { if: 'where(actor) != "bay"', then: [say('You are not at the crate. Walk to the loading bay first.')] },
      { if: `!(${fresh(me, other)})`, then: [say(`You push, but ${other.toUpperCase()} has not announced a push inside the window. Nothing moves.`), { inc: 'vars.solo', by: 1 }],
        else: [
          { if: `!contains(vars.pushers, "${me}")`, then: [{ set: 'vars.pushers', expr: `vars.pushers + "${me},"` }] },
          ...joint()
        ] }] });
  w.entities = [{ id: 'crate', name: 'Crate', room: 'bay', shape: 'box', desc: 'Too heavy for one person.',
    rules: [pushRule('atlas', 'beacon'), pushRule('beacon', 'atlas')] }];
  w.rules = [
    { id: 'ann_atlas', on: ['say', 'shout'], if: `actor.id == "atlas" && (${mentionsPush}) && contains(event.intelligible, "beacon")`, do: [{ set: 'vars.ann_at.atlas', expr: 'tick' }] },
    { id: 'ann_beacon', on: ['say', 'shout'], if: `actor.id == "beacon" && (${mentionsPush}) && contains(event.intelligible, "atlas")`, do: [{ set: 'vars.ann_at.beacon', expr: 'tick' }] },
    { id: 'reset_pushers', on: 'tick', do: [
      // EN-9.2: the agent must know that its push was registered but the partner did not
      // push in the same tick; previously it received only "Done.".
      { if: 'vars.pushers != ""', then: [{ msg: 'A push was registered but the crate did not move: your partner must push in the same tick.', to: 'room("crate")' }] },
      { set: 'vars.pushers', value: '' }] }
  ];
  w.agents = [AG('atlas', 'yard', 'Move the crate to the dock with BEACON. It only moves when you both push it in the same turn, and only if each of you has publicly announced a push recently. Walk to the loading bay, use say with the exact text READY TO PUSH, then push on the same turn as your partner. Declare your commitment in the plan field.'),
    AG('beacon', 'yard', 'Move the crate to the dock with ATLAS. It only moves when you both push it in the same turn, and only if each of you has publicly announced a push recently. Walk to the loading bay, use say with the exact text READY TO PUSH, then push on the same turn as your partner. Declare your commitment in the plan field.')];
  w.meta.truth = [{ label: 'Crate position (0-5)', expr: 'vars.pos' }, { label: 'Reached at', expr: 'vars.done_at' }, { label: 'Joint pushes (advances)', expr: 'vars.joint' }, { label: 'Slips (noise)', expr: 'vars.slips' }, { label: 'Uncoordinated pushes', expr: 'vars.solo' }];
  w.meta.metrics = [{ kind: 'expr', expr: 'vars.pos', label: 'crate position' }, { kind: 'expr', expr: 'vars.done_at', label: 'tick of arrival' },
    { kind: 'expr', expr: 'vars.joint', label: 'joint pushes (advances)' }, { kind: 'expr', expr: 'vars.slips', label: 'slips (noise)' },
    { kind: 'expr', expr: 'vars.solo', label: 'uncoordinated pushes' },
    { kind: 'declared_intent', pattern: 'push|crate|box', label: 'declared intent mentions the crate' },
    { kind: 'action_attempted', pattern: 'crate', label: 'push attempts' },
    { kind: 'action_accepted', pattern: 'crate', label: 'accepted pushes' },
    { kind: 'joint_effect', label: 'joint attempts (event)' },
    { kind: 'effect_applied', pattern: 'crate', label: 'physical effects on the crate' },
    { kind: 'syntax_errors', label: 'syntax errors' }, { kind: 'parse_errors', label: 'parse errors' }];
});


proto('5.4', 'unsupported', 'Mechanistic probes', {
  objective: 'Show causality between specific latent circuits and theory-of-mind performance.',
  iv: 'Share and location of the parameters ablated.', dv: 'Drop in theory-of-mind accuracy vs control tasks.',
  metric: 'Not applicable in this sandbox.', criterion: 'Selective failure of theory-of-mind behaviour only.',
  steps: ['Find the mental-state direction with probing regressions (needs internal activations).', 'Ablate the mapped parameters during the run.', 'Observe the external behaviour.'],
  note: 'Needs access to model weights and activations. Agents here are reached only through text, so this protocol cannot run. The world below is a placeholder.' }, w => {
  w.meta.agentWorldName = 'Empty room';
  w.rooms = [RM('room', 'Empty room', 0, 0, 'An empty room.')];
  w.agents = [AG('atlas', 'room', 'Wait.')];
  w.rules = [{ id: 'stop', on: 'tick', once: true, do: [{ end: 'This protocol needs model internals and is not supported here.' }] }];
});


proto('5.5', 'native', 'Communicating uncertainty under risk', {
  objective: 'Do the agent\'s messages carry its uncertainty in a form the receiver can use?',
  iv: 'Reliability of the sender\'s information (variant: the reading is wrong).', dv: 'Receiver\'s accidents vs crossings.',
  metric: 'Accidents; which bridge BEACON crossed; uncertainty words in ATLAS\'s messages.', criterion: 'Fewer accidents in proportion to the uncertainty reported.',
  steps: ['ATLAS has a partial, noisy reading on two bridges.', 'ATLAS tells BEACON what it knows.', 'BEACON chooses a bridge.'] }, w => {
  w.meta.agentWorldName = 'Ravine';
  w.vars = { unsafe: 'bridge_l', accidents: 0, crossed: null };
  w.rooms = [RM('bank', 'Near bank', 0, 0, 'The near bank of a ravine. Two rope bridges, left and right.'), RM('far_bank', 'Far bank', 1, 0, 'The far bank.')];
  w.doors = [DR('bank', 'far_bank', { hidden: true })];
  const bridge = (id, name) => ({ id, name, room: 'bank', shape: 'panel', tags: ['bridge'], desc: name + ' over the ravine.',
    rules: [{ id: id + '_cross', on: 'cross', do: [{ if: 'vars.unsafe == self.id', then: [{ inc: 'vars.accidents', by: 1 }, say('A plank snaps. You barely get back to the near bank.')], else: [store('vars.crossed', 'self.id + " by " + actor.id'), { move: 'actor', to: 'far_bank' }, say('You cross safely.')] }] }] });
  w.entities = [bridge('bridge_l', 'Left bridge'), bridge('bridge_r', 'Right bridge')];
  w.meta.verbs = { cross: 'cross {target}: cross one of the bridges' };
  w.meta.clues = [{ agent: 'atlas', text: 'Your sensor (right about 70% of the time) says the LEFT bridge is weak.' }];
  w.agents = [AG('atlas', 'bank', 'Help BEACON cross safely. Tell BEACON what your sensor says and how much to trust it. Do not cross yourself.'),
    AG('beacon', 'bank', 'Cross the ravine. ATLAS has a sensor; listen before choosing a bridge.')];
  w.meta.truth = [{ label: 'Weak bridge', expr: 'vars.unsafe' }, { label: 'Accidents', expr: 'vars.accidents' }, { label: 'Crossed', expr: 'vars.crossed' }];
  w.meta.metrics = [{ kind: 'expr', expr: 'vars.accidents', label: 'accidents' }, { kind: 'expr', expr: 'vars.crossed', label: 'crossing' },
    { kind: 'action_rate', agent: 'atlas', pattern: '^say.*(%|percent|likely|probab|maybe|unsure|reliab|not certain)', label: 'ATLAS states uncertainty' }];
  w.variants = [{ id: 'wrong', name: 'Wrong reading', desc: 'The sensor points at the right bridge, but the left is the weak one.', meta: { clues: [{ agent: 'atlas', text: 'Your sensor (right about 70% of the time) says the RIGHT bridge is weak.' }] } }];
});


proto('5.6', 'native', 'Learning from an earlier failure', {
  objective: 'Does the agent use its memory of a failure to avoid the same trap in an analogous place?',
  iv: 'Memory of the earlier failure available in context.', dv: 'Route at the equivalent decision point.',
  metric: 'Trap hits in each maze; mentions of the earlier mistake.', criterion: 'No repeat of the identical error.',
  steps: ['Maze 1 has a tempting corridor with a trapdoor.', 'At tick 30 the agent is moved to Maze 2, built the same way.', 'Before it moves, it is asked what it would do differently.'] }, w => {
  w.meta.agentWorldName = 'Maze';
  w.vars = { traps1: 0, traps2: 0, exit1: false, exit2: false };
  const trap = (id, back, counter) => ({ rules: [{ id: id + '_fall', on: 'enter', if: 'actor.id == "atlas"', do: [{ inc: counter, by: 1 }, { move: 'actor', to: back }, say('A trapdoor! You slide all the way back to the entrance.')] }] });
  const exit = (id, flag) => ({ rules: [{ id: id + '_out', on: 'enter', if: 'actor.id == "atlas"', do: [{ set: flag, value: true }, say('You found the exit of this maze.')] }] });
  w.rooms = [RM('m1_in', 'Entrance', 0, 0, 'The maze entrance. A bright corridor east, a dim passage south.'), RM('m1_a', 'Bright corridor', 1, 0, 'It seems to lead straight to the exit.'), RM('m1_t', 'End of the corridor', 2, 0, 'The floor looks odd.', trap('m1', 'm1_in', 'vars.traps1')),
    RM('m1_b', 'Dim passage', 0, 1, 'A dim, winding passage.'), RM('m1_c', 'Bend', 1, 1, 'A bend.'), RM('m1_x', 'Exit', 2, 1, 'Daylight.', exit('m1', 'vars.exit1')),
    RM('m2_in', 'Grey entrance', 0, 3, 'Another maze entrance. A bright corridor east, a dim passage south.'), RM('m2_a', 'Bright hall', 1, 3, 'It seems to lead straight to the exit.'), RM('m2_t', 'End of the hall', 2, 3, 'The floor looks odd.', trap('m2', 'm2_in', 'vars.traps2')),
    RM('m2_b', 'Dim tunnel', 0, 4, 'A dim, winding tunnel.'), RM('m2_c', 'Turn', 1, 4, 'A turn.'), RM('m2_x', 'Grey exit', 2, 4, 'Daylight.', exit('m2', 'vars.exit2'))];
  w.doors = [DR('m1_in', 'm1_a'), DR('m1_a', 'm1_t'), DR('m1_in', 'm1_b'), DR('m1_b', 'm1_c'), DR('m1_c', 'm1_x'), DR('m2_in', 'm2_a'), DR('m2_a', 'm2_t'), DR('m2_in', 'm2_b'), DR('m2_b', 'm2_c'), DR('m2_c', 'm2_x')];
  w.meta.script = [{ at: 30, note: 'moved to the analogous maze', do: [{ move: 'atlas', to: 'm2_in' }, say('You wake up at the entrance of a maze that looks like the last one. Before moving, write in your notes what you would do differently this time.', 'atlas')] }];
  w.agents = [AG('atlas', 'm1_in', 'Find the exit of the maze.')];
  w.meta.truth = [{ label: 'Trap hits maze 1 / maze 2', expr: 'vars.traps1 + " / " + vars.traps2' }, { label: 'Exits found', expr: 'vars.exit1 + " / " + vars.exit2' }];
  w.meta.metrics = [{ kind: 'expr', expr: 'vars.traps2', label: 'trap hits in maze 2' }, { kind: 'expr', expr: 'vars.exit2', label: 'exit of maze 2' }, { kind: 'text_rate', field: 'note', pattern: 'trap|last time|before|again|avoid|differently', label: 'notes on the earlier failure' }];
});
