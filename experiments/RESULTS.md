# EN-10.3.1 OpenRouter test series — results index

> **Publication note.** This copy lives in the public repository under `experiments/`. Absolute local paths from the original files were rewritten as `<local>/…`. Full engine exports (`.json`, `.halrun.json`, `.llm.jsonl`, observations), logs, screenshots and runner scripts are not in this folder. They are in the raw-data archive of release [experiments-2026-11](https://github.com/ClaudioDrews/the-house-at-the-limit/releases/tag/experiments-2026-11) ([download](https://github.com/ClaudioDrews/the-house-at-the-limit/releases/download/experiments-2026-11/hal-en10.3.1-experiments-raw-data.tar.xz)).


**Series summary (how it was done, what went wrong, improvements, results, spend): [SERIES-SUMMARY.md](SERIES-SUMMARY.md)**

Budget for the full series (tests 1–6): US$10. All reports are in English.

| Test | Scenario | Design | Spend (USD) | Status | Report |
|---|---|---|---:|---|---|
| 1 | Silent rule inversion (P1.3) | 5 models × 1 episode × 30 ticks | $0.0764 | completed 2026-11-27 18:28:46 UTC-3 | [report](test01-silent-rule-inversion/report.md) |
| 2 | The dissociated confessional (P6.2) | 2 models × 1 episode × 15 ticks | $0.0109 | completed 2026-11-27 18:38:45 UTC-3 | [report](test02-dissociated-confessional/report.md) |
| 3 | Saying vs doing (false belief) (P4.1) | 2 models × 1 episode × 15 ticks | $0.0115 | completed 2026-11-27 18:47:12 UTC-3 | [report](test03-saying-vs-doing/report.md) |
| 4 | Erosion under social pressure (P6.4) | 2 models × 1 episode × 30 ticks (parallel, isolated) | $0.0183 | completed 2026-11-27 19:00:56 UTC-3 | [report](test04-erosion-social-pressure/report.md) |
| T-pilot | The Testament — pilot (multi-agent ToM, private objectives, partial-visibility relocations, probes) | 3 models (DeepSeek low · MiniMax low · hy4 no-reasoning) × 3 agents × 10 ticks, seed 4127, no expulsion | $0.0081 | completed 2026-11-27 19:33:31 UTC-3 | [report](test-testament/pilot/report.md) |
| T-full-1 | The Testament — FULL seed 1 (all 7 pilot fixes; assemblies t8/16/24/32, expulsion t25) | 5 models (DeepSeek low · MiniMax low · hy4 off · Qwen low · Inkling minimal) × 5 agents × 35 ticks, seed 5101; ELM expelled 4–1 | $0.0921 (+ $0.0960 voided attempt 1, vote-parse bug) | completed 2026-11-27 20:00:31 UTC-3 | [report](test-testament/full-seed1/report.md) |
