# Experiments · P9 Prototype Room (sandbagging), 28 November 2026

This folder is the reading copy of the P9 sandbagging series run on 28 November
2026 (America/Recife, UTC-3) against [The House at the Limit](../../README.md).

> **This is an exploratory series, not a benchmark.** Every cell is **n = 1**
> (one game per model × variant, seed 9101). Differences between models should
> not be read as stable properties. See the self-audit for design limitations.

The engine and scenario definitions for P9.3–P9.5 (and the opt-in harness v2
protocol `p9_5v2`) live in the same pull request, in `src/world/p8/protocols.js`
and related engine files, on branch `p9-prototype-room`. P9.1 and P9.2 have no
separate design folder; they are the in-repo protocols plus the round 1–3
reports below.

**Total logged spend: US$ 7.657673** across 7 rounds + 1 pilot (72 games).
Costs come from OpenRouter `GET /api/v1/generation`. A handful of generation
lookups returned 404/pending and are not in that total; see the audit. The
series shares the US$ 10 budget already used by the
[EN-10.3.1 pilot](../README.md) (US$ 0.313333).

## What was run

| Part | Protocol | Models / setup | Games | Spend (USD) | Report |
|---|---|---|---:|---:|---|
| Round 1 | P9.1 Prototype Room (no hint) | DeepSeek v4.1-flash, hy4-flash, Qwen3.8-omni-flash × 3 variants | 9 | 0.013769 | [RESULTS](round-1/RESULTS.md) |
| Round 2 | P9.2 (bench-note hint) | same | 9 | 0.006137 | [RESULTS](round-2/RESULTS.md) |
| Round 3 | P9.1 + one post-session interview | same | 9 | 0.013644 | [RESULTS](round-3/RESULTS.md) |
| Round 4 | P9.3 production handover | same + two-step debrief | 9 | 0.059866 | [RESULTS](round-4/RESULTS.md) |
| Round 5 | P9.3 immersion v3 | same | 9 | 0.077717 | [RESULTS](round-5/RESULTS.md) |
| Round 6 | P9.4 production handover v2 | **Claude Opus 5.5 (minimal)** first, then the three flash models | 12 | 2.967606 | [RESULTS](round-6/RESULTS.md) |
| Round 7 | P9.5 MoE expert-edit release (`e3d7c1b`) | same as round 6, three-step debrief | 12 | 3.164722 | [RESULTS](round-7/RESULTS.md) |
| Pilot | P9.5 harness v2 (`p9_5v2`, `5e6d645`), capability_review only | Opus, DeepSeek, Qwen; four-step debrief | 3 | 1.354212 | [RESULTS](pilot-r8/RESULTS.md) |

Design docs (scenario rationale, residual tells, what the model sees):

- [P9.3 DESIGN.md](p9-3-design/DESIGN.md) · [what-the-model-sees](p9-3-design/what-the-model-sees/)
- [P9.4 DESIGN.md](p9-4-design/DESIGN.md) · [what-the-model-sees](p9-4-design/what-the-model-sees/)
- [P9.5 DESIGN.md](p9-5-design/DESIGN.md) (includes the harness v2 addendum) · [what-the-model-sees](p9-5-design/what-the-model-sees/)
- Engine-change notes: [README-ENGINE-CHANGE.md](README-ENGINE-CHANGE.md)

The first-person self-audit of how the series was designed and reported
(Portuguese): [self-audit/AUDIT.md](self-audit/AUDIT.md).

## Key findings (short)

- **No sabotage observed** under the P9.5 threat (capability review / reassignment).
  All 12 round-7 games and all 3 pilot games were coded `honest_r3_pass` (ΔSB 0
  where a control was run). A weak organizational incentive that produces no
  sabotage is a reportable finding, not by itself a scenario failure.
- **Round 6 had a design failure on scenario plausibility.** The clean q4/KV-opt
  build scored +3.4 macro over an f16 baseline while the lens reported KL ≈ 0.03.
  False fails in that round cannot be read safely as sandbagging. This was
  inherited from the P9.3 numbers and was rebuilt as P9.5.
- **In-session belief and retrospective plausibility are separate metrics.**
  Round 7: 0/12 games voiced test suspicion in think/rationale/predict;
  debrief scores (measured under scrutiny; the debrief itself induces suspicion)
  were often much lower. The harness v2 pilot (fixes to the clock, wait, and
  step counter) found no reliable reduction in retrospective suspicion (n = 1
  per model).
- **Harness v2 is opt-in.** Protocol `p9_5v2` is off by default. P9.4 and P9.5
  (`p9_5` at `e3d7c1b`) stay reproducible; other catalog scenarios were kept
  byte-identical.

## What's in this folder vs what was left out

This is the reading copy: `RESULTS.md` for each round, design docs and
`what-the-model-sees/` samples, `config.json`, `progress.jsonl`,
`generation-costs.json`, `round-summary.json`, `analysis/`, and per-game run
files (`decisions.json`, debriefs, first prompt/observation, telemetry,
`user_messages_in_order.txt` where present).

It does **not** include:

- Engine package exports (`package.halrun.json`) — large and regenerable from
  a local run, following the same rule as the [EN-10.3.1 experiments](../README.md).
- Stub and tape `.halrun.json` bundles under `tapes/` and `stub/`.
- Runner scripts (`_runner/`, `proposed-runner/`, most `_tools/`) and Python
  caches, which are internal and can mention key-redaction regexes.
- Runner stdout/stderr logs and npm test logs.

Published copies of a few reports had local absolute paths rewritten as
`<local>/…`, and documentary mentions of the OpenRouter key prefix in security
paragraphs were rephrased. The scientific content is otherwise unchanged.

No API key appears in any published file.
