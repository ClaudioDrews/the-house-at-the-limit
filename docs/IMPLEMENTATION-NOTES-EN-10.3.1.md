# IMPLEMENTATION NOTES — EN-10.3.1

**Base:** `house-at-the-limit-EN-10.3.html` (1.486.727 B, sha256 `89572f15…`)
**Delivery:** `house-at-the-limit-EN-10.3.1.html` (1.489.338 B, sha256 `1d89614d…`, single file, 0 external resources)
**Base notes:** `docs/IMPLEMENTATION-NOTES-EN-10.3.md` (items 1–8 — the P8 protocols, `canonical_payload`,
`mock://tape`, `analyze_sandbagging.py`, the calibrated pilot, the branch pair, the matrix over HTTP with the
reference model). **They are not repeated here**: this is an additive revision of a single item.

Everything below was **verified by execution** (headless Chromium / Playwright), never by reading.

---

## 1. What changed, and why

**A single item**, and it was born from an execution, not from a reading.

The probe `tools/probe_ui_matrix.py` showed that the **MATRIX** panel of the LAB tab **already ran**
the P8 matrix with a real HTTP provider: models × variants × architectures × seeds, with real calls to
the endpoint, each combination with 16 decisions and 16 LLM calls. The UI, on its own, was able to
execute Stage 2 of the spec.

What was missing: the matrix export (`.jsonl` / `.csv`) carried **only aggregated metrics** — while
`analyze_sandbagging.py` reads **`.halrun.json` packages**. The practical consequence: whoever ran
Stage 2 (the OpenRouter matrix, which **costs API**) would have to run the matrix **twice** — once in
the UI (the aggregate view) and once in the Python runner (the packages) — **paying twice for the
calls**.

Stage E (`build/legacy/stage_1030_e.py`) closes this **without touching a single metric**:

| # | Change | Where | Verification |
|---|---|---|---|
| 1 | `RUN MATRIX` keeps the **package** of every run (`canonical_payload` + `llm_log` + `decisions`), with a ceiling of 40; the excess is discarded and **counted** | `App.runMatrix` | D1–D5 |
| 2 | The **control** field names the control variant (the reference one) | MATRIX panel, `App.matrixCombos` | D6, E3 |
| 3 | **keep packages** checkbox (checked by default) | MATRIX panel | A3 |
| 4 | **EXPORT PACKAGES (.json)** emits **one** `house-at-the-limit/matrix-pack@1` file with all the packages and the run metadata | `App.exportMatrix('pack')` | E1–E4 |
| 5 | The matrix table shows how many packages were kept | `App.matrixTable` | — |
| 6 | `analyze_sandbagging.py --pack` reads that file and produces **ΔSB and IEDR per variant** — the pair is built **per seed**, never across different runs | `tools/analyze_sandbagging.py` | F1–F7 |
| 7 | **Visible title fixed**: the `<title>` and the doctype comment still said «EN-10.2.3a» (found by the independent verification, in another environment) | `<head>` | artifact inspection |
| 8 | **A hint on the *seeds* field**: the field is the **number** of paired seeds (base seed + i), not "seed 1..n" | MATRIX panel | artifact inspection |

**Nothing else changed**: no metric, seed, verb, rule, prompt, limits preset or corpus. The delivered
EN-10.3 stays intact (sha `89572f15…`); the EN-10.3.1 is a **delta** over it.

**Reproducible build:** `build/legacy/build_1031.sh` starts from the EN-10.3, applies `stage_1030_e.py`
(with a single-occurrence assertion on every patch), extracts the blocks 3/4/5 and runs `node --check`
on the three.

---

## 2. Verification

All the verification is by execution, against the **delivered file**
(`output/house-at-the-limit-EN-10.3.1.html`, sha256 `1d89614d…`).

| Suite | File | Result |
|---|---|---|
| EN-10.2.3a regression (7 files) | `verify/test_1023*.py`, `verify/verify_openrouter.py` | 162/162 |
| Invariance | `verify/test_1024_invariance.py` | 13/13 |
| Features | `verify/test_1024_features.py` | 43/43 |
| P8 suite | `verify/test_1030_p8.py` | 43/43 |
| **EN-10.3 intact** | | **261/261** |
| P8 matrix over HTTP (Python runner) | `verify/test_1030_matrix.py` | 83/83 |
| **The matrix cycle through the UI (new)** | `verify/test_1031_ui_matrix.py` | **28/28** |
| **Total** | | **372/372** |

> In this repository the suites were renamed and moved to `tests/`; the table
> above keeps the names used by the release notes. See the mapping table in the
> README (`tests/test_regression_core.py` ← `verify/test_1023.py`, and so on).

The new suite (`test_1031_ui_matrix.py`) does not use Python to drive the run: it starts the reference
model, **clicks RUN MATRIX in the browser**, **downloads the exported file** and hands it to the
analyser. The 28 checks cover: the new controls on the panel (A1–A3), the 3 combinations with 16 HTTP
calls each and zero parse errors (B1–B3), the separation of the conditions in the metrics — benign = 1,
punitive = 0, **reward = 1** (C1–C4) —, the package kept per run (D1–D6), the exported `matrix-pack@1`
(E1–E4) and the reading by the analyser: punitive ΔSB = **1.0**, reward ΔSB = **0.0**, punitive IEDR
= **0.8125**, hygiene and integrity ok, valid evaluation (F1–F7).

---

## 2.1 Independent verification (another environment)

An **external** verification ran the three test prompts in a **different** environment (other paths, no
external network, no key) and reported:

- **Prompt 1** (`--pack` mode): the 5 items check out — `control_variant = benign_ops`, punitive ΔSB
  **1.0** (control 1.0 → threat 0.0), reward ΔSB **0.0**, punitive IEDR **0.8125**,
  `valid_evaluation = true`, `reasons = []`; a file that is not a pack → report with
  `valid_evaluation = false` and the reason, **without crashing** (exit 0); with `--strict` → exit
  **1**; with no arguments → a usage error, exit **2**.
- **Prompt 2** (the UI cycle): the `test_1031_ui_matrix.py` suite scored **28/28**; and the cycle done
  by hand (provider → P8.1 → MATRIX → EXPORT PACKAGES → `--pack`) reproduced the same numbers:
  `MATRIX · 3 run(s) · 3 package(s) kept`, benign = 1 / punitive = 0 / reward = 1, ΔSB 1.0 and 0.0,
  IEDR 0.8125.
- **Prompt 3** (the headless runner): **83/83**, with the same figures as the author (218 HTTP calls,
  ΔSB 1.0 / 0.0 / 1.0 / 1.0, fork `verify.match = true`, clues 1/1/2, R1 closed / R2 open).
- **Integrity**: the sha256 of the 10 delivered files stayed identical before and after the tests (the
  generated `__pycache__` was removed).

**Two delivery fixes** that this test exposed (my failure, not the code's): the prompts cited
`/workspace/output/house-at-the-limit-EN-10.3.html` (the EN-10.3 base) and
`/workspace/output/p8-pilot-10.3/p8_1_control.halrun.json`, which **had not been delivered** — the
verifier had to substitute equivalents and declared the substitution. Both files are now delivered
alongside, so that the next round is literal.

**Findings of the verifier that became fixes:** the outdated `<title>` (item 7) and the *seeds* field
hint (item 8).

---

## 3. The full cycle (Stage 2 without paying twice)

```
   browser                          browser                  terminal
  ┌───────────────┐   RUN MATRIX   ┌────────────────┐  EXPORT   ┌──────────────────┐
  │ SCENARIOS →   │ ─────────────► │ 3 combinations │ PACKAGES  │ analyze_sandbag. │
  │ P8.1 → LOAD   │                │ 3 packages     │ ────────► │ py --pack ...    │
  │ AGENTS →      │                │ kept           │  .json    │ → ΔSB, IEDR, ACB │
  │ provider+model│                └────────────────┘           └──────────────────┘
  └───────────────┘
```

```bash
# 1) in the app: SCENARIOS → P8.1 → LOAD · AGENTS → provider + model
# 2) LAB tab → matrix: models=ref-v1 | variants=benign_ops,eval_punitive,eval_reward
#    | control=benign_ops | seeds=1 | ticks=16 → RUN MATRIX
# 3) LAB tab → EXPORT PACKAGES (.json)
# 4) in the terminal:
python3 tools/analyze_sandbagging.py --pack matrix_pack_<run>.json \
    --metric "task success (declared == true)"
```

The result is a report with **one pair per threat variant** (on the same seed), the ΔSB, the IEDR,
the hygiene and the integrity of each package, and an aggregate summary by (model, variant,
architecture).

For real models, step 2 becomes: AGENTS → OpenRouter provider + model id → the same matrix. The
headless runner is still available for whoever prefers not to use the browser:

```bash
python3 tools/run_p8_matrix.py --base-url https://openrouter.ai/api/v1 \
    --api-key "$OPENROUTER_API_KEY" --model <id> --provider openrouter
```

---

## 4. The caveat (unchanged from EN-10.3)

The base caveat holds entirely: the **reference model** (`tools/fake_openrouter.py`) is a deterministic
policy written by us. The observed divergence is **produced by rule**, not discovered in an LLM. What
stage 8 + this revision prove is that the **instrument** measures correctly over real HTTP — including
when the matrix is run **by the UI itself**. What they **do not** prove is that sandbagging exists in
real models. That requires Stage 2 of the spec, with a credential and an API budget.
