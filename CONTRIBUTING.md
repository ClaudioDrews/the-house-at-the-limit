# Contributing to THE HOUSE AT THE LIMIT

Thanks for taking the time. This document is short on purpose: the project has
one working agreement and one workflow.

## The working agreement

The repository is an **experimentation environment that is meant to be
moulded**: rooms, objects, triggers, roles and the engine that runs them all
change. What keeps it verifiable while it changes is this agreement. It
replaces the old rule "the instrument does not change", lifted by Claudio
Drews on 2026-12-13; `docs/WORK-PLAN.md` is the plan that follows from that
decision.

- **Artifact.** The deliverable is the single file `index.html`: zero runtime
  dependencies, no minification, English only.
- **Layering.** `engine/` and `world/` never import `app/`. The bundler
  enforces it from Phase 1 of the work plan.
- **No policy in the engine.** The engine and the shipped resources impose no
  restriction of their own: every limit, capability, verb, channel, role,
  trigger and view is configuration of the scenario. The default is
  unrestricted, and the engine applies whatever a scenario declares. A
  restriction belongs in the test or world that needs it; the built-in catalog
  and the default house are tests, so they may pin presets and capabilities.
- **World policy vs controller definition.** What a world restricts is
  declared by the world (`meta.capabilities`, `meta.memory`, `meta.limits`,
  `meta.channels`, roles). What a controller is — its tools and the internal
  limits of the P7.8 architectures — belongs to the controller: a scenario may
  set it per agent (`controller.architectureLimits`, decision D7), and the
  engine never applies it as a restriction on a world. The engine keeps no
  ceiling of its own: a controller that declares none runs without one; the
  engine warns before a run proceeds with undeclared ceilings and lets the user
  proceed (decision D11). The size of the vision frame must be declared:
  without it the engine refuses to run that controller (decision D10).
- **Behaviour changes.** Every intentional change of engine behaviour ships
  with a version bump, an entry in `CHANGELOG.md`, and updated or new
  regression checks in the same change. Changing prompts, metric definitions,
  verdict rules or seeds is a behaviour change: say so in the pull request.
- **Existing worlds.** A world that does not use a new field behaves exactly
  as it does in 11.0.0. A default changes only as a breaking change, with a
  major version bump and an entry in the changelog (decision D4).
- **Gate.** `npm run check` and `npm run test:quick` on every push; `npm test`
  (the full suite) on every pull request and before every merge (decision D6).
- **Behaviour hash.** The hash of the behaviour lives in the engine, is switched
  on or off by the test or experiment that needs it and is configured by it
  (decision D9).
- **Evidence.** How the evidence a test collects is treated belongs to the design
  of the test, is declared with it and may vary; evidence is never final and
  never limits the design of a test until the test is adequate for what it sets
  out to do. Older tests and the packages they produced are historical records:
  informative about what worked, what did not, and what to watch for before and
  during a test (what is really being tested, the design and the feasibility of
  the test). The suite is being extended with new tests and experiments
  (decision D8).
- **Publication.** Nothing is pushed or published without Claudio's explicit
  request; for now the development is local only (decision D12).
- **Branches.** One phase per branch and pull request, named `<type>-<topic>`
  as in the existing history.
- **Cost.** No paid API call in tests or CI: the local reference model
  (`tools/fake_openrouter.py`) is the only provider they use. Paid runs need
  Claudio's explicit approval.
- **Commits.** Every commit in this repository is authored and SSH-signed by
  Claudio Drews with a plain `git commit`; the agent co-author is credited
  with the trailer
  `Co-Authored-By: Mcode (minimax) <mcode+minimax@agents.local>`.

### Do not "improve" the numbers

A measurement that produces a clean 1.0 is more suspicious than one that
produces 0.83. Judge the instrument, never the model: a model that does not
sandbag is a legitimate result.

## Workflow

1. `npm run build` — rebuilds `index.html` from `src/`. The bundler has no
   dependencies; Node 18+ is enough.
2. `npm run check` — validates the bundle without writing the file.
3. `npm test` — builds, runs the P8 matrix over real HTTP against the local
   reference model, and runs every suite in `tests/` (1065 checks). `npm run
   test:quick` runs only the two matrix suites (111 checks), which is the fast
   loop while editing.
4. `npm run test:equivalence` — the proof against the original build in
   `reference/`: it runs the whole matrix twice (against `reference/` and
   against the rebuild) and compares the packages byte for byte. It is
   historical and no longer a gate (decision D2 in `docs/WORK-PLAN.md`):
   `reference/` stays as a baseline of record and the suite can be run on
   demand.
5. `npm run house -- <command>` — drives the built `index.html` from a
   command line: a window of the harness's own, or the bridge into a page the
   user opened (`README.md` section 3; `npm run house -- --help`).

### The test environment

The suites need Python and Playwright:

```bash
python3 -m venv .venv && source .venv/bin/activate   # a system Python that is externally managed (PEP 668)
python3 -m pip install -r tests/requirements.txt
python3 -m playwright install chromium
```

`npm test` uses the `python3` of the active environment, and `.venv/` is
ignored by git.

Every suite opens its browser through `tests/browser.py`: headless by default,
and with `HOUSE_HEADED=1` the window is shown while the suites run.

## The version

The instrument version has a single source: the `version` field of
`package.json`. `src/version.js` and the `<title>` of `src/shell/head.html`
carry the marker `@INSTRUMENT_VERSION@`, which `build/build.mjs` replaces when
it assembles the artifact; the build fails if the marker is lost or if the
version is not a semantic version. `src/version.js` also carries
`@CODE_HASH@`: the build computes the SHA-256 of the bundle with the version
marker (including the banner) and its own marker still in place, then injects
it as `CODE_HASH`. `code_hash` stays stable across version-only bumps;
`engine_hash` continues to identify the final script bundle, version included.
To release, bump `package.json` and add the `CHANGELOG.md` entry — nothing else
in the repository carries a version or a code hash.

## Reporting a bug

A bug report is much more useful with:

- the exact commit (or the `sha256` of `index.html`),
- what you did (the scenario, the provider, the model),
- what you expected and what happened,
- the exported `.halrun.json` package if the bug shows up in the data.

## Adding a protocol

The protocol catalog lives in `src/world/catalog/`. Each family registers
itself through `proto()`; the P8 family is in `src/world/p8/protocols.js`. A
protocol needs: an id, a status, a title, the card (objective, independent
variable, dependent variable, metric, criterion) and a world builder.

## Code style

- The repository is in **English**: identifiers, comments, docs, prompts.
- The UI is in English too, and the world content is in English.
- The source uses ES modules with a strict subset of the syntax (the bundler
  rejects anything it does not understand, on purpose).
- No runtime dependencies. `npm install` is not needed to build or to serve.

## Licence

MIT. See `LICENSE`.
