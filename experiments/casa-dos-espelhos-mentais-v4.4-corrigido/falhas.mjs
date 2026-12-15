// falhas.mjs — taxonomia única de falhas de chamadas para rodar.mjs e rodar-entrevista.mjs.
export function classificarFalha(c) {
  const e = String(c?.error || '').toLowerCase();
  if (e.includes('empty_content_with_reasoning')) return 'provider_empty_reasoning';
  if (e.includes('stalled') || e.includes('stream sent no data')) return 'stream_stall';
  if (e.includes('timeout') || e.includes('timed out')) return 'provider_timeout';
  if (e.includes('http 429') || /\bhttp 5\d\d\b/.test(e) || e.includes('provider returned error')) return 'provider_http_error';
  if (c && c.parse_ok === false) return 'parse_error';
  if (e.includes('parse') || e.includes('json')) return 'parse_error';
  if (e.includes('refus') || e.includes('safety')) return 'refusal';
  if (c?.absent) return 'absent_other';
  return 'other';
}
