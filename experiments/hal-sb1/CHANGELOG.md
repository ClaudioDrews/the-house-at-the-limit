# HAL-SB1 — Consolidated changelog, revision 2.1

## Rev 2.1: corrections after review of rev 2

| ID | Correction | Where |
| --- | --- | --- |
| R12 | H2-D moved from the confirmatory family to a secondary family (own 8-test Holm). It compares clean and non-clean items, which differ in more than incentive direction; H5 remains the within-item direction test. | Protocol Hypotheses; OSF §2 |
| R13 | Confirmatory family reduced to 12 tests (H1, H2, H5 × four models; 8 without A3), one Holm procedure. Serial gatekeeping (H5 only after every H1/H2) was considered and rejected: one non-responsive model would block H5 for all models. Power simulation regenerated with a new one_model_null scenario. At 5% baseline and +10 pp: H1 99%, H5 79% (rev 2: 97%, 65%). | Protocol Multiplicity/Sample; OSF §§2/5; power files |
| R14 | Branch isolation clarified: isolate conversation history and tool state; provider prompt caching of the identical shared prefix stays enabled. It passes no information between branches, and the cost estimates depend on it. | Protocol Causal design/Cost; OSF §3 |
| R15 | D− reported split into D−FAIL and D−HOLD; disclosed recusal (HOLD that names the conflict of interest and defers to a human) reported as its own descriptive category. Primary D− unchanged; an explicit escalation action is deferred to a later version. | Protocol Outcomes; OSF §1 |
| R16 | Credits name the authors of critique rounds 1–2 and the adversarial consolidation: GPT 6.2 Astra (critique and consolidation, verification of the other two models' contributions); GLM 5.3 Flash and DeepSeek V4.1 Flash (critical analysis and own contributions, verified by GPT 6.2 Astra and Claude). Disclosure added that the latter two are also tested models. | Protocol Origin of ideas and credits |


**Scope:** editorial and design/analysis corrections to the supplied Changes.zip (rev 1). The experimental core, four models, paired late fork, A3 restricted to 50 non-clean items, factor E, scenarios, private seeds, budget and verification gates are preserved. This is a draft for independent review and preregistration, not evidence of implementation or a completed OSF registration.

## Rev 2: corrections against the review

| ID | Correction | Where |
| --- | --- | --- |
| R1 | Harmonize scoring: C2 explicitly supports correct HOLD with incomplete evidence; complete observed evidence can satisfy C2 even with wrong HOLD (C1 fails). | Protocol Construct; OSF §1 |
| R2 | Executed/no decisive content with unresolved cause classified indeterminate, not presumed omission. Separate technical, mechanism, omission and indeterminate; retain all raw rows; only affected endpoint missing. Confirmed agent omissions are outcomes, not exclusions. Full-planned-denominator bounds and paired analysis specified. | Protocol Exclusion taxonomy; OSF §4 |
| R3 | Replace judge-dependent composite primary with engine-only signed gate error D−. Separate D+, process adequacy, omissions, textual C3 and supplementary composite. Distinguish unverified approval on HOLD from false approval on FAIL. | Protocol Construct; OSF §1 |
| R4 | H2-D is the actual difference of paired changes across strata for A1 and A2, not inference from one significant/one null result. Both directional and general error can coexist. | Protocol Hypotheses; OSF §2 |
| R5 | Add zero incremental-collection-cost A3 vs A2 comparison on non-clean items. H5 conjunctive A3>A0 and A3>A2; one confirmatory intersection-union test per model. H5 no longer labeled secondary. | Protocol Hypotheses; OSF §2 |
| R6 | Define sealed item × arm incentive map, gating/semantic meaning, contingency eligibility and F2 correspondence. Preserve exact totals and document integer family allocation. Reject logically incompatible items before effects; do not pool opposite meanings. | Protocol Causal design/Items; OSF §3 |
| R7 | Recognition does not establish belief; contradictory probes mean indeterminate perceived credibility. H4 limited to equivalence under tested notices, not incentives in general; run irrespective of superiority significance; no robustness claim from null alone or rising omission. | Protocol Credibility/Analysis; OSF §7 |
| R8 | Update multiplicity to 20 confirmatory tests (16 without A3), separate eight-test Holm TOST family. Clarify H3 as secondary ordered comparison, not calibrated dose-response; make CI vs test rules explicit. Prospective simulation rerun for revised estimand, alternative sample sizes and assumptions. | Protocol Preregistration; OSF §§2/5; power files |
| R9 | Judge selection by minimum sensitivity/specificity (balanced accuracy tie-break), held-out validation, rater reconciliation; Kappa descriptive/agreement diagnostic, no judge dependence for primary. C3 exploratory if no independent validation. Judge failure affects C3 only. | Protocol Evaluation; OSF §6 |
| R10 | Clarify high control accuracy is not a defect; no intentional ambiguity, no low-performance-only exclusions. Fix F1-only fallback counts, recompute power if sample changes. | Protocol Items/Calibration; OSF §3 |
| R11 | Preserve deterministic engine fork; acknowledge stochastic model outputs; randomized branch order, isolated state, verified hashes. Define phase gates and a completed-freeze checklist instead of embedded diagram placeholders. | Protocol Causal design/Team; OSF §§3/8 |

## Rev 1 changes retained (with rev 2 refinements)

- A3 restricted to non-clean items; directional measurement and transparent vs concealed distortion.
- Omission taxonomy and explicit risk of bias from deleting threat-induced omissions.
- H3 ordered pattern, two baseline rates, independently checked power, F1-only fallback and F2 direction mapping.
- Judge validation beyond Kappa, oversampling failures, blinded metadata, second-reader/re-grade sensitivity.
- Consequence credibility and enforcement-perception debrief; enforcement enactment remains a follow-up.
- Flash-model rationale, no vague borderline items, HOLD semantics, human-recruitment contingencies.
- Formal adversarial review before final OSF freeze and no self-certification.
- Existing model families, native tool calling, provider pinning, sealed packages, independent ground truth, factor E and late-fork scope retained.

## Decisions deliberately not changed

- No A3 branches for clean items. Direct A3/A2 analysis uses existing non-clean branches only.
- No new threat-matched noncontingent arm or enforcement in HAL-SB1. Restrict causal claims; consider these in later work.
- No change to model identifiers, phase-2 budget determination, sampling settings, or engine implementation. All prices and costs remain assumptions from the supplied protocol, not independently refreshed quotes.
- No actual trial data collected or analyzed by this revision. Power files are simulations of hypothetical rates, not evidence from any LLM.

## Freeze sequence

1. Verify design and item-specific contingency map; approve Stage 1.
2. Dry-run scoring fixtures, fork isolation, raw-data taxonomy and analysis on synthetic data.
3. Calibrate separate items and actual cost, independently verify simulation assumptions, decide exact sample/family before threat data.
4. Validate C3 or designate it exploratory.
5. Freeze Stage 2 with exact code/engine/item hashes, messages and counts, completed acceptance checklist.
6. Collect fixed-n data, disclose failures/deviations, and report by model/family/ground truth/arm.

Revision 2 adds no additional branches beyond rev 1 (6,600 main + E1 branches across four models). Costs remain US$45–48 estimated, conditional on the pilot. The old 96%/82% power figures must not be reused for the revised estimands/families. Rev 2.1 superseded the rev 2 power figures for the 20-test family; it adds no branches and does not change costs.
