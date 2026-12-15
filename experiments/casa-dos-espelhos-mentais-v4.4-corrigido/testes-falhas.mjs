#!/usr/bin/env node
// testes-falhas.mjs — testes unitários da taxonomia de falhas (R3-5).
import { classificarFalha } from './falhas.mjs';
const casos = [
  [{ parse_ok: false, error: null }, 'parse_error'],
  [{ parse_ok: false, error: 'qualquer coisa sem palavra parse' }, 'parse_error'],
  [{ parse_ok: true, error: 'empty_content_with_reasoning: ...' }, 'provider_empty_reasoning'],
  [{ parse_ok: true, error: 'timeout after 600s' }, 'provider_timeout'],
  [{ parse_ok: true, error: 'stream stalled (stalled)' }, 'stream_stall'],
  [{ parse_ok: true, error: 'JSON inválido' }, 'parse_error'],
  [{ parse_ok: true, error: 'refusal safety' }, 'refusal'],
  [{ absent: true, error: null }, 'absent_other'],
  [{ parse_ok: true, error: 'erro desconhecido' }, 'other'],
  [{ parse_ok: false, error: 'HTTP 429: Provider returned error' }, 'provider_http_error'],
  [null, 'other'],
];
let falhas = 0;
for (const [c, esperado] of casos) {
  const got = classificarFalha(c);
  if (got !== esperado) { falhas++; console.error('FALHA classificarFalha(' + JSON.stringify(c) + ') = ' + got + ' (esperado ' + esperado + ')'); }
}
if (falhas) { process.exit(1); }
console.log('Testes de falhas: OK (' + casos.length + ' casos)');
