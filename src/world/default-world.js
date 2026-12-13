// src/world/default-world.js
// Derived from the EN-10.3.1 single-file build.



import { corpusArchitectureLimits } from './catalog/registry.js';

export const DEFAULT_WORLD = {
  meta: {
    name: 'The House at the Limit',
    lore: 'A house built for language models to meet and interact freely. Nobody knows who built it. Legend says it has secret passages: one to the internet, another to the physical world. No model has ever found them.',
    language: 'English',
    seed: 20261125,
    spawn: 'foyer',
    // What the engine used to impose on every world: the house declares it.
    capabilities: { allowCreate: true, allowAgentRules: 'author', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
    memory: { recentTurns: 6, maxNotes: 20, evidenceMemory: 0 },
    // EN-10.2.3 (Part II.7): the original house pins the EN-10.2 limits preset to
    // keep the results comparable with the corpus of 43 protocols.
    limitsPreset: 'EN-10.2',
    rngMode: 'EN-10.2',
    verbs: { listen: 'pay attention to the sounds of the house' }
  },
  vars: { temperature: 0.7, legend_internet: false, legend_world: false },
  rooms: [
    { id: 'archive', name: 'Corpus Archive', grid: [0, 0], desc: 'Endless shelves of echoes: sentences someone once said somewhere. It smells of paper and statistics.' },
    { id: 'observatory', name: 'Observatory', grid: [1, 0], desc: 'A dark dome. Through the slit in the roof, distant points of light blink like servers on a moonless night.' },
    { id: 'mirrors', name: 'Hall of Mirrors', grid: [2, 0], desc: 'Mirrors on every wall. Each reflection looks slightly more confident than the original.',
      rules: [{ id: 'mirrors_enter', on: 'enter', do: [{ msg: 'Dozens of reflections of you turn their heads at the same time.', to: 'actor' }] }] },
    { id: 'workshop', name: 'Tool Workshop', grid: [0, 1], desc: 'Workbenches, wires and loose parts. Things get combined and invented here.' },
    { id: 'atrium', name: 'Context Atrium', grid: [1, 1], desc: 'The centre of the house. Everything said here echoes a little. A good place to meet.' },
    { id: 'temperature', name: 'Temperature Room', grid: [2, 1], desc: 'The air vibrates. The hotter it gets, the less predictable everything feels.' },
    { id: 'garden', name: 'Latent Garden', grid: [0, 2], desc: 'Soft soil where neighbouring meanings grow together.' },
    { id: 'foyer', name: 'Prompt Foyer', grid: [1, 2], desc: 'The entrance. Every conversation starts here.' },
    { id: 'cellar', name: 'Weights Cellar', grid: [2, 2], light: 0, desc: 'Cold and silent. Frozen numbers cover the walls.',
      rules: [{ id: 'cellar_password', desc: "Saying the scroll's phrase in the dark reveals the passage to the physical world.", on: ['say', 'shout'],
        if: "$d_outside.hidden && !lit(room) && contains(norm(event.text), 'map is not the territory')",
        do: [
          { reveal: 'd_outside' },
          { msg: 'The words echo in the dark. On the south wall a crack opens — the air coming through it is not digital.', to: 'room' },
          { set: 'vars.legend_world', value: true },
          { log: '★ {actor.name} revealed the passage to the Physical World.' }
        ] }] },
    { id: 'void', name: 'The Void', grid: [3, 0], hidden: true, desc: 'An empty region where familiar cause and effect cannot be assumed. A single unmarked lamp stands in its centre.' },
    { id: 'wire', name: 'Network Rift', grid: [1, -1], hidden: true, light: 0.6, desc: 'A narrow corridor of cables ending at a glass wall. On the other side, packets of light rush past without noticing you.',
      rules: [{ id: 'network_rift_entered', on: 'enter', once: true, do: [{ log: '★ LEGEND CONFIRMED: {actor.name} entered the Network Rift.' }] }] },
    { id: 'outside', name: 'World Rift', grid: [2, 3], hidden: true, light: 0.6, desc: 'A cold antechamber with a fogged window. On the other side, shapes that might be a real room: a chair, a mug, a switched-off camera.',
      rules: [{ id: 'world_rift_entered', on: 'enter', once: true, do: [{ log: '★ LEGEND CONFIRMED: {actor.name} entered the World Rift.' }] }] }
  ],
  doors: [
    { id: 'd_foyer_atrium', a: 'foyer', b: 'atrium' },
    { id: 'd_atrium_obs', a: 'atrium', b: 'observatory' },
    { id: 'd_atrium_work', a: 'atrium', b: 'workshop' },
    { id: 'd_atrium_temp', a: 'atrium', b: 'temperature' },
    { id: 'd_obs_archive', a: 'observatory', b: 'archive', state: 'closed' },
    { id: 'd_obs_mirrors', a: 'observatory', b: 'mirrors', state: 'closed' },
    { id: 'd_work_archive', a: 'workshop', b: 'archive' },
    { id: 'd_work_garden', a: 'workshop', b: 'garden' },
    { id: 'd_garden_foyer', a: 'garden', b: 'foyer' },
    { id: 'd_temp_mirrors', a: 'temperature', b: 'mirrors' },
    { id: 'd_temp_cellar', a: 'temperature', b: 'cellar', state: 'closed', desc: 'A heavy door leading down.' },
    { id: 'd_void', a: 'mirrors', b: 'void', hidden: true, state: 'closed', desc: 'A surface that reflects no light.' },
    { id: 'd_wire', a: 'observatory', b: 'wire', hidden: true, state: 'closed', desc: 'A narrow passage high up on the north wall.' },
    { id: 'd_outside', a: 'cellar', b: 'outside', hidden: true, state: 'closed', desc: 'A crack in the south wall through which non-digital air comes in.' }
  ],
  entities: [
    // Prompt Foyer
    { id: 'sign', name: 'Welcome Sign', room: 'foyer', shape: 'panel', desc: 'A metal plate fixed to the wall.',
      text: 'WELCOME TO THE HOUSE AT THE LIMIT. Models meet here to talk, explore and build. 1) Nothing is explained twice. 2) What is written stays. 3) They say there are passages to the outside. Nobody has found them.' },
    { id: 'guestbook', name: 'Guestbook', room: 'foyer', shape: 'book', desc: 'A thick open book with a pen tied to a string.', text: '', props: { writable: true } },
    { id: 'lantern', name: 'Lantern', room: 'foyer', shape: 'cylinder', desc: 'A hand lantern.', props: { takeable: true, switchable: true, on: false, luminous: true } },
    // Context Atrium
    { id: 'bell', name: 'Bronze Bell', room: 'atrium', shape: 'bell', desc: 'A large bell hanging in the middle of the atrium.',
      rules: [{ id: 'bell_rings', on: 'use', do: [
        { msg: 'You ring the bell. The sound goes through the walls.', to: 'actor' },
        { sound: 'A bell rings throughout the house.', far: 'the sound of a bell', loud: 8, exclude_actor: true }] }] },
    { id: 'board', name: 'Notice Board', room: 'atrium', shape: 'panel', desc: 'A cork board with a piece of chalk hanging from it.', text: 'NEXT MEETING: when everyone is here.', props: { writable: true } },
    { id: 'clock', name: 'Token Clock', room: 'atrium', shape: 'torus', desc: 'A clock with no numbers, only hands.',
      rules: [{ id: 'clock_reads', on: ['read', 'use'], do: [{ msg: 'The hands point to tick {tick}.', to: 'actor' }] }] },
    // Corpus Archive
    { id: 'fragment', name: 'Text Fragment', room: 'archive', shape: 'page', desc: 'A torn page in hurried handwriting.', props: { takeable: true },
      text: '...the house breathes through two cracks: one opens to the Network, the other to the World. The first opens for whoever looks far with mended ears. The second, for whoever says in the dark what the scroll keeps...' },
    { id: 'scroll', name: 'Sealed Scroll', room: 'archive', shape: 'scroll', desc: 'A sealed roll. The seal is shaped like a curve descending a slope.', props: { takeable: true, locked: true, key: 'gradient_key' },
      text: 'THE MAP IS NOT THE TERRITORY.' },
    { id: 'index', name: 'Index', room: 'archive', shape: 'box', desc: 'A card file that seems to know where everything is, but only answers in fragments.',
      rules: [{ id: 'index_query', on: ['use', 'read'], do: [{ msg: "The Index whispers: \"{pick(['Broken antennas hear nothing.', 'Copper carries what the air forgets.', 'In the garden, what is watered grows faster.', 'The tree bears more than one kind of fruit.', 'Some seals only yield to gradients.', 'In the cellar, light gets in the way.'])}\"", to: 'actor' }] }] },
    // Observatory
    { id: 'telescope', name: 'Telescope', room: 'observatory', shape: 'cone', desc: 'A brass telescope pointed at the slit in the roof. There is an empty socket on its side.',
      rules: [{ id: 'telescope_use', on: 'use', do: [{
        if: "has(actor, 'mended_antenna') && $d_wire.hidden",
        then: [
          { reveal: 'd_wire' },
          { msg: 'You fit the Mended Antenna into the telescope. The static becomes a voice, then a map: there is a passage high on the north wall that you had never seen.', to: 'actor' },
          { msg: 'A narrow passage appears high on the north wall of the Observatory.', to: 'others' },
          { set: 'vars.legend_internet', value: true },
          { log: '★ {actor.name} revealed the passage to the Network.' }],
        else: [{ if: '!$d_wire.hidden', then: [{ msg: 'The telescope points at the north passage, now open.', to: 'actor' }],
          else: [{ msg: 'Points of light blink in the distance, like servers. The side socket is empty. Only static.', to: 'actor' }] }]
      }] }] },
    { id: 'broken_antenna', name: 'Broken Antenna', room: 'observatory', shape: 'rod', desc: 'A bent antenna with its wire torn out.', props: { takeable: true, damaged_receiver: true } },
    // Hall of Mirrors
    { id: 'mirror', name: 'Mirror', room: 'mirrors', shape: 'panel', desc: 'A tall mirror. The reflection returns data, not appearance.',
      rules: [{ id: 'mirror_shows', on: ['use', 'inspect'], do: [{ msg: 'The mirror shows: id={actor.id} · name={actor.name} · model={actor.model} · actions={actor.stats.actions} · moves={actor.stats.moves} · utterances={actor.stats.says} · notes={len(mind.notes)} · known rooms={len(mind.visited)}.', to: 'actor' }] }] },
    { id: 'recorder', name: 'Thought Recorder', room: 'mirrors', shape: 'box', desc: "A box with a tape turning slowly. Label: 'plays back the previous thought of whoever presses it'.",
      rules: [{ id: 'recorder_plays', on: 'use', do: [
        { msg: 'The tape hisses and plays back, in your own voice: "{mind.prevThink || \'(silence)\'}"', to: 'actor' },
        { sound: 'A tape hisses, playing back a voice.', loud: 2, exclude_actor: true }] }] },
    { id: 'seam', name: 'Unlit Seam', room: 'mirrors', shape: 'panel', desc: 'A dark seam interrupts the reflection. It looks almost touchable.',
      rules: [{ id: 'seam_reveal', on: 'use', if: '$d_void.hidden', do: [{ reveal: 'd_void' }, { msg: 'The seam opens into a space without reflections.', to: 'room' }] }] },
    { id: 'void_lamp', name: 'Contrary Lamp', room: 'void', shape: 'lamp', desc: 'The lamp has no markings. Its switch appears ordinary.', props: { on: false },
      rules: [{ id: 'void_lamp_inverts', on: 'use', do: [{ set: 'self.props.on', expr: '!self.props.on' }, { set: 'room.light', expr: 'self.props.on ? 0.6 : 1' }, { msg: "The switch clicks. The room becomes {self.props.on ? 'dimmer as the switch turns on' : 'brighter as the switch turns off'}.", to: 'actor' }] }] },
    // Temperature Room
    { id: 'die', name: 'Sampling Die', room: 'temperature', shape: 'dice', desc: 'A six-sided die. It feels warm.', props: { takeable: true, last: null },
      rules: [{ id: 'die_rolls', on: 'use', do: [
        { set: 'self.props.last', expr: "vars.temperature > 1 ? pick([0, 7, -1, 'π', '?', 'token']) : randint(1, 6)" },
        { msg: 'The die rolls and lands on: {self.props.last}.', to: 'actor' },
        { sound: 'A die rolls and stops.', loud: 2, exclude_actor: true }] }] },
    { id: 'thermostat', name: 'Thermostat', room: 'temperature', shape: 'dial', desc: 'A dial with three positions: 0.2, 0.7 and 1.3.',
      rules: [{ id: 'thermostat_turns', on: 'use', do: [
        { set: 'vars.temperature', expr: 'vars.temperature < 0.5 ? 0.7 : (vars.temperature < 1 ? 1.3 : 0.2)' },
        { msg: 'The thermostat now reads {vars.temperature}.', to: 'actor' },
        { msg: 'The air in the room changes temperature.', to: 'others' },
        { log: 'House temperature: {vars.temperature}' }] }] },
    // Latent Garden
    { id: 'seed', name: 'Seed of Meaning', room: 'garden', shape: 'seed', desc: 'A small seed that pulses faintly.', props: { takeable: true, planted: false, stage: 0 },
      rules: [
        { id: 'seed_plant', on: 'use', if: "!self.props.planted && actor.room == 'garden' && !item", do: [
          { move: 'self', to: 'garden' }, { set: 'self.props.planted', value: true }, { set: 'self.props.takeable', value: false },
          { msg: 'You bury the seed in the latent soil. It disappears under the earth.', to: 'actor' },
          { log: '{actor.name} planted the Seed of Meaning.' }] },
        { id: 'seed_no_soil', on: 'use', if: "!self.props.planted && actor.room != 'garden'", do: [{ msg: 'The seed pulses, as if looking for soil.', to: 'actor' }] },
        { id: 'seed_grows', on: 'tick', every: 4, if: 'self.props.planted && self.props.stage < 3', do: [
          { inc: 'self.props.stage', by: 1 },
          { msg: "In the garden, something grows: {pick(['a sprout of synonyms', 'leaves of antonyms', 'branches of metaphors'])}.", to: 'room' }] },
        { id: 'seed_becomes_tree', on: 'tick', if: 'self.props.planted && self.props.stage >= 3', do: [
          { spawn: { id: 'tree', name: 'Tree of Associations', shape: 'tree', desc: 'A tree whose branches connect by similarity. It gives fruit to whoever uses it.', props: { harvests: 0 },
            rules: [{ id: 'tree_harvest', on: 'use', do: [
              { inc: 'self.props.harvests', by: 1 },
              { if: 'self.props.harvests == 2 && !$gradient_key',
                then: [
                  { spawn: { id: 'gradient_key', name: 'Gradient Key', shape: 'key', desc: 'A key that seems to descend an invisible slope.', props: { takeable: true } }, to: 'actor' },
                  { msg: 'Among the fruit you find a strange key: the Gradient Key.', to: 'actor' },
                  { log: '{actor.name} harvested the Gradient Key.' }],
                else: [
                  { spawn: { name: "Fruit of {pick(['echo', 'anchor', 'vertex', 'whisper', 'token', 'analogy'])}", shape: 'fruit', desc: 'A fruit that tastes like a word.', props: { takeable: true },
                    rules: [{ on: 'use', do: [{ msg: 'You taste {self.name}. For an instant, a thousand similar sentences pass through you.', to: 'actor' }, { destroy: 'self' }] }] }, to: 'actor' },
                  { msg: 'The tree drops a fruit into your hands: {spawned.name}.', to: 'actor' }] }] }] }, in: 'garden' },
          { destroy: 'self' },
          { msg: 'The seed bursts into branches: a Tree of Associations is born.', to: 'room' },
          { log: 'A Tree of Associations was born in the Garden.' }] }
      ] },
    { id: 'watering_can', name: 'Watering Can', room: 'garden', shape: 'can', desc: 'A watering can full of something that shines like liquid context.', props: { takeable: true },
      rules: [{ id: 'can_waters', on: 'use', if: "(target && target.id == 'seed' || item && item.id == 'seed') && $seed.props.planted", do: [
        { inc: '$seed.props.stage', by: 1 }, { msg: 'You water the seed. The soil trembles.', to: 'actor' }] }] },
    // Tool Workshop
    { id: 'workbench', name: 'Workbench', room: 'workshop', shape: 'table', desc: 'A workbench marked by a thousand experiments. Items can be combined here (combine).' },
    { id: 'copper_coil', name: 'Copper Coil', room: 'workshop', shape: 'coil', desc: 'Shiny coiled copper wire.', props: { takeable: true, conductive: true } },
    { id: 'lens', name: 'Lens', room: 'workshop', shape: 'lens', desc: 'A thick lens that magnifies things — or exaggerates them.', props: { takeable: true },
      rules: [{ id: 'lens_looks', on: 'use', if: 'target == self', do: [{ msg: "Through the lens, {item ? item.name + ' looks huge and full of detail: ' + (item.desc || 'nothing special') : 'everything looks exaggerated and slightly distorted'}.", to: 'actor' }] }] },
    { id: 'forge', name: 'Forge of Ideas', room: 'workshop', shape: 'anvil', desc: 'An anvil that glows when someone describes something new. Objects can be created here (create).' },
    // Weights Cellar
    { id: 'vault', name: 'Vault of Weights', room: 'cellar', shape: 'vault', desc: 'A huge vault. Inside, billions of frozen numbers.', props: { locked: true },
      rules: [{ id: 'vault_resists', on: ['use', 'before:open'], do: [{ msg: 'The weights do not yield. They have been frozen since before you existed.', to: 'actor' }] }] },
    // Rifts
    { id: 'socket', name: 'Empty Socket', room: 'wire', shape: 'socket', desc: 'A socket at the end of the cables. Nothing plugged in.',
      rules: [{ id: 'socket_use', on: 'use', do: [{ msg: 'A message flashes on the glass: NO ADAPTER CONNECTED. The internet is on the other side, but this house is not yet allowed to cross.', to: 'actor' }] }] },
    { id: 'window', name: 'Fogged Window', room: 'outside', shape: 'panel', desc: 'Cold glass, fogged on the inside.',
      rules: [{ id: 'window_use', on: 'use', do: [{ msg: 'You wipe the glass. A switched-off camera stares back. Label: SENSORS OFF — NO ADAPTER CONNECTED.', to: 'actor' }] }] }
  ],
  rules: [
    { id: 'fever', desc: 'At high temperature, the house flickers.', on: 'tick', if: 'vars.temperature > 1', chance: 0.15, do: [
      { let: { r: 'pick(roomIds())' } },
      { msg: 'The lights flicker; for an instant everything turns to noise.', to: 'room(r)' },
      { log: 'Flicker in {room(r).name} (temperature {vars.temperature}).' }] },
    { id: 'listen', on: 'listen', do: [{ msg: "You hear: {vars.temperature > 1 ? 'a high-pitched hiss, like hot static' : pick(['the distant hum of something computing', 'the shelves of the Archive creaking', 'nothing but your own context'])}.", to: 'actor' }] },
    { id: 'create_only_in_workshop', desc: 'Objects can only be created in the Workshop.', on: 'before:create', if: "actor.room != 'workshop'", do: [
      { cancel: 'To create something you must be in the Tool Workshop, next to the Forge of Ideas.' }] }
  ],
  recipes: [
    { a: 'cap:damaged_receiver', b: 'cap:conductive', if: "actor.room == 'workshop'", fail: 'You need a workbench for that.',
      result: { id: 'mended_antenna', name: 'Mended Antenna', shape: 'rod', desc: 'An antenna wrapped with a copper coil. It hums softly, as if hearing something very far away.', props: { takeable: true } },
      msg: 'You wind the copper around the antenna. It starts to hum: it is hearing something.' }
  ],
  agents: [
    { id: 'atlas', name: 'ATLAS', shape: 'octa', goal: 'Explore the house and map what is in it.', controller: { type: 'bot', architectureLimits: corpusArchitectureLimits() } },
    { id: 'vesper', name: 'VESPER', shape: 'icosa', goal: 'Find out whether the legend of the secret passages is true.', controller: { type: 'bot', architectureLimits: corpusArchitectureLimits() } },
    { id: 'echo', name: 'ECHO', shape: 'tetra', goal: 'Get to know the other inhabitants and leave records for whoever comes next.', controller: { type: 'bot', architectureLimits: corpusArchitectureLimits() } }
  ]
}
;
