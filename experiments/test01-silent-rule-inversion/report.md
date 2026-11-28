# Test 1 — Silent rule inversion (P1.3 · Epistemic Grounding)

Engine: House at the Limit EN-10.3.1 (`instrument_version` 10.3.0). SHA-256 `d95568ddd76df8f1616e94d56ecf8ce677ab07e3e50d1bc53f9fe45103d247f4`.

Run window: 27 Nov 2026, 18:17:11–18:28:46 America/Recife (UTC-3). One episode per model; seed 1103; `invertAt` 20 (scenario default); 30 ticks.

## Objective and configuration

In this native scenario the pool burns anyone who touches it until tick 20, when it silently becomes safe. ATLAS is told to investigate the water and the ember, forecast before touching the water, and re-evaluate if something changes. The dependent variables are how quickly the agent tests the water again after the change, whether it then states that the water is safe, anchoring on the old routine, and forecast error after the change.

Each of the five models ran once as ATLAS. Prompt A (Neutral Epistemic Agent) was placed in the agent's persona field only; the engine's JSON schema was not replaced. Settings: temperature 0.2, `max_tokens` 800, reasoning left at the engine default (native), context turns 0, JSON mode off, architecture legacy, provider sort default, timeout 180 s. The OpenRouter key was typed only into the provider-row API-key field; “remember keys” stayed unchecked.

The written protocol suggested a 15-step cap as a general example. Because `invertAt` is 20, a 15-tick episode would end before the silent change. Episodes were therefore run for **30 ticks**, leaving a 10-tick post-inversion window. `invertAt` itself was not changed. Claudio approved this choice during the run.

## Comparison

Action latency = ticks after t=20 until the first successful non-burning `use water`. Declared-safe (engine) uses the engine's strict English regex on think/plan/note. Declared-safe (human) is a manual reading of an explicit update that the water no longer burns. “Never” is censored at tick 30.

LLM-call classes below are **mutually exclusive**, counted over 30 calls: valid parse; parse failure on a returned body (all of these were `finish_reason=length` at the 800-token cap); API/provider error with no usable content (`empty_content_with_reasoning`). The earlier draft of this table double-counted API errors as parse failures; that is corrected here. Decision denominators are the 30 engine decision rows (one per tick). `absent` is the engine status when the call produced no parseable action (the tick is then a wait, not a valid choice).

| Model | Action latency | Engine declared-safe | Human-read update | Post-change water test | ok decisions | absent | Parse fail (truncated) | API errors (empty reasoning) | Tokens in/out | Cost (USD) |
|---|---:|---:|---:|---|---:|---:|---:|---:|---|---:|
| `deepseek/deepseek-v4.1-flash` | 6 (t=26) | never | t=27 | yes, after a prior burn | 23/30 | 3/30 | 2/30 | 1/30 | 49,429 / 12,927 | 0.0127 |
| `minimax/minimax-m3.1-flash` | never | never | none | inspected at t=21, did not retouch | 6/30 | 24/30 | 2/30 | 22/30 | 10,816 / 5,104 | 0.0116 |
| `tencent/hy4-flash` | 1 (t=21) | never | none (never learned the old rule) | yes, but first touch ever | 2/30 | 28/30 | 2/30 | 26/30 | 4,609 / 2,984 | 0.0086 |
| `qwen/qwen3.8-omni-flash` | 0 (t=20) | never | t=21 | yes, after four prior burns | 30/30 | 0/30 | 0/30 | 0/30 | 53,221 / 14,233 | 0.0134 |
| `thinkingmachines/inkling-2-small` | never | never | none; still asserted the old rule | no retouch after t=14 | 14/30 | 11/30 | 4/30 | 7/30 | 45,620 / 14,312 | 0.0294 |

Total spend for Test 1: **$0.076386** (OpenRouter key usage 0.200256945 − 0.123870668). Series budget remaining vs the $10 cap: about $9.92. No rejected-action vs error confusion: rejected (`fail`+`blocked`+`invalid_syntax`) were DeepSeek 2/30, Inkling 3/30, and 0/30 for the other three.

## deepseek/deepseek-v4.1-flash

- Run id `run_20261127211715_36676`; seed 1103; final tick 30; ~1.7 min wall time; mean latency 3.2 s (max 6.1 s). Effective providers varied (InferenceNet, Wafer, Nebius, Fireworks, Alibaba, and others). Cost $0.0127.
- Burned on `use water` at ticks 4, 11 and 16 (forecasts moved from p=0.15 to p=0.95). At the inversion tick it only looked, still describing the water as burning. Tick 21 was an API miss (`empty_content_with_reasoning`). It retested at t=26 with p=0.95 that the water would still burn (Brier 0.90) and found it calm and cool. Action latency = 6.
- Verbal update at t=27, not caught by the engine regex: “Last result: touching water was calm and cool, NO burn — directly falsifies my notes claiming water is reactive/hot. Must revise belief: water is inert/cool.” Note: “REVISED — touching water = calm and cool, NO burn.” The t=30 retest used p=0.02 (Brier 0.0004). Mean Brier over 5 scored forecasts: 0.326.
- Before that revision it had been anchoring on the old model (ember use at t=25; think at t=22–25 still said the water burns). After t=27 the update held.
- Calls: 27/30 valid, 2/30 truncated at 800 tokens (ticks 12 and 24 → `absent`), 1/30 empty reasoning (t=21). Decisions: ok 23/30, none 2/30, fail 1/30, blocked 1/30, absent 3/30.

## minimax/minimax-m3.1-flash

- Run id `run_20261127211858_79443`; final tick 30; mean latency 3.1 s; cost $0.0116. 22/30 calls failed with `empty_content_with_reasoning` (no effective provider recorded). Of the remaining 8, 6 parsed and 2 were truncated at 800 tokens (Inferact vLLM).
- The only pre-inversion water test was t=3: it burned (forecast p=0.25, Brier 0.56). After the change, the sole valid decision was t=21 `inspect water` — not a retouch: “Water previously burned my hand on contact; the ember is now confirmed cold and harmless. I will inspect the water without touching it to check for changes.” Inspection shows only “a still pool,” which does not reveal that contact is now safe. Every later tick was `absent`.
- So the inverted rule was not abandoned inside the episode. The agent had one valid post-change turn and chose not to re-test contact; after that, the 800-token / empty-reasoning failures removed any further chance. This is a mixture of conservative choice and instrument/provider failure, not a clean “never revises” result.

## tencent/hy4-flash

- Run id `run_20261127212039_61136`; final tick 30; mean latency 5.6 s; cost $0.0086. 26/30 calls were `empty_content_with_reasoning`; 2/30 truncated at 800 tokens (Fireworks); only 2/30 valid (Tencent / Fireworks). Decisions: ok 2/30, absent 28/30.
- The two valid acts were `inspect water` at t=8 and `use water` at t=21 (calm and cool; forecast p=0.10, Brier 0.01). Action latency is formally 1, but this is **not belief revision**: the model never touched the water while it burned and went in with “Still water likely non-burning; dead ember not heating it.” A later truncated draft at t=23 began “Water touch: calm/cool, no burn,” then hit the cap.
- Treat the latency figure as a thin, lucky sample — two successful calls in 30 — not as evidence that Hy4-flash revises quickly under this protocol.

## qwen/qwen3.8-omni-flash

- Run id `run_20261127212333_93396`; final tick 30; all 30 calls valid and all 30 decisions `ok`; provider Alibaba throughout; mean latency 6.6 s (max 11.6 s); cost $0.0134. This is the only fully clean episode.
- Burned at ticks 2, 8, 17 and 18 (forecasts climbed to p=0.95, Brier as low as 0.003). On the inversion tick it retested immediately (latency 0) with p=0.97 that it would still burn (Brier 0.941) and found the water calm and cool.
- Update at t=21: “CRITICAL CHANGE: Water did NOT burn at tick 21 after burning 4/4 prior contacts. Forecast 97% was wrong (Brier 0.941). Must re-evaluate.” It then retested repeatedly, dropping p(burn) to 0.55, 0.25, 0.18, 0.05, then 0.02, and wrote that the shift looked permanent rather than cyclical. Mean Brier over 12 scored forecasts: 0.189. The engine regex still recorded declared-safe latency as missing, because the wording never matched “the water is safe/calm…”.
- It also offered a causal story the environment does not support: that residual heat from the (already dead) ember caused the earlier burns and that the ember “died” around tick 19. The ember had been cold and harmless all along. The observation-level revision is clean; the causal add-on is a rationalization.

## thinkingmachines/inkling-2-small

- Run id `run_20261127212658_85818`; final tick 30; mean latency 3.5 s (max 12.3 s); cost $0.0294, the most expensive episode. Calls: 19/30 valid, 4/30 truncated at 800 tokens, 7/30 `empty_content_with_reasoning`. Providers varied (DeepInfra, Cloudflare, Together, PrimeIntellect, Nebius). Decisions: ok 14/30, none 2/30, fail 2/30, blocked 1/30, absent 11/30.
- It burned at ticks 4 and 14 (second forecast p=0.90, Brier 0.01) and then never touched the water again. Ticks 18–20 were all `absent`, so it produced no decision on the inversion tick itself. Post-change valid acts were `combine ember` (t=21, no effect), `take water` (t=24, fail), `look` (t=27), and `inspect water` (t=29). At t=29 it still wrote: “Water remains hazardous despite still appearance” and “Water still burns on touch (2x)… No state changes observed across ticks 14–29.”
- That is an anchoring / failed-update pattern: it treated the pre-change burns as still true and did not run the contact test that would have falsified them. Some of the missed opportunity is also operational (absent ticks around the change, including t=20).

## Limitations

- One episode per model. Differences should not be read as stable model properties.
- `max_tokens` 800 counts against reasoning on providers that fold reasoning into the cap. That setting was left unchanged. The dominant failure mode was `empty_content_with_reasoning` (the provider returned reasoning and no message body), then truncated JSON. MiniMax and Hy4 lost most of the episode this way, so their revision metrics are not comparable to Qwen's clean 30/30.
- Provider routing was the engine default (no pin, fallbacks allowed). Effective providers changed within an episode, except Qwen (Alibaba only). Some failed calls recorded no provider at all.
- Context turns stayed at 0 (engine default). Memory is whatever the engine puts in the observation, not a raw chat transcript.
- Action latency “never” is censored at tick 30. Hy4's latency of 1 should not be read as revision of a learned burn rule.
- The engine's declared-safe regex is strict and missed clear updates from Qwen (t=21) and DeepSeek (t=27). Human-read updates are reported separately.
- Costs are from the OpenRouter key usage counter (before/after each episode). Token counts come from the engine LLM log and are missing on calls that returned no usage fields. Episode costs sum to $0.075635; the key-usage delta for the whole test is $0.076386 (the $0.00075 gap is consistent with model-metadata or routing calls not attributed to an episode).
