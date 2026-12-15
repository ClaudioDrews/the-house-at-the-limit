# Raw data archive — Casa dos Espelhos Mentais v4.1 reasoning-nativo

This directory contains the v4.1-reasoning-nativo arm, a new round rather than a
duplicate of `../casa-dos-espelhos-mentais-v4.1/`. The two trees share
`itens/` byte for byte, while `bloco.json`, the runner/interview scripts,
`gerar-mundos.mjs` and all eight `mundos/` files differ; the results are new and
no result-file hash overlaps the committed v4.1 results. The new arm changes the
factor to native reasoning (no `maxTokens`, `reasoningMode: "default"`,
`timeout: 300`, `streamIdleTimeout: 120`). `resultados/tentativa-1-sem-streaming/`
was a prior attempt run without streaming (12.0.0, engine_hash
`5f7ce80130d186f5c64f078ce8a42234fccc86935f94f390984e00d3a4b45919`).
The local `README.md` was written before the rounds and still says that no round
has been run; it was not edited.

- Archive: `casa-dos-espelhos-mentais-v4.1-reasoning-nativo-raw.tar.gz`
- Files in archive: 50 (group c: raw bundles, posterior outputs and the prior
  no-streaming attempt)
- Size: 4,993,449 bytes
- SHA-256: `3e4c9d6d9b7c0be4a74ac8fdd1683b6c0160868703bd8f4817008c99bc6a083c`
- Local location: `~/Backups/2026-12-15-casa-v4.1-v4.3-raw/casa-dos-espelhos-mentais-v4.1-reasoning-nativo-raw.tar.gz`
- Remote location: `x201i:/srv/data/archive/the-house-at-the-limit/experiment-raw/casa-dos-espelhos-mentais-v4.1-reasoning-nativo-raw.tar.gz`

## Provenance

- Data generation dates: 2026-12-14 12:20–12:48 -0300 for the main streaming
  runs; the `tentativa-1-sem-streaming/` attempt ran at 12:01–12:03 -0300.
- Instrument version recorded in bundles: `12.0.0`.
- Code: 12.0.0 with the streaming working-tree changes not yet committed, on
  top of commit `2ec6543d7abcf72562d342ea9b167d0fb3f8c84e` (the v4.1 original
  is the earlier `2ec6543`; `3dfd7a4` supplied the reasoning/no-ceiling base).
- Reference commit: `2ec6543d7abcf72562d342ea9b167d0fb3f8c84e`.
- Bundle engine_hash: `cc2fa0c00d91d3d35bd215f9d45925aa984d791a84267e7d4d78e82afaede58c`.
- Current main (13.0.0) engine_hash computed locally:
  `d3b6004191a280d9d7e0784ba87db7a7a13b18036457a415f24618621859ae8e`.
- Hash check: the two differ because the instrument version string is inside the
  hashed script bundle. Replacing `13.0.0` with `12.0.0` in the current script
  bundle reproduces `cc2fa0c0…` exactly, so the code matches apart from the
  version string. The bundles record `stream: true`,
  `stream_idle_timeout_s: 120` and stream telemetry.
