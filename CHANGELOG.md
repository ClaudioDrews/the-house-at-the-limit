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
