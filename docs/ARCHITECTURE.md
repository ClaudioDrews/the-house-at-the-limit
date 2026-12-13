# The source tree

The instrument is a **single HTML file** at the repository root. This document
describes how that file is put together from `src/`, and the rules the build
enforces.

```
src/
  main.js            the entry point: imports the globals module
  globals.js         publishes window.HL and window.HL_WORLD
  engine/            the measurement engine (never touches the DOM)
  world/             the worlds, the protocol catalog, the house mode
  app/               the UI (the only layer that touches the DOM)
  styles/            the CSS, split per concern
  shell/             the HTML shell (head.html, body.html)
  vendor/            three.js (MIT), inlined at build time
```

## The layering rule

```
app/  ──▶  engine/  ──▶  world/catalog/registry.js
 │              ▲
 └──────────────┘
```

- `app/` may use `engine/` and `world/`.
- `engine/` may use `world/catalog/registry.js` (the catalog registry), never
  the app.
- `engine/` and `world/` never touch the DOM.

The bundler does not enforce this, but the import graph keeps it: an engine
module importing from `app/` would be a layering inversion, and the
`world/` → `engine/` direction does not exist at all.

## Why the engine is split into mixins

The original single file had one `class Engine` with 104 methods. Splitting it
into files without changing a single behaviour is done with **prototype
mixins**:

```js
// src/engine/core/engine-events.js
import { Engine } from './engine.js';

Object.defineProperties(Engine.prototype, Object.getOwnPropertyDescriptors({
  _mut(path, before, after) { ... },
  stateFingerprint() { ... },
}));
```

`Object.getOwnPropertyDescriptors` + `defineProperties` reproduces exactly what
a class body produces: the methods are non-enumerable, writable and
configurable, and they live on the prototype. `Object.assign` would have made
them enumerable, which changes `for...in` over the prototype — so it is only
used where the original code already used it (the house-mode mixins).

The same trick splits the `App` object into per-tab mixins.

## The bundler

`build/bundle.mjs` is a small ESM-to-IIFE assembler written for this
repository. It has **no dependencies** and it is deliberately strict:

| Rule | Why |
|---|---|
| only a strict subset of the module syntax | the bundler refuses anything it does not fully understand, instead of guessing |
| `export { a, b } from './x.js'` requires the target **before** the body runs | that is what real ESM does |
| `export const { a, b } = obj` exports **every** bound name | a destructuring export is easy to get wrong |
| import cycles are an **error** | a cycle in this codebase is always a mistake |
| a module that nothing imports is an **error** | a module nobody imports never runs — a mixin that never runs silently disappears from the instrument |
| the result is checked with `node --check` | a bundle that does not parse is never written |

`build/build.mjs` then assembles the final file:

```
src/shell/head.html   +  the CSS (in the order of src/styles/index.json)
                     +  src/vendor/three.min.js
                     +  the bundle
src/shell/body.html   →  index.html
```

The result has **0 external resources**: no `src`, no `href` and no CSS `url()`
points outside the file. The URLs that do appear inside are the provider base
URLs (configuration the user can change, never fetched on load), the XHTML
namespace and the three.js documentation links in the vendored licence.
It works from `file://` and from `localhost` alike.

## The instrument version

The version has a single source: the `version` field of `package.json`.
`src/version.js` exports `INSTRUMENT_VERSION` and the `<title>` of
`src/shell/head.html` carries the same marker; `build/build.mjs` replaces the
marker `@INSTRUMENT_VERSION@` with that value while it assembles the artifact,
and fails the build if the marker is gone or if the version is not a semantic
version. The engine manifest, the evaluator and the exports of the LAB tab
read the constant, and the tools report the version of the instrument that
produced the packages. A release is a bump of `package.json` plus a
`CHANGELOG.md` entry.

## The styles

`src/styles/` is split per concern (`base`, `layout`, `terminal`, `panels`,
`overlay`, `journal`) and `src/styles/index.json` holds the order they are
inlined in. The order matters: `base` first, the rest after it.

## What the build does NOT do

- It does not minify. The artifact has to be readable and auditable — it is a
  measurement instrument, and people diff it.
- It does not rename anything. The exported names (`HL.Engine`,
  `HL.canonicalSerialize`, …) are the public API and they are stable.
- It does not touch the strings. The world content, the protocol cards and the
  metric labels are the instrument's **data**; they are part of what gets
  measured.
- It does not translate the exported text. Five diagnostic strings in
  `src/engine/metrics/bayes.js` reach `pkg["causal_log"]`, so they are part of
  the exported package and are kept byte-identical on purpose. Every other
  string — comments, UI labels, help text, error messages — is in English.

## Verifying a refactor

`npm run test:equivalence` runs the P8 matrix twice — once against the
original single-file build in `reference/`, once against the rebuild — and
compares the exported packages byte for byte. See the README for the details
of what is allowed to differ (`engine_hash`, `run_id`, `started_at`) and what
must not (everything else).

Its role is an open decision (D2 in `docs/WORK-PLAN.md`): the proof is green
today (32/32 on 2026-12-13), but the engine is now expected to change, so the
work plan proposes to keep `reference/` as history and to stop using the suite
as a gate. The regression suites are the gate.
