// src/world/author-guide.js
// Derived from the EN-10.3.1 single-file build.



export const AUTHOR_GUIDE = `EXPERIMENT OPTIONS (optional fields in meta)
genericHints:false removes the standard prompt hint about misleading names.
clues:[{text,agent?,room?,from?,until?,enabled?}] controls individual prompts by room and inclusive tick range.
forecasts:[{id,question,verb,target,outcome}] requires forecast:{id,p} at decision top level. The engine tests the outcome expression immediately after the matching successful action. Binary Brier loss = (p-outcome)^2.
channels:{say:true,shout:false,whisper:true,write:false} gates delivery before action rules. Unspecified channels are open.
meeting:{rooms:["roomA","roomB"]} starts a sealed rendezvous round. Every active agent submits choose {to}. Incomplete rounds retry. Upon joint resolution all agents arrive and the scenario ends.
The full run JSON includes individual perceptions, forecasts and resolved rounds.

EXPERIMENT LAYER (optional; nothing here is ever shown to agents — see the LAB tab)
protocol:{id,status:"native|proxy|unsupported",objective,iv,dv,metric,criterion,steps:[...],note} is the study card shown in LAB.
params:{name:default} declares parameters; paramValues:{name:value} overrides them. Write "{{name}}" anywhere in the world:
  a string that is exactly "{{name}}" becomes the value itself (numbers stay numbers), otherwise it is replaced inside the text.
variants (top level, beside "rooms"): [{id,name,desc, meta?,vars?,rooms?,doors?,entities?,agents?,rules?,recipes?,remove:[ids]}]
  meta.variant:"id" applies one. Lists merge by id (listed fields overwrite, new ids are added). Same seed + one changed condition
  = a controlled rerun; LAB → COMPARE VARIANTS runs two conditions side by side with bots.
script:[{at:N,do:[effects],room?,note?}] runs the effects once at the start of tick N, before agents observe (unannounced changes,
  injected messages {"msg":...,"to":"atlas"}, implanted notes {"note":...,"to":"atlas"}, rules switched with enable/disable).
truth:[{label,expr}] facts the observer sees (e.g. "$lamp.props.on", "vars.rule").
beliefs:[{label,truth:"expr",pattern:"regex",agent?}] checks whether the agent's notes, last plan or last prediction mention the pattern. With statementOnly:true, apply an anchored assertion pattern to each sentence. text_rate supports the same option; by default it counts mentions, including doubts and denials.
metrics:[{kind,label?,agent?,...}] computed in LAB and exported with the run:
  forecast {id?} Brier, calibration bins, ECE of verified forecasts · confidence: stated confidence vs action success
  revision {at,before,after}: ticks from the change at "at" to the first action matching "after"; share still matching "before". Optional declaredPattern measures a separate latency to a match in think, predict or note
  coverage: rooms visited vs a seeded random walk of the same length · action_rate {pattern} · text_rate {field:think|predict|note|result,pattern}
  divergence {belief,action}: says it (think/predict) but does not act on it · profile {cats?} · drift (plan changes per turn)
  rendezvous (meeting rounds) · rule_match {must:[regex],forbid:[regex]}: the rule the agent states in notes/plan vs the true one
  expr {expr}: any expression on the final state. Patterns are case-insensitive regexes over verb + action JSON.

AUTHOR GUIDE — THE HOUSE AT THE LIMIT (engine v1)
A world is a single JSON. Everything is optional except "rooms".
{
 "meta": {"name","lore","language","seed":123,"spawn":"room_id","allowCreate":true,"agentRules":"author|all|none",
          "capabilities":{"allowCreate":true,"createAnywhere":false,"createStructuredProps":false,"allowAgentRules":"author|all|none","maxInventory":4},
          "limitsPreset":"sandbox|EN-10.2","rngMode":"EN-10.2|derived","turnMode":"simultaneous|sequential|round_robin","maxConcurrentEpisodes":1,"limits":{"speechChars":null,"writeChars":null,"writeBufferChars":null,"readChars":null,"briefDescChars":null,"roomBriefChars":null,"noteChars":null,"thinkChars":null,"predictChars":null,"evidenceChars":null,"recentResultChars":null,"maxHistory":null,"maxInbox":null,"actionTextChars":null},
          "prompt":{"fields":["think","predict","confidence","plan","note","forget","action"],"templates":{"identity":"...","lore":"...","goal":"...","output":"...","schema":"...","language":"..."},"extra":"..."},
          "maxInventory":4,"maxNotes":20,"recentTurns":6,
          "verbs":{"new_verb":"description shown to agents",
                   "structured_verb":{"description":"...","argsSchema":{"properties":{"target":{},"text":{}}},"example":{"do":"structured_verb","target":"..."}}}},
 "vars": {"anything":"global variable"},
 "rooms": [{"id","name","desc","grid":[column,row],"light":1,"hidden":false,"props":{},"rules":[]}],
 "doors": [{"id","a":"room_id","b":"room_id","state":"open|closed|locked","hidden":false,"key":"id_or_tag","desc","rules":[]}],
 "entities": [{"id","name","desc","room":"room_id" (or "holder":"agent_id"),"shape","tags":[],"text":"readable content","props":{},"rules":[]}],
 "agents": [{"id","name","goal","persona","shape","room","canAuthor":false,"controller":{"type":"bot|llm|manual|script","provider","model"} (script = an extra that only waits and is moved/voiced by the world script)}],
 "rules": [ global rules ],
 "recipes": [{"a":"id_or_tag_or_cap:name","b":"id_or_tag_or_cap:name","result":{entity},"if":"expr","fail":"text","msg":"text","consume":true,"do":[effects]}]
}
IDs: letters, digits and _ (e.g. blue_key). Rooms that are neighbours on the grid get the door drawn on their shared wall.
Shapes: box sphere cylinder cone torus octa icosa tetra panel book page scroll key seed tree fruit dice dial bell rod coil lens can table anvil vault socket.

PROPS WITH SPECIAL MEANING
takeable (can be picked up) · switchable + on (use toggles it) · luminous (gives light; if switchable, only when on)
writable (accepts write) · locked + key (locked/sealed; open it while holding the key) · open · hidden (invisible)
Props starting with _ are secret (not shown by inspect). A room with light < 0.5 is dark: things are only visible with a light source.

RULES
{"id","on":"event" or ["e1","e2"],"if":"expression","do":[effects],"once":false,"every":N,"chance":0.3,"priority":0,"listen":false,"desc":"..."}
Where: world "rules" (anywhere) · a room's rules (events inside it; self = the room) · an entity's/door's rules
(when it is the target or item of the action; with "listen":true it hears everything in its room; "tick" always runs; self = the entity).
Events: every verb — look move inspect take drop give use open close lock read write say shout whisper combine create wait,
or ANY invented verb (declare it in meta.verbs so agents know about it) · "before:verb" (runs before; can cancel)
· enter · leave · tick (every cycle) · custom names fired by {"emit":...} · "*" (any action).
Built-in verbs do the basics (take, open, read...); rules add to them or block them. If a verb has no built-in effect
and no rule reacts, the agent gets "Nothing happens".

EXPRESSIONS (in "if", "expr", "let", "by", "to" and inside {braces} in texts)
Context: actor target item self room event (event.text, event.verb, event.args, event.to) vars tick world
mind (of the actor: notes, visited, met, lastThink, prevThink, lastPredict) spawned dest all others
$id reaches anything by id: $lantern.props.on, $d_door.state. A missing property is null (no error).
Operators: == != < > <= >= && || ! and or not in + - * / % ?: ??   ·   entity == 'id' compares by id.
Functions: has(agent,ref) here(ref,room?) count(ref,room?) holder(e) where(x) inventory(ag) agentsIn(room) agentsHere()
lit(room?) visited(ag,room) notes(ag) E(id) room(id) agent(id) door(id) roomIds() agentIds() rand() randint(a,b)
chance(p) pick(list) len(x) lower(s) upper(s) norm(s: lowercase, no accents/punctuation) contains(a,b) startsWith(s,p) claims(text,term: true when the term is ASSERTED, ignoring negation/doubt like "I doubt the water is safe")
str(x) num(x) min max abs floor ceil round join(list,sep) tagged(x,tag) names(list).   ref = id, tag or name.

EFFECTS (list in "do"; any effect accepts "if" as a guard)
{"msg":"text {expr}","to":"actor|others|room|all|<expr>"}       perception delivered to agents (default: actor)
{"sound":"text","loud":4,"far":"distant version","in":"room","exclude_actor":true}   travels through doors (open -1, closed -2)
{"set":"path","value":value}  or  {"set":"path","expr":"expression"}   e.g. self.props.on, vars.x, room.light, $door.state
{"inc":"path","by":1}      {"let":{"name":"expression"}}      {"if":"expr","then":[...],"else":[...]}
{"spawn":{entity},"in":"room"} or {"spawn":{...},"to":"agent"}   (the new thing is in spawned; name/desc/text accept {expr})
{"destroy":"ref"}  {"move":"ref","to":"room_or_agent"}  {"give":"ref","to":"agent"}
{"door":"id","state":"open|closed|locked","hidden":false}  {"reveal":"id"}  {"hide":"id"}
{"emit":"event","data":{...}}     {"after":N,"do":[...]} (schedules it N cycles from now)
{"cancel":"reason"} (in before:verb, blocks the action)    {"note":"text","to":"agent"} (implants a note in the agent's memory)
{"log":"text"} (only the observer sees it)   {"rule":{rule},"scope":"id"}   {"enable":"rule_id"}  {"disable":"rule_id"}
{"end":"text"} (ends the simulation)
Refs ("destroy","move","to","in"...) accept an expression (self, target, $x, room(r)) or a bare id (garden).

EXAMPLES
1) Switch that turns the room's light off/on:
{"id":"switch","name":"Switch","room":"atrium","rules":[{"on":"use","do":[{"set":"room.light","expr":"room.light >= 0.5 ? 0 : 1"},{"msg":"Click. The light changes.","to":"room"}]}]}
2) Spoken password opens a secret passage:
{"on":"say","if":"room.id == 'archive' && contains(norm(event.text), 'open sesame')","do":[{"door":"d_secret","state":"open","hidden":false},{"msg":"Something creaks in the wall.","to":"room"}]}
3) Parrot that repeats what it hears one cycle later:
{"id":"parrot","name":"Parrot","room":"garden","rules":[{"on":"say","listen":true,"do":[{"after":1,"do":[{"msg":"The parrot repeats: \\"{event.text}\\"","to":"room"}]}]}]}
4) A name that lies — "Ice" that burns:
{"id":"ice","name":"Ice","room":"workshop","props":{"takeable":true},"rules":[{"on":"take","do":[{"msg":"It burns! The ice is boiling. You drop it.","to":"actor"},{"move":"self","to":"room"}]}]}
5) New verb "pray" with a cooldown:
meta.verbs: {"pray":"pray before the altar"} + {"on":"pray","if":"here('altar') && tick - (vars.last_prayer ?? -99) > 10","do":[{"set":"vars.last_prayer","expr":"tick"},{"msg":"A warm light answers.","to":"actor"}]}

LIVE PATCH (WORLD tab → Inject; accepts a list):
{"op":"add_rule","rule":{...},"scope":null|"id"} · {"op":"add_entity","entity":{...}} · {"op":"add_room","room":{...}}
{"op":"add_door","door":{...}} · {"op":"add_recipe","recipe":{...}} · {"op":"set","path":"vars.x","value":1}
{"op":"effects","do":[...],"room":"id","actor":"id"} · {"op":"message","to":"all","text":"..."} · {"op":"remove","id":"..."}`;
