# Changelog

All notable changes to THE HOUSE AT THE LIMIT are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
The instrument version has a single source: the `version` field of
`package.json`.

Every intentional change of engine behaviour ships with a version bump, an
entry here, and updated or new regression checks in the same change. A world
that does not use a new field keeps loading and running as before; a change of
a default is listed as **Breaking**.

This file starts with the work that follows the decision of 2026-12-13 to
unfreeze the engine (`docs/WORK-PLAN.md`); the earlier releases are described
in `README.md` and in the implementation notes in `docs/`.

## [Unreleased]

## [13.1.0] - 2026-12-15

Provenance of the code in every run manifest.

### Added

- `code_hash` in the run manifest: the SHA-256 of the app bundle with the
  instrument version neutralized, computed at build time and injected as
  `CODE_HASH` (the same marker mechanism as the version). It stays the same
  across version-only bumps and is available outside the browser;
  `engine_hash` remains the hash of the final script bundle, version included,
  and keeps identifying the exact artifact. `HL.CODE_HASH` exposes the build
  constant.
- `tests/test_provenance.py`: builds the artifact in a temporary tree with two
  versions, checks that `code_hash` is stable while `engine_hash` changes, and
  checks that a missing marker fails the build.

### Fixed

- The EXPERIMENT tab no longer rebuilds the PARTICIPANTS table under a model
  or provider field being edited; an edit that comes from the UI keeps
  `peopleSig` in step with the field, and changes made by the harness still
  re-render the table. This removes a race that could lose a model edit before
  the next tick.

## [13.0.0] - 2026-12-15

Streaming of model calls (server-sent events) is the default for
OpenAI-compatible endpoints.

### Breaking

- **OpenAI-compatible model calls stream by default.** A controller that does
  not declare `controller.stream` now sends `stream: true` (and
  `stream_options.include_usage` to api.openai.com), so existing worlds send
  different requests and record the new stream fields in the run manifest and
  behaviour block. Set `controller.stream: false` (or `"off"`) to keep plain
  responses.

### Added

- `controller.stream` and `controller.streamIdleTimeout`: streaming can be
  disabled per controller, and a stream silent for the declared timeout is cut
  as stalled without shortening a call that keeps sending data.
- Streamed reasoning and answer are visible while a call runs (`run.live`, the
  status bar, STREAMING NOW). A cut call keeps its partial reasoning and
  content and its stream telemetry (`stream` on the call).

## [12.0.0] - 2026-12-13

Phases 1b, 1c, 1d, 1e, 1f and 1g of the work plan. The internal limits of the
controller architectures (P7.8) become the declaration of the controller:
the engine keeps no ceiling of its own, and a controller that declares
nothing is unrestricted. The size of the vision frame is the exception: it
must be declared, and without it the engine refuses to run that controller
until the user specifies it. The built-in catalog and the default house
declare the values the engine used to impose, so that they behave as before
(107 worlds, same behaviour before and after). Phase 1d is the first
interface block: the isometric view becomes a free camera, and a participant
can be watched in first and in third person. Phase 1e is the second: an
interface for phones and for desktops, with clear controls and settings.
Phase 1f is the third: an EXPERIMENT tab where a chosen model configures the
world, and the user watches it run, takes part in it and changes it. Phase 1g
is the fourth: a harness does everything the interface does, in a window of
its own or through a page the user opened, and the user keeps control of the
house while it is done.

### Breaking

- **A controller that runs an architecture without declaring
  `controller.architectureLimits` has no ceiling.** The recall query, the
  number of episodes a recall returns, the number of episodes retrieved at the
  start of a turn, the size of an arithmetic expression (characters and
  tokens), the number and the magnitude of the values of a statistics request,
  the number of tool requests honoured in one pass and the length of a
  specialist draft are no longer capped by the engine. A world that needs the
  old behaviour declares `controller.architectureLimits` (the values are in
  `corpusArchitectureLimits` of `src/world/catalog/registry.js`).
  `Engine.preflight()` reports the ceilings a controller leaves undeclared;
  the interface warns before the run and lets the user proceed.
- **A vision controller without a declared `frameSize` is refused.**
  `Engine.preflight()` reports the refusal, `beginTick()` throws, and the
  architecture returns no decision and makes no call. In the interface the run
  is blocked until the user gives the size.

### Added

- `controller.architectureLimits`, declared per agent: `queryChars`,
  `recallEpisodes`, `preloadedEpisodes`, `expressionChars`,
  `expressionTokens`, `statValues`, `statMagnitude`, `toolRequests`,
  `draftChars` and `frameSize`. `null`, `"off"` and `false` are read as no
  ceiling; `0` lets nothing through. `HL.archLimits(controller)` resolves
  them, `HL.archDeclared(controller)` tells a declaration from a value the
  engine cannot read, and the linter reports an unknown key or a value that
  is not a number.
- **The behaviour hash** (decision D9): `HL.behaviourHash(state, opts)` hashes
  the state without the paths a test declares as not behaviour (by default
  `meta` and `agents.*.controller.architectureLimits`; `{ ignore: null }` for
  none). A world declares it in `meta.behaviourHash` (`enabled`, `ignore`),
  the experiment layer switches it with `Engine.setBehaviourHash(cfg)` (null
  returns to the declaration of the world), and the engine records it at the
  end of every tick in `log.behaviour_hashes` when it is on. It is off by
  default.
- `Engine.preflight()`: per agent, what the engine refuses (the vision frame)
  and what it warns about (the ceilings a controller leaves undeclared).
- The AGENTS tab shows the ceilings of the architecture of each agent and
  offers the choice: a blank field is no ceiling. Before a run the interface
  asks for the size of a missing vision frame (STEP, PLAY, N and SPACE go
  through the same gate) and asks once whether to proceed with undeclared
  ceilings.
- `architecture_limits` and `undeclared` in the run manifest, for every agent
  that runs an architecture, with `behaviour_hash` and `controller_preflight`
  at the top.
- Tests: 24 checks in `tests/test_mouldability.py` (11 for the controller
  architecture limits, 13 for the declarations the engine needs or warns
  about, the ceilings that used to be the engine's and the behaviour hash) and
  3 in `tests/test_schema.py`. `tools/catalog_state.py` compares the behaviour
  of every world with `HL.behaviourHash`.
- **A free isometric view (Phase 1d).** The orthographic camera turns 360°,
  tilts from the floor plan to near the horizon, zooms around the pointer and
  pans: drag to pan; shift, right or middle button + drag to rotate and tilt;
  the wheel zooms; two fingers pinch to zoom and twist or drag to rotate and
  tilt. The arrows rotate and tilt, `+` and `-` zoom, `0` resets, and a pad in
  the corner of the view does the same and repeats while it is held. PLAN and
  ISO are presets of the same camera, and the button frames the world again.
- **First and third person (Phase 1d).** 1ST and 3RD in the toolbar. A bar in
  the view shows the participant being followed, with the previous and the
  next participant, the 1ST/3RD switch and BACK; `[` and `]` step through the
  participants, 1–9 choose one (in the last person view used), Esc leaves.
  First person is the participant's own perception, as before. Third person
  follows a participant from behind and above and shows the world as the
  overview does, with the participant in it: drag, two fingers or the arrows
  orbit, the wheel or a pinch changes the distance.
- **Walls (Phase 1d).** A wall is filled only on the side that faces its room,
  so the walls between the camera and the interior never hide it. In third
  person a wall crossed by the line from the camera to the participant is not
  filled either.
- Tests: `tests/test_views.py`, 43 checks in a real browser — the structure,
  the free camera with the mouse, the keyboard, the pad and two fingers, first
  person, third person, the inspector and no page error.
- **One bar on phones (Phase 1e).** With 700 px of width or less, or 480 px
  of height or less, VIEW and the panels (LOG, AGENTS, WORLD, DATA, LAB,
  INSPECT, REPLAY, HELP, SETTINGS) are tabs of one bar at the bottom of the
  screen and only one is shown at a time. The view modes are an overlay at
  the bottom left of the view, next to the camera pad, and are hidden while
  a person view is shown. The header keeps the tick, the status and the run
  controls. Loading a scenario or entering a person view shows the VIEW tab.
- **SETTINGS (Phase 1e).** One tab lists the settings of the interface,
  grouped and described: speed, labels, secret passages, CRT, the log
  options (expand prompts, rules, autoscroll) and the layout. The shortcuts
  in the toolbar and in the log bar stay in sync with it, and every choice
  is kept in the browser.
- **Side by side (Phase 1e).** `SIDE` in the toolbar (and the LAYOUT section
  of SETTINGS) puts the view on the left and the panels on the right. The
  layout is stacked by default, the splitter resizes the view in both, and
  the choice and both sizes are kept in the browser.
- Tests: `tests/test_layout.py`, 98 checks in a real browser — the single
  bar, the toolbar and the view controls on a phone, the house framed clear
  of the controls, the touch targets, the panels that fit, SETTINGS, the
  desktop layouts, the phone boundary and no page error.
- **An experiment tab (Phase 1f).** EXPERIMENT is a tab of its own. The user
  chooses a provider and a model, describes the experiment and what is to be
  measured, chooses the base (a new world, or the current world as the
  starting point) and the role of the model: it designs only; it designs and
  is the subject; or it designs and another provider and model are the
  subjects. One call returns a complete world. The answer is parsed,
  validated and linted before anything is loaded, and shown as a summary —
  rooms, objects, inhabitants and who controls them, measures, truth,
  warnings — with LOAD, EDIT IN WORLD and ASK THE MODEL TO FIX IT. Nothing is
  loaded without a click. The description, the measures and the designer's
  configuration travel in `meta.experiment` of the world.
- **Participants (Phase 1f).** After the load, one row per inhabitant with
  its controller: bot, scripted extra, LLM (provider and model) or a person.
  The role chosen at configuration time decides the default, and every
  inhabitant can be changed.
- **World control by a person (Phase 1f).** While the experiment runs: a
  message to everyone or to one inhabitant, a variable set, or any patch the
  engine accepts. A change asked for while a tick is in progress waits for
  the tick to end. The engine records each one as a `patch` event with
  `by: 'human'` and the patch itself.
- **Observation (Phase 1f).** A live feed of the calls, newest first: tick,
  inhabitant, model and effective provider, status (`executed`,
  `parse_error`, `empty_response`, `timeout`, `transport_error`, `absent`,
  or waiting), latency, tokens and cost. Each row opens on the system prompt,
  the observation as sent, the history, the raw response, the private
  reasoning trace, the declared decision and the result. FOLLOW puts the
  view in third person on that inhabitant. The measures of the world and its
  truth are listed with their current values, and each measure says whether
  it reads prose.
- Tests: `tests/test_experiment.py`, 51 checks in a real browser, with the
  reference model and intercepted routes only — the world configured from a
  description, the answer that is not loaded without a click, the invalid
  answer sent back to the model for a fix, the roles, the participants, a
  person answering for an inhabitant, the world control by a person, the
  feed, the measures and no page error.
- **The control API of the page (Phase 1g).** `window.HAL_HARNESS.call(name,
  args, meta)` over a registry of named commands — one per control of the
  interface, each calling the same code as the control — plus `eval`. The
  registry lists itself (`commands`) and carries the table control → command
  (`coverage`). The dialogs that block a run are answered with declared
  arguments (`frameSize`, `proceed`); without the answer the command returns
  what is missing and no native dialog opens. The errors are `unknown_command`,
  `bad_args`, `held_by_user`, `paid_not_allowed`, `blocked_by_dialog`,
  `refused`, `failed` and `timeout`.
- **A command line any harness can use (Phase 1g).** `tools/house.mjs`
  (`npm run house`), no dependencies: `open` starts a Chromium window of the
  harness's own and drives it over the DevTools protocol (screenshots, real
  clicks, keys, viewport); `serve` starts a local server (loopback by default,
  `--lan` for a phone) that serves the house and bridges a page the user
  opened; `pages`, `use`, `status`, `close`; and every command of the registry,
  with JSON on stdout and exit codes.
- **The open house (Phase 1g).** A strip in the page shows that a harness is
  driving, which one, its last commands and what the user did. STOP & HOLD
  stops the simulation and holds the harness to reading until the user
  releases it; TAKE OVER gives an inhabitant to the user and GIVE BACK returns it;
  SPAWN ME adds the user's own character to the current world at any moment
  and REMOVE ME takes it out.
- **Model calls (Phase 1g).** A command that would call a model at a remote
  provider is refused (`paid_not_allowed`) until the session allows it
  (`harness.allow-paid`, or ALLOW MODELS in the strip); local providers and
  the reference model never need it. The API key of a provider and the
  "remember keys" choice stay with the user: no command reads or writes them,
  and a key-shaped string never leaves the page in a result. `eval` is guarded
  by neither.
- **The record (Phase 1g).** A patch applied by the harness is a `patch` event
  with `by: 'harness'` and the patch itself; the commands of the harness are
  lines of the LOG pane, next to the user's.
- **Visible windows (Phase 1g).** Every suite opens its browser through
  `tests/browser.py`: headless by default, `HOUSE_HEADED=1` shows the window.
- Tests: `tests/test_harness.py`, 192 checks in a real browser, with the
  reference model and intercepted routes only — the contract of the page, the
  commands of every pane, the open house, model calls, the key, the characters
  of the user across a reload, the parity of every tab, the command line, the
  bridge and no page error. One more with `HOUSE_HEADED=1` and a display: the
  visible window of the command line.

### Changed

- The vision frame is drawn at `frameSize` and every coordinate scales with
  it. It is not drawn at a size nobody declared: 112, the native resolution,
  is what the built-in worlds declare and what the interface suggests.
- `archRecall(E, aid, query, cap)` takes the ceiling the controller declares
  for that kind of recall (the one the model asks for, or the one retrieved at
  the start of a turn); without a declaration it returns every matching
  episode.
- CI runs the full suite on every pull request (decision D6).
- The statistics tool computes its minimum and its maximum with a loop, so
  that a request without a ceiling on the number of values does not overflow
  the stack.
- `archCalculate(code, maxTokens)` takes the ceiling on the tokens; without
  one the interpreter accepts any length.
- The toolbar button `3D` is now `ISO`, and the participant bar replaces the
  `MY OBSERVATION` button of the first-person view. A click on an agent still
  sees through its eyes; in third person it follows that agent instead, and a
  click on the agent already followed opens its record.
- Keyboard shortcuts with Ctrl, Alt or Cmd are left to the browser, and keys
  typed in a field of the interface never move the camera.
- **Touch (Phase 1e).** With a coarse pointer every control has a hit area of
  at least 44 × 44 px, the splitter included, and fields use a 16 px font so
  that a phone does not zoom the page when a field takes the focus.
- **Panels on a phone (Phase 1e).** A table wider than its panel scrolls
  inside its own box, and selects, fields and fieldsets shrink to the panel:
  no panel scrolls sideways as a whole.
- **The house is framed clear of the controls (Phase 1e).** The free view
  frames the world in the largest part of the view that the camera pad and
  the view modes leave free, in the orientation the camera is going to: the
  pad covers no room, and the isometric view of a portrait phone shows the
  whole house.
- **The header on small screens (Phase 1e).** On a phone the header carries
  the tick, the status and the run controls, and the name of the instrument
  is left to the page title; with 1100 px of width or less, and on a touch
  screen up to 1300 px, the name of the world is dropped from the header.
- **The manual dialog can be put aside (Phase 1f).** While a tick waits for
  a person, the dialog can be put aside: the tick still waits, and the person
  can read the feed or change the world; a chip brings the dialog back.
- `Engine.patch(p, { by, record })`: the caller declares who applied the
  patch (`by`) and whether the `patch` event also carries the patch itself
  (`record`). Without the options the event is as before: the operation and
  what it applies to, never the patch itself (an agent may carry a key).
- **The run controls know who started the tick (Phase 1g).** `stepOnce`,
  `toggleRun` and `startRun` take the driver (`user` or `harness`); a tick the
  harness started never runs while the user holds the house. A pause by the
  user holds the harness to reading until the user runs again.
- **The dialogs of the run gate (Phase 1g).** The prompt for the size of the
  vision frame and the confirmations for the undeclared ceilings and for
  strict comparability go through `App.askText` and `App.askYes`, so that a
  harness answers them with declared arguments.
- **A world replaced while a reply is pending (Phase 1g).** Loading another
  world resolves the manual replies still waiting: the old turn is dropped
  instead of waiting forever.
- **An inhabitant added at runtime (Phase 1g).** A restart keeps it in its
  room: the user's own character survives a restart; loading another scenario
  leaves it out.
- **The strip of the harness (Phase 1g).** It updates its buttons in place
  instead of rebuilding them at every redraw.
- **The replay commands of the harness (Phase 1g).** They follow the run they
  replay, so a replay opened while the run advances stays on the run's tick.
- The tape of decisions in JSONL is read by `App.loadMockTapeText`, shared by
  the file box of the AGENTS tab and by the harness command.

## [11.0.0] - 2026-12-13

Phase 1 of the work plan — hygiene and authoring foundations. The engine
imposes no restriction of its own: a world that declares nothing is
unrestricted, and every limit, capability, channel, role and view is a
declaration of the scenario. The built-in catalog and the default house
declare what used to be the engine's default, so that they behave as before
(107 worlds, same state hashes before and after).

### Added

- **The world format as data.** `WORLD_SCHEMA`
  (`src/engine/schema/world-schema.js`) with its renderers
  `renderAuthorGuide`, `renderReference` and `schemaJson`, exported as `HL.*`.
  `AUTHOR_GUIDE` is generated from it, and `tools/export_schema.mjs` writes
  `docs/world.schema.json` and `docs/AUTHORING.md` (`--check` fails when they
  are out of date).
- **A semantic linter.** `HL.lintWorld(world)` checks `$id` references, `on`
  events, `set` and `inc` paths, spawn id collisions, door adjacency, unused
  variables and rules, and the grid of each room. It is exposed as VALIDATE in
  the WORLD tab. It advises and never blocks a load: only what `validateSpec`
  refuses stops a world.
- **Patch completeness.** `modify_entity`, `remove_room`, `add_agent` and
  `remove_agent`, and `set` with an optional `scope`. `Engine.patch` is
  transactional — a patch that fails midway leaves the state unchanged — and
  every patch is logged as `{ type: 'patch', op, target, text }`.
- `observation_sent` in the `request_payload` of the architecture calls and of
  manual play: exactly what the model received.
- `Engine.roomLayout(roomId)`: the cells of a room, the one layout that the
  observations and the 3D view share.
- Tests: `tests/test_bundler.py` (12 checks), `tests/test_schema.py` (24) and
  `tests/test_mouldability.py` (184: patch operations, linter, DSL fuzz,
  snapshot round trip, permissive defaults, immersion, spatial truth, no
  drift).
  `tools/catalog_state.py` records and compares the state hashes of every
  catalog world.

### Changed

- The bundler fails on a layering violation (a module of `engine/` or `world/`
  importing `app/`) and on an unused import; the three dead imports of `app/`
  are gone.
- `validateSpec` keeps only what cannot run; everything else it used to refuse
  is now a linter finding.
- The guard of house mode is a declaration of the episode (`rolesOnly: true`,
  with its own `guardVerbs`), not a rule of the engine.
- The tolerance of the distribution sum is per engine
  (`meta.tolerances.distributionSum`) instead of a module-level constant.
- The prompt takes its lines from `meta.prompt` (`genericHints`, `beliefs`,
  `evidence`, `forecast`, `forecasts`, `meeting`, `channels`,
  `fieldDescriptions`), a scenario may replace the AUTHOR GUIDE
  (`meta.prompt.authorGuide`, an empty string removes it), and the custom
  fields declared in `meta.prompt.fields` are kept in the decision record.
- The 3D view places the objects with `Engine.roomLayout` instead of slots of
  its own.
- The run manifest records the resolved `meta.limits` (the 22 keys of the
  preset plus every override) and `meta.memory` (7 keys).

### Breaking

- **A world that declares nothing is unrestricted.**
  - `meta.capabilities` (`allowCreate`, `createAnywhere`,
    `createStructuredProps`, `allowAgentRules`, `maxInventory`) and
    `meta.memory` (`recentTurns`, `maxNotes`, `evidenceMemory`,
    `maxBeliefsPerTurn`, `maxEvidenceIds`, `maxChat`) are optional, and so are
    `meta.limits` and `meta.limitsPreset`. The legacy keys are still read when
    they are declared. `null` means unlimited and `0` a ceiling of zero.
  - A world without `limitsPreset` uses `sandbox`, where every limit is
    `null`.
  - With the default `allowAgentRules` the AUTHOR GUIDE is part of the prompt;
    `meta.prompt.authorGuide: ""` removes it.
  - The verb list is not closed: `validateIntent` no longer refuses a verb it
    does not know, and `meta.channels` may declare new channels.
  - The built-in catalog and the default house declare what used to be the
    engine's default.
  - A world that uses a name of `Object.prototype` as an id no longer loads
    (see Fixed).
  - The state hash of a world that declares its policy changes with the
    declaration, because `stateHash()` covers `meta`. The final state without
    `meta` is identical for the 107 shipped worlds (`tools/catalog_state.py`).
- **Immersion in every controller.** The architecture modes and manual play
  apply `agentView` to the current observation, to the episodes an architecture
  recalls and to the vision frame; the manual panel shows and sends the view. A
  world that uses the immersion options with those controllers receives
  different observations.
- **Spatial truth.** `_layout` reads `entity.pos` (a cell of a 5×5 grid, clamped
  to 0..4) and falls back to the first free cell from a hash of the id; the
  `coords` encoding gives numeric `x` and `y`; the `ascii` encoding is a 5×5
  grid that names the objects sharing a cell. The vision frame and the 3D map
  use the same cells. P1.4 (`encoding`) and the `vision` architecture change.

### Fixed

- Names of `Object.prototype` (`constructor`, `toString`, …) used as ids,
  verbs, channels or keys: the engine's maps have no prototype and its reads
  look at own properties only. `validateSpec`, `add_room`, `add_door` and
  `add_agent` refuse those ids; `add_entity` and `spawn` rename them.
- A `meta.meeting` without a list, and malformed `meta.forecasts` or
  `meta.clues`, are ignored instead of throwing.
- A limit of `0` truncates to nothing instead of passing the text through.
- The chips of manual play follow the view: a field the view hides is not
  offered.

## [10.4.0] - 2026-12-13

Phase 0 of the work plan — baseline and guardrails. No change of engine
behaviour: the version stays `10.4.0`.

### Added

- `docs/WORK-PLAN.md`: the plan for the unfrozen engine — phases, working
  agreement, risks and open decisions.
- `CHANGELOG.md`: this file.

### Changed

- The instrument version has a single source, the `version` field of
  `package.json`. The new `src/version.js` and the `<title>` of
  `src/shell/head.html` carry the marker `@INSTRUMENT_VERSION@`, which
  `build/build.mjs` replaces at build time; the build now fails when the marker
  is lost or the version is not a semantic version. The engine manifest, the
  evaluator, the exports of the LAB tab and the matrix runner read the version
  from there. The exported packages carry the same `instrument_version` and
  `engine_version` as before.
- `tools/run_p8_matrix.py` and `tools/export_p8_pilot.py` report the version of
  the instrument that produced the packages instead of a hard-coded one.
- `tests/test_p8.py` compares the version of the package with `package.json`
  instead of a literal.
- `CONTRIBUTING.md`: the rule "the instrument does not change" is replaced by
  the working agreement of the work plan.
- `README.md`, `docs/ARCHITECTURE.md` and `CONTRIBUTING.md`: the equivalence
  suite and `reference/` are documented as historical and no longer a gate
  (decision D2).
- `docs/WORK-PLAN.md` and `CONTRIBUTING.md`: the working agreement states the
  principle "no policy in the engine" — the default is unrestricted and the
  engine applies whatever a scenario declares — and Phase 1 gains the
  inventory that moves the restrictions the engine still carries into the
  scenarios.

### Fixed

- `.gitignore`: `artifacts/` and `packages/equivalence/` were not ignored,
  because a trailing comment on a pattern line is part of the pattern. Test
  runs left untracked files in the working tree.
