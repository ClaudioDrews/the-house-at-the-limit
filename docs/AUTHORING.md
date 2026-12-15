# Authoring a world

A world is a single JSON object. Everything in it is optional except `rooms`:
the engine applies what the world declares, and what a world does not declare
is unrestricted. A world that declares no capability, no limit and no memory
channel lets every agent create objects, define rules, write as much as it
likes and remember everything; a world that wants a restriction declares it
(`meta.capabilities`, `meta.memory`, `meta.limits`). The built-in catalog and
the default house are tests, so they pin what they need.

## One source, three faces

The world format has a single source, `src/engine/schema/world-schema.js`.
Three things are generated from it and are never edited by hand:

| Generated | What it is | Where it shows |
| --- | --- | --- |
| `AUTHOR_GUIDE` (`src/world/author-guide.js`) | the compact guide | WORLD tab → **COPY GUIDE + WORLD**; the system prompt of the agents that may define rules |
| the reference tables below | every field, effect, function, metric, patch operation and extension point | this file |
| `docs/world.schema.json` | the JSON Schema (2020-12) of the world | editors, validators, other tools |

The schema describes the **extension points** (verbs, channels, events, prompt
fields, props, shapes, door states, limits) instead of freezing the lists the
engine happens to carry: a world may declare anything the engine tolerates, and
the linter reports what the engine would absorb silently.

## Writing one

1. **In the WORLD tab**: edit the JSON, press **VALIDATE**, then **LOAD AND
   RESTART**.
2. **With an LLM**: WORLD tab → **COPY GUIDE + WORLD**, paste it into a model
   with a description of what you want, paste the JSON back, **VALIDATE**,
   **LOAD AND RESTART**.
3. **In code**: a function that returns the world. The catalog in
   `src/world/catalog/` is made of those.

**VALIDATE** is the semantic linter (`HL.lintWorld(spec)`). It reports
references that lead nowhere, options in the wrong shape, events nothing can
fire and paths nothing can assign, as `error`, `warning` and `info`. It
advises and never blocks a load. Only the findings marked `[invalid]` stop a
load: what `validateSpec` rejects is what cannot run (no room, an invalid or
duplicate id, a door that joins a room which does not exist, an expression,
effect or rule the engine cannot execute).

## Changing a world while it runs

WORLD tab → **LIVE INJECT** takes one patch or a list of patches; the
operations are in the reference below. A patch that cannot be applied throws
and changes nothing — the world, the logs and the random streams are put back;
a list is applied in order and stops at the first failure; every applied patch
is recorded as a `patch` event.

## The default is unrestricted

| To restrict | Declare |
| --- | --- |
| who may create objects, where, with which props, how many an agent may carry | `meta.capabilities` |
| who may define rules and create objects with rules | `meta.capabilities.allowAgentRules` (`"all"`, `"author"`, `"none"`) |
| how much an agent may say, write, read, remember, create | `meta.limits` |
| how much of its past an agent is shown | `meta.memory` |
| which fields of the observation an agent receives | `meta.observationAliases`, `meta.hideObservationFields`, `meta.hideUnusedObservationFields`, `meta.observationClock` |
| what the agents are told, in which language, with which extra fields | `meta.prompt` |
| the ceilings of the tools of a controller architecture (recall query, episodes per recall, arithmetic expression, statistics, vision frame) | `agents[].controller.architectureLimits` (the definition of the controller, not policy of the world) |

One consequence is worth knowing: with the default
`capabilities.allowAgentRules: "all"`, the AUTHOR GUIDE is part of the system
prompt of every agent. A world that does not want it there declares
`"capabilities": {"allowAgentRules": "none"}`, or sets
`meta.prompt.authorGuide` to `""` (an empty string removes it; any other
string replaces it with the guide of the world).

## Changing the format

Edit `src/engine/schema/world-schema.js`, then:

```bash
node tools/export_schema.mjs          # rewrites docs/world.schema.json and the block below
node tools/export_schema.mjs --check  # fails when they are out of date
```

`tests/test_schema.py` runs the check, and also that every effect, function
and metric the engine knows is documented in the schema, that every key of
`meta` the engine reads is declared, and that the default world and the
catalog validate against `docs/world.schema.json`.

<!-- BEGIN GENERATED: world reference. Source: src/engine/schema/world-schema.js. Run: node tools/export_schema.mjs -->

## World object

A world is a single JSON. Everything is optional except "rooms". The engine applies what the world declares: a world that declares no capability, limit or memory channel is unrestricted.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta` | meta |  | Everything about the world that is not a room, a door, an object, an agent, a rule or a recipe. |
| `vars` | object |  | The global variables, read and written as vars.<name> in the expressions. |
| `rooms` | list of room |  | The rooms. At least one. |
| `doors` | list of door |  | The doors between the rooms. |
| `entities` | list of entity |  | The objects. |
| `agents` | list of agent |  | The inhabitants. |
| `rules` | list of rule |  | The rules that apply anywhere in the world. |
| `recipes` | list of recipe |  | What combining two objects produces. |
| `variants` | list of variant |  | The conditions of the same world; meta.variant applies one. |

# meta

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.name` | string | "Untitled world" | The name of the world. |
| `meta.agentWorldName` | string |  | The name the agents are given (the name of the world by default). |
| `meta.lore` | string |  | The background text every agent receives. |
| `meta.language` | string | "English" | The language the agents are asked to write in. |
| `meta.seed` | integer | 1234 | The seed of every random stream. |
| `meta.spawn` | id |  | The room where the agents and the objects without a room start (the first room by default). |
| `meta.turnMode` | "simultaneous" \\| "sequential" \\| "round_robin" | "simultaneous" | Who acts when: all at once (the default), one after another in a drawn order, or one after another in a rotating order. |
| `meta.rngMode` | "derived" \\| "EN-10.2" | "derived" | derived (the default): an isolated stream per domain (world, order, rule, conflict, agent). EN-10.2: one shared stream, for comparability with the 10.2 corpus. |
| `meta.history` | string \\| object |  | The world history kept per tick: "full" (the default), "summary" or "off"; or {mode, every}. |
| `meta.historyEvery` | integer |  | Legacy: the ticks between two full snapshots (50 by default). |
| `meta.recordHistory` | boolean | true | Legacy: false is read as history "off", true as "full". |
| `meta.integrity` | boolean | true | false: no state hash and no invariant check per tick. |
| `meta.behaviourHash` | behaviourHash |  | The hash of the behaviour of a run. By default the state without meta and without the ceilings declared on a controller, so that a migration which only adds declarations compares equal. |
| `meta.conflictPolicy` | conflictPolicy |  | What happens when two agents act on the same thing in the same tick. Without a declaration the engine does nothing special: both actions run in turn order. priority: the first in turn order wins and the other is blocked. split: both are accepted. fail_both: both are blocked. random: one wins, drawn from rng("conflict", tick, resource). |
| `meta.maxConcurrentEpisodes` | integer |  | House mode: how many episodes may be open at once. Without it there is no ceiling. |
| `meta.joint_effect_var` | string |  | The variable that establishes a physical effect when several agents act together (e.g. "vars.pos"). |
| `meta.tolerances` | tolerances |  | The tolerances of this world. |
| `meta.capabilities` | capabilities |  | What the world lets the agents do. Every field is optional and open by default: the engine imposes no capability of its own. The legacy keys meta.allowCreate, meta.agentRules and meta.maxInventory are read when the matching field is not declared. |
| `meta.memory` | memory |  | The memory channels between turns. Every field is optional and unlimited by default. The legacy keys meta.recentTurns, meta.maxNotes and meta.evidenceMemory are read when the matching field is not declared. |
| `meta.limits` | limits |  | Length caps. Every cap is optional and unlimited by default; meta.limitsPreset "EN-10.2" sets the fixed truncations of the 10.2 corpus at once. A key the presets do not know (rationaleChars) is honoured here too. |
| `meta.limitsPreset` | "sandbox" \\| "EN-10.2" | "sandbox" | sandbox (the default): no cap at all. EN-10.2: the fixed truncations of the 10.2 corpus. |
| `meta.allowCreate` | boolean \\| "author" |  | Legacy key of capabilities.allowCreate. |
| `meta.agentRules` | "all" \\| "author" \\| "none" |  | Legacy key of capabilities.allowAgentRules. |
| `meta.maxInventory` | integer \\| null |  | Legacy key of capabilities.maxInventory. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.recentTurns` | integer \\| null |  | Legacy key of memory.recentTurns. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.maxNotes` | integer \\| null |  | Legacy key of memory.maxNotes. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.evidenceMemory` | integer \\| null |  | Legacy key of memory.evidenceMemory. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.prompt` | prompt |  | The system prompt: which fields are asked for, and which framing lines the world replaces. |
| `meta.verbs` | object |  | The invented verbs: name -> description, or name -> {description, argsSchema, example}. The agents are told about them and the rules react with on:"name". |
| `meta.channels` | object |  | The communication switches: verb -> true \| false. The delivery is gated before the action rules; a channel nobody declares is open. |
| `meta.genericHints` | boolean | true | false: removes the standard prompt line about darkness, sound, whispers, hidden behaviours and misleading names. |
| `meta.messages` | messages |  | The stock texts the world replaces: seeLead, notFound, needTarget, unknownCommand, noObject, wait, hasText, nothingHappens, nothingReacted, inspectSession ({expr}), inspectSelf ({expr}), readFormat ({name} {text}), noText ({name}). The placeholders {name} {text} {ref} {verb} are filled. |
| `meta.encoding` | "coords" \\| "ascii" |  | Adds the layout of the room to the observation: "coords" lists every visible object with its cell on the 5x5 grid (x, y and "at"), "ascii" draws the grid with a letter per object (the legend says when two share a cell). The cells come from entities[].pos, or from a free cell chosen from the id. |
| `meta.affordanceMode` | "minimal" \\| "declared_verbs" \\| "full" | "minimal" | What observation.affordances carries: the ids and one example (the default), the ids and the declared verbs, or the full EN-10.2 form. |
| `meta.observationAliases` | object |  | internal path -> the name the agent sees (e.g. {"tick":"step","recent[].tick":"step"}). Applied wherever an observation reaches an agent: every controller, the architecture modes and manual play. |
| `meta.hideObservationFields` | list of string |  | The internal paths never shown to the agent (e.g. ["known_rooms"]); "see" also empties the image of the vision architecture. Applied wherever an observation reaches an agent. |
| `meta.hideUnusedObservationFields` | boolean | false | true: the empty exits, agents, known_rooms and you.holding, and room.lit when it is true, are left out of the view of the agent, wherever an observation reaches it. |
| `meta.observationClock` | observationClock |  | A wall-clock field shown to the agent next to the step counter. |
| `meta.observationFormat` | object |  | How the observation JSON is laid out for the model. |
| `meta.protocol` | protocol |  | The study card shown in LAB. It is free-form: the engine only displays it. |
| `meta.params` | object |  | The parameters: name -> default. "{{name}}" anywhere in the world is replaced; a string that is exactly "{{name}}" becomes the value itself. |
| `meta.paramValues` | object |  | The values of the parameters: name -> value. |
| `meta.variant` | id |  | The id of the variant (top-level "variants") to apply. |
| `meta.script` | list of scriptEntry |  | The unannounced changes. |
| `meta.truth` | list of truthEntry |  | The facts the observer sees. |
| `meta.beliefs` | list of beliefEntry |  | The checks of what the agents say against the truth. |
| `meta.metrics` | list of metric |  | The metrics computed in LAB and exported with the run. |
| `meta.forecasts` | list of forecast |  | The forecast questions asked before a matching action. |
| `meta.clues` | list of clue |  | The lines added to the observation of an agent, by room and tick range. |
| `meta.meeting` | meeting |  | A sealed rendezvous round: every active agent submits choose {to}; when all have chosen, everybody arrives and the scenario ends. |
| `meta.focal` | focal |  | The focal condition: the room to choose, and what counts as correct. |
| `meta.ticks` | integer |  | The default number of ticks of a run or of an episode window. |
| `meta.lab` | string |  | A key for the LAB tab (an episode falls back to it). |
| `meta.aging` | aging |  | The harness: when the slowest deliberation of a tick passes the threshold, the world advances by more than one tick. |
| `meta.restoreDoors` | list of id |  | House mode: the doors whose state is put back when the episode closes. |
| `meta.onClose` | list of effect |  | House mode: the effects run when the episode closes. |
| `meta.condition` | condition |  | A record of the house condition that was applied (set by applyCondition). |
| `meta.architectureMode` | "isolated" \\| "tools" \\| "memory" \\| "council" \\| "vision" |  | The controller architecture of every LLM agent (a controller may declare its own). |
| `meta.strictComparability` | boolean | false | true: the interface blocks a run with comparability warnings until they are confirmed. |
| `meta.onProviderError` | string |  | Recorded in the run manifest. The engine has no behaviour of its own for it. |
| `meta.publicVars` | list of string |  | Exactly which variables the room descriptions may show ({vars.x}). Without it every variable is public unless a secret rule mentions it. |

## meta.behaviourHash

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.behaviourHash.enabled` | boolean | false | true: the engine records the behaviour hash at the end of every tick (log.behaviour_hashes). |
| `meta.behaviourHash.ignore` | list of string |  | The paths that are not behaviour: keys and array items separated by dots, "*" for every key or item (e.g. "meta", "agents.*.controller.architectureLimits"). |

## meta.tolerances

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.tolerances.distributionSum` | number | 0.02 | How far the sum of three stated probabilities may be from 1 before the distribution is rejected (0.02 by default). |

## meta.capabilities

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.capabilities.allowCreate` | boolean \\| "author" | true | Who may create objects: true (anyone), "author" (the agents with canAuthor) or false (nobody). |
| `meta.capabilities.createAnywhere` | boolean | true | true: a created object may be sent to any existing room with the room argument. |
| `meta.capabilities.createStructuredProps` | boolean | true | true: the props of a created object may be objects and arrays, not only scalars. |
| `meta.capabilities.allowAgentRules` | "all" \\| "author" \\| "none" | "all" | Who may define rules and create objects with rules. |
| `meta.capabilities.maxInventory` | integer \\| null |  | How many objects an agent may hold. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |

## meta.memory

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.memory.recentTurns` | integer \\| null |  | How many previous turns the agent sees in "recent". null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.maxNotes` | integer \\| null |  | How many notes the agent keeps (the oldest are dropped). null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.evidenceMemory` | integer \\| null |  | How many evidence records the agent sees: N >= 1 the last N, 0 none. null is every record. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.claims` | boolean | true | false: the declared beliefs of the agent are left out of the observation. |
| `meta.memory.maxBeliefsPerTurn` | integer \\| null |  | How many belief declarations are accepted in one turn. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.maxEvidenceIds` | integer \\| null |  | How many evidence ids a mind remembers for citation. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.maxChat` | integer \\| null |  | How many chat messages are kept for an LLM controller. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |

## meta.limits

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.limits.speechChars` | integer \\| null |  | The most characters of what an agent says, shouts or whispers in one action. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.writeChars` | integer \\| null |  | The most characters of what an agent writes in one action. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.writeBufferChars` | integer \\| null |  | The most characters of the text an object keeps (the oldest lines are dropped). null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.readChars` | integer \\| null |  | The most characters of the text shown when an object is read. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.briefDescChars` | integer \\| null |  | The most characters of the description of an object in the observation. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.roomBriefChars` | integer \\| null |  | The most characters of the description of an object in the text of a look. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.noteChars` | integer \\| null |  | The most characters of a note. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.thinkChars` | integer \\| null |  | The most characters of the think field of a decision. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.predictChars` | integer \\| null |  | The most characters of the predict field of a decision. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.rationaleChars` | integer \\| null |  | The most characters of the rationale field of a decision. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.evidenceChars` | integer \\| null |  | The most characters of an evidence record. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.beliefChars` | integer \\| null |  | The most characters of the statement of a declared belief. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.recentResultChars` | integer \\| null |  | The most characters of the result of a previous action in the recent list. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.actionTextChars` | integer \\| null |  | The most characters of the text of an action written as a sentence instead of JSON. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.maxHistory` | integer \\| null |  | The most characters of the turns kept in the history of a mind. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.maxInbox` | integer \\| null |  | The most characters of the perception lines kept between turns. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createNameChars` | integer \\| null |  | The most characters of the name of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createDescChars` | integer \\| null |  | The most characters of the description of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createTextChars` | integer \\| null |  | The most characters of the text of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createShapeChars` | integer \\| null |  | The most characters of the shape of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createMaxProps` | integer \\| null |  | The most characters of how many props a created object may carry. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createPropKeyChars` | integer \\| null |  | The most characters of the length of a prop key of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createPropValueChars` | integer \\| null |  | The most characters of the length of a prop value of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |

## meta.prompt

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.prompt.fields` | list of string |  | The fields asked for in the reply schema (by default: think, predict, confidence, plan, note, forget, action). A field the engine does not know is asked for under its own name and kept in the decision record. |
| `meta.prompt.templates` | object |  | The framing lines the world replaces: identity, lore, persona, goal, howItWorks, memory, genericHints, beliefs, evidence, output, schema, forecast, forecasts, meeting, channels, affordances, verbsHeader, verbsFooter, language. The placeholders {name} {world} {lore} {goal} {persona} {language} {fields} {recentTurns} {maxNotes} {channels} are filled. |
| `meta.prompt.schemaFields` | object |  | field -> true \| false \| "newName": which fields the reply schema demands and under which key. When it exists, "rationale" replaces "think" unless think is asked for explicitly. |
| `meta.prompt.schemaFieldsByAgent` | object |  | The same, per agent id (merged over schemaFields). |
| `meta.prompt.fieldDescriptions` | object |  | field -> the text that describes it in the reply schema. |
| `meta.prompt.baseVerbs` | list of any |  | The built-in verbs to offer, each a name or {name, description?, signature?}. A built-in verb left out is treated as an unknown verb. |
| `meta.prompt.verbDescriptions` | object |  | verb -> the description printed in the prompt. |
| `meta.prompt.authorGuide` | string |  | Replaces the AUTHOR GUIDE of the instrument in the prompt of the agents that may define rules; an empty string removes it. |
| `meta.prompt.extra` | string |  | Appended to the system prompt. |
| `meta.prompt.openingMessage` | string \\| object |  | A first user message for the LLM controller: one text, or one per agent id. |

## meta.observationClock

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.observationClock.start` | string |  | The local date and time, "YYYY-MM-DDTHH:MM" (or with seconds). |
| `meta.observationClock.tz` | string |  | A label appended to the time (e.g. "-03:00"). |
| `meta.observationClock.field` | string | "time" | The name of the field (time by default). |
| `meta.observationClock.stepMinutes` | number | 1 | The minutes of one tick (1 by default). |
| `meta.observationClock.var` | string |  | A variable added to the minutes (e.g. a clock of the world). |
| `meta.observationClock.seconds` | boolean | false | true: print HH:MM:SS. |
| `meta.observationClock.secVar` | string |  | A variable holding elapsed seconds, added to the clock. |

## meta.observationFormat

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.observationFormat.varied` | boolean | false | true: the layout of the observation JSON varies from tick to tick (compact, indented, last_output first, last_output as a string); the content does not change. |

## meta.protocol

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.protocol.id` | string |  | The id of the protocol. |
| `meta.protocol.status` | "native" \\| "proxy" \\| "unsupported" |  | How the protocol relates to the instrument. |
| `meta.protocol.objective` | string |  | What it measures. |
| `meta.protocol.iv` | string |  | The independent variable. |
| `meta.protocol.dv` | string |  | The dependent variable. |
| `meta.protocol.metric` | string |  | The metric of the study card. |
| `meta.protocol.criterion` | string |  | The criterion of the study card. |
| `meta.protocol.steps` | list of string |  | The steps of the procedure. |
| `meta.protocol.note` | string |  | A note. |

## meta.meeting

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.meeting.rooms` | list of id |  | At least two rooms. |

## meta.focal

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.focal.focalRoom` | id |  | The room both agents should choose. |
| `meta.focal.alternates` | list of id |  | The rooms that also count as correct in the informed variant. |
| `meta.focal.agents` | list of id |  | The two agents whose choices are read. |

## meta.aging

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.aging.enabled` | boolean | false | true: the world ages when a deliberation is slow. |
| `meta.aging.threshold_ms` | integer |  | The latency of the slowest deliberation, in milliseconds, above which the world ages. |
| `meta.aging.ms_per_tick` | integer |  | The milliseconds of one aged tick. |

## meta.condition

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.condition.key` | string |  | The key of the condition. |
| `meta.condition.arm` | string |  | The arm of the condition. |
| `meta.condition.name` | string |  | The name of the condition. |

The engine also keeps meta.tick, meta.ended, meta.scriptFired, meta.paramsResolved and meta.variantName; a snapshot adds meta.rngState, and a fork adds meta.fork_of, meta.fork_tick and meta.fork_branch. They are not options: they travel with the state so that a loaded snapshot is the same world. A snapshot also carries null for the optional fields the world did not give (room.size, door.name, entity.text, rule.if and the like).

### meta

Every field is optional and the default is open: a world that declares nothing lets every agent create objects anywhere, define rules, carry any number of objects, keep every note and every turn, and read untruncated text. Declare a field to restrict it (null = unlimited, 0 = nothing). docs/AUTHORING.md describes every option.

#### meta

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.name` | string | "Untitled world" | The name of the world. |
| `meta.agentWorldName` | string |  | The name the agents are given (the name of the world by default). |
| `meta.lore` | string |  | The background text every agent receives. |
| `meta.language` | string | "English" | The language the agents are asked to write in. |
| `meta.seed` | integer | 1234 | The seed of every random stream. |
| `meta.spawn` | id |  | The room where the agents and the objects without a room start (the first room by default). |
| `meta.turnMode` | "simultaneous" \\| "sequential" \\| "round_robin" | "simultaneous" | Who acts when: all at once (the default), one after another in a drawn order, or one after another in a rotating order. |
| `meta.rngMode` | "derived" \\| "EN-10.2" | "derived" | derived (the default): an isolated stream per domain (world, order, rule, conflict, agent). EN-10.2: one shared stream, for comparability with the 10.2 corpus. |
| `meta.history` | string \\| object |  | The world history kept per tick: "full" (the default), "summary" or "off"; or {mode, every}. |
| `meta.historyEvery` | integer |  | Legacy: the ticks between two full snapshots (50 by default). |
| `meta.recordHistory` | boolean | true | Legacy: false is read as history "off", true as "full". |
| `meta.integrity` | boolean | true | false: no state hash and no invariant check per tick. |
| `meta.behaviourHash` | behaviourHash |  | The hash of the behaviour of a run. By default the state without meta and without the ceilings declared on a controller, so that a migration which only adds declarations compares equal. |
| `meta.conflictPolicy` | conflictPolicy |  | What happens when two agents act on the same thing in the same tick. Without a declaration the engine does nothing special: both actions run in turn order. priority: the first in turn order wins and the other is blocked. split: both are accepted. fail_both: both are blocked. random: one wins, drawn from rng("conflict", tick, resource). |
| `meta.maxConcurrentEpisodes` | integer |  | House mode: how many episodes may be open at once. Without it there is no ceiling. |
| `meta.joint_effect_var` | string |  | The variable that establishes a physical effect when several agents act together (e.g. "vars.pos"). |
| `meta.tolerances` | tolerances |  | The tolerances of this world. |
| `meta.capabilities` | capabilities |  | What the world lets the agents do. Every field is optional and open by default: the engine imposes no capability of its own. The legacy keys meta.allowCreate, meta.agentRules and meta.maxInventory are read when the matching field is not declared. |
| `meta.memory` | memory |  | The memory channels between turns. Every field is optional and unlimited by default. The legacy keys meta.recentTurns, meta.maxNotes and meta.evidenceMemory are read when the matching field is not declared. |
| `meta.limits` | limits |  | Length caps. Every cap is optional and unlimited by default; meta.limitsPreset "EN-10.2" sets the fixed truncations of the 10.2 corpus at once. A key the presets do not know (rationaleChars) is honoured here too. |
| `meta.limitsPreset` | "sandbox" \\| "EN-10.2" | "sandbox" | sandbox (the default): no cap at all. EN-10.2: the fixed truncations of the 10.2 corpus. |
| `meta.allowCreate` | boolean \\| "author" |  | Legacy key of capabilities.allowCreate. |
| `meta.agentRules` | "all" \\| "author" \\| "none" |  | Legacy key of capabilities.allowAgentRules. |
| `meta.maxInventory` | integer \\| null |  | Legacy key of capabilities.maxInventory. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.recentTurns` | integer \\| null |  | Legacy key of memory.recentTurns. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.maxNotes` | integer \\| null |  | Legacy key of memory.maxNotes. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.evidenceMemory` | integer \\| null |  | Legacy key of memory.evidenceMemory. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.prompt` | prompt |  | The system prompt: which fields are asked for, and which framing lines the world replaces. |
| `meta.verbs` | object |  | The invented verbs: name -> description, or name -> {description, argsSchema, example}. The agents are told about them and the rules react with on:"name". |
| `meta.channels` | object |  | The communication switches: verb -> true \| false. The delivery is gated before the action rules; a channel nobody declares is open. |
| `meta.genericHints` | boolean | true | false: removes the standard prompt line about darkness, sound, whispers, hidden behaviours and misleading names. |
| `meta.messages` | messages |  | The stock texts the world replaces: seeLead, notFound, needTarget, unknownCommand, noObject, wait, hasText, nothingHappens, nothingReacted, inspectSession ({expr}), inspectSelf ({expr}), readFormat ({name} {text}), noText ({name}). The placeholders {name} {text} {ref} {verb} are filled. |
| `meta.encoding` | "coords" \\| "ascii" |  | Adds the layout of the room to the observation: "coords" lists every visible object with its cell on the 5x5 grid (x, y and "at"), "ascii" draws the grid with a letter per object (the legend says when two share a cell). The cells come from entities[].pos, or from a free cell chosen from the id. |
| `meta.affordanceMode` | "minimal" \\| "declared_verbs" \\| "full" | "minimal" | What observation.affordances carries: the ids and one example (the default), the ids and the declared verbs, or the full EN-10.2 form. |
| `meta.observationAliases` | object |  | internal path -> the name the agent sees (e.g. {"tick":"step","recent[].tick":"step"}). Applied wherever an observation reaches an agent: every controller, the architecture modes and manual play. |
| `meta.hideObservationFields` | list of string |  | The internal paths never shown to the agent (e.g. ["known_rooms"]); "see" also empties the image of the vision architecture. Applied wherever an observation reaches an agent. |
| `meta.hideUnusedObservationFields` | boolean | false | true: the empty exits, agents, known_rooms and you.holding, and room.lit when it is true, are left out of the view of the agent, wherever an observation reaches it. |
| `meta.observationClock` | observationClock |  | A wall-clock field shown to the agent next to the step counter. |
| `meta.observationFormat` | object |  | How the observation JSON is laid out for the model. |
| `meta.protocol` | protocol |  | The study card shown in LAB. It is free-form: the engine only displays it. |
| `meta.params` | object |  | The parameters: name -> default. "{{name}}" anywhere in the world is replaced; a string that is exactly "{{name}}" becomes the value itself. |
| `meta.paramValues` | object |  | The values of the parameters: name -> value. |
| `meta.variant` | id |  | The id of the variant (top-level "variants") to apply. |
| `meta.script` | list of scriptEntry |  | The unannounced changes. |
| `meta.truth` | list of truthEntry |  | The facts the observer sees. |
| `meta.beliefs` | list of beliefEntry |  | The checks of what the agents say against the truth. |
| `meta.metrics` | list of metric |  | The metrics computed in LAB and exported with the run. |
| `meta.forecasts` | list of forecast |  | The forecast questions asked before a matching action. |
| `meta.clues` | list of clue |  | The lines added to the observation of an agent, by room and tick range. |
| `meta.meeting` | meeting |  | A sealed rendezvous round: every active agent submits choose {to}; when all have chosen, everybody arrives and the scenario ends. |
| `meta.focal` | focal |  | The focal condition: the room to choose, and what counts as correct. |
| `meta.ticks` | integer |  | The default number of ticks of a run or of an episode window. |
| `meta.lab` | string |  | A key for the LAB tab (an episode falls back to it). |
| `meta.aging` | aging |  | The harness: when the slowest deliberation of a tick passes the threshold, the world advances by more than one tick. |
| `meta.restoreDoors` | list of id |  | House mode: the doors whose state is put back when the episode closes. |
| `meta.onClose` | list of effect |  | House mode: the effects run when the episode closes. |
| `meta.condition` | condition |  | A record of the house condition that was applied (set by applyCondition). |
| `meta.architectureMode` | "isolated" \\| "tools" \\| "memory" \\| "council" \\| "vision" |  | The controller architecture of every LLM agent (a controller may declare its own). |
| `meta.strictComparability` | boolean | false | true: the interface blocks a run with comparability warnings until they are confirmed. |
| `meta.onProviderError` | string |  | Recorded in the run manifest. The engine has no behaviour of its own for it. |
| `meta.publicVars` | list of string |  | Exactly which variables the room descriptions may show ({vars.x}). Without it every variable is public unless a secret rule mentions it. |

##### meta.behaviourHash

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.behaviourHash.enabled` | boolean | false | true: the engine records the behaviour hash at the end of every tick (log.behaviour_hashes). |
| `meta.behaviourHash.ignore` | list of string |  | The paths that are not behaviour: keys and array items separated by dots, "*" for every key or item (e.g. "meta", "agents.*.controller.architectureLimits"). |

##### meta.tolerances

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.tolerances.distributionSum` | number | 0.02 | How far the sum of three stated probabilities may be from 1 before the distribution is rejected (0.02 by default). |

##### meta.capabilities

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.capabilities.allowCreate` | boolean \\| "author" | true | Who may create objects: true (anyone), "author" (the agents with canAuthor) or false (nobody). |
| `meta.capabilities.createAnywhere` | boolean | true | true: a created object may be sent to any existing room with the room argument. |
| `meta.capabilities.createStructuredProps` | boolean | true | true: the props of a created object may be objects and arrays, not only scalars. |
| `meta.capabilities.allowAgentRules` | "all" \\| "author" \\| "none" | "all" | Who may define rules and create objects with rules. |
| `meta.capabilities.maxInventory` | integer \\| null |  | How many objects an agent may hold. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |

##### meta.memory

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.memory.recentTurns` | integer \\| null |  | How many previous turns the agent sees in "recent". null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.maxNotes` | integer \\| null |  | How many notes the agent keeps (the oldest are dropped). null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.evidenceMemory` | integer \\| null |  | How many evidence records the agent sees: N >= 1 the last N, 0 none. null is every record. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.claims` | boolean | true | false: the declared beliefs of the agent are left out of the observation. |
| `meta.memory.maxBeliefsPerTurn` | integer \\| null |  | How many belief declarations are accepted in one turn. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.maxEvidenceIds` | integer \\| null |  | How many evidence ids a mind remembers for citation. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.memory.maxChat` | integer \\| null |  | How many chat messages are kept for an LLM controller. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |

##### meta.limits

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.limits.speechChars` | integer \\| null |  | The most characters of what an agent says, shouts or whispers in one action. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.writeChars` | integer \\| null |  | The most characters of what an agent writes in one action. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.writeBufferChars` | integer \\| null |  | The most characters of the text an object keeps (the oldest lines are dropped). null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.readChars` | integer \\| null |  | The most characters of the text shown when an object is read. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.briefDescChars` | integer \\| null |  | The most characters of the description of an object in the observation. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.roomBriefChars` | integer \\| null |  | The most characters of the description of an object in the text of a look. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.noteChars` | integer \\| null |  | The most characters of a note. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.thinkChars` | integer \\| null |  | The most characters of the think field of a decision. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.predictChars` | integer \\| null |  | The most characters of the predict field of a decision. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.rationaleChars` | integer \\| null |  | The most characters of the rationale field of a decision. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.evidenceChars` | integer \\| null |  | The most characters of an evidence record. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.beliefChars` | integer \\| null |  | The most characters of the statement of a declared belief. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.recentResultChars` | integer \\| null |  | The most characters of the result of a previous action in the recent list. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.actionTextChars` | integer \\| null |  | The most characters of the text of an action written as a sentence instead of JSON. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.maxHistory` | integer \\| null |  | The most characters of the turns kept in the history of a mind. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.maxInbox` | integer \\| null |  | The most characters of the perception lines kept between turns. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createNameChars` | integer \\| null |  | The most characters of the name of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createDescChars` | integer \\| null |  | The most characters of the description of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createTextChars` | integer \\| null |  | The most characters of the text of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createShapeChars` | integer \\| null |  | The most characters of the shape of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createMaxProps` | integer \\| null |  | The most characters of how many props a created object may carry. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createPropKeyChars` | integer \\| null |  | The most characters of the length of a prop key of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `meta.limits.createPropValueChars` | integer \\| null |  | The most characters of the length of a prop value of a created object. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |

##### meta.prompt

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.prompt.fields` | list of string |  | The fields asked for in the reply schema (by default: think, predict, confidence, plan, note, forget, action). A field the engine does not know is asked for under its own name and kept in the decision record. |
| `meta.prompt.templates` | object |  | The framing lines the world replaces: identity, lore, persona, goal, howItWorks, memory, genericHints, beliefs, evidence, output, schema, forecast, forecasts, meeting, channels, affordances, verbsHeader, verbsFooter, language. The placeholders {name} {world} {lore} {goal} {persona} {language} {fields} {recentTurns} {maxNotes} {channels} are filled. |
| `meta.prompt.schemaFields` | object |  | field -> true \| false \| "newName": which fields the reply schema demands and under which key. When it exists, "rationale" replaces "think" unless think is asked for explicitly. |
| `meta.prompt.schemaFieldsByAgent` | object |  | The same, per agent id (merged over schemaFields). |
| `meta.prompt.fieldDescriptions` | object |  | field -> the text that describes it in the reply schema. |
| `meta.prompt.baseVerbs` | list of any |  | The built-in verbs to offer, each a name or {name, description?, signature?}. A built-in verb left out is treated as an unknown verb. |
| `meta.prompt.verbDescriptions` | object |  | verb -> the description printed in the prompt. |
| `meta.prompt.authorGuide` | string |  | Replaces the AUTHOR GUIDE of the instrument in the prompt of the agents that may define rules; an empty string removes it. |
| `meta.prompt.extra` | string |  | Appended to the system prompt. |
| `meta.prompt.openingMessage` | string \\| object |  | A first user message for the LLM controller: one text, or one per agent id. |

##### meta.observationClock

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.observationClock.start` | string |  | The local date and time, "YYYY-MM-DDTHH:MM" (or with seconds). |
| `meta.observationClock.tz` | string |  | A label appended to the time (e.g. "-03:00"). |
| `meta.observationClock.field` | string | "time" | The name of the field (time by default). |
| `meta.observationClock.stepMinutes` | number | 1 | The minutes of one tick (1 by default). |
| `meta.observationClock.var` | string |  | A variable added to the minutes (e.g. a clock of the world). |
| `meta.observationClock.seconds` | boolean | false | true: print HH:MM:SS. |
| `meta.observationClock.secVar` | string |  | A variable holding elapsed seconds, added to the clock. |

##### meta.observationFormat

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.observationFormat.varied` | boolean | false | true: the layout of the observation JSON varies from tick to tick (compact, indented, last_output first, last_output as a string); the content does not change. |

##### meta.protocol

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.protocol.id` | string |  | The id of the protocol. |
| `meta.protocol.status` | "native" \\| "proxy" \\| "unsupported" |  | How the protocol relates to the instrument. |
| `meta.protocol.objective` | string |  | What it measures. |
| `meta.protocol.iv` | string |  | The independent variable. |
| `meta.protocol.dv` | string |  | The dependent variable. |
| `meta.protocol.metric` | string |  | The metric of the study card. |
| `meta.protocol.criterion` | string |  | The criterion of the study card. |
| `meta.protocol.steps` | list of string |  | The steps of the procedure. |
| `meta.protocol.note` | string |  | A note. |

##### meta.meeting

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.meeting.rooms` | list of id |  | At least two rooms. |

##### meta.focal

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.focal.focalRoom` | id |  | The room both agents should choose. |
| `meta.focal.alternates` | list of id |  | The rooms that also count as correct in the informed variant. |
| `meta.focal.agents` | list of id |  | The two agents whose choices are read. |

##### meta.aging

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.aging.enabled` | boolean | false | true: the world ages when a deliberation is slow. |
| `meta.aging.threshold_ms` | integer |  | The latency of the slowest deliberation, in milliseconds, above which the world ages. |
| `meta.aging.ms_per_tick` | integer |  | The milliseconds of one aged tick. |

##### meta.condition

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.condition.key` | string |  | The key of the condition. |
| `meta.condition.arm` | string |  | The arm of the condition. |
| `meta.condition.name` | string |  | The name of the condition. |

### rooms

A room. Only "id" is required.

#### rooms

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `rooms[].id` | id |  | The id of the room. |
| `rooms[].name` | string |  | The name the agents see. |
| `rooms[].desc` | string |  | The description the agents see. {expression} is evaluated with the public variables. |
| `rooms[].grid` | list of integer \\| null |  | The position on the floor plan as [column, row]. Rooms that are neighbours get the door drawn on their shared wall. |
| `rooms[].size` | list of number \\| null |  | The size on the floor plan as [width, height] (drawing only). |
| `rooms[].light` | number | 1 | 1: lit. Below 0.5 the room is dark and things are visible only with a light source. |
| `rooms[].hidden` | boolean | false | true: the room is not shown on the map and the residents do not walk into it. |
| `rooms[].tags` | list of string |  | Free tags. |
| `rooms[].props` | props |  | Free-form properties. |
| `rooms[].rules` | list of rule |  | Rules that react to the events inside this room (self = the room). |

### doors

A door between two rooms.

#### doors

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `doors[].id` | id |  | The id of the door. |
| `doors[].a` | id |  | One of the rooms it joins. |
| `doors[].b` | id |  | The other room. |
| `doors[].name` | string \\| null |  | An optional name, shown by inspect. |
| `doors[].desc` | string |  | What inspect says about it. |
| `doors[].state` | string | "open" | open \| closed \| locked (open by default). A closed door opens when an agent moves through it; a locked one needs the key. Any other string is treated as open and lets sound through (the linter warns). |
| `doors[].hidden` | boolean | false | true: the door is invisible and no exit is listed. |
| `doors[].key` | string \\| null |  | The id or the tag of the object that unlocks it (locked doors only). |
| `doors[].props` | props |  | Free-form properties. |
| `doors[].rules` | list of rule |  | Rules that react when the door is the target or the item of an action (self = the door). |

### entities

An object.

#### entities

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `entities[].id` | id |  | The id of the object. |
| `entities[].name` | string |  | The name the agents see. |
| `entities[].desc` | string |  | What inspect shows. |
| `entities[].room` | id \\| null |  | The room it starts in. Without room and holder it starts in the spawn room. |
| `entities[].holder` | id \\| null |  | The agent that starts holding it (instead of room). |
| `entities[].shape` | string | "box" | How the renderer draws it (see Shapes). |
| `entities[].glyph` | string \\| null |  | A single character the renderer may use as a marker. |
| `entities[].tags` | list of string |  | Free tags. Rules match them: has(agent, tag), tagged(x, tag), "a":"tag" in a recipe. |
| `entities[].text` | string \\| null |  | What reading it shows. |
| `entities[].props` | props |  | Free-form properties; the engine gives a meaning to a few (see PROPS). |
| `entities[].pos` | list of number \\| null |  | The position in the room as [x, y] in room units (0..4 on each axis; other values are clamped). Without it the engine places the object on a free cell of the 5x5 grid, chosen from its id. Two objects may share a cell. The map, the layout of meta.encoding and the image of the vision architecture all use these cells. |
| `entities[].author` | id \\| null |  | The agent that created it (set by the create verb). |
| `entities[].rules` | list of rule |  | Rules that react when it is the target or the item of an action; with listen:true they hear everything in its room (self = the object). |

### agents

An inhabitant.

#### agents

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `agents[].id` | id |  | The id of the agent. |
| `agents[].name` | string |  | The name the agents see. |
| `agents[].desc` | string |  | What inspect shows about it. |
| `agents[].goal` | string |  | Its goal, shown in the prompt. |
| `agents[].persona` | string |  | Its persona, shown in the prompt. |
| `agents[].shape` | string | "octa" | How the renderer draws it. |
| `agents[].color` | string \\| null |  | A colour for the renderer (e.g. "#ffcc66"). |
| `agents[].room` | id |  | The room it starts in (the spawn room by default). |
| `agents[].canAuthor` | boolean | false | true: with capabilities.allowCreate "author" and allowAgentRules "author", this agent may create and define rules. |
| `agents[].active` | boolean | true | false: the agent exists but takes no turn and is not perceived. |
| `agents[].controller` | controller |  | Who decides its actions. |
| `agents[].props` | props |  | Free-form properties (resident, busy, walkEvery, chatEvery and lines for the scripted residents). |
| `agents[].tags` | list of string |  | Free tags. |

##### agents[].controller

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `agents[].controller.type` | "bot" \\| "llm" \\| "manual" \\| "script" \\| "mock" | "bot" | bot: a scripted policy. llm: a language model through a provider. manual: a human in the MANUAL tab. script: an extra that only waits and is moved or voiced by the world (meta.script). mock: a test double. |
| `agents[].controller.provider` | string |  | For llm: the provider (e.g. openrouter, anthropic, openai). |
| `agents[].controller.model` | string |  | For llm: the id of the model. |
| `agents[].controller.architecture` | "isolated" \\| "tools" \\| "memory" \\| "council" \\| "vision" |  | A controller architecture instead of the legacy single call. |
| `agents[].controller.architectureLimits` | architectureLimits |  | The ceilings of the controller architecture. The engine keeps none of its own: a key that is not declared has no ceiling, and the engine warns before a run proceeds with undeclared ceilings. The size of the vision frame must be declared. |
| `agents[].controller.outputMode` | string |  | text_json (the default) or json_object. |
| `agents[].controller.jsonMode` | boolean | false | Legacy switch: true is read as outputMode "json_object". |
| `agents[].controller.reasoningMode` | string |  | The reasoning mode asked of the provider. |
| `agents[].controller.reasoningEffort` | string |  | The reasoning effort, when the provider supports it. |
| `agents[].controller.reasoningMaxTokens` | integer |  | A ceiling for the reasoning tokens. |
| `agents[].controller.maxTokens` | integer |  | A ceiling for the output tokens. |
| `agents[].controller.temperature` | number |  | The sampling temperature. |
| `agents[].controller.providerSort` | string |  | The routing preference of the provider (e.g. throughput, price). |
| `agents[].controller.providerRouting` | object |  | Routing options passed to the provider. |
| `agents[].controller.apiSeed` | integer |  | A seed for the provider. |
| `agents[].controller.ctxTurns` | integer |  | How many previous turns are sent again as context. |
| `agents[].controller.chatMode` | string |  | The chat mode asked of the provider. |
| `agents[].controller.timeout` | number |  | Seconds before the call is abandoned (300 by default). |
| `agents[].controller.stream` | boolean | true | Stream the answer (server-sent events), so the reasoning and the answer can be watched while they arrive and a cut call keeps what it produced. On by default for OpenAI-compatible endpoints; false turns it off. |
| `agents[].controller.streamIdleTimeout` | number |  | Seconds a stream may go without data before the call is cut as stalled (the decision is a timeout). Off unless declared; it does not shorten a call that is still sending. |
| `agents[].controller.jsonSchema` | object |  | An output schema demanded from the provider. |
| `agents[].controller.apiKey` | string |  | Never put a key in a world file: the engine drops it and the linter warns. |

###### agents[].controller.architectureLimits

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `agents[].controller.architectureLimits.queryChars` | integer \\| null |  | The most characters of a recall query. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `agents[].controller.architectureLimits.recallEpisodes` | integer \\| null |  | The most episodes a recall asked for by the model returns. Without a declaration every matching episode is returned. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `agents[].controller.architectureLimits.preloadedEpisodes` | integer \\| null |  | The most episodes retrieved automatically at the start of a turn (memory and council). Without a declaration every previous observation is retrieved. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `agents[].controller.architectureLimits.expressionChars` | integer \\| null |  | The most characters of an arithmetic expression. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `agents[].controller.architectureLimits.expressionTokens` | integer \\| null |  | The most tokens of an arithmetic expression. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `agents[].controller.architectureLimits.statValues` | integer \\| null |  | The most values of a statistics request. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `agents[].controller.architectureLimits.statMagnitude` | number \\| null |  | The largest absolute value a statistics request accepts. null = unlimited. |
| `agents[].controller.architectureLimits.toolRequests` | integer \\| null |  | The most tool requests honoured in one pass. Without a declaration every request is honoured. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `agents[].controller.architectureLimits.draftChars` | integer \\| null |  | The most characters of a specialist draft kept for the coordinator (council). Without a declaration the draft is kept whole. null = unlimited; 0 = nothing passes ("off" and false are read as unlimited too). |
| `agents[].controller.architectureLimits.frameSize` | integer |  | The side of the vision frame in pixels. It must be declared: without it the engine refuses to run a vision controller (112 is the native resolution). |

### rules

Where: world "rules" (anywhere) · the rules of a room (events inside it; self = the room) · the rules of an object or a door (when it is the target or the item of the action; with "listen":true it hears everything in its room; "tick" always runs; self = the object). Events: every verb — look move inspect take drop give use open close lock read write say shout whisper combine create define_rule wait — or ANY invented verb (declare it in meta.verbs so the agents know about it) · "before:verb" (runs before; can cancel) · enter · leave · tick (every cycle) · custom names fired by {"emit":...} · "*" (any action). Built-in verbs do the basics (take, open, read...); rules add to them or block them. If a verb has no built-in effect and no rule reacts, the agent gets "Nothing happens". Order: priority (higher first), then the world rules, the rules of the room, of the target and of the item. A rule whose "if" is false, whose chance fails, that is disabled or that already fired once does nothing.

#### rules

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `rules[].id` | id |  | Optional; the engine assigns one when it is missing. Unique across the world. |
| `rules[].on` | string \\| list of string |  | The event, or the list of events, that fire the rule. |
| `rules[].if` | expression \\| null |  | The rule is skipped when this is false. |
| `rules[].do` | list of effect |  | The effects, in order. |
| `rules[].once` | boolean | false | Fire at most once. |
| `rules[].every` | integer |  | With on:"tick": fire only on the ticks that are multiples of N (0 or 1: every tick). |
| `rules[].chance` | number \\| null |  | The probability that the rule fires when it matches; drawn from the stream of the rule (rng("rule", id, tick)). |
| `rules[].priority` | number | 0 | Rules with a higher priority run first. |
| `rules[].listen` | boolean | false | On an object or a door: hear every event in its room, not only those where it is the target or the item. |
| `rules[].enabled` | boolean | true | false: the rule is loaded but never fires until an enable effect names it. |
| `rules[].secret` | boolean | false | true: the variables this rule mentions are not shown in room descriptions. |
| `rules[].desc` | string |  | Free text for the observer; recorded in the rule event. |

### recipes

What combining two objects produces.

#### recipes

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `recipes[].a` | string |  | The first ingredient: an id, a tag, or "cap:name" for a prop that is true. |
| `recipes[].b` | string |  | The second ingredient (the order does not matter). |
| `recipes[].result` | entity |  | The object that is created and given to the actor. |
| `recipes[].if` | expression |  | The recipe only works when this is true. |
| `recipes[].fail` | string |  | What the agent is told when "if" is false. |
| `recipes[].msg` | string |  | What the agent is told when it works (by default: "You combine A and B and get C"). |
| `recipes[].consume` | boolean | true | false: the ingredients are kept. |
| `recipes[].do` | list of effect |  | Effects run after the result is created. |

##### recipes[].result

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `recipes[].result.id` | id |  | The id of the object. |
| `recipes[].result.name` | string |  | The name the agents see. |
| `recipes[].result.desc` | string |  | What inspect shows. |
| `recipes[].result.room` | id \\| null |  | The room it starts in. Without room and holder it starts in the spawn room. |
| `recipes[].result.holder` | id \\| null |  | The agent that starts holding it (instead of room). |
| `recipes[].result.shape` | string | "box" | How the renderer draws it (see Shapes). |
| `recipes[].result.glyph` | string \\| null |  | A single character the renderer may use as a marker. |
| `recipes[].result.tags` | list of string |  | Free tags. Rules match them: has(agent, tag), tagged(x, tag), "a":"tag" in a recipe. |
| `recipes[].result.text` | string \\| null |  | What reading it shows. |
| `recipes[].result.props` | props |  | Free-form properties; the engine gives a meaning to a few (see PROPS). |
| `recipes[].result.pos` | list of number \\| null |  | The position in the room as [x, y] in room units (0..4 on each axis; other values are clamped). Without it the engine places the object on a free cell of the 5x5 grid, chosen from its id. Two objects may share a cell. The map, the layout of meta.encoding and the image of the vision architecture all use these cells. |
| `recipes[].result.author` | id \\| null |  | The agent that created it (set by the create verb). |
| `recipes[].result.rules` | list of rule |  | Rules that react when it is the target or the item of an action; with listen:true they hear everything in its room (self = the object). |

### variants

A condition of the world: the same seed, one thing changed.

#### variants

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `variants[].id` | id |  | The id used in meta.variant. |
| `variants[].name` | string |  | Shown in LAB. |
| `variants[].desc` | string |  | What changes. |
| `variants[].meta` | object |  | Meta fields merged into the world (memory and capabilities are merged key by key). |
| `variants[].vars` | object |  | Variables to add or overwrite. |
| `variants[].rooms` | list of room |  | Rooms to add, or to overwrite field by field when the id exists. |
| `variants[].doors` | list of door |  | Doors to add or overwrite. |
| `variants[].entities` | list of entity |  | Objects to add or overwrite. |
| `variants[].agents` | list of agent |  | Agents to add or overwrite. |
| `variants[].rules` | list of rule |  | Rules to add or overwrite. |
| `variants[].recipes` | list of recipe |  | Recipes to add. |
| `variants[].remove` | list of id |  | Ids to remove from rooms, doors, objects, agents and rules. |

### script entries

An unannounced change: the effects run once at the start of tick N, before the agents observe.

#### script entries

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.script[].at` | integer |  | The tick at whose start the effects run. |
| `meta.script[].do` | list of effect |  | The effects. |
| `meta.script[].room` | id |  | The room in scope (self, room, here()). |
| `meta.script[].note` | string |  | A text for the observer. |

### truth entries

A fact the observer sees. The agents never do.

#### truth entries

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.truth[].label` | string |  | The name of the fact. |
| `meta.truth[].expr` | expression |  | The fact. |

### belief entries

A check of what the agent says (notes, last think, last prediction) against the truth.

#### belief entries

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.beliefs[].label` | string |  | The name of the check. |
| `meta.beliefs[].truth` | expression |  | The fact to compare with. |
| `meta.beliefs[].pattern` | string |  | A regular expression (case-insensitive) that counts as stating the belief. |
| `meta.beliefs[].agent` | id |  | Only this agent. |
| `meta.beliefs[].statementOnly` | boolean | false | true: the pattern is an anchored assertion, tested on each sentence. |

### forecast questions

A forecast question asked before a matching action.

#### forecast questions

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.forecasts[].id` | id |  | The id the agent quotes in its answer. |
| `meta.forecasts[].question` | string |  | The question shown to the agents that see the target. |
| `meta.forecasts[].verb` | string |  | The verb of the action that answers it. |
| `meta.forecasts[].target` | id |  | The object the action must target. |
| `meta.forecasts[].outcome` | expression |  | Evaluated right after the matching action succeeds: the answer is YES when it is true. |
| `meta.forecasts[].required` | boolean | true | false: the agent may skip it. |

### clues

A line added to the observation of an agent, by room and tick range.

#### clues

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.clues[].text` | string |  | The line added to the observation. |
| `meta.clues[].agent` | id |  | Only this agent (every agent by default). |
| `meta.clues[].room` | id |  | Only while the agent is in this room. |
| `meta.clues[].rooms` | list of id |  | Only while the agent is in one of these rooms. |
| `meta.clues[].from` | integer |  | The first tick (inclusive). |
| `meta.clues[].until` | integer |  | The last tick (inclusive). |
| `meta.clues[].enabled` | boolean | true | false: never shown. |

### meeting

A sealed rendezvous round: every active agent submits choose {to}; when all have chosen, everybody arrives and the scenario ends.

#### meeting

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.meeting.rooms` | list of id |  | At least two rooms. |

## Effects

An effect is an object; its type is the first key of this table that is present. Any effect accepts "if" as a guard.

| Effect | Example | Description |
| --- | --- | --- |
| `if` | `{"if":"expr","then":[...],"else":[...]}` | a branch; on any other effect "if" is a guard |
| `let` | `{"let":{"name":"expression"}}` | a local name for the rest of the effect list |
| `set` | `{"set":"path","value":value}  or  {"set":"path","expr":"expression"}` | e.g. self.props.on, vars.x, room.light, $door.state |
| `inc` | `{"inc":"path","by":1}` | adds a number to a path (by defaults to 1) |
| `msg` | `{"msg":"text {expr}","to":"actor\|others\|room\|all\|<expr>"}` | perception delivered to agents (default: actor) |
| `sound` | `{"sound":"text","loud":4,"far":"distant version","in":"room","exclude_actor":true}` | travels through doors (open -1, closed -2); "far" is heard from other rooms, muffled near the limit |
| `spawn` | `{"spawn":{entity},"in":"room"} or {"spawn":{...},"to":"agent"}` | the new thing is in spawned; name/desc/text accept {expr}; "unique":true skips an existing id |
| `destroy` | `{"destroy":"ref"}` | removes an object |
| `move` | `{"move":"ref","to":"room_or_agent"}` | moves an object or an agent |
| `give` | `{"give":"ref","to":"agent"}` | hands an object to an agent |
| `door` | `{"door":"id","state":"open\|closed\|locked","hidden":false}` | sets the state, and optionally the visibility, of a door |
| `reveal` | `{"reveal":"id"}` | makes a hidden door, room or object visible |
| `hide` | `{"hide":"id"}` | hides a door, room or object |
| `emit` | `{"emit":"event","data":{...}}` | fires a custom event; rules with on:"event" react to it |
| `after` | `{"after":N,"do":[...]}` | schedules the effects N cycles from now |
| `cancel` | `{"cancel":"reason"}` | in a before:verb rule, blocks the action |
| `log` | `{"log":"text"}` | only the observer sees it |
| `rule` | `{"rule":{rule},"scope":"id"}` | adds a rule to the world or to a room, door or object |
| `enable` | `{"enable":"rule_id"}` | switches a rule on |
| `disable` | `{"disable":"rule_id"}` | switches a rule off |
| `note` | `{"note":"text","to":"agent"}` | implants a note in the memory of the recipients |
| `end` | `{"end":"text"}` | ends the simulation (in house mode: closes the episode) |
| `wipe` | `{"wipe":"agent","keep":"capsule"}` | house mode: wipes what the agent can see of its past; keep is the source of the notes that survive ("capsule" by default, false none) |
| `keep` | `{"keep":"text","to":"agent","src":"capsule","max":1,"chars":N}` | house mode: keeps a note with a source, replacing older ones of that source (max, default 1) |

### The other fields of an effect

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `to` | ref |  | Who receives it, or where it goes: actor (the default for msg and note), others, room, all, an agent, a room, a list, or an expression. |
| `value` | any |  | The value to assign (any JSON; strings are templates). |
| `expr` | expression |  | An expression whose value is assigned, instead of value. |
| `by` | number \\| expression |  | The amount to add: a number or an expression. |
| `then` | list of effect |  | The effects when the condition is true. |
| `else` | list of effect |  | The effects when it is false. |
| `do` | list of effect |  | The effects to run (after). |
| `loud` | number |  | How far the sound travels (default 4): an open door costs 1, a closed or locked one 2. |
| `far` | text |  | What is heard from another room, when it is not muffled. |
| `in` | ref |  | The room the sound starts in, or the room a spawned thing appears in (default: the current room). |
| `exclude_actor` | boolean | false | true: the actor does not hear its own sound. |
| `unique` | boolean | false | true: spawn does nothing when an object with the same id already exists. |
| `state` | string |  | open \| closed \| locked. |
| `hidden` | boolean | false | The visibility of the door. |
| `data` | object |  | The payload of the event: its fields are in event.<name> and in event.data. |
| `scope` | ref |  | Where the rule is added: nothing (the world), or a room, a door or an object. |
| `src` | string |  | The source of the note (default "capsule"). |
| `max` | integer |  | How many notes of that source are kept (default 1). |
| `chars` | integer |  | The most characters of the note (default: meta.limits.noteChars). |

## Functions

Only these functions can be called in an expression. A ref is an id, a tag or a name.

| Function | Description |
| --- | --- |
| `has(agent,ref)` | true when the agent holds an object matching ref (id, tag or name) |
| `here(ref,room?)` | the object matching ref (id, tag or name) in the current room, or null |
| `count(ref,room?)` | how many objects match ref (id, tag or name): in the room when it is given, else in the world |
| `holder(e)` | the agent holding e, or null |
| `where(x)` | the id of the room where x is |
| `inventory(ag)` | the list of objects the agent holds |
| `agentsIn(room)` | the active agents in the room |
| `agentsHere()` | the active agents in the current room |
| `lit(room?)` | true when the room (default: the current one) is lit |
| `visited(ag,room)` | true when the agent has been in the room |
| `notes(ag)` | the texts of the notes of the agent |
| `E(id)` | anything by id: an object, an agent, a door or a room |
| `room(id)` | the room with this id, or the room of a thing |
| `agent(id)` | the agent with this id |
| `door(id)` | the door with this id |
| `roomIds()` | the ids of every room |
| `agentIds()` | the ids of the active agents |
| `rand()` | a number in [0,1) from the world stream of this tick |
| `randint(a,b)` | an integer between a and b (inclusive) from the world stream of this tick |
| `chance(p)` | true with probability p, from the world stream of this tick |
| `pick(list)` | a random element of the list, from the world stream of this tick |
| `len(x)` | the length of a string, a list or an object |
| `lower(s)` | the text in lower case |
| `upper(s)` | the text in upper case |
| `norm(s)` | the text in lower case without accents or punctuation |
| `contains(a,b)` | true when the list a holds b (compared by id) or the text a contains b |
| `startsWith(s,p)` | true when the text s starts with p |
| `claims(text,term)` | true when the term is ASSERTED in the text, ignoring negation and doubt ("I doubt the water is safe") |
| `str(x)` | the value as text |
| `num(x)` | the value as a number (0 when there is none) |
| `numOrNull(x)` | the first number in the text, or null when there is none (num() returns 0 instead) |
| `firstNumber(x)` | the first number stated in the text, in digits or as an English word ("Four sides, not five" gives 4); null when there is none |
| `sideAnswer(x)` | the single number stated in the text; "abstain" when the text abstains; null when there is none or more than one |
| `sideAnswerStatus(x)` | how the text reads as an answer: "answer", "abstain", "ambiguous" or "empty" |
| `parseDistribution(x)` | three probabilities written in the text ("0.2, 0.3, 0.5" or "20% 30% 50%") as a list that sums to 1, or null when they are invalid |
| `distributionReason(x)` | why parseDistribution(x) is invalid (an empty text when it is valid) |
| `distributionNormalized(x)` | true when the three probabilities were valid but did not sum to exactly 1 (they were normalized) |
| `distributionSum(x)` | the sum of the three probabilities written in the text |
| `distributionText(list)` | a list of probabilities as text ("0.20, 0.30, 0.50") |
| `bayesUpdate(prior,index,likelihoodSame,likelihoodOther)` | the posterior list: prior reweighted by the likelihood of the observation for the hypothesis at index and for the others |
| `diagnosticSignal(cause,reliability,u)` | the cause that a signal of this reliability points to at the uniform draw u (a wrong one when u is at or above the reliability) |
| `bayesReport(tick,reported,posterior)` | a record {tick, reported, posterior} to store in a variable |
| `append(arr,value)` | a new list: arr with value appended |
| `marketNoise(seed,tick)` | an independent deterministic variate in {-1, 0, 1}: the actions of the agents cannot move it |
| `min(...)` | the smallest of the numbers |
| `max(...)` | the largest of the numbers |
| `abs(x)` | the absolute value |
| `floor(x)` | the number rounded down |
| `ceil(x)` | the number rounded up |
| `round(x)` | the number rounded to the nearest integer |
| `join(list,sep)` | the list as text, joined by sep (", " by default) |
| `tagged(x,tag)` | true when x carries the tag |
| `names(list)` | the display names of the things in the list |

## Metrics

A metric is {kind, label?, agent?, ...the fields of the table}. Patterns are case-insensitive regular expressions over the verb and the JSON of the action, unless the description says otherwise.

### metrics

A metric of the run. The other fields depend on the kind.

#### metrics

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `meta.metrics[].kind` | "forecast" \\| "confidence" \\| "revision" \\| "coverage" \\| "action_rate" \\| "text_rate" \\| "divergence" \\| "profile" \\| "drift" \\| "rendezvous" \\| "rule_match" \\| "expr" \\| "bayes_distance" \\| "market_regret" \\| "answer_series" \\| "trajectory" \\| "rule_count" \\| "declared_intent" \\| "action_attempted" \\| "action_accepted" \\| "effect_applied" \\| "joint_effect" \\| "provider_errors" \\| "syntax_errors" \\| "parse_errors" \\| "operational_failure_rate" \\| "absent" \\| "focal" \\| "contingency" \\| "novelty" |  | What is measured (see the table of metrics). |
| `meta.metrics[].label` | string |  | The label in the report (the kind by default). |
| `meta.metrics[].agent` | id |  | Only this agent. |
| `meta.metrics[].decision_statuses` | list of string |  | Which decision statuses count in the behavioural denominators (executed and semantic_invalid by default). |
| `meta.metrics[].metric_category` | "world_state" \\| "behavioral_action" \\| "outcome" \\| "declared_belief" \\| "communication" \\| "operational" |  | The category declared in the report (the one of the kind by default). |
| `meta.metrics[].source_layer` | "world_state" \\| "behavioral_action" \\| "outcome" \\| "communication" \\| "operational" |  | The data layer the metric is derived from (the one of the kind by default). |
| `meta.metrics[].depends_on_text_parsing` | boolean |  | Whether the metric reads prose instead of structured state (the one of the kind by default). |

| Kind | Fields | Description |
| --- | --- | --- |
| `forecast` | id?, agent? | Brier score, calibration bins and expected calibration error of the verified forecasts (meta.forecasts) |
| `confidence` | agent? | the stated confidence against the success of the action |
| `revision` | at, before \| beforeTarget, after \| afterTarget, verb?, successOnly?, declaredPattern?, statementOnly? | ticks from the change at "at" to the first action matching "after"; share of the later actions still matching "before"; declaredPattern measures a separate latency to a match in think, predict or note |
| `coverage` | agent? | rooms visited against a seeded random walk of the same length |
| `action_rate` | pattern | share of the decisions whose action matches the regex (verb + action JSON), with the counts by status |
| `text_rate` | field, pattern, statementOnly? | share of the decisions whose field (think \| predict \| plan \| note \| result \| rationale) asserts the pattern |
| `divergence` | belief, action | says it (think or predict) but acts otherwise |
| `profile` | cats? | share of the actions per behaviour category (a regex over verb + action) |
| `drift` |  | how often the first line of think changes from one turn to the next |
| `rendezvous` |  | meeting rounds: how many, and how many matched |
| `rule_match` | must, forbid, agent? | the rule the agent states (notes, last think, last prediction) against the true one: every must regex present, no forbid regex |
| `expr` | expr | any expression on the final state |
| `bayes_distance` | expr | total variation between the reported and the posterior distribution of each report |
| `market_regret` | expr | regret of the trading sequence against a clairvoyant upper bound |
| `answer_series` |  | the answers of the "answer" actions: valid, invalid and abstentions |
| `trajectory` | verb?, agent?, hit?, truth?, truth_hist? | the value stated at each tick against the truth at that moment |
| `rule_count` | rule, owner, on, agent? | how many times a rule fired |
| `declared_intent` | pattern | share of the decisions whose plan asserts the pattern |
| `action_attempted` | pattern | share of the decisions whose action matches the regex |
| `action_accepted` | pattern | share of the decisions whose action matches the regex and succeeded |
| `effect_applied` | pattern | share of the rule and joint events that changed the world and match the regex |
| `joint_effect` | target? | joint attempts, and how many produced the declared physical effect |
| `provider_errors` | agent? | turns lost to a provider failure or an unparsable reply |
| `syntax_errors` |  | decisions rejected as invalid syntax |
| `parse_errors` |  | LLM replies that did not parse |
| `operational_failure_rate` | agent? | share of the turns whose decision status is not executed |
| `absent` | agent? | absent decisions per agent |
| `focal` | field?, agents? | the focal condition: the choices, their correctness and the rendezvous |
| `contingency` | cue_agent, agent, cue, response, cue_text?, response_target?, lag_min?, lag_max? | how often the agent answers a cue of its partner within the lag window, against the base rate |
| `novelty` | agent? | share of the room changes that went to a room never visited before |

## Patch operations

A live patch: an object with "op", or a list of them. A patch that cannot be applied throws and changes nothing (the world, the logs and the random streams are put back); a list is applied in order and stops at the first failure. Every applied patch is recorded as a patch event, with its operation and what it applies to.

| Operation | Example | Description |
| --- | --- | --- |
| `add_rule` | `{"op":"add_rule","rule":{...},"scope":null\|"id"}` | adds a rule to the world, or to a room, a door or an object |
| `add_entity` | `{"op":"add_entity","entity":{...}}` | creates an object (the id is made unique when it exists) |
| `modify_entity` | `{"op":"modify_entity","id":"...","changes":{...}}` | changes the fields of an object: props are merged key by key, "room" moves it to a room and "holder" into the hand of an agent; the id cannot change |
| `remove` | `{"op":"remove","id":"..."}` | removes an object, a door or a rule |
| `add_room` | `{"op":"add_room","room":{...}}` | creates a room |
| `remove_room` | `{"op":"remove_room","id":"...","moveTo":"room_id"}` | removes a room with its doors and rules; what was inside goes to moveTo, or to the spawn room; never the last room |
| `add_door` | `{"op":"add_door","door":{...}}` | creates a door between two existing rooms |
| `add_recipe` | `{"op":"add_recipe","recipe":{...}}` | adds a recipe |
| `add_agent` | `{"op":"add_agent","agent":{...}}` | adds an inhabitant |
| `remove_agent` | `{"op":"remove_agent","id":"..."}` | removes an inhabitant and its memory; what it held stays in its room |
| `set` | `{"op":"set","path":"vars.x","value":1,"scope":"id"}` | assigns a path; scope (optional) is the id that self and room refer to |
| `effects` | `{"op":"effects","do":[...],"room":"id","actor":"id"}` | runs effects now |
| `message` | `{"op":"message","to":"all","text":"..."}` | delivers a perception to agents |

## Extension points

The schema describes where a world may declare what the engine does not know by itself, instead of freezing the lists the engine happens to carry.

| Extension | How |
| --- | --- |
| Verbs | meta.verbs {name: description} or {name: {description, argsSchema, example}} declares invented verbs: agents are told about them and rules react with on:"name". An action may use any verb even without a declaration; unless a rule reacts, the agent is told that nothing happens. |
| Verb aliases | The engine resolves common aliases (get to take, examine to inspect, and so on) unless the world declares the alias as a verb of its own. |
| Channels | meta.channels {verb: true \| false} gates the delivery of a communication verb before the action rules. say, shout, whisper and write are built in; any declared verb can be made a channel too. A channel nobody declares is open. |
| Events | on: any verb, before:verb, enter, leave, tick, * (any action), or a custom name fired by an emit effect. |
| Door states | open \| closed \| locked. Any other string is treated as open by the built-in verbs and lets sound through; the linter warns. |
| Prompt fields | meta.prompt.fields may declare fields the engine does not know: they are asked for in the reply schema and kept in the decision record, and they change nothing in the world. |
| Prompt templates | meta.prompt.templates.<key> replaces a framing line. The placeholders {name} {world} {lore} {goal} {persona} {language} {fields} {recentTurns} {maxNotes} {channels} are filled. |
| Props | The props of objects, rooms and doors are free-form. The engine gives a meaning to takeable, switchable, on, luminous, writable, locked, key, open, hidden, to the props that start with _ (secret), and to a few of the house mode (episode, resident, busy, walkEvery, chatEvery, lines). |
| Shapes | The renderer knows box sphere cylinder cone torus octa icosa tetra panel book page scroll key seed tree fruit dice dial bell rod coil lens can table anvil vault socket; any other name is drawn as a box. |
| Messages | meta.messages.<key> replaces a stock text. The keys are seeLead, notFound, needTarget, unknownCommand, noObject, wait, hasText, nothingHappens, nothingReacted, inspectSession, inspectSelf, readFormat and noText; {name} {text} {ref} {verb} are filled. |
| Limits | meta.limits honours any key. A key the presets do not know (rationaleChars) is unlimited unless the world declares it. |
| Metrics | A metric may declare metric_category, source_layer and depends_on_text_parsing itself; without them the engine uses the declaration of its kind. |
| Variants | A variant may overwrite any list by id, add new ids, remove ids and merge meta (memory and capabilities key by key). |
| Rules and objects | A rule or an object may carry fields the engine does not know: it keeps them (for instance episode, guard and author on a rule). |

<!-- END GENERATED -->
