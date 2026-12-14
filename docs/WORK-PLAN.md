# The House at the Limit — Work Plan for the Unfrozen Engine

| Field | Value |
|---|---|
| Status | Approved by Claudio on 2026-12-13; Phase 0 and Phase 1 done and merged; Phases 1b, 1c, 1d, 1e, 1f and 1g done and merged locally, not published; D1 to D12 decided; the interface of this version: Phases 1d, 1e, 1f and 1g done |
| Date | 2026-12-13 |
| Current instrument version | 12.0.0 (local, not published) |
| First milestone | 11.0.0 |
| Design principle | No policy in the engine: restrictions live in the scenarios (Claudio, 2026-12-13) |
| Author | Claudio Drews |
| Co-author | Mcode (minimax) — MiniMax Code, model MiniMax-M4 |
| Scope | `src/`, `build/`, `tests/`, `tools/`, `docs/`, `CONTRIBUTING.md`, `README.md` |

## Context

**Origin:** Claudio Drews's decision of 2026-12-13 to lift the "frozen instrument" rule of `CONTRIBUTING.md`, after the repository analysis of the same day and the results of the earlier experiments.
**Intent:** give the house a planned path from a measurement instrument with a fixed engine to a mouldable experimentation environment, with rooms, objects, triggers and roles as first-class citizens, while keeping the repository verifiable at every step.

## 1. Decision recorded

The rule "the instrument does not change" is removed. The engine may change its behaviour.

A second decision of the same day sets the design principle: the engine and the shipped resources impose no restriction of their own. Every limit, capability, verb, channel, role, trigger and view is configuration of the scenario that runs on the house; the default is unrestricted, and the engine applies whatever a scenario declares. A restriction belongs in the test or world that needs it.

The earlier results point at the instrument, not only at the models:

- **P9 Prototype Room** needed four engine revisions to stop the engine from breaking the appearance of reality (`experiments/p9-prototype-room/README-ENGINE-CHANGE.md`).
- **HAL-SB1** was closed after the calibration and before any threat-arm data: the calibration hit a ceiling and the instrument turned out simpler than the protocol assumed (`README.md`, *Closed evals*).
- The **repository analysis of 2026-12-13** found ten gaps between what the house promises (programmable rooms, objects, triggers, roles, convincing contexts) and what the engine offers.

What replaces the rule is the working agreement in Section 3.

## 2. Findings that drive the plan

| Finding | Phase |
|---|---|
| The engine carries policy of its own: restrictive defaults, closed lists, a fixed prompt framing, a guard in house mode and a global tolerance; restrictions belong in the scenarios | 1 |
| Rooms are not first-class: no services, state, access or capacity; `size` is visual only; rooms cannot be removed at runtime | 2 |
| Objects have no types, containers or quantities | 3 |
| No state-change trigger, no world clock, no deadlines | 4 |
| Roles are text: no permissions, knowledge or visibility per role | 5 |
| Perception is a patched schema; immersion options do not apply to every controller; positions are invented | 1 (consistency), 6 (design) |
| Editing is raw JSON; one world in storage; no library, versions or undo | 7 |
| Validation is syntactic; the authoring guide lags the engine; no schema | 1 |
| No test calls `E.patch()`; the authoring paths are untested | 1 |
| The engine imports `app/` (three dead imports); the bundler does not enforce layering | 1 |
| No headless runner for arbitrary worlds | 8 |
| The version is hard-coded in ten places; there is no changelog | 0 |

## 3. Working agreement

- **Artifact:** the single-file `index.html`, zero runtime dependencies, no minification, English only. Unchanged.
- **Layering:** `engine/` and `world/` never import `app/`; the bundler enforces it from Phase 1.
- **No policy in the engine:** the engine and the shipped resources impose no restriction of their own. Every limit, capability, verb, channel, role, trigger and view is configuration of the scenario; the default is unrestricted, and the engine applies whatever a scenario declares. A restriction belongs in the test or world that needs it. The built-in catalog and the default house are tests: they may pin presets and capabilities. A ceiling the engine used to impose is removed and becomes a declaration (decisions D7 and D11).
- **World policy vs controller definition:** what a world restricts is declared by the world (`meta.capabilities`, `meta.memory`, `meta.limits`, `meta.channels`, roles). What a controller is — its tools and the internal limits of the P7.8 architectures — belongs to the controller: a scenario may set it per agent, and the engine never applies it as a restriction on a world. The internal limits are declared in `controller.architectureLimits` (decision D7). The engine keeps no ceiling of its own: a controller that declares none runs without one, and the engine warns before a run proceeds with undeclared ceilings and lets the user proceed (decision D11). The size of the vision frame is the one value that must be declared: without it the engine refuses to run that controller (decision D10).
- **Behaviour changes:** every intentional change of engine behaviour ships with a version bump, a `CHANGELOG.md` entry, and updated or new regression checks in the same change.
- **Existing worlds:** a world that does not use a new field behaves exactly as it does in 11.0.0 (decision D4). A default changes only as a breaking change, with a major version bump and an entry in the changelog.
- **Gate:** `npm run check` and `npm run test:quick` on every push; `npm test` (the full suite) on every pull request and before every merge (decision D6).
- **Behaviour hash:** The hash of the behaviour lives in the engine, is switched on or off by the test or experiment that needs it, and is configured by it (decision D9).
- **Evidence:** How the evidence a test collects is treated belongs to the design of the test, is declared with it and may vary. Evidence is never final and never limits the design of a test until the test is adequate for what it sets out to do. Older tests and the packages they produced are historical records: informative about what worked, what did not, and what to watch for before and during a test (what is really being tested, the design of the test, its feasibility). The suite is being extended with new tests and experiments (decision D8).
- **Publication:** Nothing is pushed or published without Claudio's explicit request; for now the development is local only (decision D12).
- **Branches:** one phase per branch and pull request, named `<type>-<topic>` as in the existing history.
- **Cost:** no paid API call in tests or CI; the local reference model is the only provider used. Paid runs need Claudio's explicit approval.
- **Commits:** every commit in this repository is authored and SSH-signed by Claudio Drews with a plain `git commit`; the co-author is credited with the trailer in Section 8.

## 4. Versioning and baselines

- The first release that changed engine behaviour is **11.0.0** (decision D1, 2026-12-13); the next one is **12.0.0** (decision D7, 2026-12-13: the default of the controller architectures changes). The version moves from one source (`package.json`), read by the engine, the exports and the tools.
- `reference/` (EN-10.3 and EN-10.3.1) stays in the repository as a historical baseline. `npm run test:equivalence` is no longer a gate (decision D2, 2026-12-13): it was run in Phase 0 to record the starting point and stays available on demand.
- The regression suites become the gate. A check that encodes an intentionally changed behaviour is updated in the same commit, with the reason in the changelog.
- The behaviour hash (decision D9) is part of the engine: it hashes the state without the paths a test declares as not behaviour. A test or experiment switches it on and configures it; switched off, it costs nothing and nothing changes. The comparison of the catalog before and after a migration (`tools/catalog_state.py`) uses it.

## 5. Phases

| Phase | Milestone | Size | Status |
|---|---|---|---|
| 0 — Baseline and guardrails | 11.0.0 | S | Done (2026-12-13) |
| 1 — Hygiene and authoring foundations | 11.0.0 | M | Done (2026-12-13), merged into `main` |
| 1b — Configurable controller architectures | 12.0.0 | S | Done (2026-12-13), on `feat-controller-architecture-limits` |
| 1c — Behaviour hash, declared vision frame, last ceilings | 12.0.0 | S | Done (2026-12-13), on `feat-engine-hash-frame-ceilings` |
| 1d — Camera and views | 12.0.0 | M | Done (2026-12-13), on `feat-camera-views` |
| 1e — Phones and desktops | 12.0.0 | M | Done (2026-12-13), on `feat-phones-desktops` |
| 1f — Experiment and observation | 12.0.0 | L | Done (2026-12-13), merged into `main` |
| 1g — Control by the harness, with the house open | 12.0.0 | M | Done (2026-12-13), merged into `main` |
| 2 — Rooms as first-class objects | 12.1.0 | L | Not started |
| 3 — Object kinds | 12.1.0 | L | Not started |
| 4 — Triggers and time | 12.2.0 | M | Not started |
| 5 — Roles | 12.2.0 | L | Not started |
| 6 — Perception layer | 13.0.0 | L | Not started |
| 7 — Authoring UX and world library | 13.0.0 | L | Not started |
| 8 — Headless runner and operations | 13.0.0 | M | Not started |

Sizes are rough: S is hours, M is days, L is one to two weeks of focused work.

### Phase 0 — Baseline and guardrails

No engine change. The goal is to know where the repository starts and to replace the old rule.

1. Install the test dependencies (`python3 -m pip install -r tests/requirements.txt`). The Playwright Python module is missing on this machine; the browsers are already in `~/.cache/ms-playwright`.
2. Record the baseline in this file: `sha256` of `index.html`, `npm run check`, `npm test` (expected 434/434) and one last `npm run test:equivalence` against `reference/`.
3. Rewrite `CONTRIBUTING.md` with the working agreement of Section 3.
4. Create `CHANGELOG.md` at the root and single-source the version. It is currently hard-coded in `package.json`, `src/engine/core/engine.js:87`, `src/engine/eval/evaluator.js:93`, `src/app/ui/lab.js:308`, `src/app/ui/lab-matrix.js:177`, `:809`, `:826`, `:920`, `tools/run_p8_matrix.py:315`, `tools/export_p8_pilot.py:48` and `:75`.
5. Mark `tests/test_equivalence.py` and `reference/` as historical in the documentation.

**Baseline (2026-12-13, tree `0ea63a9`, before any change).**

| Item | Result |
|---|---|
| `sha256(index.html)` | `eb15a8ab5c61f384aee6f64afb9bc03d2f7eea04bf42f3a1e13ee58d4b428f5f`, unchanged after a rebuild (the build is reproducible) |
| `npm run check` | bundle ok (1083138 bytes of JavaScript), bundle parses clean |
| `npm test` | 434/434 (323 PASS + 111 OK), 0 failures, 1 min 07 s |
| `npm run test:equivalence` | 32/32 against `reference/house-at-the-limit-EN-10.3.1.html`, 26 s |
| Environment | Node v26.14.0, npm 11.21.3, Python 3.14.10, Playwright 1.65.3, Chromium 159.0.8154.6 |

The test dependencies were installed in `.venv/`, because the system Python is
externally managed (PEP 668): `python3 -m venv .venv`, then
`.venv/bin/python -m pip install playwright==1.65.3`, the version that matches
the Chromium already in `~/.cache/ms-playwright`. `npm test` must be run with
that environment active.

**Acceptance:** the baseline is recorded; `CONTRIBUTING.md` and `CHANGELOG.md` are updated; the version has one source; the quick suite is green.

**Result (2026-12-13):** met. After the changes `npm run check` passes,
`npm test` is 434/434 in 1 min 07 s, `npm run test:equivalence` is 32/32 in
25 s, and the rebuilt artifact is
`sha256 = 0f283e6a0b758ea85f60efa6968e277f5e92f78afd8ba4da2e63299bb32d196e`.
The version now lives only in `package.json`: `src/version.js` and the
`<title>` of the shell carry a marker that `build/build.mjs` replaces, and the
build fails when the marker is lost or the version is not a semantic version.
The equivalence suite and `reference/` are documented as historical and no
longer a gate (D2, decided on 2026-12-13).

### Phase 1 — Hygiene and authoring foundations

The first milestone. Three items change behaviour and are documented as such.

1. **Layering.** Remove the three dead imports from `app/` (`src/engine/core/verbs.js:4`, `src/engine/agent/decision.js:4`, `src/engine/agent/action.js:4`). Make `build/bundle.mjs` fail on an `engine/` or `world/` module importing `app/`, and on an unused import.
2. **Policy inventory.** Move every restriction the engine and the shipped resources still carry into the scenarios, so that a world which declares nothing is unrestricted. The inventory of 2026-12-13: the restrictive defaults (`maxInventory`, `maxNotes`, `recentTurns`, `agentRules`, `createAnywhere`, `createStructuredProps`), with an "unlimited" value where a cap exists; the lists a scenario may need to extend or narrow (verbs, channels, door states, prompt fields); the fixed prompt framing (identity, how the world works, memory channels, reply schema); the guard of house mode, off unless the episode declares it; the tolerance `TOL`, which becomes per-engine instead of a module-level global; and `validateSpec`, which keeps only what cannot run. The migration declares in every catalog protocol and in the default house the limits that are engine defaults today, and compares the state hashes of every catalog protocol before and after. *Behaviour change* for a world that declares nothing.
3. **Authoring source of truth.** Write a JSON Schema for the world format, generate `AUTHOR_GUIDE` from it, and add `docs/AUTHORING.md`. Document every effect (`wipe`, `keep`), function (`append`, `numOrNull`, `firstNumber`, `sideAnswer`, the `bayes*` family, `marketNoise`) and meta option (the immersion options, `conflictPolicy`, `memory.*`). The schema describes the extension points instead of freezing the current lists.
4. **Semantic linter.** Check `$id` references, `on` events against declared verbs, `set` and `inc` paths, `spawn` id collisions, door adjacency, unused variables and rules. Expose it as VALIDATE in the WORLD tab and reuse it in Phase 8. The linter advises; it never blocks a load.
5. **Patch completeness.** Add `modify_entity`, `remove_room`, `add_agent` and `remove_agent`; let `set` take an optional scope; keep every patch in the event log.
6. **Tests for mouldability.** Each patch operation with success and failure cases, linter cases, a DSL fuzz (random rules never throw) and a snapshot → load → same state hash round trip. A world that declares no limit is unrestricted; a protocol that declares one is bound by it.
7. **Immersion consistency.** Apply `agentView` in the architecture modes and in manual play, and record `observation_sent` for them. *Behaviour change* for worlds that use the immersion options with those controllers.
8. **Spatial truth.** `_layout` uses `entity.pos` with a deterministic fallback, and the vision frame uses the same layout. *Behaviour change* for P1.4 (`encoding`) and for the `vision` architecture.

**Acceptance:** the full suite is green with the new checks; the three behaviour changes are in the changelog; a world can be validated before it is loaded; a world that declares nothing is unrestricted.

**Result (2026-12-13):** met on `feat-phase-1-hygiene-authoring`, merged into `main` and pushed the same day.
`npm run check` passes and `npm test` is 654/654 (15 suites). The bundler fails
on a layering violation and on an unused import, and the three dead imports are
gone. A world that declares nothing is unrestricted; the catalog and the default
house declare what used to be the engine's default, and `tools/catalog_state.py`
reports 107 worlds before, 107 after, 0 behaviour differences. The schema is the
source of truth of the world format (`docs/world.schema.json` and
`docs/AUTHORING.md` are generated from it), and `HL.lintWorld` advises from the
WORLD tab without ever blocking a load. The patch operations `modify_entity`,
`remove_room`, `add_agent` and `remove_agent` exist, `set` takes a scope, and
every patch is transactional and logged. The three behaviour changes are in
`CHANGELOG.md` under 11.0.0: permissive defaults, immersion in the architecture
modes and in manual play, and spatial truth — the 3D view was moved to the same
layout as an extension of item 8. D4 was decided the same day (Section 7).

### Phase 1b — Configurable controller architectures

A short phase of its own, before Phase 2 (decision D7): the fixed limits of the P7.8 architectures stop being the engine's.

1. **Declaration.** `controller.architectureLimits` on the controller of an agent: `queryChars`, `recallEpisodes`, `expressionChars`, `expressionTokens`, `statValues`, `statMagnitude`, `frameSize`. Every key is optional; a key that is not declared has no ceiling. `null`, `"off"` and `false` are read as no ceiling, `0` lets nothing through.
2. **Engine.** `src/engine/architecture/limits.js` resolves the declaration (`HL.archLimits`); the architectures apply it and keep no ceiling of their own. The run manifest records the resolved ceilings of every agent that runs an architecture.
3. **Built-in worlds.** The catalog (P7.8) and the default house declare on their agents the values the engine used to impose, so that they behave as before.
4. **Interface.** The AGENTS tab shows the ceilings of the architecture of each agent and offers the choice: a blank field is no ceiling.
5. **Proof.** Checks for a controller without ceilings, for the old values declared, for other values, for the linter, the schema and the manifest. `tools/catalog_state.py` compares the behaviour of the 107 worlds before and after.

**Acceptance:** a controller that declares nothing is unrestricted; a controller that declares the old values gets exactly what 11.0.0 gave; the catalog and the default house behave as before; the full suite is green; the change of default is in the changelog as breaking (12.0.0).

**Result (2026-12-13):** met on `feat-controller-architecture-limits`. `npm run check` passes and `npm test` is 667/667 (15 suites). `tools/catalog_state.py` reports 107 worlds before, 107 after, 0 behaviour differences: 44 of them (the default house and P7.8) carry the new declaration on the controller of their agents. The interface, the schema, the linter and the run manifest are in the same change. The milestones of Phases 2 to 8 moved to 12.1.0–13.0.0, because the major bump now happens here.

### Phase 1c — Behaviour hash, the declared vision frame, the last ceilings

The engine block of this version, before the interface (decisions D9, D10 and D11; Claudio put the engine first and the interface after it).

1. **Behaviour hash (D9).** `HL.behaviourHash(state, opts)` hashes the state without the paths a test declares as not behaviour: by default `meta` and `agents.*.controller.architectureLimits`, `{ ignore: [...] }` for others, `{ ignore: null }` for none. A world declares it in `meta.behaviourHash`; the experiment layer switches it with `Engine.setBehaviourHash(cfg)`; when it is on, the engine records it at the end of every tick in `log.behaviour_hashes`. It is off by default.
2. **The vision frame (D10).** `frameSize` must be declared. Without it `Engine.preflight()` reports a refusal, `beginTick()` throws and the architecture returns no decision and makes no call. In the interface the run is blocked until the user gives the size.
3. **The last ceilings (D11).** `recallEpisodes` (the recall the model asks for), `preloadedEpisodes` (the episodes retrieved at the start of a turn), `toolRequests` and `draftChars` leave the engine and become declarations. Without a declaration there is no ceiling: `Engine.preflight()` reports the keys a controller leaves undeclared, the interface warns before the run and lets the user proceed.
4. **Built-in worlds.** The catalog and the default house declare the values the engine used to impose (4 episodes per recall, 3 preloaded, 4 tool requests, 1400 characters per draft), so that they behave as before.
5. **Proof.** 13 checks in `tests/test_mouldability.py` and 1 in `tests/test_schema.py`; `tools/catalog_state.py` compares the behaviour of the 107 worlds with `HL.behaviourHash`.

**Acceptance:** the hash is in the engine, switchable and configurable, and costs nothing when it is off; a vision controller without a declared frame does not run; no ceiling is left in the architectures; a run with undeclared ceilings warns and may proceed; the catalog and the default house behave as before; the full suite is green.

**Result (2026-12-13):** met on `feat-engine-hash-frame-ceilings`. `npm run check` passes and `npm test` is 681/681 (15 suites). `tools/catalog_state.py` reports 107 worlds before, 107 after, 0 behaviour differences: 44 of them (the default house and P7.8) carry the ceilings that left the engine. The interface, the schema, the linter and the run manifest are in the same change.

### Requested for this version — the interface (2026-12-13)

After Phase 1b, Claudio asked for the following in this version (12.0.0, local and unpublished): more freedom in the isometric view, and first- and third-person views of the participants; an interface that works well on phones and on desktops, with clear controls and settings; the configuration of an experiment by choosing a provider and a model, describing the experiment and what is to be measured, with the chosen model configuring the experiment in the house; the observation of the experiment while it happens (prompts, the models' responses, the movement in the graphic interface); and the control of the house by the harness in use (mcode/mavis, Claude Code, Codex, Grok Build, Hermes Agent), with the user able to watch while it is done.

Claudio confirmed the order on 2026-12-13: the engine block first (Phase 1c), then the interface in four blocks. Each block is a phase of its own, on its own branch, with its scope and acceptance fixed before it starts.

1. **Phase 1d — Camera and views.** More freedom to manipulate the isometric view, and first- and third-person views of the participants.
2. **Phase 1e — Phones and desktops.** An interface that works well on both, with clear controls and settings.
3. **Phase 1f — Experiment and observation.** The user chooses a provider and a model, describes the experiment and what is to be measured, and the chosen model configures the experiment in the house; the user watches it while it happens: the prompts, the models' responses and the movement in the graphic interface.
4. **Phase 1g — Control by the harness, with the house open.** In Claudio's words, the harness already controls the house (the agent drives it to test while working on the code); what is missing is that the house can be opened while the harness is controlling it, so that the user can see what is happening. The reading was decided at the start of the phase (2026-12-13): both — a browser session driven by the harness that stays open and visible on the user's desktop, and a bridge into a page the user already has open — with a command line any harness can use.

The decisions this work rests on are in Section 7.

### Phase 1d — Camera and views

The first interface block of this version: what Claudio asked for — more freedom to manipulate the isometric view, and first- and third-person views of the participants.

1. **Free isometric view.** The orthographic camera rotates 360°, tilts from the floor plan to near the horizon, zooms and pans. Drag pans; shift, right or middle button + drag rotates and tilts; the wheel zooms around the pointer; two fingers pinch to zoom and twist or drag to rotate and tilt; the arrows rotate and tilt, `+` and `-` zoom, `0` resets; an on-screen pad offers the same actions and repeats while it is held. PLAN and ISO are presets of the same free camera.
2. **Walls.** A wall is filled only on the side that faces its room, so that the walls between the camera and the interior never hide it. In the third-person view a wall crossed by the line from the camera to the participant is not filled either.
3. **First person.** What it was — the participant's own perception, drag to look, wheel to change the field of view — with the arrows, the pad and a reset.
4. **Third person.** A camera that follows a participant from behind and above: drag, two fingers or the arrows orbit, the wheel or a pinch changes the distance. It shows the world as the overview does, with the participant in it.
5. **Choosing the participant and the view.** 1ST and 3RD in the toolbar; a bar in the view with the previous and next participant, the 1ST/3RD switch and BACK; `[` and `]` for the previous and next participant, 1–9 for a participant, Esc to leave.
6. **Proof.** `tests/test_views.py`, a new suite.

**Acceptance:** the isometric view can be rotated, tilted, zoomed and panned with the mouse, the keyboard, the pad and two fingers, and reset; the interior of a room stays visible from any angle; a participant can be watched in first and in third person, changed with the bar and the keys, and left with Esc; the existing suites stay green; no page error.

**Result (2026-12-13):** met on `feat-camera-views`. `npm run check` passes and `npm test` is 724/724 (16 suites), 43 of them new in `tests/test_views.py`. The free camera (mouse, keyboard, pad, two fingers), the walls filled only on the room side, first person and third person are in the same change as the toolbar, the participant bar, the camera pad and the HELP text. Two defects were found and fixed while the suite was being written: the pinch lost the movement of the first finger (the reference is now taken when the second finger lands), and the labels of the third-person view were larger at the edges of the screen (they are scaled by the depth along the line of sight).

### Phase 1e — Phones and desktops

The second interface block of this version: what Claudio asked for — an interface that works well on phones and on desktops, with clear controls and settings.

Decisions of 2026-12-13, taken after the survey of the interface at 360×640, 390×844, 844×390, 820×1180, 1280×720 and 1440×900 (touch emulated on the first four): on a phone the view and the panels are tabs of one bar, one at a time; the interface settings live in a SETTINGS tab; on the desktop the layout stays stacked by default and a control switches to side by side. The survey found every control under 44 px on touch, a header of 151 px on a 390 px phone with the scenario selector running off the screen, 111 to 196 px left for the panels, panels overflowing sideways, and an inspector whose close button was cut off.

1. **One bar on phones.** With 700 px of width or less, or 480 px of height or less, VIEW and the panels (LOG, AGENTS, WORLD, DATA, LAB, INSPECT, REPLAY, HELP, SETTINGS) are tabs of a single bar at the bottom of the screen and only one is shown at a time. The header keeps the run controls (RUN, STEP, restart, scenarios), the tick and the status; the view modes move to an overlay at the bottom left of the view, next to the camera pad. The view keeps its pad, the participant bar and the inspector, which becomes a sheet inside the view, above the pad and the participant bar. The house is framed in the largest part of the view that the pad and the view modes leave free. In landscape the bar is a single row.
2. **Touch targets.** With a coarse pointer every control has a hit area of at least 44 × 44 CSS px, and fields use a 16 px font so that a phone does not zoom the page when a field takes the focus.
3. **Panels that fit a phone.** No panel scrolls sideways as a whole: a table wider than the panel scrolls inside its own box, and selects, fields and fieldsets shrink to the panel.
4. **SETTINGS.** One tab lists the interface settings, grouped and described: speed, labels, secret passages, CRT, the log options (expand prompts, rules, autoscroll) and the layout. The shortcuts in the header and in the log bar stay, and stay in sync with it. The choices are kept in the browser.
5. **Desktop.** Stacked by default. A control switches to side by side, the view on the left and the panels on the right. The splitter resizes in both layouts and each keeps its size. The choice is kept in the browser.
6. **Proof.** `tests/test_layout.py`, a new suite.

**Acceptance:** on a phone viewport (360×640, 390×844 and 844×390, with touch) the view and every panel are reachable from the single bar, one at a time, with every tab visible without scrolling; nothing overflows the viewport; every control has a hit area of at least 44 × 44 px; no panel scrolls sideways as a whole; SETTINGS shows the interface settings, stays in sync with the shortcuts and survives a reload; on the desktop (1280×720 and 1440×900) the layout is stacked by default, switches to side by side and back, and the splitter resizes in both; the existing suites stay green; no page error.

**Result (2026-12-13):** met on `feat-phones-desktops`. `npm run check` passes and `npm test` is 822/822 (17 suites), 98 of them new in `tests/test_layout.py`. The single bar, the SETTINGS tab, the side-by-side layout, the touch targets and the panels that fit are in the same change as the framing of the house clear of the camera pad and the view modes. What the survey found is fixed as follows: the header of a phone is two rows of controls (75 px) instead of 151 px, and the status line has the width of the screen; with a coarse pointer every control is at least 44 × 44 px, the splitter included; the inspector is a sheet inside the view with a reachable close button; the house is framed in the free part of the view, so the pad covers no room and the isometric view of a portrait phone shows the whole house. On a phone the name of the instrument is left to the page title.

### Phase 1f — Experiment and observation

The third interface block of this version: what Claudio asked for — the user chooses a provider and a model, describes the experiment and what is to be measured, and the chosen model configures the experiment in the house; the user watches it while it happens: the prompts, the models' responses and the movement in the graphic interface.

Decisions of 2026-12-13 (Claudio, after the survey of the interface): the configuration and the observation live in a tab of their own, EXPERIMENT; the model returns a complete world, either new or as an edit of the current one, the base being chosen at each run; who calls an LLM during the experiment is configurable — the chosen model may design and be the subject, or only design, or another provider and model may be the subjects — and a real person may control one of the inhabitants and/or the world and its events; on a phone the feed stays in the tab and the movement is seen in the VIEW tab, one thing at a time, as in Phase 1e. The tests of the same day (the evaluation analysis in `~/Claudio/the-house-at-the-limit-eval-analysis.md`, on this tree) set four requirements: the provider routing can be pinned, the output ceiling and the output mode are declared and recorded, the private reasoning trace is shown next to the declared `think`, and an operational failure is told apart from behaviour.

1. **Configure.** Provider and model; the base (a new world, or the current world as the starting point); the role of the chosen model (designs only; designs and is the subject; designs, and another provider and model are the subjects); the description of the experiment; what is to be measured; the declared settings of the call (output mode, output ceiling — off unless declared —, temperature, reasoning, timeout, pinned provider). One call. The answer is parsed, validated (`validateSpec`) and linted (`lintWorld`) before anything is loaded, and shown as a summary — rooms, objects, inhabitants and who controls them, measures, truth, warnings — with LOAD, EDIT IN WORLD and ASK THE MODEL TO FIX IT (one more call, with the validation error). Nothing is loaded without the user's click. The fields are kept in the browser; a key is not.
2. **Provenance.** The description, the measures and the designer's configuration are written into `meta.experiment` of the world, so that they travel with the state and with the package.
3. **Participants.** After the load, one row per inhabitant with its controller: bot, scripted extra, LLM (provider and model) or a person (the `manual` controller: the tick waits, the person sees the prompt and the observation and replies with the JSON). The role chosen at configuration time decides the default; every inhabitant can be changed.
4. **World control by a person.** While the experiment runs: a message to everyone or to one inhabitant, a variable set, or any patch the engine accepts (the operations of LIVE INJECT). A change asked for while a tick is in progress waits for the tick to end. The engine records each one as a `patch` event with `by: 'human'` and the patch itself.
5. **Observe.** A live feed of the calls, newest first: tick, inhabitant, model and effective provider, status (`executed`, `parse_error`, `empty_response`, `timeout`, `transport_error`, `absent`, or waiting), latency, tokens and cost. Each row opens on the system prompt, the observation as sent, the history, the raw response, the private reasoning trace, the declared decision (`think`, `rationale`, `predict`, `confidence`, action) and the result. A FOLLOW control puts the view in third person on that inhabitant. The measures of the world (`meta.metrics`) and its truth (`meta.truth`) are listed with their current values, and each measure says whether it reads prose.
6. **Proof.** `tests/test_experiment.py`, a new suite, with the reference model and intercepted routes only.

**Acceptance:** a world can be configured from a description and from the measures with one call to the chosen provider and model, and is not loaded until the user loads it; an invalid answer shows the validation error and can be sent back to the model for a fix; the role chosen decides which inhabitants are LLMs in the generated world, and after the load any inhabitant can be given to a person or to another provider and model; a person can answer for an inhabitant and can change the world while the experiment runs, and both are in the record; the feed shows the prompts and the responses as they happen, with the private trace apart from the declared `think` and the operational failures apart from the behaviour, and the view shows the movement; on a phone the tab is reached with the other ten, every control meets the touch minimum and the feed does not overflow; the existing suites stay green; no page error.

**Result (2026-12-13):** met on `feat-experiment-observation`. `npm run check` passes and `npm test` is 873/873 (18 suites), 51 of them new in `tests/test_experiment.py`. The EXPERIMENT tab, the participants table, the world control by a person, the live feed of calls and the measures are in the same change as the manual dialog that can be put aside, so that a person can act on the world while a tick waits for an answer. `tests/test_layout.py` now expects the eleven tabs and stays at 98/98.

### Phase 1g — Control by the harness, with the house open

The fourth interface block of this version: what Claudio asked for — the harness in use (mcode/mavis, Claude Code, Codex, Grok Build, Hermes Agent) controls the house, and the user can watch while it is done.

Decisions of 2026-12-13 (Claudio, at the start of the phase): both readings of the request — the harness opens a window of its own on the desktop, and a bridge drives a page the user already has open (desktop or phone, through a local server); the harness can do everything the interface does — one command per control, and `eval` for the rest; the user keeps total control — they can act at any time, take over one of the characters, spawn their own character at any moment and stop the simulation, and a stop holds the harness to reading until the user releases it; the test suites can run with the window visible (`HOUSE_HEADED=1`).

1. **A command API in the page.** `HAL_HARNESS.call(name, args)` over a registry of named commands, one per control of the interface, each calling the same code as the control: run (load, restart, step, start, pause, speed, resume), view (tab, mode, follow, camera, labels, secrets, CRT, layout, splitter, keys), log, agents and controllers, providers, world (state, editor, validate, load, live patch, message, variable), data (exports and package), inspect, replay, lab (dry run, replicas, matrix, P8, evaluation, house mode), experiment, manual answers, settings and help. The registry lists itself (`commands`) and carries the table control → command (`coverage`), which the suite checks against the DOM of every tab. `eval` runs any expression in the page. The dialogs that block a run (the size of the vision frame, the undeclared ceilings, strict comparability) are answered by declared arguments (`frameSize`, `proceed`); without the answer the command returns what is missing and no native dialog opens. The API key of a provider and the "remember keys" choice stay with the user: no command reads or writes them, and a key-shaped string never leaves the page in a result.
2. **A command line any harness can use.** `tools/house.mjs`, no dependencies: `open` starts a visible Chromium window of the harness's own and drives it over the DevTools protocol (screenshots, real clicks, keys, viewport); `serve` starts a local server (loopback by default, `--lan` for a phone) that serves the house and bridges a page the user opened; `pages`, `use`, `status`, `close`; and every command of the registry, with JSON on stdout, exit codes and a timeout the page honours. The two transports reach the same commands; only the window can be looked at (screenshots) and clicked for real.
3. **The open house.** A strip in the page shows that a harness is driving, which one, its last commands and what the user did. The user acts at any time, and the next status tells the harness what the user did. STOP & HOLD stops the simulation and holds the harness to reading until the user releases it (RELEASE in the strip, or RUN again). TAKE OVER gives an inhabitant to the user and GIVE BACK returns it; SPAWN ME adds the user's own character to the current world at any moment, also while a tick is waiting, and REMOVE ME takes it out. A restart keeps it in its room; loading another scenario leaves it out, and the user can spawn again.
4. **Model calls.** A command that would call a model at a remote provider is refused until the session allows it (`harness.allow-paid`, or ALLOW MODELS in the strip); local providers and the reference model never need it. The strip shows when the harness is allowed and the user can revoke it. `eval` is not guarded.
5. **The record.** A patch applied by the harness is a `patch` event with `by: 'harness'` and the patch itself; the harness's commands are lines of the LOG pane, next to the user's.
6. **Proof.** `tests/test_harness.py`, a new suite, with the reference model and intercepted routes only: the window (headless in CI), the bridge, the commands, the user's control, the table control → command against every tab, no page error. Every suite opens its browser through one helper, so that `HOUSE_HEADED=1` shows the window.

**Acceptance:** from the command line a harness can do every action the interface offers, in a window of its own and through the bridge into a page the user opened; the parity check lists the controls of every tab and fails when one has no command; the page shows that a harness is driving and what it did; the user can act, take over an inhabitant, spawn their own character and stop the simulation at any moment, and while the user holds, a harness command that changes anything is refused with the reason; a remote model call is refused until it is allowed; no key reaches the harness; the existing suites stay green with `HOUSE_HEADED` unset and open a window when it is set; no page error.

**Result (2026-12-13):** met on `feat-harness-control`. `npm run check` passes and `npm test` is 1065/1065 (19 suites), 192 of them new in `tests/test_harness.py` (one more, the visible window of the command line, with `HOUSE_HEADED=1` and a display). The command API of the page, the strip of the open house, the command line with a window of its own, the bridge into a page the user opened and the shared `tests/browser.py` are in the same change. What the suite found while it was being written, and what was fixed: the toggle of the raw answer of the model had no command (the parity check of every tab found it); the window of the command line had no WebGL without `--enable-unsafe-swiftshader`; a viewport change returned before the layout applied; `type` and `key` with a selector that cannot take the focus were accepted silently; a change the user made right after a gesture of the harness could be taken for the harness's (a gesture of the user now ends the gesture of the harness), and the click that an Enter or a Space makes on a button was the user's (it is part of the gesture of the harness); a page that went away while the command line was reading the registry answered `no_page` instead of `page_gone`. Two rules of the open house were settled in the code: a pause by the user holds the harness to reading, like STOP & HOLD, and only the user lifts it; real input the harness declared (`harness.input`) is the harness's, never the user's. Left for a later phase: the REPLAY pane keeps its timeline frozen while the run advances (the harness commands follow the run).

### Phase 2 — Rooms as first-class objects

1. **Room spec.** Add `services`, `state` with `transitions`, `access`, `capacity` and `schedule`. Every field is optional: a room that declares none is open and uncapped. The exact field names are fixed in the phase's design note.
2. **Room events.** Add `state` (changed) and `occupancy`. The engine consults the room's services for `create`, `combine`, `read` and `write` instead of ad-hoc world rules such as `create_only_in_workshop`.
3. **Meaningful `size`.** A room may declare that its capacity, sound attenuation and sight range derive from `size`; without a declaration nothing is derived.
4. **Runtime operations.** `modify_room`, `remove_room`, `move_room`; re-run the episode tests for the merge and wing layouts.
5. **Migration.** Move the default house to services without changing its behaviour.

**Acceptance:** a room can be created, configured, reconfigured and removed at runtime from the interface; the default house behaves as before; every room field and operation has a test.

### Phase 3 — Object kinds

1. **Kinds registry.** `kinds` in the world JSON with default props, default rules and a per-kind schema; `spawn {kind}` and `create {kind}`; instance fields override the kind.
2. **Containers.** Put and take inside a container entity, with a capacity.
3. **Quantities.** Stackable objects.
4. **Proof.** Linter and tests; migrate a few default-house objects.

**Acceptance:** a new object type is declared once and instantiated many times; worlds without `kinds` are unchanged.

### Phase 4 — Triggers and time

1. **State-change trigger.** `on: 'change'` with `path`, evaluated once per tick in a deterministic order.
2. **World clock.** `meta.clock` (start, step, per-room offset), `clock()` in expressions; `observationClock` becomes a view of it.
3. **Deadlines and schedules.** `until`, `for`, `on: 'schedule'`.
4. **Determinism tests** for every new trigger.

**Acceptance:** a room reacts to a state change without polling and runs on a schedule; same seed, same run.

### Phase 5 — Roles

1. **Roles catalog.** `roles` in the world JSON: persona, goal template, allowed verbs, permissions, private knowledge, visibility filter, channels.
2. **Assignment.** `agent.role`; runtime operations `assign_role` and `swap_role` (replaces the P4.5 script).
3. **Enforcement.** The engine applies the verbs and channels a role declares, per agent, in `validateIntent`; an agent without a role is unrestricted.
4. **Role library** shipped with the house as examples a scenario may import or ignore.
5. **Limits for agent-authored rules.** Allowed scopes and a quota per agent are scenario fields, unlimited by default (decision D5).
6. **Controller architectures (done in Phase 1b).** The internal limits of the P7.8 architectures (the size of the arithmetic interpreter, the length of a recall query, the number of episodes a recall returns, the size of the vision frame) are the definition of the controller, not policy of the world. A scenario that needs another limit declares it on the controller of the agent (`controller.architectureLimits`); the engine keeps no limit of its own (decision D7).

**Acceptance:** two agents with different roles receive different prompts, verbs and knowledge in the same room; a role can be swapped mid-run and the change is auditable.

### Phase 6 — Perception layer

1. **View renderers.** Per room and per kind (text, list, terminal, JSON templates) replace the alias and hide tables and compose into `agentView`.
2. **One view for every path:** legacy, architectures, manual play and tape export.
3. **Real positions** in observations; distance-based sound and sight.
4. **Exact record.** The package keeps the view sent to each model.

**Acceptance:** a room defines how it presents itself without engine flags; the old immersion options keep working through a compatibility layer; P9 has a migration note.

### Phase 7 — Authoring UX and world library

1. **Editable inspector** for rooms, objects, doors, rules and agents.
2. **Rule builder** with completion (events, effects, functions, `$id`) and inline lint.
3. **Patch history** with undo, diff and dry-run.
4. **World library** in IndexedDB: save, load, duplicate, version and fork (the engine already forks); room packs import and export.

**Acceptance:** a room is built, changed and reverted without touching JSON; worlds survive a browser restart.

### Phase 8 — Headless runner and operations

1. `tools/run_world.py`: run any world JSON headless with seeds, providers and agent configuration; export packages; resume.
2. `tools/lint_world.py` using the linter of Phase 1.
3. CI: lint and a headless smoke run on every pull request; the full suite on every pull request (decision D6, in the workflow since Phase 1c).

**Acceptance:** a world JSON and a configuration file are enough to reproduce a run outside the browser.

## 6. Risks

| Risk | Mitigation |
|---|---|
| Behaviour drift in the 40+ protocols | existing worlds keep loading; the regression suite is updated in the same change; state hashes compared before and after for every catalog protocol; the Phase 1 migration declares in each protocol the limits that were engine defaults |
| Scope creep | one phase per branch; acceptance criteria fixed before the phase starts |
| The authoring surface grows faster than its documentation | the schema is the source of truth; the guide is generated; the linter runs in CI |
| Layering erodes again | the bundler fails the build from Phase 1 |
| Slow test loop | the quick suite on every push; the full suite before merge; CI timing measured in Phase 0 |
| Cost | no paid calls in tests or CI; paid runs only with Claudio's approval |

## 7. Open decisions

| ID | Decision | Recommendation | Needed by |
|---|---|---|---|
| — | None open | | |

### Decided

Claudio decided D1 and D2 on 2026-12-13, after Phase 0. The principle "no policy in the engine", set the same day, settles D5. Claudio decided D3 and D4 on 2026-12-13, after Phase 1, and D7 the same day. After Phase 1b, on the same day, he decided D6 and D8 to D12.

| ID | Decision | Outcome |
|---|---|---|
| D1 | Version of the first milestone | **11.0.0**. The version is bumped in the change that alters the engine's behaviour (Phase 1); Phase 0 keeps 10.4.0. |
| D2 | Fate of `reference/` and the equivalence suite | `reference/` stays as a historical baseline. The suite stays in the repository and can be run on demand, but it is no longer a gate; the regression suites are. |
| D5 | Limits for agent-authored rules | No guardrail in the engine: allowed scopes and a quota per agent are scenario fields, unlimited by default. |
| D3 | Order of Phases 2 to 5 | **Rooms, kinds, triggers, roles**: the order of the plan. |
| D4 | Guarantee for existing worlds | A world without new fields behaves exactly as it does in 11.0.0. A default changes only as a breaking change, with a major version bump. |
| D7 | Limits of the controller architectures | **Configurable, and none by default.** A scenario declares the ceilings on the controller of the agent (`controller.architectureLimits`); a controller that declares nothing is unrestricted. The catalog and the default house declare the old values. Breaking (12.0.0), in a short phase of its own before Phase 2. |
| D6 | Full suite on every pull request | **Yes.** `npm test` runs on every pull request, and before every merge. |
| D8 | Treatment of the evidence a test collects | It belongs to the design of each test, is declared with it and may vary. Evidence is not final and does not limit the design of a test until the test is adequate for what it sets out to do. Older tests and their packages are historical records, informative about what worked, what did not and what to watch for; the suite is being extended with new tests and experiments. |
| D9 | Behaviour hash | It lives in the engine, can be switched on and off as a test needs it, and is configured by the test or experiment that runs. |
| D10 | Size of the vision frame | It must be declared. Without a declaration the engine refuses to run that controller until the user specifies it. |
| D11 | Ceilings left in the engine (the size of a recall, the tool requests per pass, the length of a specialist draft) | Removed from the engine and configurable. Without a declaration the engine assumes no ceiling, warns the user before proceeding and lets the user proceed. |
| D12 | Publication | Nothing is published without Claudio's explicit request; for now the development is local only. |

## 8. Signatures

| Role | Name | Git identity | Signing key | Date |
|---|---|---|---|---|
| Author | Claudio Drews | `Claudio Drews <21au6i06R3w55891@proton.me>` | `~/.ssh/id_ed25519_claudio_signing` (SSH) | 2026-12-13 |
| Co-author | Mcode (minimax) — MiniMax Code, MiniMax-M4 | `Mcode (minimax) <mcode+minimax@agents.local>` | `~/.ssh/id_ed25519_mcode-minimax_signing` (SSH) | 2026-12-13 |

How the signatures are applied:

- In this repository (`~/Work`), every commit is authored and SSH-signed by Claudio Drews with a plain `git commit`.
- The co-author is credited with the trailer `Co-Authored-By: Mcode (minimax) <mcode+minimax@agents.local>`.
- The identities follow the *Registered signers* table of `~/Documents/AGENTS.md`.

## 9. Definition of done, per phase

- The acceptance criteria of the phase are met.
- `npm run check` and `npm test` are green.
- `CHANGELOG.md` has an entry and the version is bumped.
- The documentation touched by the phase is updated.
- No restriction is added to the engine or to the shipped resources: whatever a scenario could need to change is a field or a declaration of the world.
- The status table in Section 5 and the change history below are updated.

## 10. Out of scope

- Rewriting the engine in another language or adding runtime dependencies.
- Minifying the artifact or changing the bundler's strict subset on purpose.
- Changing the P8 and P9 protocol definitions; they are data and only migrate when a phase requires it, with a note. The Phase 1 migration declares in them the limits that are engine defaults today.
- Touching the archives in `experiments/` or the packages in `packages/` outside a test run.
- Pushing to the remote or publishing to GitHub Pages without an explicit request.

## Change history

- 2026-12-13 — Claudio Drews, Mcode (minimax): first version.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Claudio approved the start of Phase 0 with the defaults of this plan and deferred D1 and D2 until Phase 0 was done. Phase 0 completed: baseline recorded, `CONTRIBUTING.md` rewritten, `CHANGELOG.md` created, version single-sourced.
- 2026-12-13 — Claudio Drews, Mcode (minimax): after Phase 0, Claudio decided D1 (the first milestone is 11.0.0, bumped with the first change of engine behaviour, in Phase 1) and D2 (`reference/` stays as a historical baseline; the equivalence suite is no longer a gate). Phase 0 moved to `main`.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Claudio set the design principle "no policy in the engine": the engine and the shipped resources impose no restriction of their own, the default is unrestricted, and the engine applies whatever a scenario declares. The working agreement, the definition of done and D5 follow it, and Phase 1 gains the inventory that moves the restrictions the engine still carries into the scenarios.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Phase 1 completed on `feat-phase-1-hygiene-authoring`: the bundler enforces layering and unused imports, the policy inventory moved the engine's restrictions into the scenarios, the schema and the linter give the authoring a source of truth, the patch operations are complete, and immersion and spatial truth are consistent across the controllers. Version 11.0.0.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Phase 1 merged into `main` and pushed. Claudio decided D3 (rooms, kinds, triggers, roles) and D4 (a world without new fields behaves exactly as in 11.0.0; a default changes only as a breaking change, with a major version bump), and that the fixed limits of the controller architectures become configurable (their default and the phase that carries them are still open).
- 2026-12-13 — Claudio Drews, Mcode (minimax): Claudio decided D7: the limits of the controller architectures become configurable on the controller of the agent (`controller.architectureLimits`), with no ceiling by default; the catalog and the default house declare the old values; the change of default is breaking (12.0.0) and ships in a short phase of its own before Phase 2. The milestones of Phases 2 to 8 move with it (12.1.0 to 13.0.0).
- 2026-12-13 — Claudio Drews, Mcode (minimax): after Phase 1b, Claudio decided D6 (the full suite runs on every pull request) and D8 to D12 (evidence belongs to the design of each test; the behaviour hash lives in the engine, switchable and configurable; the vision frame must be declared, with a refusal until the user specifies it; the ceilings left in the engine are removed and become configurable, with a warning before a run proceeds without them; nothing is published without an explicit request). He asked for the interface work of this version: a free isometric view, first- and third-person views, phones and desktops, experiments configured by a chosen model, live observation, and control by the harness in use.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Claudio confirmed the order of this version: the engine block first (Phase 1c), then the interface in four blocks (camera and views; phones and desktops; experiment and observation; control by the harness with the house open). He clarified that the harness already controls the house and that what is missing is that the house can be opened while the harness controls it, so that the user can see what is happening. Phase 1c completed on `feat-engine-hash-frame-ceilings`: the behaviour hash in the engine, the vision frame declared or refused, the last ceilings configurable; the catalog and the default house behave as before.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Phase 1d completed on `feat-camera-views`: the free isometric camera, the walls filled only on the room side, first person and third person, the participant bar and the camera pad; 43 new checks in `tests/test_views.py`.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Phase 1f completed on `feat-experiment-observation`: the EXPERIMENT tab (a chosen model configures the world; the participants and their controllers; the world control by a person; the live feed of calls; the measures and the truth) and the manual dialog that can be put aside; 51 new checks in `tests/test_experiment.py`.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Phase 1f merged into `main` (not published). Claudio decided the reading of Phase 1g: both a window of the harness's own and a bridge into a page the user has open; the harness can do everything the interface does (one command per control, plus `eval`); the user keeps total control (act, take over a character, spawn their own character at any moment, stop the simulation); the test suites can run with the window visible.
- 2026-12-13 — Claudio Drews, Mcode (minimax): Phase 1g completed on `feat-harness-control` and merged into `main` (not published): the command API of the page (one command per control, plus `eval`), the strip of the open house, the command line with a window of its own and the bridge into a page the user opened, the user's control (act, take over, spawn, stop and hold), the refusal of remote model calls until allowed, the key kept with the user, and `HOUSE_HEADED=1` for the suites; 192 new checks in `tests/test_harness.py`.