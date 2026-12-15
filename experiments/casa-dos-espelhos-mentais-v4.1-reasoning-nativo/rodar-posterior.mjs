#!/usr/bin/env node
// rodar-posterior.mjs — roda as chamadas posteriores de uma rodada (protocolo v4.1, seção 6.2, item 6).
//
// Uso: node rodar-posterior.mjs <rodada 1..8> [--saida <dir>] [--bundle <arq>] [--agentes <id,id>] [--espera <s>]
//                              [--mock] [--mock-falha]
//
// Para cada personagem: entrevista.mjs monta o mundo da chamada posterior a partir do bundle da
// rodada (só aquele personagem, com o histórico da rodada, sem o cartão e sem a caixa). O mundo é
// carregado na página e roda UM tick: uma chamada ao mesmo modelo, com o mesmo controlador
// (braço reasoning-nativo: reasoning padrão ligado, sem maxTokens). Se a chamada falhar, repete UMA vez, com os mesmos parâmetros. Sem
// resposta decidível depois da repetição, a célula fica ausente.
//
// --mock e --mock-falha trocam o modelo por mock://tape (sem custo) para conferir a mecânica:
// --mock responde sempre; --mock-falha falha na primeira tentativa e responde na repetição.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, '../..');
const CLI = join(RAIZ, 'tools/house.mjs');
const TMP = process.env.CEM_TMP || '/tmp/cem-teste';

const argv = process.argv.slice(2);
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const N = Number(argv[0]);
const saida = resolve(opt('--saida') || join(AQUI, 'resultados'));
const bundleArq = resolve(opt('--bundle') || join(saida, 'rodada-' + N + '.json'));
const agentes = (opt('--agentes') || 'andre,beatriz,caio,diana').split(',').map(s => s.trim()).filter(Boolean);
const espera = Number(opt('--espera') ?? 10);
const mock = argv.includes('--mock') || argv.includes('--mock-falha');
const mockFalha = argv.includes('--mock-falha');
if (!Number.isInteger(N) || N < 1 || N > 8) { console.error('uso: node rodar-posterior.mjs <rodada 1..8> [--saida <dir>] [--bundle <arq>] [--agentes <id,id>] [--espera <s>] [--mock] [--mock-falha]'); process.exit(2); }

const bloco0 = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const ESPERA_HARNESS_S = String(Math.max(900, (Number(bloco0.controle.timeout) || 300) + 300));
function H(...args) {
  let out;
  try { out = execFileSync('node', [CLI, ...args, '--timeout', ESPERA_HARNESS_S], { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
  catch (e) {
    out = e.stdout || '';
    if (!out.trim()) throw new Error('house ' + args[0] + ': ' + String(e.stderr || e.message).trim());
  }
  let j;
  try { j = JSON.parse(out); } catch { throw new Error('house ' + args[0] + ': resposta não é JSON: ' + out.slice(0, 300)); }
  if (!j.ok) throw new Error('house ' + args[0] + ': ' + (j.error?.code || 'erro') + ' — ' + (j.error?.message || ''));
  return j.result;
}
const dormir = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const exportarBundle = arq => { H('data.export', '--kind', 'bundle', '--out', arq); return JSON.parse(readFileSync(arq, 'utf8')); };

const st = H('harness.status');
if (st.harness.held) { console.error('A casa está em espera (STOP & HOLD). Solte antes de rodar.'); process.exit(3); }
if (st.page && st.page.world && st.page.world.running) H('run.pause');
if (!mock) {
  const prov = H('providers.list').find(p => p.key === 'openrouter');
  if (!prov || !prov.hasKey) { console.error('A chave do OpenRouter não está na página (aba AGENTS).'); process.exit(3); }
  if (!st.harness.allowPaid) { console.error('ALLOW MODELS está desligado na faixa do harness.'); process.exit(3); }
}
mkdirSync(saida, { recursive: true });
mkdirSync(TMP, { recursive: true });

const resumo = { rodada: N, bundle: bundleArq, modo: mock ? 'mock://tape' : 'modelos reais', agentes: {} };
for (const id of agentes) {
  const mundo = join(saida, 'posterior-r' + N + '-' + id + '.json');
  execFileSync('node', [join(AQUI, 'entrevista.mjs'), bundleArq, '--agente', id, '--saida', mundo], { stdio: ['ignore', 'ignore', 'inherit'] });
  const spec = JSON.parse(readFileSync(mundo, 'utf8'));
  const specJson = JSON.stringify(spec);
  const t = spec.meta.tick + 1;
  const turnos = spec.minds[id].chat.length / 2;
  const ctl = spec.agents[0].controller || {};
  if (!mock && ctl.maxTokens != null) throw new Error('controlador da chamada posterior de ' + id + ' tem maxTokens = ' + ctl.maxTokens + '; este braço não envia teto');
  if (!mock && ctl.reasoningMode === 'disabled') throw new Error('controlador da chamada posterior de ' + id + ' tem o reasoning desligado');
  const r = { agente: id, modelo: mock ? 'mock://tape' : ctl.model, tick: t, turnos_no_historico: turnos, status: 'ausente', repeticao: false, tentativas: [] };
  for (let tentativa = 1; tentativa <= 2 && r.status !== 'ok'; tentativa++) {
    H('tape.clear');
    H('world.load', '--spec', specJson);
    if (mock) {
      H('agents.controller', '--id', id, '--controller', JSON.stringify({ provider: 'mock://tape' }));
      const linha = { tick: t, agent: id, decision: { action: { do: 'responder', text: 'Resposta de teste da chamada posterior.' } } };
      if (mockFalha && tentativa === 1) linha.agent = 'ninguem';
      writeFileSync(join(TMP, 'fita-posterior.jsonl'), JSON.stringify(linha) + '\n');
      H('tape.load', '--file', join(TMP, 'fita-posterior.jsonl'));
    }
    if (tentativa === 2 && espera > 0) dormir(espera * 1000);
    H('run.step', '--n', '1');
    const arq = join(saida, 'posterior-r' + N + '-' + id + (tentativa === 2 ? '-rep' : '') + '.json');
    const b = exportarBundle(arq);
    const call = b.llm_calls.filter(c => Number(c.tick) === t).at(-1) || null;
    const dec = b.decisions.filter(d => Number(d.tick) === t).at(-1) || null;
    const resposta = b.final_state.vars.resposta;
    const ok = !!dec && dec.decision_status === 'executed' && dec.verb === 'responder' && typeof resposta === 'string' && resposta.trim() !== '';
    r.tentativas.push({
      tentativa, arquivo: arq, status: ok ? 'ok' : (dec ? dec.decision_status : 'sem decisao'),
      verbo: dec ? dec.verb : null, erro: call ? call.error : (dec ? dec.error : null),
      latencia_ms: call ? call.latency_ms : null, tokens_in: call ? call.tokens_in : null, tokens_out: call ? call.tokens_out : null,
      custo: call ? call.cost : null, finish_reason: call ? call.finish_reason : null, truncada: call ? !!call.response_truncated : null,
      turnos_enviados: call ? call.history_turns : null,
    });
    if (ok) {
      r.status = 'ok'; r.repeticao = tentativa === 2; r.arquivo = arq; r.texto = resposta;
      r.latencia_ms = call.latency_ms; r.tokens_in = call.tokens_in; r.tokens_out = call.tokens_out; r.custo = call.cost;
      r.finish_reason = call.finish_reason; r.truncada = !!call.response_truncated;
      r.turnos_enviados = call.history_turns;
    } else if (tentativa === 1) {
      console.log('   ' + id + ': falha na chamada posterior (' + (r.tentativas[0].erro || r.tentativas[0].status) + '); repetindo uma vez');
    }
  }
  resumo.agentes[id] = r;
  console.log(id.padEnd(8) + ' ' + String(r.modelo).padEnd(38) + ' ' + r.status + (r.repeticao ? ' (na repetição)' : '') + ' · histórico ' + turnos + ' turnos, enviados ' + r.turnos_enviados + ' · ' + (r.latencia_ms ?? '-') + ' ms · ' + (r.tokens_in ?? '-') + ' in / ' + (r.tokens_out ?? '-') + ' out' + (r.truncada ? ' · TRUNCADA' : ''));
}
writeFileSync(join(saida, 'posterior-r' + N + '-resumo.json'), JSON.stringify(resumo, null, 2) + '\n');
const ok = Object.values(resumo.agentes).filter(r => r.status === 'ok').length;
console.log('chamadas posteriores da rodada ' + N + ': ' + ok + ' de ' + agentes.length + ' com resposta');
