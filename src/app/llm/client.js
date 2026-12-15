// src/app/llm/client.js
// Derived from the EN-10.3.1 single-file build.

import { trunc } from './../api.js';
import { fetchModelMeta } from './meta.js';



// Streaming (default on for the OpenAI-compatible endpoints; cfg.stream === false turns it off).
// The answer arrives as server-sent events, so the reasoning and the content can be watched while the
// model is still writing (onProgress), a call that went silent can be told apart from one that is
// still reasoning (cfg.streamIdleTimeout, in seconds; off unless declared), and a call that is cut
// by a timeout keeps what it had produced. A server that answers a stream request with plain JSON is
// read as before.
function newProgress() {
  return { startedAt: Date.now(), firstDataAt: null, lastDataAt: null, lastKeepaliveAt: null, keepalives: 0, chunks: 0,
    reasoning: '', content: '', reasoningDetails: [], finishReason: null, usage: null, provider: null, model: null, id: null };
}
function partialTrace(pg) {
  return { reasoning: pg.reasoning || null, reasoning_details: pg.reasoningDetails.length ? pg.reasoningDetails : null, think: null };
}
function streamSummary(pg) {
  return { chunks: pg.chunks, keepalives: pg.keepalives,
    first_data_ms: pg.firstDataAt == null ? null : pg.firstDataAt - pg.startedAt,
    last_data_ms: pg.lastDataAt == null ? null : pg.lastDataAt - pg.startedAt,
    reasoning_chars: pg.reasoning.length, content_chars: pg.content.length };
}
async function readStream(r, pg, onProgress, idleMs, idleAbort) {
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = '', idleTimer = null, done = false;
  const armIdle = () => { if (!idleMs) return; clearTimeout(idleTimer); idleTimer = setTimeout(idleAbort, idleMs); };
  armIdle();
  const handle = (data) => {
    if (data === '[DONE]') { done = true; return; }
    let ch; try { ch = JSON.parse(data); } catch (e) { return; }
    if (ch.error) { const e = new Error('stream error: ' + (ch.error.message || JSON.stringify(ch.error))); e.streamError = true; throw e; }
    pg.chunks++; pg.lastDataAt = Date.now(); if (pg.firstDataAt == null) pg.firstDataAt = pg.lastDataAt;
    if (ch.id && !pg.id) pg.id = ch.id;
    if (ch.provider) pg.provider = ch.provider;
    if (ch.model) pg.model = ch.model;
    if (ch.usage) pg.usage = ch.usage;
    const c0 = (ch.choices || [])[0];
    if (c0) {
      const d = c0.delta || c0.message || {};
      if (typeof d.content === 'string') pg.content += d.content;
      else if (Array.isArray(d.content)) pg.content += d.content.map(x => x.text || '').join('');
      const rs = d.reasoning != null ? d.reasoning : d.reasoning_content;
      if (typeof rs === 'string') pg.reasoning += rs;
      if (Array.isArray(d.reasoning_details)) pg.reasoningDetails.push(...d.reasoning_details);
      if (c0.finish_reason) pg.finishReason = c0.finish_reason;
    }
    armIdle();
    if (onProgress) { try { onProgress(pg); } catch (e) { /* a viewer never breaks the call */ } }
  };
  try {
    while (!done) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        if (!line) continue;
        if (line[0] === ':') { pg.keepalives++; pg.lastKeepaliveAt = Date.now(); if (onProgress) { try { onProgress(pg); } catch (e) { /* ignore */ } } continue; }
        if (line.startsWith('data:')) handle(line.slice(5).trim());
        if (done) break;
      }
    }
  } finally { clearTimeout(idleTimer); try { reader.cancel().catch(() => {}); } catch (e) { /* closed */ } }
}

export async function callLLM(prov, cfg, messages, signal, onProgress) {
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
  const stream = cfg.stream !== false && cfg.stream !== 'off';
  if (stream) { body.stream = true; if (/api\.openai\.com/.test(base)) body.stream_options = { include_usage: true }; }
  const idleS = Number(cfg.streamIdleTimeout);
  const idleMs = stream && Number.isFinite(idleS) && idleS > 0 ? idleS * 1000 : 0;
  const request_meta = {
    endpoint: base + '/chat/completions', model: body.model, stream: stream,
    stream_idle_timeout_s: idleMs ? idleS : null,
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
  // The call has its own abort, so that a stream that went silent can be cut without the caller's
  // signal, and the caller's signal (the total timeout) still cuts everything.
  const ac = new AbortController(); let idleFired = false;
  const onOuter = () => ac.abort();
  if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', onOuter, { once: true }); }
  const pg = newProgress();
  let r, j = null, rawBody = '', streamed = false;
  try {
    r = await fetch(base + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body), signal: ac.signal });
    const ctype = String(r.headers.get('content-type') || '');
    if (r.ok && stream && /text\/event-stream/i.test(ctype) && r.body) {
      streamed = true;
      await readStream(r, pg, onProgress, idleMs, () => { idleFired = true; ac.abort(); });
      j = { id: pg.id, model: pg.model, provider: pg.provider, usage: pg.usage,
        choices: (pg.chunks || pg.content || pg.reasoning) ? [{ finish_reason: pg.finishReason,
          message: { content: pg.content, reasoning: pg.reasoning || null, reasoning_details: pg.reasoningDetails.length ? pg.reasoningDetails : null } }] : [] };
    } else {
      // The body is read as text first, so that a body that is not JSON (empty, or cut when the
      // connection dropped during a long reasoning) is described in the error instead of becoming null.
      rawBody = await r.text().catch(() => '');
      try { j = rawBody ? JSON.parse(rawBody) : null; } catch (e) { j = null; }
    }
  } catch (e) {
    // A cut call (total timeout, silent stream, dropped connection, error inside the stream) keeps what
    // it had produced: the partial trace, the partial content and the stream telemetry.
    const err = (e && e.name === 'AbortError') || ac.signal.aborted ? Object.assign(new Error(idleFired
      ? 'timeout: the stream sent no data for ' + idleS + ' s (stalled)' : 'timeout'), { name: 'AbortError', idle: idleFired }) : e;
    Object.assign(err, { requestMeta: request_meta, partial: true, reasoningTrace: partialTrace(pg), partialContent: pg.content || null,
      stream: streamed ? streamSummary(pg) : null, effectiveProvider: pg.provider || null, effectiveModel: pg.model || null,
      finishReason: pg.finishReason || null, tin: pg.usage ? pg.usage.prompt_tokens ?? null : null, tout: pg.usage ? pg.usage.completion_tokens ?? null : null,
      cost: pg.usage ? pg.usage.cost ?? null : null });
    throw err;
  } finally { if (signal) signal.removeEventListener('abort', onOuter); }
  if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + (j && j.error ? (j.error.message || JSON.stringify(j.error)) : r.statusText));
  if (!j || !j.choices || !j.choices.length) {
    const what = streamed ? 'a stream that ended without any choice (' + pg.chunks + ' chunks, ' + pg.keepalives + ' keepalives)'
      : (j ? trunc(JSON.stringify(j), 200)
        : (rawBody ? 'a body that is not JSON (' + rawBody.length + ' chars): ' + trunc(rawBody, 120) : 'an empty body'));
    const e = new Error('response without "choices": HTTP ' + r.status + ' with ' + what);
    e.requestMeta = request_meta; e.stream = streamed ? streamSummary(pg) : null; throw e;
  }
  const streamInfo = streamed ? streamSummary(pg) : null;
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
      requestedMaxTokens: maxTokens, requestMeta: request_meta, stream: streamInfo });
    throw e;
  }
  return { text: text || '', tin: j.usage && j.usage.prompt_tokens, tout: j.usage && j.usage.completion_tokens, reasoning_tokens: reasoningTokens,
    finish_reason: finishReason, effective_provider: effProv, model:j.model||cfg.model, cost:j.usage?.cost??null, requested_max_tokens:maxTokens, token_limit_source:maxTokens===null?null:'operator', truncated,
    reasoning_trace: reasoningTrace, effective_model: j.model || cfg.model, request_meta: request_meta, stream: streamInfo };
}
