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
- `world/` reads the world schema of `engine/` (`world/author-guide.js` renders
  `AUTHOR_GUIDE` from `engine/schema/world-schema.js`) and nothing else of it.
- `engine/` and `world/` never touch the DOM.

The bundler enforces what can be checked mechanically: a module of `engine/` or
`world/` that imports `app/` fails the build, and so does an unused import.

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
| `engine/` and `world/` never import `app/` | a layering inversion is a build failure, not something a review has to notice |
| an unused import is an **error** | a dead import hides a dependency that is no longer used; three of them were imports of `app/` inside `engine/` |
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

## The authoring sources of truth

The world format is described once, as data:
`src/engine/schema/world-schema.js` exports `WORLD_SCHEMA` and three renderers.
Everything else is generated from it, so the documentation cannot lag the
engine:

| Generated | From | By |
|---|---|---|
| `AUTHOR_GUIDE`, the rules-language guide in the prompt | `renderAuthorGuide` | the engine, when the module loads |
| `docs/AUTHORING.md` | `renderReference` | `node tools/export_schema.mjs` |
| `docs/world.schema.json` | `schemaJson` | `node tools/export_schema.mjs` |

`node tools/export_schema.mjs --check` fails when the two documents are out of
date, and `tests/test_schema.py` checks the schema, the guide and the export.

`HL.lintWorld(world)` (`src/engine/lint/lint.js`) reads a world before it is
loaded and reports what the engine would otherwise absorb silently: references
that lead nowhere, events nothing can fire, paths nothing can assign. It reads
the names the engine owns from a live engine, so it cannot drift from what the
engine evaluates. It advises; only what `validateSpec` refuses stops a load.

## The instrument version

The version has a single source: the `version` field of `package.json`.
`src/version.js` exports `INSTRUMENT_VERSION` and `CODE_HASH`; the `<title>` of
`src/shell/head.html` carries the version marker; `build/build.mjs` replaces
the markers `@INSTRUMENT_VERSION@` and `@CODE_HASH@` while it assembles the
artifact, and fails the build if either marker is gone or if the version is not
a semantic version. The code hash is computed over the bundle with the version
marker (including the banner) and its own marker still in place, so it is
independent of the version string; `engine_hash` keeps identifying the final
script bundle, version included. The engine manifest, the evaluator and the
exports of the LAB tab read the version constant, and the tools report the
version of the instrument that produced the packages. A release is a bump of
`package.json` plus a `CHANGELOG.md` entry.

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

It is historical and no longer a gate (decision D2 in `docs/WORK-PLAN.md`):
the proof was green when the engine was unfrozen (32/32 on 2026-12-13), and
`reference/` stays as a baseline of record, but the engine is now expected to
change. The regression suites are the gate.
