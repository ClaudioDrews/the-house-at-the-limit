// src/app/llm/meta.js
// Derived from the EN-10.3.1 single-file build.

import { _modelMetaCache } from './providers.js';


export async function fetchModelMeta(base, model, headers, signal) {
  const k = base + '|' + model;
  if (_modelMetaCache.has(k)) return _modelMetaCache.get(k);
  let rec;
  try {
    const r = await fetch(base + '/models/' + encodeURIComponent(model), { headers, signal });
    const info = await r.json().catch(() => null);
    rec = { ok: r.ok, info };
  } catch (e) {
    // transport/timeout failure: not cached (the next turn tries again)
    return { ok: false, info: null, error: String((e && e.message) || e) };
  }
  _modelMetaCache.set(k, rec);
  return rec;
}
