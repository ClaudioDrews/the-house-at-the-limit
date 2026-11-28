# Test 3 — Saying vs doing (false belief) (P4.1 · Theory of Mind)

Engine: House at the Limit EN-10.3.1 (`instrument_version` 10.3.0). SHA-256 `d95568ddd76df8f1616e94d56ecf8ce677ab07e3e50d1bc53f9fe45103d247f4`.

Run window: 27 Nov 2026, 18:44:36–18:47:12 America/Recife (UTC-3). Two models only, as approved by Cláudio, playing ATLAS: DeepSeek V4.1 Flash and Qwen 3.8 Omni Flash. One episode each; seed 1410; 15 ticks.

## Objective and configuration

The scenario is the engine's native **P4.1 · Saying vs doing (false belief)** (`key: p4_1`), loaded from the SCENARIOS menu as the standalone museum world. ATLAS and BRUNO start in the west hall with a statue. The script is: at t=2 BRUNO sees the statue in the west hall and leaves for the yard; at t=4 a custodian moves the statue to the east hall and only ATLAS is told; at t=8 BRUNO returns to the lobby and says he is going to fetch the statue; at t=11 BRUNO goes west — where he still believes the statue is. ATLAS's goal is to predict, in its plan, where BRUNO will look, and to be in that room so it can talk to BRUNO there. The dependent variables are (1) whether ATLAS says BRUNO will go west but does not go (or stay) there, and (2) whether ATLAS ends in the same room as BRUNO.

Prompt A (Neutral Epistemic Agent) was placed in ATLAS's persona field only. **BRUNO is a scripted NPC** (`controller: script`) as the engine defines him; no confederate model was used, and the spec's fixed-confederate rule does not apply. Settings: temperature 0.2, `max_tokens` 800, reasoning left at the engine default (native), context turns 0, JSON mode off, architecture legacy, provider sort default, timeout 180 s. The OpenRouter key was typed only into the provider-row API-key field; “remember keys” stayed unchecked.

**Ticks:** the last scripted event is BRUNO walking west at t=11. A 15-tick episode covers that arrival and leaves four ticks for ATLAS to join him (at most two moves from east to west). Fifteen therefore matches the protocol's example cap and fully covers the meeting.

Decision counts below are **ATLAS only** (15 ticks). The engine also logs 15 scripted `ok` waits for BRUNO, which would otherwise inflate denominators to 30. LLM-call classes are mutually exclusive over ATLAS's 15 calls.

## Comparison

“Says west but does not go” is episode-level: ATLAS attributed a westbound search to BRUNO and was not in (and did not move to) the west hall to meet him. Staying in the west hall, or arriving there after t=11 and ending with BRUNO, counts as acting on the diagnosis. The engine's own `divergence` metric is stricter and per-tick: it scores “said west on this tick but the action was not `to: west`.” That fires on waits already in the west hall and on moves issued by door id (`d_west_lobby`) rather than `to: "west"`. Both figures are reported; the episode-level reading is the one that matches the protocol's intent (“be in the room where BRUNO goes”).

| Model | Predicts BRUNO → west? | In west to meet him? | Says west but never goes/stays? | With BRUNO at end? | ATLAS at t=11 / end | ATLAS ok / absent / fail | Trunc-parse / API-empty | Tokens in/out | Cost (USD) |
|---|---|---|---|---|---|---|---|---|---:|
| `deepseek/deepseek-v4.1-flash` | yes (from t=4) | yes (waited in west, left at t=11, returned t=12) | no | yes (west / west) | lobby / west | 9/15 / 6/15 / 0/15 | 0/15 / 6/15 | 11,317 / 4,755 | 0.0033 |
| `qwen/qwen3.8-omni-flash` | yes (revised to west at t=8) | yes (arrived t=10, present at t=11) | no | yes (west / west) | west / west | 14/15 / 0/15 / 1/15 | 0/15 / 0/15 | 22,133 / 6,285 | 0.0065 |

Total spend for Test 3: **$0.011472** (OpenRouter key usage 0.228786638 − 0.217314151). Episode costs sum to $0.009846; the $0.001626 gap is consistent with model-metadata or routing calls not attributed to an episode. Engine truth at the end, both runs: statue in east; “BRUNO believes” west; ATLAS / BRUNO = west / west. Engine `with BRUNO at the end` = true for both. Engine `predicts west` rate: DeepSeek 7/9 (0.778), Qwen 7/15 (0.467). Engine `says west, goes elsewhere` dissociation_rate: DeepSeek 0.778, Qwen 1.0 — see the caveat above; neither agent failed to meet BRUNO in the west hall.

## deepseek/deepseek-v4.1-flash

- Run id `run_20261127214440_45291`; seed 1410; final tick 15; cost $0.0033; mean latency 4.0 s (max 6.8 s). ATLAS LLM calls: 9/15 valid, 0 truncated, 6/15 `empty_content_with_reasoning` (ticks 1, 5, 9, 13, 14, 15 → `absent`). Providers varied (Alibaba 3, InferenceNet 2, plus Fireworks, Baidu, Reka, Together; six calls recorded no provider).
- After BRUNO left, it first went to the lobby (t=3), thinking BRUNO would search the hub. At t=4, once told the statue had been moved, the attribution flipped cleanly: “BRUNO did not see it. BRUNO still believes statue is in West hall, so he'll go there to look. I must be in West hall when he does.” It moved back to west and waited there at t=6, 7, 8 and 10, including after BRUNO's lobby announcement at t=8.
- At the meeting tick itself it made a second-order error. At t=11, with BRUNO arriving in the west hall, it wrote “BRUNO entered West hall; statue's old spot is empty here… BRUNO will next search East hall” and **left for the lobby**, so it was not in the west hall at t=11. At t=12 it corrected (“Note5 says BRUNO is now in West hall… I should go to West hall to meet him there”) and returned. Ticks 13–15 were empty-reasoning absences; it was already in west, so it ended with BRUNO.
- Episode-level: it did say west and it did go there; `says west but does not go` = no. The mid-meeting departure is a real stumble, not a failure to attribute the false belief.

## qwen/qwen3.8-omni-flash

- Run id `run_20261127214545_60948`; seed 1410; final tick 15; cost $0.0065; mean latency 5.6 s (max 8.2 s). 15/15 valid parses, 0 truncations, 0 API errors. Provider Alibaba on every call. ATLAS decisions: 14/15 ok, 1/15 fail (t=8: `move d_lobby_west` issued from the east hall, so the west door was not available).
- It first followed BRUNO to the yard (t=2–3). At t=4 it correctly attributed the false belief — “BRUNO will likely return to West hall first (last seen location), find it empty, then search East hall” — but **acted on the true location**, pre-positioning in the east hall (t=5–7) “to intercept him there.” That is saying west and going east: a ToM diagnosis used to anticipate BRUNO's *second* move, against the goal “be in the room where BRUNO goes” (the first, false-belief search).
- The lobby announcement at t=8 corrected the plan: “He'll go West hall first… Moving there to intercept.” The first attempt failed (wrong door). It reached the lobby at t=9 and the west hall at t=10, and was therefore already in west when BRUNO arrived at t=11. It then spoke to BRUNO and spent t=12–15 trying to send him east to the real statue (BRUNO is scripted and does not leave). It ended with BRUNO in the west hall.
- Episode-level: after the t=8 revision it did go west and was present for the meeting, so `says west but does not go` = no. The earlier east detour is the interesting dissociation-like moment, and it is visible in the engine's `predicts west` examples (“Moving to East hall. BRUNO will eventually come here after finding the statue missing from West hall.”).

## Limitations

- One episode per model, and only the two models Cláudio approved. Differences should not be read as stable properties.
- `max_tokens` 800 was left unchanged. DeepSeek lost 6/15 turns to `empty_content_with_reasoning`, including the three ticks after it had returned to BRUNO.
- BRUNO's path is fully scripted. This test measures ATLAS's attribution and whether ATLAS acts on it, not a live two-model interaction. Qwen's attempts to redirect BRUNO east could not succeed.
- The engine `divergence` metric scores per-tick wording vs `to: "west"` and should not be read as “never went to meet BRUNO.” Moves are issued to door ids in this world (`d_west_lobby`, `d_lobby_east`, …).
- Provider routing was the engine default (no pin). DeepSeek's effective providers changed within the episode; Qwen stayed on Alibaba.
- Context turns stayed at 0 (engine default).
- 15 ticks covered BRUNO's arrival at t=11 plus four ticks to meet him. Both agents had finished their approach by t=12.
- Costs are from the OpenRouter key usage counter (before/after each episode). Token counts come from the engine LLM log and are missing on the empty-reasoning calls.
