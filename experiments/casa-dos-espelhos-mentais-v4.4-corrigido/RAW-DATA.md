# Raw data archive — Casa dos Espelhos Mentais v4.4 corrigido

- Archive: `casa-dos-espelhos-mentais-v4.4-corrigido-raw.tar.gz`
- Files in archive: 328 (group c: ignored pilot bundles under
  `resultados/piloto-*/I*/` and `resultados/_entrevista-audit-tmp/`)
- Size: 8,201,314 bytes
- SHA-256: `abbda11855da5cb25b47fcadd8c975303ac19ecb4d0617b1cd690b9d746d8658`
- Local location: `~/Backups/2026-12-15-v4.4-raw/casa-dos-espelhos-mentais-v4.4-corrigido-raw.tar.gz`
- Remote location: `x201i:/srv/data/archive/the-house-at-the-limit/experiment-raw/casa-dos-espelhos-mentais-v4.4-corrigido-raw.tar.gz`

## Provenance

- Data generation dates: 2026-12-15 00:15–01:30 -0300 (engineering pilot).
- Instrument version recorded in raw bundles: `12.0.0`; the pilot manifests
  record the experiment version `"4.4-rev3"`.
- Code: 12.0.0 with the streaming working-tree changes not yet committed, on
  top of commit `2ec6543d7abcf72562d342ea9b167d0fb3f8c84e`. The scripts
  `rodar.mjs` and `rodar-entrevista.mjs` call `tools/house.mjs`, and model calls
  go through `src/app/llm/client.js` (`src/app/sim/sim.js:135`).
- Reference commit: `116147049c97` (the commit that recorded the v4.4 design and
  pilot results; later merged into main as `1572a49`).
- Bundle engine_hash: `cc2fa0c00d91d3d35bd215f9d45925aa984d791a84267e7d4d78e82afaede58c`.
- Current main (13.0.0) engine_hash computed locally:
  `d3b6004191a280d9d7e0784ba87db7a7a13b18036457a415f24618621859ae8e`.
- Hash check: the two differ because the instrument version string is inside the
  hashed script bundle. Replacing `13.0.0` with `12.0.0` in the current script
  bundle reproduces `cc2fa0c0…` exactly, so the code matches apart from the
  version string. Bundles record `stream: true`,
  `stream_idle_timeout_s: 120` and stream telemetry.
