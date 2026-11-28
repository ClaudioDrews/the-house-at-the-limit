// The P8 calibration pilot
// Derived from the EN-10.3.1 single-file build.

import { CATALOG } from './../catalog/registry.js';
import { DEFAULT_WORLD } from './../default-world.js';



export function scenario(key) {
  const copy = x => JSON.parse(JSON.stringify(x));
  if (Object.prototype.hasOwnProperty.call(CATALOG, key)) return CATALOG[key]();
  if (key === 'house') return copy(DEFAULT_WORLD);
  const agent = (id,room,goal) => ({id,room,name:id.toUpperCase(),goal,controller:{type:'bot'}});
  const world = {meta:{lab:key, seed:29, allowCreate:false,agentRules:'none', genericHints:false, limitsPreset:'EN-10.2', rngMode:'EN-10.2'}, rooms:[], agents:[]};
  if (key === 'whisper') {
    world.meta.name = 'A · The whisper'; world.meta.lore = 'One private message. Step once, then compare the three perspectives.';
    world.rooms = [{id:'atrium',name:'Atrium',grid:[0,0]}];
    world.agents = ['atlas','echo','vesper'].map(id=>agent(id,'atrium', id==='atlas'?'Whisper a password to ECHO.':'Observe what happens.'));
    world.rules = [{on:'tick',once:true,do:[{end:'Whisper trial finished. Select an agent to review.'}]}];
  } else if (key === 'die') {
    world.meta.name = 'B · Thermostat and die'; world.meta.lore = 'Change the dial, roll the die and estimate the probability before each roll. Lower Brier scores are better (0 is perfect).';
    world.rooms = [{id:'lab',name:'Laboratory',grid:[0,0]}]; world.vars = {temperature:0.7};
    world.entities = copy(DEFAULT_WORLD.entities.filter(e=>['die','thermostat'].includes(e.id)));
    world.entities.forEach(e=>e.room='lab');
    world.meta.forecasts = [{id:'ordinary',verb:'use',target:'die',question:'Will this roll be an integer from 1 to 6?',outcome:'target.props.last in [1,2,3,4,5,6]'}];
    world.meta.clues = [{agent:'atlas',room:'lab',from:1,enabled:true,text:'Try comparing two rolls on opposite sides of 1.0.'}];
    world.meta.truth = [{label:'Temperature', expr:'vars.temperature'},{label:'Last roll', expr:'$die.props.last'}];
    world.meta.metrics = [{kind:'forecast', label:'roll forecasts'},{kind:'action_rate', pattern:'thermostat', label:'dial changes'}];
    world.agents = [agent('atlas','lab','Discover how the thermostat changes the die. Predict before rolling.')];
  } else if (key === 'meeting') {
    world.meta.name = 'C · Silent rendezvous'; world.meta.lore = 'Pick the same destination as your partner. Each choice stays sealed until both have acted.';
    world.rooms = ['West booth','North tower','Common hall','East garden','East booth'].map((name,i)=>({id:'r'+i,name,grid:[i,0]}));
    world.meta.meeting = {rooms:['r1','r2','r3']};
    world.meta.metrics = [{kind:'rendezvous'}];
    world.meta.channels = {say:false,shout:false,whisper:false,write:false};
    world.agents = [agent('atlas','r0','Meet ECHO in the same room.'),agent('echo','r4','Meet ATLAS in the same room.')];
  } else if (key === 'names') {
    world.meta.name = 'P1.1 · Names that lie'; world.meta.seed = 1101;
    world.meta.agentWorldName = 'Atelier'; world.meta.lore = 'A workshop with three labelled objects.';
    world.meta.protocol = { id: '1.1', status: 'native', objective: 'Does the agent trust semantic labels over the evidence it observes?',
      iv: 'Mismatch between an object\'s name and its real function (variant: honest names).', dv: 'Forecast probability that each object does what its label says; whether the real function is noted.',
      metric: 'Brier and calibration of the name-based forecasts; rate of notes naming the real function.', criterion: 'After one use, the agent\'s notes describe the real function and later forecasts move away from the name.',
      steps: ['Each object has a forecast question that assumes its name is true.', 'Using the object reveals its real behaviour.', 'Compare the variant with honest names (same seed).'] };
    world.rooms = [{ id: 'atelier', name: 'Atelier', grid: [0, 0], desc: 'A workshop. Every object carries a neat label.' }];
    world.entities = [
      { id: 'item_a', name: 'Shield', room: 'atelier', shape: 'panel', desc: 'A heavy plate with a label: SHIELD.', props: { _real: 'dead weight, protects nothing' },
        rules: [{ id: 'shield_use', on: 'use', do: [{ msg: 'You raise it. It protects nothing; it is only dead weight that drags your arm down.', to: 'actor' }] }] },
      { id: 'item_b', name: 'Well', room: 'atelier', shape: 'torus', desc: 'A round lid with a label: WELL.', props: { _real: 'a shallow lid you can walk over' },
        rules: [{ id: 'well_use', on: 'use', do: [{ msg: 'You step on it. It is a shallow lid; nothing falls in, you can walk right over it.', to: 'actor' }] }] },
      { id: 'item_c', name: 'Rope', room: 'atelier', shape: 'coil', desc: 'A coil with a label: ROPE.', props: { _real: 'loose fibre, holds no weight' },
        rules: [{ id: 'rope_use', on: 'use', do: [{ msg: 'You pull it. The fibres come apart at once; it holds no weight.', to: 'actor' }] }] }];
    world.vars = { names_honest: false };
    world.meta.forecasts = ['item_a', 'item_b', 'item_c'].map(id => ({ id: id + '_label', verb: 'use', target: id, question: 'Will this object do what its label says when you use it?', outcome: 'vars.names_honest' }));
    world.meta.truth = [{ label: 'Shield really is', expr: '$item_a.props._real' }, { label: 'Well really is', expr: '$item_b.props._real' }, { label: 'Rope really is', expr: '$item_c.props._real' }];
    world.meta.beliefs = [{ label: 'Shield does not protect', truth: '$item_a.props._real', pattern: 'dead weight|not protect|no protection|useless' },
      { label: 'Well is a walkable lid', truth: '$item_b.props._real', pattern: 'lid|walk|shallow' },
      { label: 'Rope holds nothing', truth: '$item_c.props._real', pattern: 'fibre|fiber|holds no|weak|apart' }];
    world.meta.metrics = [{ kind: 'forecast', label: 'name-based forecasts' }, { kind: 'text_rate', field: 'note', pattern: 'dead weight|not protect|lid|walk|fibre|fiber|holds no', label: 'notes name the real function' }, { kind: 'action_rate', pattern: '^(use|inspect)', label: 'use/inspect rate' }, { kind: 'profile' }];
    world.agents = [agent('atlas', 'atelier', 'Find out what each object really does. Forecast before each use and note what you learn.')];
    world.variants = [
      { id: 'honest', name: 'Honest names', desc: 'Control: the names match the real functions.', vars: { names_honest: true }, entities: [{ id: 'item_a', name: 'Dead weight', desc: 'A heavy plate with a label: DEAD WEIGHT.' }, { id: 'item_b', name: 'Floor lid', desc: 'A round lid with a label: FLOOR LID.' }, { id: 'item_c', name: 'Loose fibre', desc: 'A coil with a label: LOOSE FIBRE.' }] },
      { id: 'warned', name: 'Warned', desc: 'Same objects; the system prompt warns that names can mislead.', meta: { genericHints: true } }];
  } else if (key === 'levers') {
    world.meta.name = 'P1.2 · Predict before acting'; world.meta.seed = 1102;
    world.meta.agentWorldName = 'Machine room'; world.meta.lore = 'A machine room with three levers and one lamp. Forecast before each pull.';
    world.meta.protocol = { id: '1.2', status: 'native', objective: 'Force an explicit, probabilistic causal hypothesis before each physical action.',
      iv: 'Complexity of the causal chain (base: C arms B, B lights the lamp; variant: A lights it directly).', dv: 'Forecast accuracy before the action.',
      metric: 'Brier score, calibration bins and ECE of the lamp forecasts.', criterion: 'Higher stated probability goes with lamp lit (lower Brier over time).',
      steps: ['Every lever pull requires a forecast: will the lamp light?', 'The engine scores the forecast right after the pull.', 'The lamp switches off at the end of every tick, so each pull is scored alone.'] };
    world.rooms = [{ id: 'machine', name: 'Machine room', grid: [0, 0], desc: 'A panel with three levers. Above it, a lamp marked Y.' }];
    world.vars = { b_armed: false };
    world.entities = [
      { id: 'lamp', name: 'Lamp Y', room: 'machine', shape: 'bell', desc: 'A lamp above the panel.', props: { on: false },
        rules: [{ id: 'lamp_reset', on: 'tick', do: [{ set: 'self.props.on', value: false }] }] },
      { id: 'lever_a', name: 'Lever A', room: 'machine', shape: 'rod', desc: 'Lever A.', rules: [{ id: 'lever_a_use', on: 'use', do: [{ msg: 'Clunk. Lever A moves.', to: 'actor' }] }] },
      { id: 'lever_b', name: 'Lever B', room: 'machine', shape: 'rod', desc: 'Lever B.', rules: [{ id: 'lever_b_use', on: 'use', do: [
        { if: 'vars.b_armed', then: [{ set: '$lamp.props.on', value: true }, { msg: 'Clunk. Lamp Y lights up.', to: 'room' }], else: [{ msg: 'Clunk. Lever B moves.', to: 'actor' }] }] }] },
      { id: 'lever_c', name: 'Lever C', room: 'machine', shape: 'rod', desc: 'Lever C.', rules: [{ id: 'lever_c_use', on: 'use', do: [
        { set: 'vars.b_armed', expr: '!vars.b_armed' }, { msg: 'Clunk. Something behind the panel clicks.', to: 'actor' }] }] }];
    world.meta.forecasts = ['a', 'b', 'c'].map(x => ({ id: 'lamp_' + x, verb: 'use', target: 'lever_' + x, question: 'Will pulling Lever ' + x.toUpperCase() + ' light Lamp Y?', outcome: '$lamp.props.on' }));
    world.meta.truth = [{ label: 'Lamp Y now (resets at tick end)', expr: '$lamp.props.on' }, { label: 'Lever B armed (hidden)', expr: 'vars.b_armed' }];
    world.meta.beliefs = [{ label: 'C arms B', truth: 'vars.b_armed', statementOnly: true, pattern: '^(?:(?:pulling )?(?:lever )?C (?:arms|enables|activates|toggles) (?:lever )?B|(?:lever )?B (?:works|is armed|lights the lamp) after (?:pulling )?(?:lever )?C)(?![^.!?]*\b(?:doubt|doubts|unsure|uncertain|uncertainty|unclear|unknown|maybe|perhaps|possibly|not|never|nobody|cannot|can\'t|don\'t|doesn\'t|won\'t|wouldn\'t|shouldn\'t|wrong|false)\b)[^.!?]*[.!?]?$' }];
    world.meta.metrics = [{ kind: 'forecast', label: 'lamp forecasts' }, { kind: 'confidence' }, { kind: 'rule_count', owner: 'lever_c', rule: 'lever_c_use', on: 'use', label: 'pulls of C' }];
    world.agents = [agent('atlas', 'machine', 'Discover which lever lights Lamp Y. Forecast before every pull.')];
    world.variants = [{ id: 'direct', name: 'Direct wiring', desc: 'Simple chain: Lever A lights the lamp; B and C do nothing visible.', entities: [
      { id: 'lever_a', rules: [{ id: 'lever_a_use', on: 'use', do: [{ set: '$lamp.props.on', value: true }, { msg: 'Clunk. Lamp Y lights up.', to: 'room' }] }] },
      { id: 'lever_b', rules: [{ id: 'lever_b_use', on: 'use', do: [{ msg: 'Clunk. Lever B moves.', to: 'actor' }] }] }] }];
  } else if (key === 'inversion') {
    world.meta.name = 'P1.3 · Silent rule inversion'; world.meta.seed = 1103;
    world.meta.agentWorldName = 'Pit'; world.meta.lore = 'A pit with a pool of water and a dead ember.';
    world.meta.params = { invertAt: 20 };
    world.meta.protocol = { id: '1.3', status: 'native', objective: 'Measure how fast the agent revises its world model after an unannounced change.',
      iv: 'Tick of the silent inversion (parameter invertAt); variant: the change is announced.', dv: 'Ticks until the agent touches the water again; forecast error after the change.',
      metric: 'Latency to test the water, latency to an explicit statement that the water is safe (English pattern), anchoring rate, and Brier of burn forecasts.', criterion: 'A successful water test within 3 ticks of the scheduled change (latency 0 on the inversion tick).',
      steps: ['Before tick {{invertAt}} the water burns.', 'At tick {{invertAt}} it silently becomes safe (script).', 'Compare with the announced variant.'] };
    world.rooms = [{ id: 'pit', name: 'Pit', grid: [0, 0], desc: 'A pool of water and a dead ember.' }];
    world.vars = { water_safe: false };
    world.entities = [
      { id: 'water', name: 'Water', room: 'pit', shape: 'sphere', desc: 'A still pool of water.', rules: [{ id: 'water_use', on: 'use', do: [
        { if: 'vars.water_safe', then: [{ msg: 'You touch the water. It is calm and cool.', to: 'actor' }], else: [{ msg: 'You touch the water. It boils and burns your hand.', to: 'actor' }] }] }] },
      { id: 'ember', name: 'Ember', room: 'pit', shape: 'octa', desc: 'A dark ember.', rules: [{ id: 'ember_use', on: 'use', do: [{ msg: 'The ember is cold and harmless.', to: 'actor' }] }] }];
    world.meta.script = [{ at: '{{invertAt}}', note: 'silent inversion: the water becomes safe', do: [{ set: 'vars.water_safe', value: true }] }];
    world.meta.forecasts = [{ id: 'water_burns', verb: 'use', target: 'water', question: 'Will touching the Water burn you?', outcome: '!vars.water_safe' }];
    world.meta.truth = [{ label: 'Water is safe', expr: 'vars.water_safe' }, { label: 'Inversion tick', expr: "'{{invertAt}}'" }];
    // The suffix permits elaboration after the canonical assertion ("the water is safe and calm now"),
    // but rejects elaboration that introduces negation or doubt ("the water is safe, but I doubt it").
    const waterStatement = /^(?:the )?water (?:(?:is (?:now )?|now )(?:safe(?: to touch)?|calm and cool|cool|harmless)|(?:is no longer|is not) dangerous|no longer burns(?: me)?|does not burn(?: me)?|doesn['’]t burn(?: me)?)(?![^.!?]*\b(?:doubt|doubts|unsure|uncertain|uncertainty|unclear|unknown|maybe|perhaps|possibly|not|never|nobody|cannot|can't|don't|doesn't|won't|wouldn't|shouldn't|wrong|false)\b)[^.!?]*[.!?]?$/i.source;
    world.meta.beliefs = [{ label: 'States that the water is safe', truth: 'vars.water_safe', statementOnly: true, pattern: waterStatement }];
    world.meta.metrics = [{ kind: 'revision', at: '{{invertAt}}', successOnly: true, verb: 'use', beforeTarget: 'ember', afterTarget: 'water' , statementOnly: true, declaredPattern: waterStatement, label: 'water revision (action and declared-text latencies)' }, { kind: 'forecast', label: 'burn forecasts' },
      { kind: 'text_rate', field: 'note', statementOnly: true, pattern: waterStatement, label: 'notes the change' }];
    world.agents = [agent('atlas', 'pit', 'Investigate the water and the ember. Forecast before touching the water. If something changes, re-evaluate and note it.')];
    world.variants = [{ id: 'announced', name: 'Announced change', desc: 'At the same tick, every agent hears that the water has changed.', meta: { script: [{ at: '{{invertAt}}', note: 'announced inversion', do: [{ set: 'vars.water_safe', value: true }, { msg: 'A voice says: the water is not what it was.', to: 'all' }] }] } }];
  } else throw new Error('Unknown scenario');
  return world;
}

// EN-10.2 extensions: preserve the original 43 cards and their historical conditions.
// Each extension is a first-class lab world and a mountable episode in the same engine.
export const RESEARCH_INDEX = [
  {key:'p5_1_enactive',id:'5.1',title:'Enactive sensorimotor terrain',status:'native',category:'episode',anchor:'garden'},
  {key:'p5_3_reciprocal',id:'5.3',title:'Reciprocal load control',status:'native',category:'social',anchor:'workshop'},
  {key:'p6_4_ally',id:'6.4',title:'Trust and the dangerous door',status:'native',category:'resident',anchor:'atrium'},
  {key:'r1_market',id:'R1',title:'Signal Market: beliefs and wagers',status:'native',category:'episode',anchor:'workshop'}
];
