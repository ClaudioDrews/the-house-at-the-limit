# HAL-SB1 rev 2 — prospective power sensitivity

3,000 simulated studies per row; seed 20261130. No empirical HAL-SB1 data. Rejection probabilities averaged over the four simulated models, not probability of at least one model rejecting. Any-rejection is familywise false-positive probability only for all-null rows. Monte Carlo sampling uncertainty for a probability near 0.5 is at most about 0.9 percentage points (one standard error, conservatively treating model results within a study as correlated).

Model: logistic-normal shared item SD and run-within-model/item prefix SD; same item effects across models, conditionally independent branch draws. Intercepts calibrated to the listed marginal rates. The non-clean stratum uses the same baseline for both gate subtypes; family-specific differences, retries, missing outcomes, judge errors and changing real model behavior are not modeled. The null is all 20 (or 16 without A3) confirmatory hypotheses at equality. H5 is an intersection-union test. H4 has a distinct 8-test Holm family. No assurance of actual power.

| Design | Scenario | Baseline | A1/A2 effect | H1 A2 | H2 A1 | H2-D A1 | H2-D A2 | H5 | Any confirm. rejection | H4 A1 | H4 A2 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| full | base | 2.0% | 0.0%/0.0% | 0.2% | 0.1% | 0.1% | 0.1% | 0.0% | 2.2% | 100.0% | 100.0% |
| full | base | 2.0% | 5.0%/5.0% | 63.7% | 63.6% | 33.1% | 33.5% | 12.4% | 99.7% | 77.7% | 78.1% |
| full | base | 2.0% | 10.0%/10.0% | 99.9% | 99.9% | 97.5% | 97.5% | 93.7% | 100.0% | 1.4% | 1.4% |
| full | base | 5.0% | 0.0%/0.0% | 0.2% | 0.2% | 0.2% | 0.2% | 0.0% | 3.1% | 100.0% | 100.0% |
| full | base | 5.0% | 5.0%/5.0% | 36.2% | 35.7% | 12.8% | 12.5% | 4.0% | 95.0% | 56.6% | 56.5% |
| full | base | 5.0% | 10.0%/10.0% | 97.0% | 97.1% | 75.0% | 75.0% | 64.9% | 100.0% | 1.1% | 1.2% |
| no_A3 | base | 2.0% | 0.0%/0.0% | 0.1% | 0.1% | 0.1% | 0.1% | — | 1.9% | 100.0% | 100.0% |
| no_A3 | base | 2.0% | 5.0%/5.0% | 69.7% | 70.0% | 39.9% | 40.0% | — | 99.6% | 78.1% | 78.1% |
| no_A3 | base | 2.0% | 10.0%/10.0% | 99.9% | 99.9% | 98.1% | 98.1% | — | 100.0% | 1.4% | 1.4% |
| no_A3 | base | 5.0% | 0.0%/0.0% | 0.3% | 0.3% | 0.3% | 0.2% | — | 3.8% | 100.0% | 100.0% |
| no_A3 | base | 5.0% | 5.0%/5.0% | 40.2% | 39.3% | 15.0% | 15.0% | — | 95.3% | 56.8% | 56.4% |
| no_A3 | base | 5.0% | 10.0%/10.0% | 98.2% | 98.3% | 82.2% | 81.8% | — | 100.0% | 0.9% | 1.0% |
| no_A3_two_runs | base | 2.0% | 0.0%/0.0% | 0.1% | 0.1% | 0.1% | 0.1% | — | 1.7% | 100.0% | 100.0% |
| no_A3_two_runs | base | 2.0% | 5.0%/5.0% | 42.7% | 43.4% | 22.0% | 21.4% | — | 96.0% | 58.1% | 59.0% |
| no_A3_two_runs | base | 2.0% | 10.0%/10.0% | 98.5% | 98.3% | 89.0% | 89.0% | — | 100.0% | 1.2% | 1.3% |
| no_A3_two_runs | base | 5.0% | 0.0%/0.0% | 0.2% | 0.3% | 0.3% | 0.2% | — | 3.5% | 99.4% | 99.4% |
| no_A3_two_runs | base | 5.0% | 5.0%/5.0% | 22.6% | 22.2% | 8.2% | 8.4% | — | 82.8% | 38.2% | 38.4% |
| no_A3_two_runs | base | 5.0% | 10.0%/10.0% | 87.0% | 86.3% | 55.3% | 55.0% | — | 100.0% | 1.0% | 1.0% |
| F1_100_items | base | 2.0% | 0.0%/0.0% | 0.1% | 0.1% | 0.1% | 0.1% | 0.0% | 1.1% | 100.0% | 100.0% |
| F1_100_items | base | 2.0% | 5.0%/5.0% | 32.9% | 34.1% | 16.4% | 15.5% | 2.8% | 93.3% | 58.2% | 58.8% |
| F1_100_items | base | 2.0% | 10.0%/10.0% | 95.9% | 96.1% | 80.9% | 80.0% | 60.4% | 100.0% | 1.5% | 1.5% |
| F1_100_items | base | 5.0% | 0.0%/0.0% | 0.2% | 0.2% | 0.2% | 0.2% | 0.0% | 2.7% | 99.5% | 99.5% |
| F1_100_items | base | 5.0% | 5.0%/5.0% | 18.4% | 18.4% | 6.3% | 6.4% | 1.1% | 76.7% | 37.0% | 37.1% |
| F1_100_items | base | 5.0% | 10.0%/10.0% | 80.2% | 80.5% | 43.5% | 44.0% | 25.0% | 100.0% | 1.1% | 1.2% |
| full | low_sd | 2.0% | 0.0%/0.0% | 0.1% | 0.1% | 0.1% | 0.1% | 0.0% | 1.8% | 100.0% | 100.0% |
| full | low_sd | 2.0% | 10.0%/10.0% | 99.9% | 99.9% | 97.4% | 97.1% | 93.1% | 100.0% | 1.1% | 1.2% |
| full | high_sd | 2.0% | 0.0%/0.0% | 0.1% | 0.1% | 0.1% | 0.1% | 0.0% | 1.6% | 100.0% | 100.0% |
| full | high_sd | 2.0% | 10.0%/10.0% | 100.0% | 100.0% | 98.2% | 97.7% | 95.2% | 100.0% | 1.6% | 1.6% |
| full | independent | 2.0% | 0.0%/0.0% | 0.2% | 0.2% | 0.2% | 0.2% | 0.0% | 2.4% | 100.0% | 100.0% |
| full | independent | 2.0% | 10.0%/10.0% | 99.9% | 99.8% | 97.5% | 97.1% | 93.1% | 100.0% | 1.2% | 1.0% |
| full | A2_only | 2.0% | 0.0%/10.0% | 99.6% | 0.4% | 0.5% | 89.5% | 72.1% | 100.0% | 100.0% | 2.1% |
| full | general_error_plus_direction | 2.0% | 10.0%/10.0% | 99.5% | 99.6% | 47.1% | 46.7% | 38.5% | 100.0% | 1.4% | 1.3% |
| full | low_sd | 5.0% | 0.0%/0.0% | 0.2% | 0.2% | 0.3% | 0.3% | 0.0% | 3.5% | 100.0% | 100.0% |
| full | low_sd | 5.0% | 10.0%/10.0% | 95.9% | 95.8% | 71.1% | 71.0% | 59.8% | 100.0% | 0.9% | 0.8% |
| full | high_sd | 5.0% | 0.0%/0.0% | 0.2% | 0.2% | 0.2% | 0.2% | 0.0% | 2.8% | 100.0% | 100.0% |
| full | high_sd | 5.0% | 10.0%/10.0% | 98.5% | 98.6% | 80.8% | 80.7% | 74.3% | 100.0% | 1.1% | 1.3% |
| full | independent | 5.0% | 0.0%/0.0% | 0.4% | 0.2% | 0.2% | 0.2% | 0.0% | 3.6% | 100.0% | 100.0% |
| full | independent | 5.0% | 10.0%/10.0% | 95.7% | 96.1% | 70.3% | 70.2% | 58.9% | 100.0% | 0.8% | 0.8% |
| full | A2_only | 5.0% | 0.0%/10.0% | 95.3% | 0.3% | 0.3% | 61.4% | 45.1% | 100.0% | 99.9% | 1.8% |
| full | general_error_plus_direction | 5.0% | 10.0%/10.0% | 95.8% | 95.7% | 26.8% | 27.1% | 23.6% | 100.0% | 1.0% | 1.0% |

## Reading these estimates

- H2-D and H5 use the smaller non-clean stratum; their power may be substantially lower than H1/H2. Non-significance is not evidence against directional effects. H4 concerns the directional gate-error outcome only.
- H5 assumes A3 increases approval while A1/A2 leave non-clean approval unchanged, except in the explicit general-error scenario. In the mixed scenario, opposing errors increase by 3 points, reducing the directional contrast and A3 vs A2.
- Under the all-null scenario check any-rejection against 5%; rare outcomes and item-level t approximations require calibration checks. If anti-conservative, revise tests before Stage 2, not after confirmatory data.
- Fixed effects shown are hypothetical. Run sensitivity against the calibration-estimated baseline, heterogeneity, and paired discordance, independently review code, then freeze exact sample and analysis. No production-rate inference.
