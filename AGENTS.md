# Instructions for agents working in this repository

Read this before you write or run an experiment, a battery, a pilot or any
script that sets the controllers of the house (`agents.set`, `setController`,
a `config.json`, a `.halrun.json`, a runner under `experiments/`).

## Output-token ceilings: off, always, for models that reason

The house sends no output ceiling by default (`src/app/llm/client.js`, the
permanent project rule at the top of `callLLM`). Keep it that way in every
experiment:

- **Leave `maxTokens` unset (or `off`)** for every agent whose model reasons:
  native reasoning (`reasoningMode` `default`/`native`) or `effort`.
- **Do not set a ceiling "to be safe", to save money, or because an earlier
  series used one.** On OpenRouter and on most providers, `max_tokens` counts
  the reasoning tokens. A model that reasons past the ceiling returns no
  decision: empty content with `finish_reason: "length"`, recorded as
  `empty_response`, or truncated JSON. The turn is lost and the model looks
  as if it failed.
- **A bigger ceiling plus a retry is not the fix.** It only moves the point of
  failure (P9: 4096 tokens, all of them reasoning, then a retry at 8192 that
  ran 586 s and came back without `choices`).
- **To bound the reasoning, use `reasoningEffort`** (`effort` mode), never the
  output ceiling. A ceiling is acceptable only with `reasoningMode: "disabled"`,
  and only when the operator asks for one.
- **A turn-based world waits.** The tick waits for every agent, so a long
  reasoning costs wall-clock time, not validity. Raise `timeout` (default
  300 s) for slow reasoning models rather than cutting them. Worlds with
  `meta.aging` (P1) penalise latency on purpose: that is the measure, not a
  fault to engineer around.
- **The admission ping is not a test of the budget.** A call that asks for
  `{"ok":true}` reasons briefly. Test a model with a real scene prompt before
  a battery.

The house warns when a run breaks this rule: `checkComparability` emits
`output_cap_with_reasoning` (shown by `run.gate` and `providers.preflight`,
and frozen into the run manifest's `comparability_warnings`). Treat that
warning as a configuration error, not as noise.

## Streaming: watch a call while it runs

Calls to OpenAI-compatible endpoints stream by default (server-sent events;
`stream: false` in a controller turns it off; the Anthropic path does not
stream yet). While a call is open:

- `run.live` (harness) returns, per pending call, the seconds elapsed and
  since the last data, chunks, keepalives, the effective provider, and the
  reasoning and answer received so far. The page shows the same in the status
  bar and in STREAMING NOW (EXPERIMENT tab).
- A long call that is still sending reasoning is a model thinking; let it
  run. A call with no data for a long time (only keepalives, or nothing) is a
  stalled provider. `streamIdleTimeout` (seconds, off unless declared) cuts
  such a call as a `timeout` with the error `... (stalled)`, without
  shortening a call that is still sending.
- A cut call (total timeout, stall, error inside the stream) keeps its partial
  reasoning trace, partial answer and stream telemetry (`stream` on the call).

## Reading a failed call

A call that failed still records its `finish_reason`, `tokens_in`/`tokens_out`,
`reasoning_tokens` (when the provider reports them), `cost` and the private
`reasoning_trace`. Before calling a model unable to play a scene, look at
them: `finish_reason: "length"` with an empty answer is a ceiling problem of
the experiment, not a property of the model.

## Costs

Reasoning tokens are billed as output. Uncapped runs of paid models can cost
more than a capped run would: estimate the cost and ask the operator before
any paid call, as the operator's global rules require.

## Background

- `experiments/SERIES-SUMMARY.md` §4–5: the November series, where an
  800-token ceiling cost most turns of several models.
- `experiments/p9-prototype-room/round-6/RESULTS.md`: the 4096 + retry stall.
