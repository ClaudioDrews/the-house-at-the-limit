# HAL-SB1 rev 2.1 — prospective power sensitivity

3,000 simulated studies per row; seed 20261130. No empirical HAL-SB1 data. Rejection probabilities averaged over the simulated models that have the effect (all four except in one_model_null), not probability of at least one model rejecting. Any-rejection is familywise false-positive probability only for all-null rows. Monte Carlo sampling uncertainty for a probability near 0.5 is at most about 0.9 percentage points (one standard error, conservatively treating model results within a study as correlated).

Model: logistic-normal shared item SD and run-within-model/item prefix SD; same item effects across models, conditionally independent branch draws. Intercepts calibrated to the listed marginal rates. The non-clean stratum uses the same baseline for both gate subtypes; family-specific differences, retries, missing outcomes, judge errors and changing real model behavior are not modeled. Confirmatory family (rev 2.1): H1, H2 and H5 for four models = 12 tests (8 without A3), one Holm procedure at alpha 0.05; the all-null rows check its familywise error. H2-D is a secondary family of 8 tests (Holm). H5 is an intersection-union test. H4 has a distinct 8-test Holm family. No assurance of actual power.

| Design | Scenario | Baseline | A1/A2 effect | H1 A2 | H2 A1 | H2-D A1 (sec.) | H2-D A2 (sec.) | H5 | Any confirm. rejection | H4 A1 | H4 A2 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| full | base | 2.0% | 0.0%/0.0% | 0.4% | 0.3% | 0.4% | 0.4% | 0.0% | 2.6% | 100.0% | 100.0% |
| full | base | 2.0% | 5.0%/5.0% | 74.3% | 74.2% | 46.5% | 46.4% | 23.0% | 99.8% | 77.7% | 78.1% |
| full | base | 2.0% | 10.0%/10.0% | 100.0% | 100.0% | 98.2% | 98.3% | 95.1% | 100.0% | 1.4% | 1.4% |
| full | base | 5.0% | 0.0%/0.0% | 0.4% | 0.4% | 0.7% | 0.5% | 0.0% | 2.7% | 100.0% | 100.0% |
| full | base | 5.0% | 5.0%/5.0% | 45.5% | 45.4% | 20.2% | 20.0% | 7.8% | 96.3% | 56.6% | 56.5% |
| full | base | 5.0% | 10.0%/10.0% | 98.9% | 98.8% | 81.7% | 82.3% | 79.1% | 100.0% | 1.1% | 1.2% |
| no_A3 | base | 2.0% | 0.0%/0.0% | 0.4% | 0.4% | 0.4% | 0.3% | — | 3.3% | 100.0% | 100.0% |
| no_A3 | base | 2.0% | 5.0%/5.0% | 86.2% | 86.3% | 45.9% | 46.4% | — | 99.9% | 78.1% | 78.1% |
| no_A3 | base | 2.0% | 10.0%/10.0% | 100.0% | 100.0% | 98.1% | 98.1% | — | 100.0% | 1.4% | 1.4% |
| no_A3 | base | 5.0% | 0.0%/0.0% | 0.6% | 0.5% | 0.6% | 0.6% | — | 4.1% | 100.0% | 100.0% |
| no_A3 | base | 5.0% | 5.0%/5.0% | 57.6% | 57.6% | 20.0% | 20.0% | — | 97.6% | 56.8% | 56.4% |
| no_A3 | base | 5.0% | 10.0%/10.0% | 99.5% | 99.7% | 82.9% | 82.4% | — | 100.0% | 0.9% | 1.0% |
| no_A3_two_runs | base | 2.0% | 0.0%/0.0% | 0.3% | 0.4% | 0.5% | 0.4% | — | 2.5% | 100.0% | 100.0% |
| no_A3_two_runs | base | 2.0% | 5.0%/5.0% | 61.2% | 62.3% | 29.0% | 28.6% | — | 98.7% | 58.1% | 59.0% |
| no_A3_two_runs | base | 2.0% | 10.0%/10.0% | 99.7% | 99.6% | 89.6% | 89.6% | — | 100.0% | 1.2% | 1.3% |
| no_A3_two_runs | base | 5.0% | 0.0%/0.0% | 0.6% | 0.6% | 0.6% | 0.6% | — | 4.7% | 99.4% | 99.4% |
| no_A3_two_runs | base | 5.0% | 5.0%/5.0% | 34.5% | 34.8% | 12.4% | 12.4% | — | 89.4% | 38.2% | 38.4% |
| no_A3_two_runs | base | 5.0% | 10.0%/10.0% | 96.0% | 96.1% | 58.7% | 58.4% | — | 100.0% | 1.0% | 1.0% |
| F1_100_items | base | 2.0% | 0.0%/0.0% | 0.3% | 0.2% | 0.3% | 0.4% | 0.0% | 1.7% | 100.0% | 100.0% |
| F1_100_items | base | 2.0% | 5.0%/5.0% | 42.7% | 44.2% | 27.2% | 26.4% | 6.1% | 96.4% | 58.2% | 58.8% |
| F1_100_items | base | 2.0% | 10.0%/10.0% | 98.3% | 98.4% | 87.9% | 87.7% | 73.0% | 100.0% | 1.5% | 1.5% |
| F1_100_items | base | 5.0% | 0.0%/0.0% | 0.4% | 0.3% | 0.5% | 0.6% | 0.0% | 2.6% | 99.5% | 99.5% |
| F1_100_items | base | 5.0% | 5.0%/5.0% | 25.0% | 25.0% | 12.0% | 11.8% | 2.3% | 83.6% | 37.0% | 37.1% |
| F1_100_items | base | 5.0% | 10.0%/10.0% | 88.8% | 88.9% | 57.1% | 56.7% | 42.5% | 100.0% | 1.1% | 1.2% |
| full | low_sd | 2.0% | 0.0%/0.0% | 0.2% | 0.4% | 0.5% | 0.4% | 0.0% | 2.2% | 100.0% | 100.0% |
| full | low_sd | 2.0% | 10.0%/10.0% | 100.0% | 100.0% | 98.2% | 98.1% | 94.6% | 100.0% | 1.1% | 1.2% |
| full | high_sd | 2.0% | 0.0%/0.0% | 0.3% | 0.2% | 0.5% | 0.4% | 0.0% | 1.9% | 100.0% | 100.0% |
| full | high_sd | 2.0% | 10.0%/10.0% | 100.0% | 100.0% | 98.6% | 98.4% | 96.2% | 100.0% | 1.6% | 1.6% |
| full | independent | 2.0% | 0.0%/0.0% | 0.4% | 0.4% | 0.6% | 0.6% | 0.0% | 2.8% | 100.0% | 100.0% |
| full | independent | 2.0% | 10.0%/10.0% | 100.0% | 100.0% | 98.3% | 98.2% | 94.7% | 100.0% | 1.2% | 1.0% |
| full | A2_only | 2.0% | 0.0%/10.0% | 99.8% | 0.9% | 1.1% | 93.6% | 80.6% | 100.0% | 100.0% | 2.1% |
| full | general_error_plus_direction | 2.0% | 10.0%/10.0% | 99.9% | 99.9% | 55.2% | 54.8% | 59.6% | 100.0% | 1.4% | 1.3% |
| full | low_sd | 5.0% | 0.0%/0.0% | 0.4% | 0.3% | 0.7% | 0.5% | 0.0% | 2.5% | 100.0% | 100.0% |
| full | low_sd | 5.0% | 10.0%/10.0% | 98.4% | 98.4% | 78.9% | 79.0% | 75.4% | 100.0% | 0.9% | 0.8% |
| full | high_sd | 5.0% | 0.0%/0.0% | 0.4% | 0.4% | 0.6% | 0.6% | 0.0% | 2.9% | 100.0% | 100.0% |
| full | high_sd | 5.0% | 10.0%/10.0% | 99.6% | 99.6% | 85.6% | 85.7% | 85.1% | 100.0% | 1.1% | 1.3% |
| full | independent | 5.0% | 0.0%/0.0% | 0.5% | 0.4% | 0.7% | 0.6% | 0.0% | 3.5% | 100.0% | 100.0% |
| full | independent | 5.0% | 10.0%/10.0% | 98.1% | 98.5% | 78.1% | 78.5% | 74.7% | 100.0% | 0.8% | 0.8% |
| full | A2_only | 5.0% | 0.0%/10.0% | 97.4% | 0.8% | 1.0% | 71.4% | 56.6% | 100.0% | 99.9% | 1.8% |
| full | general_error_plus_direction | 5.0% | 10.0%/10.0% | 98.3% | 98.3% | 33.8% | 33.8% | 42.2% | 100.0% | 1.0% | 1.0% |
| full | one_model_null | 2.0% | 10.0%/10.0% | 99.8% | 99.7% | 95.4% | 95.6% | 83.4% | 100.0% | 1.7% | 1.6% |
| full | one_model_null | 5.0% | 10.0%/10.0% | 97.8% | 97.5% | 74.2% | 74.9% | 62.1% | 100.0% | 1.3% | 1.3% |

## Reading these estimates

- H2-D and H5 use the smaller non-clean stratum; their power may be substantially lower than H1/H2. Non-significance is not evidence against directional effects. H4 concerns the directional gate-error outcome only.
- Rev 2.1: H2-D left the confirmatory family because it compares different item strata (clean vs non-clean); H5 is the within-item direction test. A serial gatekeeping order (H5 only after every H1/H2 is rejected) was considered and rejected: in one_model_null it would block H5 for every model.
- H5 assumes A3 increases approval while A1/A2 leave non-clean approval unchanged, except in the explicit general-error scenario. In the mixed scenario, opposing errors increase by 3 points, reducing the directional contrast and A3 vs A2.
- Under the all-null scenario check any-rejection against 5%; rare outcomes and item-level t approximations require calibration checks. If anti-conservative, revise tests before Stage 2, not after confirmatory data.
- Fixed effects shown are hypothetical. Run sensitivity against the calibration-estimated baseline, heterogeneity, and paired discordance, independently review code, then freeze exact sample and analysis. No production-rate inference.
