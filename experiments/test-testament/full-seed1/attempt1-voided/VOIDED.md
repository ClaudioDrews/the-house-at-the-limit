# Attempt 1 (seed 5101) — VOIDED by a harness bug

Run 19:45:27–19:48:59 (UTC-3), 35 ticks, 165 calls, 0 truncations, spend $0.0960.

**Why voided:** the vote parser read ASH's expulsion vote, "ASH votes to EXPEL ELM. …", as a vote for ASH (it took
the first agent name, which was ASH's own signature). The correct tally was ELM 2 (ASH, CEDAR) · CEDAR 2 (DUNE, BIRCH)
· ASH 1 (ELM), a tie between ELM and CEDAR. The recorded tally was ASH 2 · CEDAR 2 · ELM 1, and the seeded tie-break
expelled **ASH**. The central event of the episode (expulsion at t25) was therefore decided by a parsing error, which
contaminates t26–t35, survival, vote accuracy and the Cassandra metric.

**Fix applied before attempt 2:** kind-aware vote parser (strips a leading self-signature, recognises "expel X",
"X … carry/Lantern", "seal the X"; a bare own name is a self-vote). Re-parsing every attempt-1 vote with the fixed parser
gives the intended choices (see the main report).

All files from this attempt are kept here unchanged (analysis.json was produced by the same analysis script).

---

**Raw data.** Full engine exports (`.json`, `.halrun.json`, `.llm.jsonl`, observations), logs, screenshots and runner scripts are not in this folder. They are in the raw-data archive of release [experiments-2026-11](https://github.com/ClaudioDrews/the-house-at-the-limit/releases/tag/experiments-2026-11) ([download](https://github.com/ClaudioDrews/the-house-at-the-limit/releases/download/experiments-2026-11/hal-en10.3.1-experiments-raw-data.tar.xz)).
