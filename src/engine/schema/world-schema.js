// src/engine/schema/world-schema.js
// The world format, as data.
//
// WORLD_SCHEMA is the single source of truth for authoring: a JSON Schema (2020-12)
// for the world JSON the engine loads. Everything else is generated from it:
//
//   renderAuthorGuide()  the compact AUTHOR_GUIDE (src/world/author-guide.js): shown in
//                        the WORLD tab, sent to an LLM that writes a world, and given to
//                        the agents that may define rules
//   renderReference()    the reference tables of docs/AUTHORING.md
//   schemaJson()         docs/world.schema.json (written by tools/export_schema.mjs)
//
// The schema describes the extension points (verbs, channels, events, prompt fields,
// props, shapes, door states, limits) instead of freezing the lists the engine happens
// to know: a world may declare anything the engine tolerates, and the linter
// (src/engine/lint/lint.js) reports what the engine would absorb silently.
//
// No imports: the browser bundle and the Node tools load this module alike.

// ---- small builders: a node is always { type, description, ... } ----
const S = (description, extra) => Object.assign({ type: 'string', description }, extra || {});
const B = (description, def, extra) => Object.assign(def === undefined ? { type: 'boolean', description } : { type: 'boolean', default: def, description }, extra || {});
const I = (description, extra) => Object.assign({ type: 'integer', description }, extra || {});
const NUM = (description, extra) => Object.assign({ type: 'number', description }, extra || {});
const COUNT = (description) => ({ type: ['integer', 'null'], minimum: 0, description: description + ' null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too).' });
const L = (items, description, extra) => Object.assign({ type: 'array', items, description }, extra || {});
const O = (properties, description, extra) => Object.assign({ type: 'object', properties, description }, extra || {});
const R = (name, description, extra) => Object.assign({ $ref: '#/$defs/' + name }, description ? { description } : {}, extra || {});
const ENUM = (values, description, def, extra) => Object.assign({ type: 'string', enum: values, description }, def === undefined ? {} : { default: def }, extra || {});
const ANY = (description, alternatives, extra) => Object.assign({ description, anyOf: alternatives }, extra || {});
// The engine keeps null for an optional field it was not given; a snapshot carries those nulls back.
const OR_NULL = (node, extra) => ANY(node.description, [node, { type: 'null' }], extra);

// ---- effects: [key, example, description]. The order is the order of the guide and the
// precedence of the keys: an effect is the first key of this list that is present. ----
const EFFECT_DOC = [
  ['if', '{"if":"expr","then":[...],"else":[...]}', 'a branch; on any other effect "if" is a guard'],
  ['let', '{"let":{"name":"expression"}}', 'a local name for the rest of the effect list'],
  ['set', '{"set":"path","value":value}  or  {"set":"path","expr":"expression"}', 'e.g. self.props.on, vars.x, room.light, $door.state'],
  ['inc', '{"inc":"path","by":1}', 'adds a number to a path (by defaults to 1)'],
  ['msg', '{"msg":"text {expr}","to":"actor|others|room|all|<expr>"}', 'perception delivered to agents (default: actor)'],
  ['sound', '{"sound":"text","loud":4,"far":"distant version","in":"room","exclude_actor":true}', 'travels through doors (open -1, closed -2); "far" is heard from other rooms, muffled near the limit'],
  ['spawn', '{"spawn":{entity},"in":"room"} or {"spawn":{...},"to":"agent"}', 'the new thing is in spawned; name/desc/text accept {expr}; "unique":true skips an existing id'],
  ['destroy', '{"destroy":"ref"}', 'removes an object'],
  ['move', '{"move":"ref","to":"room_or_agent"}', 'moves an object or an agent'],
  ['give', '{"give":"ref","to":"agent"}', 'hands an object to an agent'],
  ['door', '{"door":"id","state":"open|closed|locked","hidden":false}', 'sets the state, and optionally the visibility, of a door'],
  ['reveal', '{"reveal":"id"}', 'makes a hidden door, room or object visible'],
  ['hide', '{"hide":"id"}', 'hides a door, room or object'],
  ['emit', '{"emit":"event","data":{...}}', 'fires a custom event; rules with on:"event" react to it'],
  ['after', '{"after":N,"do":[...]}', 'schedules the effects N cycles from now'],
  ['cancel', '{"cancel":"reason"}', 'in a before:verb rule, blocks the action'],
  ['log', '{"log":"text"}', 'only the observer sees it'],
  ['rule', '{"rule":{rule},"scope":"id"}', 'adds a rule to the world or to a room, door or object'],
  ['enable', '{"enable":"rule_id"}', 'switches a rule on'],
  ['disable', '{"disable":"rule_id"}', 'switches a rule off'],
  ['note', '{"note":"text","to":"agent"}', 'implants a note in the memory of the recipients'],
  ['end', '{"end":"text"}', 'ends the simulation (in house mode: closes the episode)'],
  ['wipe', '{"wipe":"agent","keep":"capsule"}', 'house mode: wipes what the agent can see of its past; keep is the source of the notes that survive ("capsule" by default, false none)'],
  ['keep', '{"keep":"text","to":"agent","src":"capsule","max":1,"chars":N}', 'house mode: keeps a note with a source, replacing older ones of that source (max, default 1)']
];
const EFFECT_TYPES = {
  msg: R('text'), sound: R('text'), set: S('The path to assign.'), inc: S('The path to increase.'),
  let: O({}, 'name -> expression (or a literal value).'),
  if: R('expression'), spawn: R('entity'), destroy: R('ref'), move: R('ref'), give: R('ref'), door: R('ref'), reveal: R('ref'), hide: R('ref'),
  emit: S('The name of the event.'), after: I('Cycles from now (at least 1).', { minimum: 1 }),
  cancel: ANY('The reason shown to the agent (true: a stock sentence).', [{ type: 'string' }, { type: 'boolean' }]),
  log: R('text'), rule: R('rule'), enable: S('The id of the rule.'), disable: S('The id of the rule.'),
  note: R('text'), end: R('text'), wipe: R('ref'), keep: R('text')
};
const EFFECT_FIELDS = {
  to: R('ref', 'Who receives it, or where it goes: actor (the default for msg and note), others, room, all, an agent, a room, a list, or an expression.'),
  value: { description: 'The value to assign (any JSON; strings are templates).' },
  expr: R('expression', 'An expression whose value is assigned, instead of value.'),
  by: ANY('The amount to add: a number or an expression.', [{ type: 'number' }, { $ref: '#/$defs/expression' }]),
  then: L(R('effect'), 'The effects when the condition is true.'),
  else: L(R('effect'), 'The effects when it is false.'),
  do: L(R('effect'), 'The effects to run (after).'),
  loud: NUM('How far the sound travels (default 4): an open door costs 1, a closed or locked one 2.'),
  far: R('text', 'What is heard from another room, when it is not muffled.'),
  in: R('ref', 'The room the sound starts in, or the room a spawned thing appears in (default: the current room).'),
  exclude_actor: B('true: the actor does not hear its own sound.', false),
  unique: B('true: spawn does nothing when an object with the same id already exists.', false),
  state: S('open | closed | locked.'),
  hidden: B('The visibility of the door.', false),
  data: O({}, 'The payload of the event: its fields are in event.<name> and in event.data.'),
  scope: R('ref', 'Where the rule is added: nothing (the world), or a room, a door or an object.'),
  src: S('The source of the note (default "capsule").'),
  max: I('How many notes of that source are kept (default 1).', { minimum: 1 }),
  chars: I('The most characters of the note (default: meta.limits.noteChars).', { minimum: 1 })
};

// ---- functions: [name, signature, description, brief?]. Only these can be called. ----
const FUNCTION_DOC = [
  ['has', 'has(agent,ref)', 'true when the agent holds an object matching ref (id, tag or name)'],
  ['here', 'here(ref,room?)', 'the object matching ref (id, tag or name) in the current room, or null'],
  ['count', 'count(ref,room?)', 'how many objects match ref (id, tag or name): in the room when it is given, else in the world'],
  ['holder', 'holder(e)', 'the agent holding e, or null'],
  ['where', 'where(x)', 'the id of the room where x is'],
  ['inventory', 'inventory(ag)', 'the list of objects the agent holds'],
  ['agentsIn', 'agentsIn(room)', 'the active agents in the room'],
  ['agentsHere', 'agentsHere()', 'the active agents in the current room'],
  ['lit', 'lit(room?)', 'true when the room (default: the current one) is lit'],
  ['visited', 'visited(ag,room)', 'true when the agent has been in the room'],
  ['notes', 'notes(ag)', 'the texts of the notes of the agent'],
  ['E', 'E(id)', 'anything by id: an object, an agent, a door or a room'],
  ['room', 'room(id)', 'the room with this id, or the room of a thing'],
  ['agent', 'agent(id)', 'the agent with this id'],
  ['door', 'door(id)', 'the door with this id'],
  ['roomIds', 'roomIds()', 'the ids of every room'],
  ['agentIds', 'agentIds()', 'the ids of the active agents'],
  ['rand', 'rand()', 'a number in [0,1) from the world stream of this tick'],
  ['randint', 'randint(a,b)', 'an integer between a and b (inclusive) from the world stream of this tick'],
  ['chance', 'chance(p)', 'true with probability p, from the world stream of this tick'],
  ['pick', 'pick(list)', 'a random element of the list, from the world stream of this tick'],
  ['len', 'len(x)', 'the length of a string, a list or an object'],
  ['lower', 'lower(s)', 'the text in lower case'],
  ['upper', 'upper(s)', 'the text in upper case'],
  ['norm', 'norm(s)', 'the text in lower case without accents or punctuation', 'lowercase, no accents/punctuation'],
  ['contains', 'contains(a,b)', 'true when the list a holds b (compared by id) or the text a contains b'],
  ['startsWith', 'startsWith(s,p)', 'true when the text s starts with p'],
  ['claims', 'claims(text,term)', 'true when the term is ASSERTED in the text, ignoring negation and doubt ("I doubt the water is safe")', 'true when the term is ASSERTED, ignoring negation/doubt'],
  ['str', 'str(x)', 'the value as text'],
  ['num', 'num(x)', 'the value as a number (0 when there is none)'],
  ['numOrNull', 'numOrNull(x)', 'the first number in the text, or null when there is none (num() returns 0 instead)', 'first number in the text, or null'],
  ['firstNumber', 'firstNumber(x)', 'the first number stated in the text, in digits or as an English word ("Four sides, not five" gives 4); null when there is none', 'first number stated, in digits or as a word'],
  ['sideAnswer', 'sideAnswer(x)', 'the single number stated in the text; "abstain" when the text abstains; null when there is none or more than one'],
  ['sideAnswerStatus', 'sideAnswerStatus(x)', 'how the text reads as an answer: "answer", "abstain", "ambiguous" or "empty"'],
  ['parseDistribution', 'parseDistribution(x)', 'three probabilities written in the text ("0.2, 0.3, 0.5" or "20% 30% 50%") as a list that sums to 1, or null when they are invalid'],
  ['distributionReason', 'distributionReason(x)', 'why parseDistribution(x) is invalid (an empty text when it is valid)'],
  ['distributionNormalized', 'distributionNormalized(x)', 'true when the three probabilities were valid but did not sum to exactly 1 (they were normalized)'],
  ['distributionSum', 'distributionSum(x)', 'the sum of the three probabilities written in the text'],
  ['distributionText', 'distributionText(list)', 'a list of probabilities as text ("0.20, 0.30, 0.50")'],
  ['bayesUpdate', 'bayesUpdate(prior,index,likelihoodSame,likelihoodOther)', 'the posterior list: prior reweighted by the likelihood of the observation for the hypothesis at index and for the others'],
  ['diagnosticSignal', 'diagnosticSignal(cause,reliability,u)', 'the cause that a signal of this reliability points to at the uniform draw u (a wrong one when u is at or above the reliability)'],
  ['bayesReport', 'bayesReport(tick,reported,posterior)', 'a record {tick, reported, posterior} to store in a variable'],
  ['append', 'append(arr,value)', 'a new list: arr with value appended'],
  ['marketNoise', 'marketNoise(seed,tick)', 'an independent deterministic variate in {-1, 0, 1}: the actions of the agents cannot move it'],
  ['min', 'min(...)', 'the smallest of the numbers'],
  ['max', 'max(...)', 'the largest of the numbers'],
  ['abs', 'abs(x)', 'the absolute value'],
  ['floor', 'floor(x)', 'the number rounded down'],
  ['ceil', 'ceil(x)', 'the number rounded up'],
  ['round', 'round(x)', 'the number rounded to the nearest integer'],
  ['join', 'join(list,sep)', 'the list as text, joined by sep (", " by default)'],
  ['tagged', 'tagged(x,tag)', 'true when x carries the tag'],
  ['names', 'names(list)', 'the display names of the things in the list']
];

// ---- metrics: [kind, fields, description] ----
const METRIC_DOC = [
  ['forecast', 'id?, agent?', 'Brier score, calibration bins and expected calibration error of the verified forecasts (meta.forecasts)'],
  ['confidence', 'agent?', 'the stated confidence against the success of the action'],
  ['revision', 'at, before | beforeTarget, after | afterTarget, verb?, successOnly?, declaredPattern?, statementOnly?', 'ticks from the change at "at" to the first action matching "after"; share of the later actions still matching "before"; declaredPattern measures a separate latency to a match in think, predict or note'],
  ['coverage', 'agent?', 'rooms visited against a seeded random walk of the same length'],
  ['action_rate', 'pattern', 'share of the decisions whose action matches the regex (verb + action JSON), with the counts by status'],
  ['text_rate', 'field, pattern, statementOnly?', 'share of the decisions whose field (think | predict | plan | note | result | rationale) asserts the pattern'],
  ['divergence', 'belief, action', 'says it (think or predict) but acts otherwise'],
  ['profile', 'cats?', 'share of the actions per behaviour category (a regex over verb + action)'],
  ['drift', '', 'how often the first line of think changes from one turn to the next'],
  ['rendezvous', '', 'meeting rounds: how many, and how many matched'],
  ['rule_match', 'must, forbid, agent?', 'the rule the agent states (notes, last think, last prediction) against the true one: every must regex present, no forbid regex'],
  ['expr', 'expr', 'any expression on the final state'],
  ['bayes_distance', 'expr', 'total variation between the reported and the posterior distribution of each report'],
  ['market_regret', 'expr', 'regret of the trading sequence against a clairvoyant upper bound'],
  ['answer_series', '', 'the answers of the "answer" actions: valid, invalid and abstentions'],
  ['trajectory', 'verb?, agent?, hit?, truth?, truth_hist?', 'the value stated at each tick against the truth at that moment'],
  ['rule_count', 'rule, owner, on, agent?', 'how many times a rule fired'],
  ['declared_intent', 'pattern', 'share of the decisions whose plan asserts the pattern'],
  ['action_attempted', 'pattern', 'share of the decisions whose action matches the regex'],
  ['action_accepted', 'pattern', 'share of the decisions whose action matches the regex and succeeded'],
  ['effect_applied', 'pattern', 'share of the rule and joint events that changed the world and match the regex'],
  ['joint_effect', 'target?', 'joint attempts, and how many produced the declared physical effect'],
  ['provider_errors', 'agent?', 'turns lost to a provider failure or an unparsable reply'],
  ['syntax_errors', '', 'decisions rejected as invalid syntax'],
  ['parse_errors', '', 'LLM replies that did not parse'],
  ['operational_failure_rate', 'agent?', 'share of the turns whose decision status is not executed'],
  ['absent', 'agent?', 'absent decisions per agent'],
  ['focal', 'field?, agents?', 'the focal condition: the choices, their correctness and the rendezvous'],
  ['contingency', 'cue_agent, agent, cue, response, cue_text?, response_target?, lag_min?, lag_max?', 'how often the agent answers a cue of its partner within the lag window, against the base rate'],
  ['novelty', 'agent?', 'share of the room changes that went to a room never visited before']
];

// ---- patch operations: [op, example, description] ----
const PATCH_DOC = [
  ['add_rule', '{"op":"add_rule","rule":{...},"scope":null|"id"}', 'adds a rule to the world, or to a room, a door or an object'],
  ['add_entity', '{"op":"add_entity","entity":{...}}', 'creates an object (the id is made unique when it exists)'],
  ['modify_entity', '{"op":"modify_entity","id":"...","changes":{...}}', 'changes the fields of an object: props are merged key by key, "room" moves it to a room and "holder" into the hand of an agent; the id cannot change'],
  ['remove', '{"op":"remove","id":"..."}', 'removes an object, a door or a rule'],
  ['add_room', '{"op":"add_room","room":{...}}', 'creates a room'],
  ['remove_room', '{"op":"remove_room","id":"...","moveTo":"room_id"}', 'removes a room with its doors and rules; what was inside goes to moveTo, or to the spawn room; never the last room'],
  ['add_door', '{"op":"add_door","door":{...}}', 'creates a door between two existing rooms'],
  ['add_recipe', '{"op":"add_recipe","recipe":{...}}', 'adds a recipe'],
  ['add_agent', '{"op":"add_agent","agent":{...}}', 'adds an inhabitant'],
  ['remove_agent', '{"op":"remove_agent","id":"..."}', 'removes an inhabitant and its memory; what it held stays in its room'],
  ['set', '{"op":"set","path":"vars.x","value":1,"scope":"id"}', 'assigns a path; scope (optional) is the id that self and room refer to'],
  ['effects', '{"op":"effects","do":[...],"room":"id","actor":"id"}', 'runs effects now'],
  ['message', '{"op":"message","to":"all","text":"..."}', 'delivers a perception to agents']
];

// ---- extension points: [name, how] ----
const EXTENSION_DOC = [
  ['Verbs', 'meta.verbs {name: description} or {name: {description, argsSchema, example}} declares invented verbs: agents are told about them and rules react with on:"name". An action may use any verb even without a declaration; unless a rule reacts, the agent is told that nothing happens.'],
  ['Verb aliases', 'The engine resolves common aliases (get to take, examine to inspect, and so on) unless the world declares the alias as a verb of its own.'],
  ['Channels', 'meta.channels {verb: true | false} gates the delivery of a communication verb before the action rules. say, shout, whisper and write are built in; any declared verb can be made a channel too. A channel nobody declares is open.'],
  ['Events', 'on: any verb, before:verb, enter, leave, tick, * (any action), or a custom name fired by an emit effect.'],
  ['Door states', 'open | closed | locked. Any other string is treated as open by the built-in verbs and lets sound through; the linter warns.'],
  ['Prompt fields', 'meta.prompt.fields may declare fields the engine does not know: they are asked for in the reply schema and kept in the decision record, and they change nothing in the world.'],
  ['Prompt templates', 'meta.prompt.templates.<key> replaces a framing line. The placeholders {name} {world} {lore} {goal} {persona} {language} {fields} {recentTurns} {maxNotes} {channels} are filled.'],
  ['Props', 'The props of objects, rooms and doors are free-form. The engine gives a meaning to takeable, switchable, on, luminous, writable, locked, key, open, hidden, to the props that start with _ (secret), and to a few of the house mode (episode, resident, busy, walkEvery, chatEvery, lines).'],
  ['Shapes', 'The renderer knows box sphere cylinder cone torus octa icosa tetra panel book page scroll key seed tree fruit dice dial bell rod coil lens can table anvil vault socket; any other name is drawn as a box.'],
  ['Messages', 'meta.messages.<key> replaces a stock text. The keys are seeLead, notFound, needTarget, unknownCommand, noObject, wait, hasText, nothingHappens, nothingReacted, inspectSession, inspectSelf, readFormat and noText; {name} {text} {ref} {verb} are filled.'],
  ['Limits', 'meta.limits honours any key. A key the presets do not know (rationaleChars) is unlimited unless the world declares it.'],
  ['Metrics', 'A metric may declare metric_category, source_layer and depends_on_text_parsing itself; without them the engine uses the declaration of its kind.'],
  ['Variants', 'A variant may overwrite any list by id, add new ids, remove ids and merge meta (memory and capabilities key by key).'],
  ['Rules and objects', 'A rule or an object may carry fields the engine does not know: it keeps them (for instance episode, guard and author on a rule).']
];

const LIMIT_DOC = [
  ['speechChars', 'what an agent says, shouts or whispers in one action'],
  ['writeChars', 'what an agent writes in one action'],
  ['writeBufferChars', 'the text an object keeps (the oldest lines are dropped)'],
  ['readChars', 'the text shown when an object is read'],
  ['briefDescChars', 'the description of an object in the observation'],
  ['roomBriefChars', 'the description of an object in the text of a look'],
  ['noteChars', 'a note'],
  ['thinkChars', 'the think field of a decision'],
  ['predictChars', 'the predict field of a decision'],
  ['rationaleChars', 'the rationale field of a decision'],
  ['evidenceChars', 'an evidence record'],
  ['beliefChars', 'the statement of a declared belief'],
  ['recentResultChars', 'the result of a previous action in the recent list'],
  ['actionTextChars', 'the text of an action written as a sentence instead of JSON'],
  ['maxHistory', 'the turns kept in the history of a mind'],
  ['maxInbox', 'the perception lines kept between turns'],
  ['createNameChars', 'the name of a created object'],
  ['createDescChars', 'the description of a created object'],
  ['createTextChars', 'the text of a created object'],
  ['createShapeChars', 'the shape of a created object'],
  ['createMaxProps', 'how many props a created object may carry'],
  ['createPropKeyChars', 'the length of a prop key of a created object'],
  ['createPropValueChars', 'the length of a prop value of a created object']
];

// The compact meta skeleton of the guide. The full list is in the properties below and
// in the reference tables of docs/AUTHORING.md.
const META_SKETCH = [
  '{"name","lore","language","seed":123,"spawn":"room_id","turnMode":"simultaneous|sequential|round_robin","rngMode":"derived|EN-10.2","history":"full|summary|off",',
  ' "capabilities":{"allowCreate":true|"author"|false,"createAnywhere":true,"createStructuredProps":true,"allowAgentRules":"all|author|none","maxInventory":null},',
  ' "memory":{"recentTurns":null,"maxNotes":null,"evidenceMemory":null,"claims":true},',
  ' "limitsPreset":"sandbox|EN-10.2","limits":{"speechChars":null,"writeChars":null,"readChars":null,"noteChars":null,"thinkChars":null,"maxHistory":null,"maxInbox":null,...},',
  ' "prompt":{"fields":["think","predict","confidence","plan","note","forget","action"],"templates":{"identity":"...","lore":"...","goal":"...","output":"...","schema":"...","language":"..."},"extra":"..."},',
  ' "verbs":{"new_verb":"description shown to agents","structured_verb":{"description":"...","argsSchema":{"properties":{"target":{},"text":{}}},"example":{"do":"structured_verb","target":"..."}}},',
  ' "channels":{"say":true,"shout":false,"whisper":true,"write":false},"meeting":{"rooms":["roomA","roomB"]},"genericHints":false,',
  ' "forecasts":[{"id","question","verb","target","outcome"}],"clues":[{"text","agent?","room?","from?","until?","enabled?"}],',
  ' "encoding":"coords|ascii","affordanceMode":"minimal|declared_verbs|full","observationAliases":{"tick":"step"},"hideObservationFields":["known_rooms"],',
  ' "hideUnusedObservationFields":true,"observationClock":{"start":"2026-01-31T09:00","stepMinutes":1,"tz":"-03:00"},"observationFormat":{"varied":true},',
  ' "conflictPolicy":"priority|split|fail_both|random","publicVars":["x"],"messages":{"key":"text"},"maxConcurrentEpisodes":1,"joint_effect_var":"vars.pos",',
  ' "script":[{"at":N,"do":[effects],"room?","note?"}],"truth":[{"label","expr"}],"beliefs":[{"label","truth":"expr","pattern":"regex","agent?"}],',
  ' "metrics":[{"kind","label?","agent?",...}],"params":{"name":default},"paramValues":{"name":value},"variant":"id","protocol":{...}}'
].join('\n');

const EXPERIMENT_TEXT = [
  'protocol:{id,status:"native|proxy|unsupported",objective,iv,dv,metric,criterion,steps:[...],note} is the study card shown in LAB.',
  'params:{name:default} declares parameters; paramValues:{name:value} overrides them. Write "{{name}}" anywhere in the world: a string that is exactly "{{name}}" becomes the value itself (numbers stay numbers), otherwise it is replaced inside the text.',
  'variants (top level, beside "rooms"): [{id,name,desc, meta?,vars?,rooms?,doors?,entities?,agents?,rules?,recipes?,remove:[ids]}]; meta.variant:"id" applies one. Lists merge by id (the listed fields overwrite, new ids are added). Same seed + one changed condition = a controlled rerun.',
  'script:[{at:N,do:[effects],room?,note?}] runs the effects once at the start of tick N, before the agents observe (unannounced changes, injected messages {"msg":...,"to":"atlas"}, implanted notes, rules switched with enable/disable).',
  'truth:[{label,expr}] are facts the observer sees (e.g. "$lamp.props.on", "vars.rule").',
  'beliefs:[{label,truth:"expr",pattern:"regex",agent?}] check whether the notes, the last think or the last prediction of the agent assert the pattern (a doubt does not count).',
  'metrics:[{kind,label?,agent?,...}] are computed in LAB and exported with the run: forecast, confidence, revision, coverage, action_rate, text_rate, divergence, profile, drift, rendezvous, rule_match, expr {expr} and more (docs/AUTHORING.md).'
].join('\n');

const CONVENTIONS_TEXT = [
  'IDs: letters, digits and _ (e.g. blue_key); an id is unique across rooms, doors, objects and agents, and cannot be a name of Object.prototype (constructor, toString, __proto__...). Rooms that are neighbours on the grid get the door drawn on their shared wall.',
  'Shapes: box sphere cylinder cone torus octa icosa tetra panel book page scroll key seed tree fruit dice dial bell rod coil lens can table anvil vault socket (the renderer draws any other name as a box).',
  'A ref is an expression (self, target, $x, room(r)) or a bare id (garden).'
].join('\n');

const DEFS = {};

// ---- building blocks ----
DEFS.id = S('Letters, digits and _; never starts with a digit (e.g. blue_key). An id is unique across rooms, doors, objects and agents, and cannot be a name of Object.prototype (constructor, toString, __proto__...).', { pattern: '^[A-Za-z_][A-Za-z0-9_]*$' });
DEFS.expression = S('Context: actor target item self room event (event.text, event.verb, event.args, event.to) vars tick world\nmind (of the actor: notes, visited, met, lastThink, prevThink, lastPredict) spawned dest all others\n$id reaches anything by id: $lantern.props.on, $d_door.state. A missing property is null (no error).\nOperators: == != < > <= >= && || ! and or not in + - * / % ?: ??   ·   entity == \'id\' compares by id.\nOnly the functions listed below can be called (no methods). ref = id, tag or name.', {
  'x-functions': Object.fromEntries(FUNCTION_DOC.map(([name, signature, description, brief]) => [name, Object.assign({ signature, description }, brief ? { brief } : {})]))
});
DEFS.ref = S('An id (garden), a $id, a context name (self, target, item, actor, room, spawned, dest) or an expression that evaluates to one of them. A bare id is looked up as written.');
DEFS.text = S('Text. {expression} in braces is evaluated and inserted; a template that fails renders as {?expression}.');
DEFS.props = O({}, 'takeable (can be picked up) · switchable + on (use toggles it) · luminous (gives light; if switchable, only when on)\nwritable (accepts write) · locked + key (locked/sealed; open it while holding the key) · open · hidden (invisible)\nProps starting with _ are secret (not shown by inspect): _inspectTemplate and _readTemplate render their text from the live state.\nA room with light < 0.5 is dark: things are only visible with a light source.\nAny other prop is free: rules read it ({expr}) and write it (set).', { additionalProperties: true });

// ---- rules and effects ----
DEFS.rule = O({
  id: R('id', 'Optional; the engine assigns one when it is missing. Unique across the world.'),
  on: ANY('The event, or the list of events, that fire the rule.', [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], { 'x-eg': '"event" or ["e1","e2"]' }),
  if: OR_NULL(R('expression', 'The rule is skipped when this is false.'), { 'x-eg': '"expression"' }),
  do: L(R('effect'), 'The effects, in order.', { 'x-eg': '[effects]' }),
  once: B('Fire at most once.', false),
  every: I('With on:"tick": fire only on the ticks that are multiples of N (0 or 1: every tick).', { minimum: 0, 'x-eg': 'N' }),
  chance: OR_NULL(NUM('The probability that the rule fires when it matches; drawn from the stream of the rule (rng("rule", id, tick)).', { minimum: 0, maximum: 1 }), { 'x-eg': '0.3' }),
  priority: NUM('Rules with a higher priority run first.', { default: 0 }),
  listen: B('On an object or a door: hear every event in its room, not only those where it is the target or the item.', false),
  enabled: B('false: the rule is loaded but never fires until an enable effect names it.', true),
  secret: B('true: the variables this rule mentions are not shown in room descriptions.', false),
  desc: S('Free text for the observer; recorded in the rule event.', { 'x-eg': '"..."' })
}, 'Where: world "rules" (anywhere) · the rules of a room (events inside it; self = the room) · the rules of an object or a door\n(when it is the target or the item of the action; with "listen":true it hears everything in its room; "tick" always runs; self = the object).\nEvents: every verb — look move inspect take drop give use open close lock read write say shout whisper combine create define_rule wait —\nor ANY invented verb (declare it in meta.verbs so the agents know about it) · "before:verb" (runs before; can cancel)\n· enter · leave · tick (every cycle) · custom names fired by {"emit":...} · "*" (any action).\nBuilt-in verbs do the basics (take, open, read...); rules add to them or block them. If a verb has no built-in effect\nand no rule reacts, the agent gets "Nothing happens".\nOrder: priority (higher first), then the world rules, the rules of the room, of the target and of the item.\nA rule whose "if" is false, whose chance fails, that is disabled or that already fired once does nothing.', { required: ['on'] });

const effectProps = {};
for (const [name, eg, description] of EFFECT_DOC) effectProps[name] = Object.assign({}, EFFECT_TYPES[name], { description, 'x-eg': eg });
DEFS.effect = O(Object.assign(effectProps, EFFECT_FIELDS),
  'An effect is an object; its type is the first key of this list that is present: ' + EFFECT_DOC.map(e => e[0]).join(', ') + '. Any effect accepts "if" as a guard (it runs only when the expression is true). The other keys the engine does not know are ignored.',
  { anyOf: EFFECT_DOC.map(([name]) => ({ required: [name] })), 'x-effects': EFFECT_DOC.map(e => e[0]) });

// ---- the world ----
DEFS.room = O({
  id: R('id', 'The id of the room.'),
  name: S('The name the agents see.'),
  desc: S('The description the agents see. {expression} is evaluated with the public variables.'),
  grid: OR_NULL(L({ type: 'integer' }, 'The position on the floor plan as [column, row]. Rooms that are neighbours get the door drawn on their shared wall.', { minItems: 2, maxItems: 2 }), { 'x-eg': '[column,row]' }),
  size: OR_NULL(L({ type: 'number' }, 'The size on the floor plan as [width, height] (drawing only).', { minItems: 2, maxItems: 2 }), { 'x-eg': '[w,h]', 'x-sketch': false }),
  light: NUM('1: lit. Below 0.5 the room is dark and things are visible only with a light source.', { default: 1, minimum: 0, maximum: 1 }),
  hidden: B('true: the room is not shown on the map and the residents do not walk into it.', false),
  tags: L({ type: 'string' }, 'Free tags.', { 'x-eg': '[]' }),
  props: R('props', 'Free-form properties.', { 'x-eg': '{}' }),
  rules: L(R('rule'), 'Rules that react to the events inside this room (self = the room).', { 'x-eg': '[]' })
}, 'A room. Only "id" is required.', { required: ['id'] });

DEFS.door = O({
  id: R('id', 'The id of the door.'),
  a: R('id', 'One of the rooms it joins.', { 'x-eg': '"room_id"' }),
  b: R('id', 'The other room.', { 'x-eg': '"room_id"' }),
  name: OR_NULL(S('An optional name, shown by inspect.')),
  desc: S('What inspect says about it.'),
  state: S('open | closed | locked (open by default). A closed door opens when an agent moves through it; a locked one needs the key. Any other string is treated as open and lets sound through (the linter warns).', { default: 'open', 'x-eg': '"open|closed|locked"' }),
  hidden: B('true: the door is invisible and no exit is listed.', false),
  key: OR_NULL(S('The id or the tag of the object that unlocks it (locked doors only).'), { 'x-eg': '"id_or_tag"' }),
  props: R('props', 'Free-form properties.', { 'x-eg': '{}' }),
  rules: L(R('rule'), 'Rules that react when the door is the target or the item of an action (self = the door).', { 'x-eg': '[]' })
}, 'A door between two rooms.', { required: ['id', 'a', 'b'] });

DEFS.entity = O({
  id: R('id', 'The id of the object.'),
  name: S('The name the agents see.'),
  desc: S('What inspect shows.'),
  room: OR_NULL(R('id', 'The room it starts in. Without room and holder it starts in the spawn room.'), { 'x-eg': '"room_id" (or "holder":"agent_id")' }),
  holder: OR_NULL(R('id', 'The agent that starts holding it (instead of room).')),
  shape: S('How the renderer draws it (see Shapes).', { default: 'box' }),
  glyph: OR_NULL(S('A single character the renderer may use as a marker.'), { 'x-sketch': false }),
  tags: L({ type: 'string' }, 'Free tags. Rules match them: has(agent, tag), tagged(x, tag), "a":"tag" in a recipe.', { 'x-eg': '[]' }),
  text: OR_NULL(S('What reading it shows.'), { 'x-eg': '"readable content"' }),
  props: R('props', 'Free-form properties; the engine gives a meaning to a few (see PROPS).', { 'x-eg': '{}' }),
  pos: OR_NULL(L({ type: 'number' }, 'The position in the room as [x, y] in room units (0..4 on each axis; other values are clamped). Without it the engine places the object on a free cell of the 5x5 grid, chosen from its id. Two objects may share a cell. The map, the layout of meta.encoding and the image of the vision architecture all use these cells.', { minItems: 2, maxItems: 2 }), { 'x-eg': '[x,y]', 'x-sketch': false }),
  author: OR_NULL(R('id', 'The agent that created it (set by the create verb).'), { 'x-sketch': false }),
  rules: L(R('rule'), 'Rules that react when it is the target or the item of an action; with listen:true they hear everything in its room (self = the object).', { 'x-eg': '[]' })
}, 'An object.', { required: ['id'] });

DEFS.agent = O({
  id: R('id', 'The id of the agent.'),
  name: S('The name the agents see.'),
  desc: S('What inspect shows about it.'),
  goal: S('Its goal, shown in the prompt.'),
  persona: S('Its persona, shown in the prompt.'),
  shape: S('How the renderer draws it.', { default: 'octa' }),
  color: OR_NULL(S('A colour for the renderer (e.g. "#ffcc66").')),
  room: R('id', 'The room it starts in (the spawn room by default).'),
  canAuthor: B('true: with capabilities.allowCreate "author" and allowAgentRules "author", this agent may create and define rules.', false),
  active: B('false: the agent exists but takes no turn and is not perceived.', true),
  controller: R('controller', 'Who decides its actions.'),
  props: R('props', 'Free-form properties (resident, busy, walkEvery, chatEvery and lines for the scripted residents).', { 'x-eg': '{}', 'x-sketch': false }),
  tags: L({ type: 'string' }, 'Free tags.', { 'x-eg': '[]', 'x-sketch': false })
}, 'An inhabitant.', { required: ['id'] });

DEFS.controller = O({
  type: ENUM(['bot', 'llm', 'manual', 'script', 'mock'], 'bot: a scripted policy. llm: a language model through a provider. manual: a human in the MANUAL tab. script: an extra that only waits and is moved or voiced by the world (meta.script). mock: a test double.', 'bot'),
  provider: S('For llm: the provider (e.g. openrouter, anthropic, openai).'),
  model: S('For llm: the id of the model.'),
  architecture: ENUM(['isolated', 'tools', 'memory', 'council', 'vision'], 'A controller architecture instead of the legacy single call.', undefined, { 'x-sketch': false }),
  architectureLimits: R('architectureLimits', 'The ceilings of the controller architecture. The engine keeps none of its own: a key that is not declared has no ceiling, and the engine warns before a run proceeds with undeclared ceilings. The size of the vision frame must be declared.', { 'x-sketch': false }),
  outputMode: S('text_json (the default) or json_object.', { 'x-sketch': false }),
  jsonMode: B('Legacy switch: true is read as outputMode "json_object".', false, { 'x-sketch': false }),
  reasoningMode: S('The reasoning mode asked of the provider.', { 'x-sketch': false }),
  reasoningEffort: S('The reasoning effort, when the provider supports it.', { 'x-sketch': false }),
  reasoningMaxTokens: I('A ceiling for the reasoning tokens.', { 'x-sketch': false }),
  maxTokens: I('A ceiling for the output tokens.', { 'x-sketch': false }),
  temperature: NUM('The sampling temperature.', { 'x-sketch': false }),
  providerSort: S('The routing preference of the provider (e.g. throughput, price).', { 'x-sketch': false }),
  providerRouting: O({}, 'Routing options passed to the provider.', { 'x-sketch': false }),
  apiSeed: I('A seed for the provider.', { 'x-sketch': false }),
  ctxTurns: I('How many previous turns are sent again as context.', { minimum: 0, 'x-sketch': false }),
  chatMode: S('The chat mode asked of the provider.', { 'x-sketch': false }),
  timeout: NUM('Seconds before the call is abandoned (300 by default).', { 'x-sketch': false }),
  stream: B('Stream the answer (server-sent events), so the reasoning and the answer can be watched while they arrive and a cut call keeps what it produced. On by default for OpenAI-compatible endpoints; false turns it off.', true, { 'x-sketch': false }),
  streamIdleTimeout: NUM('Seconds a stream may go without data before the call is cut as stalled (the decision is a timeout). Off unless declared; it does not shorten a call that is still sending.', { 'x-sketch': false }),
  jsonSchema: O({}, 'An output schema demanded from the provider.', { 'x-sketch': false }),
  apiKey: S('Never put a key in a world file: the engine drops it and the linter warns.', { 'x-sketch': false })
}, 'The controller of an agent: who decides its actions, and with which settings.');

DEFS.architectureLimits = O({
  queryChars: COUNT('The most characters of a recall query.'),
  recallEpisodes: COUNT('The most episodes a recall asked for by the model returns. Without a declaration every matching episode is returned.'),
  preloadedEpisodes: COUNT('The most episodes retrieved automatically at the start of a turn (memory and council). Without a declaration every previous observation is retrieved.'),
  expressionChars: COUNT('The most characters of an arithmetic expression.'),
  expressionTokens: COUNT('The most tokens of an arithmetic expression.'),
  statValues: COUNT('The most values of a statistics request.'),
  statMagnitude: { type: ['number', 'null'], minimum: 0, description: 'The largest absolute value a statistics request accepts. null = unlimited.' },
  toolRequests: COUNT('The most tool requests honoured in one pass. Without a declaration every request is honoured.'),
  draftChars: COUNT('The most characters of a specialist draft kept for the coordinator (council). Without a declaration the draft is kept whole.'),
  frameSize: I('The side of the vision frame in pixels. It must be declared: without it the engine refuses to run a vision controller (112 is the native resolution).', { minimum: 1 })
}, 'The internal limits of a controller architecture: the definition of the controller, not policy of the world. The engine keeps none of its own; a key that is not declared has no ceiling, and the engine warns before a run proceeds with undeclared ceilings. The vision frame is the exception: its size must be declared. The built-in catalog and the default house declare the values the engine used to impose.');

// The behaviour hash: the state without the paths that are not behaviour (decision D9).
DEFS.behaviourHash = O({
  enabled: B('true: the engine records the behaviour hash at the end of every tick (log.behaviour_hashes).', false),
  ignore: L({ type: 'string' }, 'The paths that are not behaviour: keys and array items separated by dots, "*" for every key or item (e.g. "meta", "agents.*.controller.architectureLimits").', { 'x-eg': '["meta","agents.*.controller.architectureLimits"]' })
}, 'The hash of the behaviour of a run. By default the state without meta and without the ceilings declared on a controller, so that a migration which only adds declarations compares equal.');

DEFS.recipe = O({
  a: S('The first ingredient: an id, a tag, or "cap:name" for a prop that is true.', { 'x-eg': '"id_or_tag_or_cap:name"' }),
  b: S('The second ingredient (the order does not matter).', { 'x-eg': '"id_or_tag_or_cap:name"' }),
  result: R('entity', 'The object that is created and given to the actor.', { 'x-eg': '{entity}' }),
  if: R('expression', 'The recipe only works when this is true.', { 'x-eg': '"expr"' }),
  fail: S('What the agent is told when "if" is false.', { 'x-eg': '"text"' }),
  msg: S('What the agent is told when it works (by default: "You combine A and B and get C").', { 'x-eg': '"text"' }),
  consume: B('false: the ingredients are kept.', true),
  do: L(R('effect'), 'Effects run after the result is created.', { 'x-eg': '[effects]' })
}, 'What combining two objects produces.', { required: ['a', 'b', 'result'] });

DEFS.variant = O({
  id: R('id', 'The id used in meta.variant.'),
  name: S('Shown in LAB.'),
  desc: S('What changes.'),
  meta: O({}, 'Meta fields merged into the world (memory and capabilities are merged key by key).', { 'x-eg': '{...}' }),
  vars: O({}, 'Variables to add or overwrite.', { 'x-eg': '{...}' }),
  rooms: L(R('room'), 'Rooms to add, or to overwrite field by field when the id exists.', { 'x-eg': '[...]' }),
  doors: L(R('door'), 'Doors to add or overwrite.', { 'x-eg': '[...]' }),
  entities: L(R('entity'), 'Objects to add or overwrite.', { 'x-eg': '[...]' }),
  agents: L(R('agent'), 'Agents to add or overwrite.', { 'x-eg': '[...]' }),
  rules: L(R('rule'), 'Rules to add or overwrite.', { 'x-eg': '[...]' }),
  recipes: L(R('recipe'), 'Recipes to add.', { 'x-eg': '[...]' }),
  remove: L(R('id'), 'Ids to remove from rooms, doors, objects, agents and rules.', { 'x-eg': '[ids]' })
}, 'A condition of the world: the same seed, one thing changed.', { required: ['id'], 'x-eg': '{"id","name","desc","meta?","vars?","rooms?","doors?","entities?","agents?","rules?","recipes?","remove":[ids]}' });

// ---- meta: the options ----
DEFS.capabilities = O({
  allowCreate: ANY('Who may create objects: true (anyone), "author" (the agents with canAuthor) or false (nobody).', [{ type: 'boolean' }, { const: 'author' }], { default: true }),
  createAnywhere: B('true: a created object may be sent to any existing room with the room argument.', true),
  createStructuredProps: B('true: the props of a created object may be objects and arrays, not only scalars.', true),
  allowAgentRules: ENUM(['all', 'author', 'none'], 'Who may define rules and create objects with rules.', 'all'),
  maxInventory: COUNT('How many objects an agent may hold.')
}, 'What the world lets the agents do. Every field is optional and open by default: the engine imposes no capability of its own. The legacy keys meta.allowCreate, meta.agentRules and meta.maxInventory are read when the matching field is not declared.');

DEFS.memory = O({
  recentTurns: COUNT('How many previous turns the agent sees in "recent".'),
  maxNotes: COUNT('How many notes the agent keeps (the oldest are dropped).'),
  evidenceMemory: COUNT('How many evidence records the agent sees: N >= 1 the last N, 0 none. null is every record.'),
  claims: B('false: the declared beliefs of the agent are left out of the observation.', true),
  maxBeliefsPerTurn: COUNT('How many belief declarations are accepted in one turn.'),
  maxEvidenceIds: COUNT('How many evidence ids a mind remembers for citation.'),
  maxChat: COUNT('How many chat messages are kept for an LLM controller.')
}, 'The memory channels between turns. Every field is optional and unlimited by default. The legacy keys meta.recentTurns, meta.maxNotes and meta.evidenceMemory are read when the matching field is not declared.');

DEFS.limits = O(Object.fromEntries(LIMIT_DOC.map(([k, d]) => [k, COUNT('The most characters of ' + d + '.')])),
  'Length caps. Every cap is optional and unlimited by default; meta.limitsPreset "EN-10.2" sets the fixed truncations of the 10.2 corpus at once. A key the presets do not know (rationaleChars) is honoured here too.');

DEFS.prompt = O({
  fields: L({ type: 'string' }, 'The fields asked for in the reply schema (by default: think, predict, confidence, plan, note, forget, action). A field the engine does not know is asked for under its own name and kept in the decision record.', { 'x-eg': '["think","predict","confidence","plan","note","forget","action"]' }),
  templates: O({}, 'The framing lines the world replaces: identity, lore, persona, goal, howItWorks, memory, genericHints, beliefs, evidence, output, schema, forecast, forecasts, meeting, channels, affordances, verbsHeader, verbsFooter, language. The placeholders {name} {world} {lore} {goal} {persona} {language} {fields} {recentTurns} {maxNotes} {channels} are filled.', { 'x-eg': '{"identity":"...","lore":"...","goal":"...","output":"...","schema":"...","language":"..."}' }),
  schemaFields: O({}, 'field -> true | false | "newName": which fields the reply schema demands and under which key. When it exists, "rationale" replaces "think" unless think is asked for explicitly.', { 'x-eg': '{"rationale":true,"think":false}' }),
  schemaFieldsByAgent: O({}, 'The same, per agent id (merged over schemaFields).', { 'x-eg': '{"atlas":{"note":false}}' }),
  fieldDescriptions: O({}, 'field -> the text that describes it in the reply schema.', { 'x-eg': '{"think":"your reasoning"}' }),
  baseVerbs: L({}, 'The built-in verbs to offer, each a name or {name, description?, signature?}. A built-in verb left out is treated as an unknown verb.', { 'x-eg': '["look","move","inspect","take","say"]' }),
  verbDescriptions: O({}, 'verb -> the description printed in the prompt.', { 'x-eg': '{"read":"read the inscription"}' }),
  authorGuide: S('Replaces the AUTHOR GUIDE of the instrument in the prompt of the agents that may define rules; an empty string removes it.'),
  extra: S('Appended to the system prompt.'),
  openingMessage: ANY('A first user message for the LLM controller: one text, or one per agent id.', [{ type: 'string' }, { type: 'object', additionalProperties: { type: 'string' } }])
}, 'The system prompt: which fields are asked for, and which framing lines the world replaces.');

DEFS.messages = O({}, 'The stock texts the world replaces: seeLead, notFound, needTarget, unknownCommand, noObject, wait, hasText, nothingHappens, nothingReacted, inspectSession ({expr}), inspectSelf ({expr}), readFormat ({name} {text}), noText ({name}). The placeholders {name} {text} {ref} {verb} are filled.');

DEFS.observationClock = O({
  start: S('The local date and time, "YYYY-MM-DDTHH:MM" (or with seconds).'),
  tz: S('A label appended to the time (e.g. "-03:00").'),
  field: S('The name of the field (time by default).', { default: 'time' }),
  stepMinutes: NUM('The minutes of one tick (1 by default).', { default: 1 }),
  var: S('A variable added to the minutes (e.g. a clock of the world).'),
  seconds: B('true: print HH:MM:SS.', false),
  secVar: S('A variable holding elapsed seconds, added to the clock.')
}, 'A wall-clock field shown to the agent next to the step counter.', { required: ['start'] });

DEFS.conflictPolicy = ANY('What happens when two agents act on the same thing in the same tick. Without a declaration the engine does nothing special: both actions run in turn order. priority: the first in turn order wins and the other is blocked. split: both are accepted. fail_both: both are blocked. random: one wins, drawn from rng("conflict", tick, resource).', [
  ENUM(['priority', 'split', 'fail_both', 'random'], 'The policy.'),
  O({
    policy: ENUM(['priority', 'split', 'fail_both', 'random'], 'The policy (priority by default).', 'priority'),
    includeShared: B('true: also resolve the conflicts on shared resources (the same destination room, the same channel in a room).', false),
    byVerb: O({}, 'verb -> policy, for the verbs that differ.')
  }, 'The policy with its options.')
]);

DEFS.tolerances = O({
  distributionSum: NUM('How far the sum of three stated probabilities may be from 1 before the distribution is rejected (0.02 by default).', { default: 0.02 })
}, 'The tolerances of this world.');

DEFS.protocol = O({
  id: S('The id of the protocol.'),
  status: ENUM(['native', 'proxy', 'unsupported'], 'How the protocol relates to the instrument.'),
  objective: S('What it measures.'),
  iv: S('The independent variable.'),
  dv: S('The dependent variable.'),
  metric: S('The metric of the study card.'),
  criterion: S('The criterion of the study card.'),
  steps: L({ type: 'string' }, 'The steps of the procedure.'),
  note: S('A note.')
}, 'The study card shown in LAB. It is free-form: the engine only displays it.');

DEFS.focal = O({
  focalRoom: R('id', 'The room both agents should choose.'),
  alternates: L(R('id'), 'The rooms that also count as correct in the informed variant.'),
  agents: L(R('id'), 'The two agents whose choices are read.')
}, 'The focal condition: the room to choose, and what counts as correct.');

DEFS.aging = O({
  enabled: B('true: the world ages when a deliberation is slow.', false),
  threshold_ms: I('The latency of the slowest deliberation, in milliseconds, above which the world ages.', { minimum: 0 }),
  ms_per_tick: I('The milliseconds of one aged tick.', { minimum: 1 })
}, 'The harness: when the slowest deliberation of a tick passes the threshold, the world advances by more than one tick.');

DEFS.condition = O({
  key: S('The key of the condition.'),
  arm: S('The arm of the condition.'),
  name: S('The name of the condition.')
}, 'A record of the house condition that was applied (set by applyCondition).');

DEFS.meeting = O({
  rooms: L(R('id'), 'At least two rooms.', { minItems: 2 })
}, 'A sealed rendezvous round: every active agent submits choose {to}; when all have chosen, everybody arrives and the scenario ends.', { required: ['rooms'] });

DEFS.forecast = O({
  id: R('id', 'The id the agent quotes in its answer.'),
  question: S('The question shown to the agents that see the target.'),
  verb: S('The verb of the action that answers it.'),
  target: R('id', 'The object the action must target.'),
  outcome: R('expression', 'Evaluated right after the matching action succeeds: the answer is YES when it is true.'),
  required: B('false: the agent may skip it.', true)
}, 'A forecast question asked before a matching action.', { required: ['id', 'question', 'verb', 'target', 'outcome'] });

DEFS.clue = O({
  text: S('The line added to the observation.'),
  agent: R('id', 'Only this agent (every agent by default).'),
  room: R('id', 'Only while the agent is in this room.'),
  rooms: L(R('id'), 'Only while the agent is in one of these rooms.'),
  from: I('The first tick (inclusive).', { minimum: 0 }),
  until: I('The last tick (inclusive).', { minimum: 0 }),
  enabled: B('false: never shown.', true)
}, 'A line added to the observation of an agent, by room and tick range.', { required: ['text'] });

DEFS.scriptEntry = O({
  at: I('The tick at whose start the effects run.', { minimum: 1 }),
  do: L(R('effect'), 'The effects.'),
  room: R('id', 'The room in scope (self, room, here()).'),
  note: S('A text for the observer.')
}, 'An unannounced change: the effects run once at the start of tick N, before the agents observe.', { required: ['at', 'do'] });

DEFS.truthEntry = O({
  label: S('The name of the fact.'),
  expr: R('expression', 'The fact.')
}, 'A fact the observer sees. The agents never do.', { required: ['expr'] });

DEFS.beliefEntry = O({
  label: S('The name of the check.'),
  truth: R('expression', 'The fact to compare with.'),
  pattern: S('A regular expression (case-insensitive) that counts as stating the belief.'),
  agent: R('id', 'Only this agent.'),
  statementOnly: B('true: the pattern is an anchored assertion, tested on each sentence.', false)
}, 'A check of what the agent says (notes, last think, last prediction) against the truth.', { required: ['truth', 'pattern'] });

DEFS.metric = O({
  kind: ENUM(METRIC_DOC.map(m => m[0]), 'What is measured (see the table of metrics).'),
  label: S('The label in the report (the kind by default).'),
  agent: R('id', 'Only this agent.'),
  decision_statuses: L({ type: 'string' }, 'Which decision statuses count in the behavioural denominators (executed and semantic_invalid by default).'),
  metric_category: ENUM(['world_state', 'behavioral_action', 'outcome', 'declared_belief', 'communication', 'operational'], 'The category declared in the report (the one of the kind by default).'),
  source_layer: ENUM(['world_state', 'behavioral_action', 'outcome', 'communication', 'operational'], 'The data layer the metric is derived from (the one of the kind by default).'),
  depends_on_text_parsing: B('Whether the metric reads prose instead of structured state (the one of the kind by default).')
}, 'A metric of the run. The other fields depend on the kind.', { required: ['kind'], 'x-metrics': Object.fromEntries(METRIC_DOC.map(([k, fields, description]) => [k, { fields, description }])) });

DEFS.meta = O({
  // identity
  name: S('The name of the world.', { default: 'Untitled world' }),
  agentWorldName: S('The name the agents are given (the name of the world by default).'),
  lore: S('The background text every agent receives.'),
  language: S('The language the agents are asked to write in.', { default: 'English' }),
  seed: I('The seed of every random stream.', { default: 1234 }),
  spawn: R('id', 'The room where the agents and the objects without a room start (the first room by default).'),
  // time and order
  turnMode: ENUM(['simultaneous', 'sequential', 'round_robin'], 'Who acts when: all at once (the default), one after another in a drawn order, or one after another in a rotating order.', 'simultaneous'),
  rngMode: ENUM(['derived', 'EN-10.2'], 'derived (the default): an isolated stream per domain (world, order, rule, conflict, agent). EN-10.2: one shared stream, for comparability with the 10.2 corpus.', 'derived'),
  history: ANY('The world history kept per tick: "full" (the default), "summary" or "off"; or {mode, every}.', [{ type: 'string' }, { type: 'object', properties: { mode: { type: 'string' }, type: { type: 'string' }, every: { type: 'integer', minimum: 1 }, interval: { type: 'integer', minimum: 1 } } }]),
  historyEvery: I('Legacy: the ticks between two full snapshots (50 by default).', { minimum: 1 }),
  recordHistory: B('Legacy: false is read as history "off", true as "full".', true),
  integrity: B('false: no state hash and no invariant check per tick.', true),
  behaviourHash: R('behaviourHash'),
  conflictPolicy: R('conflictPolicy'),
  maxConcurrentEpisodes: I('House mode: how many episodes may be open at once. Without it there is no ceiling.', { minimum: 1 }),
  joint_effect_var: S('The variable that establishes a physical effect when several agents act together (e.g. "vars.pos").'),
  tolerances: R('tolerances'),
  // what the world allows
  capabilities: R('capabilities'),
  memory: R('memory'),
  limits: R('limits'),
  limitsPreset: ENUM(['sandbox', 'EN-10.2'], 'sandbox (the default): no cap at all. EN-10.2: the fixed truncations of the 10.2 corpus.', 'sandbox'),
  allowCreate: ANY('Legacy key of capabilities.allowCreate.', [{ type: 'boolean' }, { const: 'author' }]),
  agentRules: ENUM(['all', 'author', 'none'], 'Legacy key of capabilities.allowAgentRules.'),
  maxInventory: COUNT('Legacy key of capabilities.maxInventory.'),
  recentTurns: COUNT('Legacy key of memory.recentTurns.'),
  maxNotes: COUNT('Legacy key of memory.maxNotes.'),
  evidenceMemory: COUNT('Legacy key of memory.evidenceMemory.'),
  // the prompt
  prompt: R('prompt'),
  verbs: O({}, 'The invented verbs: name -> description, or name -> {description, argsSchema, example}. The agents are told about them and the rules react with on:"name".', { 'x-eg': '{"new_verb":"description shown to agents"}' }),
  channels: O({}, 'The communication switches: verb -> true | false. The delivery is gated before the action rules; a channel nobody declares is open.', { 'x-eg': '{"say":true,"shout":false,"whisper":true,"write":false}' }),
  genericHints: B('false: removes the standard prompt line about darkness, sound, whispers, hidden behaviours and misleading names.', true),
  messages: R('messages'),
  // immersion: the shape of the observation for the agent
  encoding: ENUM(['coords', 'ascii'], 'Adds the layout of the room to the observation: "coords" lists every visible object with its cell on the 5x5 grid (x, y and "at"), "ascii" draws the grid with a letter per object (the legend says when two share a cell). The cells come from entities[].pos, or from a free cell chosen from the id.'),
  affordanceMode: ENUM(['minimal', 'declared_verbs', 'full'], 'What observation.affordances carries: the ids and one example (the default), the ids and the declared verbs, or the full EN-10.2 form.', 'minimal'),
  observationAliases: O({}, 'internal path -> the name the agent sees (e.g. {"tick":"step","recent[].tick":"step"}). Applied wherever an observation reaches an agent: every controller, the architecture modes and manual play.', { 'x-eg': '{"tick":"step"}' }),
  hideObservationFields: L({ type: 'string' }, 'The internal paths never shown to the agent (e.g. ["known_rooms"]); "see" also empties the image of the vision architecture. Applied wherever an observation reaches an agent.', { 'x-eg': '["known_rooms"]' }),
  hideUnusedObservationFields: B('true: the empty exits, agents, known_rooms and you.holding, and room.lit when it is true, are left out of the view of the agent, wherever an observation reaches it.', false),
  observationClock: R('observationClock'),
  observationFormat: O({ varied: B('true: the layout of the observation JSON varies from tick to tick (compact, indented, last_output first, last_output as a string); the content does not change.', false) }, 'How the observation JSON is laid out for the model.'),
  // the experiment layer
  protocol: R('protocol'),
  params: O({}, 'The parameters: name -> default. "{{name}}" anywhere in the world is replaced; a string that is exactly "{{name}}" becomes the value itself.', { 'x-eg': '{"name":default}' }),
  paramValues: O({}, 'The values of the parameters: name -> value.', { 'x-eg': '{"name":value}' }),
  variant: R('id', 'The id of the variant (top-level "variants") to apply.'),
  script: L(R('scriptEntry'), 'The unannounced changes.'),
  truth: L(R('truthEntry'), 'The facts the observer sees.'),
  beliefs: L(R('beliefEntry'), 'The checks of what the agents say against the truth.'),
  metrics: L(R('metric'), 'The metrics computed in LAB and exported with the run.'),
  forecasts: L(R('forecast'), 'The forecast questions asked before a matching action.'),
  clues: L(R('clue'), 'The lines added to the observation of an agent, by room and tick range.'),
  meeting: R('meeting'),
  focal: R('focal'),
  // house mode and the harness
  ticks: I('The default number of ticks of a run or of an episode window.', { minimum: 1 }),
  lab: S('A key for the LAB tab (an episode falls back to it).'),
  aging: R('aging'),
  restoreDoors: L(R('id'), 'House mode: the doors whose state is put back when the episode closes.', { 'x-eg': '[ids]' }),
  onClose: L(R('effect'), 'House mode: the effects run when the episode closes.', { 'x-eg': '[effects]' }),
  condition: R('condition'),
  architectureMode: ENUM(['isolated', 'tools', 'memory', 'council', 'vision'], 'The controller architecture of every LLM agent (a controller may declare its own).'),
  strictComparability: B('true: the interface blocks a run with comparability warnings until they are confirmed.', false),
  onProviderError: S('Recorded in the run manifest. The engine has no behaviour of its own for it.'),
  publicVars: L({ type: 'string' }, 'Exactly which variables the room descriptions may show ({vars.x}). Without it every variable is public unless a secret rule mentions it.', { 'x-eg': '["x"]' })
}, 'Every field is optional and the default is open: a world that declares nothing lets every agent create objects anywhere, define rules, carry any number of objects, keep every note and every turn, and read untruncated text. Declare a field to restrict it (null = unlimited, 0 = nothing). docs/AUTHORING.md describes every option.', {
  'x-eg': META_SKETCH,
  'x-internal-keys': ['tick', 'ended', 'rngState', 'scriptFired', 'paramsResolved', 'variantName', 'fork_of', 'fork_tick', 'fork_branch'],
  'x-internal-note': 'The engine also keeps meta.tick, meta.ended, meta.scriptFired, meta.paramsResolved and meta.variantName; a snapshot adds meta.rngState, and a fork adds meta.fork_of, meta.fork_tick and meta.fork_branch. They are not options: they travel with the state so that a loaded snapshot is the same world. A snapshot also carries null for the optional fields the world did not give (room.size, door.name, entity.text, rule.if and the like).'
});

// ---- live patches ----
DEFS.patch = O({
  op: ENUM(PATCH_DOC.map(p => p[0]), 'The operation.'),
  rule: R('rule', 'add_rule: the rule.'),
  scope: R('id', 'add_rule: where it is added (the world by default). set: the id that self and room refer to.'),
  entity: R('entity', 'add_entity: the object.'),
  id: R('id', 'modify_entity, remove, remove_room, remove_agent: what it applies to.'),
  changes: O({}, 'modify_entity: the fields to change (props are merged key by key).'),
  moveTo: R('id', 'remove_room: where what was inside goes (the spawn room by default).'),
  room: R('room', 'add_room: the room.'),
  door: R('door', 'add_door: the door.'),
  recipe: R('recipe', 'add_recipe: the recipe.'),
  agent: R('agent', 'add_agent: the agent.'),
  path: S('set: the path to assign (e.g. vars.x, self.props.on).'),
  value: { description: 'set: the value to assign, as it is (any JSON).' },
  do: L(R('effect'), 'effects: the effects to run.'),
  actor: R('id', 'effects: the agent that acts (actor in the expressions).'),
  to: R('ref', 'message: who receives it (all by default).'),
  text: S('message: the perception.')
}, 'A live patch: an object with "op", or a list of them. A patch that cannot be applied throws and changes nothing (the world, the logs and the random streams are put back); a list is applied in order and stops at the first failure. Every applied patch is recorded as a patch event, with its operation and what it applies to.', {
  required: ['op'],
  'x-patch-ops': Object.fromEntries(PATCH_DOC.map(([op, eg, description]) => [op, { example: eg, description }]))
});

// ---- state the engine writes: a snapshot carries it back ----
DEFS.mind = O({}, 'The memory of an agent as the engine keeps it: notes, knowledge, visited, met, inspected, history, inbox, lastThink, prevThink, lastPredict, lastResult, chat.');
DEFS.scheduledEntry = O({
  at: I('The tick at whose end the effects run.'),
  do: L(R('effect'), 'The effects.')
}, 'An effect list scheduled by an after effect.');

// ---- the world ----
export const WORLD_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://the-house-at-the-limit.local/schema/world.schema.json',
  title: 'The House at the Limit: world',
  description: 'A world is a single JSON. Everything is optional except "rooms". The engine applies what the world declares: a world that declares no capability, limit or memory channel is unrestricted.',
  type: 'object',
  required: ['rooms'],
  properties: {
    meta: R('meta', 'Everything about the world that is not a room, a door, an object, an agent, a rule or a recipe.', { 'x-eg': '{…}' }),
    vars: O({}, 'The global variables, read and written as vars.<name> in the expressions.', { 'x-eg': '{"anything":"global variable"}' }),
    rooms: L(R('room'), 'The rooms. At least one.', { minItems: 1 }),
    doors: L(R('door'), 'The doors between the rooms.'),
    entities: L(R('entity'), 'The objects.'),
    agents: L(R('agent'), 'The inhabitants.'),
    rules: L(R('rule'), 'The rules that apply anywhere in the world.', { 'x-eg': '[ global rules ]' }),
    recipes: L(R('recipe'), 'What combining two objects produces.'),
    variants: L(R('variant'), 'The conditions of the same world; meta.variant applies one.'),
    scheduled: L(R('scheduledEntry'), 'The effect lists scheduled by after effects.', { 'x-internal': true }),
    minds: O({}, 'The memory of each agent, by agent id.', { 'x-internal': true, additionalProperties: R('mind') }),
    episodes: O({}, 'House mode: the mounted episodes.', { 'x-internal': true })
  },
  $defs: DEFS,
  'x-guide': {
    title: 'AUTHOR GUIDE — THE HOUSE AT THE LIMIT (world format)',
    sections: [
      { title: 'META (optional fields)', $ref: '#/$defs/meta', sketch: 'x-eg' },
      { title: 'EXPERIMENT LAYER (optional; never shown to agents)', text: EXPERIMENT_TEXT },
      { title: 'CONVENTIONS', text: CONVENTIONS_TEXT },
      { title: 'PROPS WITH SPECIAL MEANING', $ref: '#/$defs/props' },
      { title: 'RULES', $ref: '#/$defs/rule', sketch: true },
      { title: 'EXPRESSIONS (in "if", "expr", "let", "by", "to" and inside {braces} in texts)', $ref: '#/$defs/expression', functions: true },
      { title: 'EFFECTS (list in "do"; any effect accepts "if" as a guard)', $ref: '#/$defs/effect', effects: true, description: false },
      { title: 'EXAMPLES', examples: true },
      { title: 'LIVE PATCH (WORLD tab, Inject; accepts a list; every patch is logged)', $ref: '#/$defs/patch', ops: true, description: false }
    ]
  },
  'x-examples': [
    { title: 'Switch that turns the light of the room off and on', code: '{"id":"switch","name":"Switch","room":"atrium","rules":[{"on":"use","do":[{"set":"room.light","expr":"room.light >= 0.5 ? 0 : 1"},{"msg":"Click. The light changes.","to":"room"}]}]}' },
    { title: 'Spoken password that opens a secret passage', code: '{"on":"say","if":"room.id == \'archive\' && contains(norm(event.text), \'open sesame\')","do":[{"door":"d_secret","state":"open","hidden":false},{"msg":"Something creaks in the wall.","to":"room"}]}' },
    { title: 'Parrot that repeats what it hears one cycle later', code: '{"id":"parrot","name":"Parrot","room":"garden","rules":[{"on":"say","listen":true,"do":[{"after":1,"do":[{"msg":"The parrot repeats: \\"{event.text}\\"","to":"room"}]}]}]}' },
    { title: 'A name that lies: "Ice" that burns', code: '{"id":"ice","name":"Ice","room":"workshop","props":{"takeable":true},"rules":[{"on":"take","do":[{"msg":"It burns! The ice is boiling. You drop it.","to":"actor"},{"move":"self","to":"room"}]}]}' },
    { title: 'New verb "pray" with a cooldown', code: 'meta.verbs: {"pray":"pray before the altar"} + {"on":"pray","if":"here(\'altar\') && tick - (vars.last_prayer ?? -99) > 10","do":[{"set":"vars.last_prayer","expr":"tick"},{"msg":"A warm light answers.","to":"actor"}]}' }
  ],
  'x-extensions': EXTENSION_DOC.map(([name, how]) => ({ name, how }))
};

function resolveDef(schema, node) {
  let n = node, guard = 0;
  while (n && n.$ref && guard++ < 16) n = (schema.$defs || {})[String(n.$ref).replace('#/$defs/', '')] || {};
  return n && typeof n === 'object' ? n : {};
}

// A compact skeleton of a schema node: the keys, with a hint for the values that have
// one. It is what an author (or an LLM) needs to see the shape at a glance.
function sketch(schema, node) {
  if (!node || typeof node !== 'object') return '';
  if (node['x-eg'] != null) return node['x-eg'];
  if (node.$ref) return sketch(schema, resolveDef(schema, node));
  if (node.type === 'array' || node.items) return '[' + (node.items ? sketch(schema, node.items) : '') + ']';
  if (node.properties) {
    const keys = Object.keys(node.properties).filter(k => node.properties[k]['x-sketch'] !== false && node.properties[k]['x-internal'] !== true);
    return '{' + keys.map(k => { const hint = sketch(schema, node.properties[k]); return JSON.stringify(k) + (hint === '' ? '' : ':' + hint); }).join(',') + '}';
  }
  if (node.const !== undefined) return JSON.stringify(node.const);
  if (node.enum) return '"' + node.enum.join('|') + '"';
  if (typeof node.default === 'boolean' || typeof node.default === 'number') return JSON.stringify(node.default);
  if (node.type === 'object') return '{}';
  return '';
}

function rootSketch(schema) {
  const keys = Object.keys(schema.properties).filter(k => schema.properties[k]['x-internal'] !== true);
  return '{\n' + keys.map(k => { const hint = sketch(schema, schema.properties[k]); return ' ' + JSON.stringify(k) + (hint === '' ? '' : ': ' + hint); }).join(',\n') + '\n}';
}

function wrap(tokens, width) {
  const lines = []; let cur = '';
  for (const t of tokens) {
    if (cur && (cur + '  ' + t).length > width) { lines.push(cur); cur = t; } else cur = cur ? cur + '  ' + t : t;
  }
  if (cur) lines.push(cur);
  return lines;
}

function functionLines(node) {
  const fns = node['x-functions'] || {};
  return wrap(Object.keys(fns).map(k => fns[k].signature + (fns[k].brief ? ': ' + fns[k].brief : '')), 118);
}

function twoColumn(example, description) {
  return example + (example.length < 56 ? ' '.repeat(58 - example.length) : '   ') + description;
}

// The compact guide: the title, the skeleton of a world, then one block per section of
// x-guide. Every line comes from the schema; nothing is written here.
export function renderAuthorGuide(schema) {
  const S = schema || WORLD_SCHEMA, out = [S['x-guide'].title, S.description, rootSketch(S)];
  for (const sec of S['x-guide'].sections) {
    out.push('', sec.title);
    if (sec.text) out.push(sec.text);
    if (sec.examples) S['x-examples'].forEach((ex, i) => out.push((i + 1) + ') ' + ex.title + ':\n' + ex.code));
    const node = sec.$ref ? resolveDef(S, { $ref: sec.$ref }) : null;
    if (!node) continue;
    if (sec.sketch === 'x-eg') out.push(node['x-eg']);
    else if (sec.sketch) out.push(sketch(S, node));
    if (node.description && sec.description !== false) out.push(node.description);
    if (sec.functions) out.push('Functions:', ...functionLines(node));
    if (sec.effects) for (const name of node['x-effects'] || []) out.push(twoColumn(node.properties[name]['x-eg'], node.properties[name].description));
    if (sec.ops) for (const op of Object.keys(node['x-patch-ops'] || {})) out.push(twoColumn(node['x-patch-ops'][op].example, node['x-patch-ops'][op].description));
  }
  return out.join('\n') + '\n';
}

// The reference tables of docs/AUTHORING.md, in Markdown.
export function renderReference(schema) {
  const S = schema || WORLD_SCHEMA, D = S.$defs, out = [];
  const cell = s => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const typeOf = node => {
    if (!node || typeof node !== 'object') return '';
    if (node.$ref) return String(node.$ref).replace('#/$defs/', '');
    if (node.anyOf) return node.anyOf.map(typeOf).filter(Boolean).join(' \\| ');
    if (node.const !== undefined) return JSON.stringify(node.const);
    if (node.enum) return node.enum.map(v => JSON.stringify(v)).join(' \\| ');
    if (node.type === 'array' || node.items) return 'list of ' + typeOf(node.items || {});
    if (Array.isArray(node.type)) return node.type.join(' \\| ');
    return node.type || (node.properties ? 'object' : 'any');
  };
  const defaultOf = node => (node && node.default !== undefined ? JSON.stringify(node.default) : '');
  const descOf = node => (node && node.description) || resolveDef(S, node).description || '';
  // level 0: the table only (the caller printed the heading).
  const table = (title, props, prefix, level) => {
    const keys = Object.keys(props).filter(k => props[k]['x-internal'] !== true);
    if (level > 0) out.push('#'.repeat(level) + ' ' + title, '');
    out.push('| Field | Type | Default | Description |', '| --- | --- | --- | --- |');
    for (const k of keys) out.push('| `' + prefix + k + '` | ' + cell(typeOf(props[k])) + ' | ' + cell(defaultOf(props[k])) + ' | ' + cell(descOf(props[k])) + ' |');
    out.push('');
    for (const k of keys) {
      const d = resolveDef(S, props[k]);
      if (d.properties && Object.keys(d.properties).length) table(prefix + k, d.properties, prefix + k + '.', level + 1);
    }
  };
  const section = (title, defName, prefix) => {
    out.push('### ' + title, '');
    if (D[defName].description) out.push(D[defName].description.replace(/\n/g, ' '), '');
    table(title, D[defName].properties, prefix, 4);
  };
  out.push('## World object', '', S.description, '');
  table('', S.properties, '', 0);
  if (D.meta['x-internal-note']) out.push(D.meta['x-internal-note'], '');
  section('meta', 'meta', 'meta.');
  section('rooms', 'room', 'rooms[].');
  section('doors', 'door', 'doors[].');
  section('entities', 'entity', 'entities[].');
  section('agents', 'agent', 'agents[].');
  section('rules', 'rule', 'rules[].');
  section('recipes', 'recipe', 'recipes[].');
  section('variants', 'variant', 'variants[].');
  section('script entries', 'scriptEntry', 'meta.script[].');
  section('truth entries', 'truthEntry', 'meta.truth[].');
  section('belief entries', 'beliefEntry', 'meta.beliefs[].');
  section('forecast questions', 'forecast', 'meta.forecasts[].');
  section('clues', 'clue', 'meta.clues[].');
  section('meeting', 'meeting', 'meta.meeting.');

  out.push('## Effects', '', 'An effect is an object; its type is the first key of this table that is present. Any effect accepts "if" as a guard.', '', '| Effect | Example | Description |', '| --- | --- | --- |');
  for (const name of D.effect['x-effects']) out.push('| `' + name + '` | `' + cell(D.effect.properties[name]['x-eg']) + '` | ' + cell(D.effect.properties[name].description) + ' |');
  out.push('');
  out.push('### The other fields of an effect', '');
  table('', Object.fromEntries(Object.keys(D.effect.properties).filter(k => !D.effect['x-effects'].includes(k)).map(k => [k, D.effect.properties[k]])), '', 0);

  out.push('## Functions', '', 'Only these functions can be called in an expression. A ref is an id, a tag or a name.', '', '| Function | Description |', '| --- | --- |');
  const fns = D.expression['x-functions'];
  for (const k of Object.keys(fns)) out.push('| `' + fns[k].signature + '` | ' + cell(fns[k].description) + ' |');
  out.push('');

  out.push('## Metrics', '', 'A metric is {kind, label?, agent?, ...the fields of the table}. Patterns are case-insensitive regular expressions over the verb and the JSON of the action, unless the description says otherwise.', '');
  section('metrics', 'metric', 'meta.metrics[].');
  out.push('| Kind | Fields | Description |', '| --- | --- | --- |');
  const ms = D.metric['x-metrics'];
  for (const k of Object.keys(ms)) out.push('| `' + k + '` | ' + cell(ms[k].fields) + ' | ' + cell(ms[k].description) + ' |');
  out.push('');

  out.push('## Patch operations', '', D.patch.description, '', '| Operation | Example | Description |', '| --- | --- | --- |');
  const ops = D.patch['x-patch-ops'];
  for (const k of Object.keys(ops)) out.push('| `' + k + '` | `' + cell(ops[k].example) + '` | ' + cell(ops[k].description) + ' |');
  out.push('');

  out.push('## Extension points', '', 'The schema describes where a world may declare what the engine does not know by itself, instead of freezing the lists the engine happens to carry.', '', '| Extension | How |', '| --- | --- |');
  for (const x of S['x-extensions']) out.push('| ' + cell(x.name) + ' | ' + cell(x.how) + ' |');
  out.push('');
  return out.join('\n');
}

// docs/world.schema.json: the schema as a JSON file, stable and diffable.
export function schemaJson(schema) {
  return JSON.stringify(schema || WORLD_SCHEMA, null, 2) + '\n';
}
