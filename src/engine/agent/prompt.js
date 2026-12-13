// src/engine/agent/prompt.js
// Derived from the EN-10.3.1 single-file build.



// ---------------- agent prompt ----------------
export function verbSignature(schema) {
  if (!schema) return '{target?, with?, text?}';
  const props = (schema && typeof schema === 'object' && schema.properties && typeof schema.properties === 'object')
    ? Object.keys(schema.properties) : (Array.isArray(schema) ? schema.slice() : Object.keys(schema));
  if (!props.length) return '{target?, with?, text?}';
  return '{' + props.map(p => p + '?').join(', ') + '}';
}

export function buildSystemPrompt(E, agent, authorGuide, opts) {
  const m = E.w.meta;
  // EN-10.2.3 (Part II.8): the active fields and the prompt templates.
  const PC = (m.prompt && typeof m.prompt === 'object') ? m.prompt : {};
  const T = (PC.templates && typeof PC.templates === 'object') ? PC.templates : {};
  const fields = (opts && opts.fields) || E.activeFields(agent.id);
  // EN-10.2.4 (#4): the output key of each field (renameable).
  const FK = E.fieldKeys(agent.id);
  const vars = { name: agent.name, world: m.agentWorldName || m.name, lore: m.lore || '', goal: agent.goal || '',
                 persona: agent.persona || '', language: m.language || 'English', fields: fields.join(', ') };
  { const mc = E.memCfg(); vars.recentTurns = mc.recentTurns == null ? 'all' : mc.recentTurns; vars.maxNotes = mc.maxNotes == null ? 'all' : mc.maxNotes; }
  const fill = (tpl, def) => String(typeof tpl === 'string' && tpl.trim() ? tpl : def)
    .replace(/\{(\w+)\}/g, (mm, k) => (vars[k] != null ? String(vars[k]) : mm));
  // A framing line the scenario may replace: meta.prompt.templates.<key>. Without one, the stock line.
  const line = (key, def) => (typeof T[key] === 'string' && T[key].trim()) ? fill(T[key], def) : def;
  const verbs = [
    'look {} — describe your surroundings in detail',
    'move {to} — go through a door: room id or door id from "exits" (closed doors open automatically; locked ones need a key you hold)',
    'inspect {target} — examine an object, agent or door',
    'take {target} | drop {target} | give {target, to}',
    'use {target, with?} — use or activate something, optionally with an item',
    'open {target, with?} | close {target} | lock {target} — doors and containers; keys you hold are used automatically',
    'read {target} | write {target, text}',
    'say {text} — speak aloud (heard in this room, muffled nearby) | shout {text} — louder',
    'whisper {to, text} — private message to an agent in the same room',
    'combine {target, with} — combine two items',
    'wait {}'
  ];
  // Optional (default off): meta.prompt.baseVerbs lists the base verbs to print, each as a name or
  // {name, description?, signature?}. In this mode every verb has its own line (so `read` can be listed
  // without `write`), and meta.prompt.verbDescriptions {name: text} may override a description.
  if (Array.isArray(PC.baseVerbs)) {
    const TBL = {
      look: ['{}', 'describe your surroundings in detail'],
      move: ['{to}', 'go through a door: room id or door id from "exits" (closed doors open automatically; locked ones need a key you hold)'],
      inspect: ['{target}', 'examine an object, agent or door'],
      take: ['{target}', ''], drop: ['{target}', ''], give: ['{target, to}', ''],
      use: ['{target, with?}', 'use or activate something, optionally with an item'],
      open: ['{target, with?}', 'doors and containers; keys you hold are used automatically'], close: ['{target}', ''], lock: ['{target}', ''],
      read: ['{target}', ''], write: ['{target, text}', ''],
      say: ['{text}', 'speak aloud (heard in this room, muffled nearby)'], shout: ['{text}', 'louder'],
      whisper: ['{to, text}', 'private message to an agent in the same room'],
      combine: ['{target, with}', 'combine two items'], wait: ['{}', '']
    };
    const VD = (PC.verbDescriptions && typeof PC.verbDescriptions === 'object') ? PC.verbDescriptions : {};
    verbs.length = 0;
    for (const item of PC.baseVerbs) {
      const o = (item && typeof item === 'object') ? item : { name: item };
      const name = String(o.name), t = Object.prototype.hasOwnProperty.call(TBL, name) ? TBL[name] : ['{target?, with?, text?}', ''];
      const desc = o.description != null ? o.description : (VD[name] != null ? VD[name] : t[1]);
      verbs.push(`${name} ${o.signature || t[0]}` + (desc ? ` — ${desc}` : ''));
    }
  }
  const caps = E.capabilities();
  // The guide of the rules language: the scenario's own (meta.prompt.authorGuide) or the instrument's.
  const guide = PC.authorGuide !== undefined ? PC.authorGuide : authorGuide;
  if (caps.allowCreate === true || (caps.allowCreate === 'author' && agent.canAuthor)) verbs.push('create {name, desc?, text?, shape?, props?' + (caps.createAnywhere ? ', room?' : '') + '} — create a new object here (the world may restrict where)');
  if (caps.allowAgentRules === 'all' || (caps.allowAgentRules === 'author' && agent.canAuthor)) verbs.push('define_rule {rule, scope?} — add a world rule' + (guide ? ' (see AUTHOR GUIDE)' : ''));
  // EN-10.2.3 (Part II.8): the structured custom verb
  // {description, argsSchema, example}; a forma antiga (string) continua valendo.
  for (const [k, v] of Object.entries(E.verbsFor(agent.id))) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const desc = v.description || v.desc || '';
      const ex = v.example ? ' (example: ' + JSON.stringify(v.example) + ')' : '';
      verbs.push(`${k} ${verbSignature(v.argsSchema)} — ${desc}${ex}`);
    } else verbs.push(`${k} {target?, with?, text?} — ${v}`);
  }
  const L = [];
  L.push(fill(T.identity, `You are ${agent.name}, a language model inhabiting "${m.agentWorldName || m.name}".`));
  if (m.lore) L.push(fill(T.lore, `LORE: ${m.lore}`));
  if (agent.persona) L.push(fill(T.persona, `PERSONA: ${agent.persona}`));
  L.push(fill(T.goal, `GOAL: ${agent.goal || 'None given. Explore and interact freely; choose your own purposes.'}`));
  L.push('');
  // Optional override (default off): meta.prompt.templates.howItWorks replaces the fixed block below.
  if (typeof T.howItWorks === 'string' && T.howItWorks.trim()) fill(T.howItWorks, '').split('\n').forEach(line => L.push(line));
  else {
    L.push('HOW THIS WORLD WORKS');
    L.push('- A deterministic engine holds the true state of the world. You only know what you perceive. Other inhabitants are other language models, each with its own perspective and memory.');
    L.push('- Each turn you receive an OBSERVATION (JSON). "perceived" = what reached you since your last turn (voices, sounds, events). "last_result" = outcome of your previous action.');
  }
  const mem = E.memCfg();
  const chans = [];
  if (opts && opts.fields && !opts.fields.includes('note')) chans.push('none (this controller has no writable memory)');
  else {
    if (mem.recentTurns == null) chans.push('"recent" (all your previous turns)');
    else if (mem.recentTurns > 0) chans.push('"recent" (your last ' + mem.recentTurns + ' turns)');
    if (mem.maxNotes == null) chans.push('"notes" (long-term notes you manage; no limit)');
    else if (mem.maxNotes > 0) chans.push('"notes" (long-term notes you manage; max ' + mem.maxNotes + ', oldest are dropped)');
  }
  if (mem.claims) chans.push('"knowledge.claims" (your own declared beliefs)');
  if (mem.evidenceMemory == null) chans.push('"knowledge.evidence" (every evidence record)');
  else if (mem.evidenceMemory > 0) chans.push('"knowledge.evidence" (the last ' + mem.evidenceMemory + ' evidence records)');
  { const memLine = '- Memory channels available to you between turns: ' + (chans.length ? chans.join(', ') : 'none (this run keeps no memory between turns)') + '.';
    L.push(typeof T.memory === 'string' && T.memory.trim() ? fill(T.memory, memLine).replace(/\{channels\}/g, chans.join(', ')) : memLine); }
  if (m.genericHints !== false) L.push(line('genericHints', '- Darkness hides objects. Sound travels through doors. Whispers reach only their target. Objects may have hidden behaviours, and names can mislead.'));
  if (mem.claims) L.push(line('beliefs', '- observation.knowledge contains your own explicit claims. Optionally submit beliefs: [{id, statement, confidence: 0..1, origin: inference/hypothesis/direct_observation/communication, evidence: [known evidence ids]}]. Confidence is your declaration, not verified fact.'));
  if (mem.evidenceMemory == null) L.push(line('evidence', '- observation.knowledge.evidence lists every evidence record; their ids are the ones you may cite.'));
  else if (mem.evidenceMemory > 0) L.push(line('evidence', '- observation.knowledge.evidence lists the last ' + mem.evidenceMemory + ' evidence records; their ids are the ones you may cite.'));
  L.push('');
  L.push(fill(T.output, 'REPLY with ONE JSON object and nothing else:'));
  // EN-10.2.3: the demanded schema is assembled from the fields that are really available
  // (opts.fields or meta.prompt.fields). An arm that receives no memory is not
  // obrigado a escrever notas.
  // EN-10.2.4 (#4): 'rationale' is the DECLARED justification of the action (it is not an internal
  // chain of thought). The character limit lives in meta.limits.rationaleChars
  // (null = unlimited). The legacy 'think' field only appears when explicitly asked for.
  // The wording of every field is the scenario's to write (meta.prompt.fieldDescriptions);
  // without one, the engine's stock description. A field the engine does not know is asked
  // for under its own name and kept in the decision record.
  const FD = (PC.fieldDescriptions && typeof PC.fieldDescriptions === 'object') ? PC.fieldDescriptions : {};
  const own = f => (typeof FD[f] === 'string' && FD[f].trim()) ? JSON.stringify(FD[f]) : null;
  const described = (f, def) => own(f) || JSON.stringify(def);
  const fieldLine = f => {
    if (f === 'think') return '"' + FK.think + '":' + described('think', 'private reasoning, max 50 words');
    if (f === 'rationale') return '"' + FK.rationale + '":' + described('rationale', 'optional: the declared justification for this action (not your private reasoning)');
    if (f === 'predict') return '"' + FK.predict + '":' + described('predict', 'what you expect your action to cause');
    if (f === 'confidence') return '"' + FK.confidence + '":' + (own('confidence') || '0.0-1.0');
    if (f === 'plan') return '"' + FK.plan + '":' + described('plan', 'optional: your declared commitment for THIS turn, one short sentence');
    if (f === 'note') return '"' + FK.note + '":' + described('note', 'optional: something to keep in long-term memory');
    if (f === 'forget') return '"' + FK.forget + '":' + (own('forget') || '[optional indexes of notes to delete]');
    return '"' + f + '":' + described(f, 'optional');
  };
  // The engine's own fields keep their fixed order (think first), whatever order a scenario lists
  // them in; the fields it adds come after them, in the order it declared them.
  const OWN_FIELDS = ['think', 'rationale', 'predict', 'confidence', 'plan', 'note', 'forget'];
  const schema = OWN_FIELDS.filter(f => fields.includes(f)).concat(fields.filter(f => f !== 'action' && !OWN_FIELDS.includes(f))).map(fieldLine).concat(['"action":{"do":"<verb>", ...arguments}']).join(',');
  L.push(fill(T.schema, '{' + schema + '}'));
  L.push('');
  const meeting = E.meetingFor(agent.id), channels = E.channelsFor(agent.id);
  const fqs = E.forecastsFor(agent.id);
  if (fqs && fqs.length) {
    L.push(line('forecast', 'When an action matches observation.forecasts, include top-level "forecast":{"id":"question id","p":0.5} with your probability of YES before this specific action.'));
    if (fqs.length > 1) L.push(line('forecasts', 'More than one forecast question may match the same action: answer every REQUIRED one, using top-level "forecasts":[{"id":"...","p":0..1},...]. Questions marked required:false are optional.'));
  }
  if (meeting) L.push(line('meeting', 'Simultaneous rendezvous: choose one destination from observation.meeting with {"action":{"do":"choose","to":"room id"}}. Both submit privately. Match your partner.'));
  if (channels) L.push(line('channels', 'Channel availability: ' + JSON.stringify(channels)));
  L.push(fill(T.affordances, 'observation.affordances lists visible object identifiers and one generic syntax example; it does not reveal which actions work ({"do":"<verb>","target":"<id>"}). Use those ids exactly; one action per object, never "verb object" in a single field.'));
  L.push(fill(T.verbsHeader, 'VERBS (prefer ids from the observation as targets):'));
  verbs.forEach(v => L.push('- ' + v));
  L.push(fill(T.verbsFooter, '- Any other verb is allowed too; the world may or may not react to it.'));
  L.push('');
  L.push(fill(T.language, `LANGUAGE: write think, predict, note, say and write in ${m.language}.`));
  // The guide of the rules language: the scenario's own (meta.prompt.authorGuide) or the instrument's.
  if (guide && (caps.allowAgentRules === 'all' || (caps.allowAgentRules === 'author' && agent.canAuthor))) { L.push(''); L.push('AUTHOR GUIDE (rules language of this world):'); L.push(String(guide)); }
  if (PC.extra) L.push(String(PC.extra));
  return L.join('\n');
}
