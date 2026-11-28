# Contributing to THE HOUSE AT THE LIMIT

Thanks for taking the time. This document is short on purpose: the project has
one hard rule and one workflow.

## The hard rule: the instrument does not change

The repository holds a **measurement instrument**. Its value comes from being
the same instrument every time it is measured. So:

- **Do not change the engine's behaviour** in a pull request that is not about
  behaviour. A refactor must be *provably* equivalent; see below.
- **Do not change the prompts, the metric definitions, the verdict rules or the
  seeds** without saying so explicitly in the PR description, and without
  bumping the instrument version.
- **Do not "improve" the numbers.** A measurement that produces a clean 1.0 is
  more suspicious than one that produces 0.83.

## Workflow

1. `npm run build` — rebuilds `index.html` from `src/`. The bundler has no
   dependencies; Node 18+ is enough.
2. `npm test` — builds, runs the P8 matrix over real HTTP against the local
   reference model, and runs every suite in `tests/` (372 checks). `npm run
   test:quick` runs only the two matrix suites (111 checks), which is the fast
   loop while editing.
3. `npm run test:equivalence` — the heavy one: it runs the whole matrix twice
   (against `reference/` and against the rebuild) and compares the packages
   byte for byte. Use it for any refactor that touches the engine.

### If you refactor the engine

The equivalence suite is the contract. It proves that the canonical payload of
every run is unchanged, and that `sha256(canonical_payload) == manifest_hash`
still holds. Run it and paste the result in the PR.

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
