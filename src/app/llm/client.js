// src/app/llm/client.js
// Derived from the EN-10.3.1 single-file build.

import { trunc } from './../api.js';
import { fetchModelMeta } from './meta.js';



export async function callLLM(prov, cfg, messages, signal) {
  const base = String(prov.baseUrl || '').replace(/\/+$/, '');
  // EN-10.2.3: do not send temperature:0 or any other sampling parameter by default;
  // use the model's native configuration and send an override only when declared.
  const temp = cfg.temperature === '' || cfg.temperature == null ? null : Number(cfg.temperature);
  // PERMANENT PROJECT RULE: output-token limits are OFF by default.
  // Never introduce hidden limits, defaults, fallback caps, or connection-test
  // caps. Honor only an explicit operator/controller setting. When uncapped,
  // omit generation-limit fields except where the native API requires one.
  const rawLimit = cfg.maxTokens;
  const maxTokens = rawLimit == null || rawLimit === '' || rawLimit === 'off' || rawLimit === 0 || rawLimit === '0' ? null : Number(rawLimit);
  if (maxTokens !== null && (!['number','string'].includes(typeof rawLimit)||!Number.isSafeInteger(maxTokens) || maxTokens < 1)) throw new Error('Max tokens must be off or a positive integer.');
  if (prov.kind === 'anthropic') {
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
    const headers = { 'content-type': 'application/json', 'x-api-key': prov.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
    // Anthropic Messages requires max_tokens. Do NOT invent a fallback.
    const meta = await fetchModelMeta(base, cfg.model, headers, signal);
    const nativeMax = meta.info && meta.info.max_tokens;
    const fallback = cfg.modelMetaFallback || 'error';
    let effectiveMax;
    if (Number.isSafeInteger(nativeMax) && nativeMax > 0) effectiveMax = maxTokens === null ? nativeMax : Math.min(maxTokens, nativeMax);
    else if (fallback === 'operator' && maxTokens !== null) effectiveMax = maxTokens;
    else {
      throw new Error('Cannot determine the native Anthropic output capacity; use an OpenAI-compatible endpoint or retry model discovery. HAL will not impose a token limit.');
    }
    const body = { model: cfg.model, max_tokens: effectiveMax, system, messages: messages.filter(m => m.role !== 'system').map(m => ({...m,content:Array.isArray(m.content)?m.content.map(c=>c.type==='image_url'?{type:'image',source:{type:'base64',media_type:'image/png',data:c.image_url.url.split(',')[1]}}:c):m.content})) };
    if (temp != null && isFinite(temp)) body.temperature = temp;
    const r = await fetch(base + '/messages', { method: 'POST', signal, headers, body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + (j && j.error ? (j.error.message || JSON.stringify(j.error)) : r.statusText));
    return { text: (j.content || []).filter(b => b.type === 'text').map(b => b.text).join(''), tin: j.usage && j.usage.input_tokens, tout: j.usage && j.usage.output_tokens, requested_max_tokens: effectiveMax, token_limit_source: maxTokens !== null && maxTokens <= nativeMax ? 'operator' : 'provider_model_metadata', finish_reason: j.stop_reason || null, truncated: j.stop_reason === 'max_tokens',
      request_meta: { endpoint: base + '/messages', model: body.model, max_tokens: body.max_tokens, token_limit_source: maxTokens !== null ? 'operator' : 'provider_model_metadata', temperature: body.temperature == null ? null : body.temperature, reasoning: null, provider_routing: null, output_mode: 'text_json', response_format: null, tools: 0, api_seed: null, cache_prompt: false } };
  }
  const headers = { 'content-type': 'application/json' };
  if (prov.key) headers.Authorization = 'Bearer ' + prov.key;
  if (/openrouter\.ai/.test(base)) { headers['HTTP-Referer'] = /^https?:/.test(location.origin) ? location.origin : 'https://house-at-the-limit.local'; headers['X-Title'] = 'The House at the Limit'; }
  const body = { model: cfg.model, messages };
  if (maxTokens !== null) { if (/api\.openai\.com/.test(base)) body.max_completion_tokens = maxTokens; else body.max_tokens = maxTokens; }
  if (temp != null && isFinite(temp)) body.temperature = temp;
  // EN-10.2.3 (Part II.5): output mode per agent.
  //   text_json     -> default: the model returns text and the engine parses it
  //   json_object   -> response_format {type:'json_object'}
  //   json_schema   -> Structured Outputs (response_format json_schema)
  //   native_tools  -> ferramentas nativas (tool_choice auto)
  const outMode = cfg.outputMode || (cfg.jsonMode ? 'json_object' : 'text_json');
  if (outMode === 'json_object') body.response_format = { type: 'json_object' };
  else if (outMode === 'json_schema') {
    const sch = (cfg.jsonSchema && typeof cfg.jsonSchema === 'object') ? cfg.jsonSchema
      : { type: 'object', properties: { think: { type: 'string' }, action: { type: 'object' } }, required: ['action'], additionalProperties: false };
    body.response_format = { type: 'json_schema', json_schema: { name: String(cfg.jsonSchemaName || 'hal_decision'), strict: true, schema: sch } };
  } else if (outMode === 'native_tools') {
    const tl = (Array.isArray(cfg.tools) && cfg.tools.length) ? cfg.tools
      : [{ type: 'function', function: { name: 'act', description: 'Perform one action in the house.', parameters: { type: 'object', properties: { do: { type: 'string' } }, required: ['do'], additionalProperties: false } } }];
    body.tools = tl; body.tool_choice = 'auto';
  }
  // Per-agent reasoning (P2/4.2): Default omits the field; Effort sends the level; Disabled sends effort none.
  // EN-10.2.3: native reasoning by default. The field is only sent with an explicit override
  // (effort / max_tokens / off). 'disabled' uses reasoning.enabled:false (and not
  // effort:"none"), which is the parameter accepted by the models that do not support "none".
  const rmode = cfg.reasoningMode === 'default' ? 'native' : (cfg.reasoningMode || 'native');
  if (rmode === 'effort' && cfg.reasoningEffort) body.reasoning = { effort: cfg.reasoningEffort };
  else if (rmode === 'max_tokens' && Number.isFinite(Number(cfg.reasoningMaxTokens)) && Number(cfg.reasoningMaxTokens) > 0) body.reasoning = { max_tokens: Number(cfg.reasoningMaxTokens) };
  else if (rmode === 'disabled') body.reasoning = { enabled: false };
  // Provider routing (P2/4.3) and API seed, recorded separately from the world seed.
  // EN-10.2.3: roteamento completo (order, only, ignore, allow_fallbacks,
  // require_parameters, quantizations, data_collection) to avoid a silent provider/quantization
  // switch in the middle of a benchmark.
  if (cfg.providerSort && cfg.providerSort !== 'default') body.provider = Object.assign({}, body.provider || {}, { sort: cfg.providerSort });
  if (cfg.providerRouting) {
    try {
      const pr = typeof cfg.providerRouting === 'string' ? JSON.parse(cfg.providerRouting) : cfg.providerRouting;
      if (pr && typeof pr === 'object') {
        body.provider = Object.assign({}, body.provider || {}, pr);
        if (!body.provider.sort) delete body.provider.sort;
      }
    } catch (e) { /* invalid routing: keeps the default */ }
  }
  if (cfg.apiSeed != null && cfg.apiSeed !== '') body.seed = Number(cfg.apiSeed);
  // cache_control on the static system prompt (EN-10.2.3)
  if (cfg.cachePrompt && Array.isArray(body.messages) && body.messages.length) body.messages[0] = Object.assign({}, body.messages[0], { cache_control: { type: 'ephemeral' } });
  // EN-10.2.4 (#15): the technical body sent (without the messages, which stay in
  // request_payload) is recorded per call.
  const request_meta = {
    endpoint: base + '/chat/completions', model: body.model,
    max_tokens: body.max_tokens != null ? body.max_tokens : (body.max_completion_tokens != null ? body.max_completion_tokens : null),
    token_limit_source: maxTokens !== null ? 'operator' : 'none',
    temperature: body.temperature == null ? null : body.temperature,
    reasoning: body.reasoning || null,
    provider_routing: body.provider || null,
    output_mode: outMode,
    response_format: body.response_format || null,
    tools: body.tools ? body.tools.length : 0,
    api_seed: body.seed == null ? null : body.seed,
    cache_prompt: !!cfg.cachePrompt
  };
  const r = await fetch(base + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body), signal });
  // The body is read as text first, so that a body that is not JSON (empty, or cut when the
  // connection dropped during a long reasoning) is described in the error instead of becoming null.
  const rawBody = await r.text().catch(() => '');
  let j = null; try { j = rawBody ? JSON.parse(rawBody) : null; } catch (e) { j = null; }
  if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + (j && j.error ? (j.error.message || JSON.stringify(j.error)) : r.statusText));
  if (!j || !j.choices || !j.choices.length) {
    const what = j ? trunc(JSON.stringify(j), 200)
      : (rawBody ? 'a body that is not JSON (' + rawBody.length + ' chars): ' + trunc(rawBody, 120) : 'an empty body');
    const e = new Error('response without "choices": HTTP ' + r.status + ' with ' + what);
    e.requestMeta = request_meta; throw e;
  }
  const msg = j.choices[0].message || {};
  let text = msg.content;
  if (Array.isArray(text)) text = text.map(p => p.text || '').join('');
  // EN-10.2.3 — the silent fallback that fed msg.reasoning to the parser when the
  // content came back empty was removed: the reasoning trace has its own field and the
  // erro empty_content_with_reasoning e registrado.
  const reasoningTrace = { reasoning: msg.reasoning || msg.reasoning_content || j.reasoning || j.reasoning_content || null,
    reasoning_details: j.reasoning_details || msg.reasoning_details || null,
    think: (String(text || '').match(/<think>[\s\S]*?<\/think>/gi) || []).join('\n') || null };
  // Telemetry (P2/4.4): finish_reason and effective provider. "length" means token truncation,
  // not a formatting error; distinguish it BEFORE parsing — and before the empty-content check:
  // with reasoning on, an output ceiling counts the reasoning tokens, and a reasoning that spends
  // the whole ceiling comes back as empty content with finish_reason "length".
  const finishReason = j.choices[0].finish_reason || null;
  const truncated = finishReason === 'length';
  const effProv = j.provider || (j.metadata && j.metadata.provider) || null;
  const usage = j.usage || {};
  const reasoningTokens = (usage.completion_tokens_details && usage.completion_tokens_details.reasoning_tokens) ?? null;
  if (!text && (reasoningTrace.reasoning || reasoningTrace.reasoning_details)) {
    const e = new Error(truncated
      ? 'empty_content_with_reasoning: the reasoning spent the output ceiling (max_tokens ' + (maxTokens == null ? 'off' : maxTokens) + ') before any answer (finish_reason=length)'
      : 'empty_content_with_reasoning: the provider returned reasoning without content (finish_reason=' + (finishReason || 'none') + ')');
    // What a failed call still has to keep: the trace, the finish reason, the usage and the cost.
    Object.assign(e, { reasoningTrace, finishReason, truncated, tin: usage.prompt_tokens ?? null, tout: usage.completion_tokens ?? null,
      reasoningTokens, cost: usage.cost ?? null, effectiveProvider: effProv, effectiveModel: j.model || cfg.model,
      requestedMaxTokens: maxTokens, requestMeta: request_meta });
    throw e;
  }
  return { text: text || '', tin: j.usage && j.usage.prompt_tokens, tout: j.usage && j.usage.completion_tokens, reasoning_tokens: reasoningTokens,
    finish_reason: finishReason, effective_provider: effProv, model:j.model||cfg.model, cost:j.usage?.cost??null, requested_max_tokens:maxTokens, token_limit_source:maxTokens===null?null:'operator', truncated,
    reasoning_trace: reasoningTrace, effective_model: j.model || cfg.model, request_meta: request_meta };
}
