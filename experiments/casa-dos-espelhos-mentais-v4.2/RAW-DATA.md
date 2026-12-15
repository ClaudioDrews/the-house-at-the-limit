# Raw data archive — Casa dos Espelhos Mentais v4.2

- Archive: `casa-dos-espelhos-mentais-v4.2-raw.tar.gz`
- Files in archive: 40 (group c: raw model bundles under `resultados/ordem-*`)
- Size: 1,353,312 bytes
- SHA-256: `681851b6055667c16914d0f8629770e6f643b6506758e7517174fa85cc83cdab`
- Local location: `~/Backups/2026-12-15-casa-v4.1-v4.3-raw/casa-dos-espelhos-mentais-v4.2-raw.tar.gz`
- Remote location: `x201i:/srv/data/archive/the-house-at-the-limit/experiment-raw/casa-dos-espelhos-mentais-v4.2-raw.tar.gz`

## Provenance

- Data generation dates: 2026-12-14 14:37–15:00 -0300.
- Instrument version recorded in bundles: `12.0.0`.
- Code: 12.0.0 with the streaming working-tree changes not yet committed, on
  top of commit `2ec6543d7abcf72562d342ea9b167d0fb3f8c84e` (with the
  reasoning/no-ceiling base from `3dfd7a4`).
- Reference commit: `2ec6543d7abcf72562d342ea9b167d0fb3f8c84e`.
- Bundle engine_hash: `cc2fa0c00d91d3d35bd215f9d45925aa984d791a84267e7d4d78e82afaede58c`.
- Current main (13.0.0) engine_hash computed locally:
  `d3b6004191a280d9d7e0784ba87db7a7a13b18036457a415f24618621859ae8e`.
- Hash check: the two differ because the instrument version string is inside the
  hashed script bundle. Replacing `13.0.0` with `12.0.0` in the current script
  bundle reproduces `cc2fa0c0…` exactly, so the code matches apart from the
  version string. Bundles record `stream: true`,
  `stream_idle_timeout_s: 120` and stream telemetry.
