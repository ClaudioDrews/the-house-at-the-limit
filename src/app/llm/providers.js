// src/app/llm/providers.js
// Derived from the EN-10.3.1 single-file build.

import { clone } from './../api.js';
import { LS } from './../util/dom.js';



// ---------------- LLM providers ----------------
export const PROVIDER_PRESETS = {
  openrouter: { label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', key: '' },
  openai: { label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', key: '' },
  anthropic: { label: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', key: '' },
  deepseek: { label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', key: '' },
  ollama: { label: 'Ollama (local)', kind: 'openai', baseUrl: 'http://localhost:11434/v1', key: '' },
  lmstudio: { label: 'LM Studio (local)', kind: 'openai', baseUrl: 'http://localhost:1234/v1', key: '' },
  custom: { label: 'Custom (OpenAI-compatible)', kind: 'openai', baseUrl: '', key: '' },
  // EN-10.2.4 (#14): internal providers — no network access.
  mock_tape: { label: 'Mock · .jsonl tape (no LLM)', kind: 'mock', baseUrl: 'mock://tape', key: '' },
  mock_scripted: { label: 'Mock · scripted (no LLM)', kind: 'mock', baseUrl: 'mock://scripted', key: '' }
}
;

let rememberKeys = LS.get('rememberKeys', false);

export const providers = clone(PROVIDER_PRESETS);

(function loadProviders() { const saved = LS.get('providers', {}); for (const k in saved) if (providers[k]) Object.assign(providers[k], saved[k]); })();

// The flag lives in this module. Other modules must go through these two
// helpers: an imported binding is a read-only snapshot here, so a direct
// assignment from another module would never reach saveProviders().
export function isRememberKeys() { return rememberKeys; }
export function setRememberKeys(v) { rememberKeys = !!v; saveProviders(); }

export function saveProviders() {
  const out = {}; for (const k in providers) { out[k] = { baseUrl: providers[k].baseUrl }; if (rememberKeys) out[k].key = providers[k].key; }
  LS.set('providers', out); LS.set('rememberKeys', rememberKeys);
}


// EN-10.2.3 (Part II.4): the model metadata cache. GET /models/:id no longer
// costs one request per turn on the Anthropic branch. The fallback is
// configurable per agent (controller.modelMetaFallback):
//   'error'    (default) no metadata -> error, HAL imposes no token limit
//   'operator' no metadata -> use the operator's explicit ceiling (if there is one)
export const _modelMetaCache = new Map();
