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

## [12.0.0] - 2026-12-13

Phase 1b of the work plan — the internal limits of the controller
architectures (P7.8) become the declaration of the controller. The engine
keeps no ceiling of its own: a controller that declares nothing is
unrestricted. The built-in catalog and the default house declare the values
the engine used to impose, so that they behave as before (107 worlds, same
behaviour before and after).

### Breaking

- **A controller that runs an architecture without declaring
  `controller.architectureLimits` has no ceiling.** The recall query, the
  number of episodes a recall returns, the size of an arithmetic expression
  (characters and tokens), the number and the magnitude of the values of a
  statistics request and the size of the vision frame are no longer capped
  by the engine. A world that needs the old behaviour declares
  `controller.architectureLimits` (the values are in
  `corpusArchitectureLimits` of `src/world/catalog/registry.js`).

### Added

- `controller.architectureLimits`, declared per agent: `queryChars`,
  `recallEpisodes`, `expressionChars`, `expressionTokens`,
  `statValues`, `statMagnitude` and `frameSize`. `null`, `"off"` and
  `false` are read as no ceiling; `0` lets nothing through.
  `HL.archLimits(controller)` resolves them, and the linter reports an
  unknown key or a value that is not a number.
- The AGENTS tab shows the ceilings of the architecture of each agent and
  offers the choice: a blank field is no ceiling.
- `architecture_limits` in the run manifest, for every agent that runs an
  architecture: the ceilings that applied, resolved.
- Tests: 11 checks in `tests/test_mouldability.py` (controller architecture
  limits, the interface included) and 2 in `tests/test_schema.py`.
  `tools/catalog_state.py` compares the behaviour of every world (the state
  without meta and without the declarations on a controller).

### Changed

- The vision frame is drawn at `frameSize` and every coordinate scales with
  it. Without a declaration it keeps the native 112 pixels: a resolution is a
  parameter of the renderer, not a ceiling.
- The statistics tool computes its minimum and its maximum with a loop, so
  that a request without a ceiling on the number of values does not overflow
  the stack.
- `archCalculate(code, maxTokens)` takes the ceiling on the tokens; without
  one the interpreter accepts any length.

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
