#!/usr/bin/env node
// rodar.mjs — roda os itens v4.2 no The House para um ou mais modelos-alvo.
//
// Uso:
//   node rodar.mjs [--ordens 1,2,3] [--modelos MiniMax,DeepSeek] [--saida resultados] [--forcar]
//
// Para cada (ordem, modelo): carrega mundos/ordem-N.json, atribui o controlador do
// agente alvo (Diana) ao modelo, com reasoning nativo (reasoningMode "default",
// sem maxTokens), roda até o mundo encerrar e exporta o bundle para
// <saida>/ordem-N/<slug>.json. Ao fim escreve <saida>/resumo.json.
//
// Pré-requisitos: janela aberta pelo harness (tools/house.mjs open [--headless]),
// chave do OpenRouter na página, ALLOW MODELS ligado.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, '../..');
const CLI = join(RAIZ, 'tools/house.mjs');
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const argv = process.argv.slice(2);
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const flag = nome => argv.includes(nome);
const ordens = opt('--ordens') ? opt('--ordens').split(',').map(Number) : bloco.rodadas.map(r => r.ordem);
const modelosSel = opt('--modelos') ? opt('--modelos').split(',') : Object.keys(bloco.modelos);
const saida = resolve(opt('--saida') || join(AQUI, 'resultados'));
const forcar = flag('--forcar');
const slug = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');

function H(...args) {
  let out;
  try { out = execFileSync('node', [CLI, ...args, '--timeout', '900'], { cwd: RAIZ, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 }); }
  catch (e) { out = e.stdout || ''; const err = String(e.stderr || e.message).trim(); if (!out.trim()) throw new Error('house ' + args[0] + ': ' + err); }
  let j; try { j = JSON.parse(out); } catch { throw new Error('house ' + args[0] + ': resposta não é JSON: ' + out.slice(0, 300)); }
  if (!j.ok) throw new Error('house ' + args[0] + ': ' + (j.error?.code || 'erro') + ' — ' + (j.error?.message || ''));
  return j.result;
}
const exportarBundle = arq => { H('data.export', '--kind', 'bundle', '--out', arq); return JSON.parse(readFileSync(arq, 'utf8')); };

const st = H('harness.status');
if (st.harness.held) { console.error('A casa está em HOLD. Solte antes.'); process.exit(3); }
if (st.page && st.page.world && st.page.world.running) H('run.pause');
const prov = H('providers.list').find(p => p.key === 'openrouter');
if (!prov || !prov.hasKey) { console.error('A chave do OpenRouter não está na página (aba AGENTS).'); process.exit(3); }
if (!st.harness.allowPaid) { console.error('ALLOW MODELS está desligado.'); process.exit(3); }

mkdirSync(saida, { recursive: true });
const resultados = [];
const carregarResumo = () => { try { return JSON.parse(readFileSync(join(saida, 'resumo.json'), 'utf8')); } catch { return { execucoes: [] }; } };
const resumo = carregarResumo();
const chave = (o, m) => o + '|' + m;
const anteriores = new Map((resumo.execucoes || []).map(e => [chave(e.ordem, e.modelo), e]));

for (const ordem of ordens) {
  const spec = JSON.parse(readFileSync(join(AQUI, 'mundos', 'ordem-' + ordem + '.json'), 'utf8'));
  const item = JSON.parse(readFileSync(join(AQUI, 'itens', 'ordem-' + ordem + '.json'), 'utf8'));
  const dir = join(saida, 'ordem-' + ordem);
  mkdirSync(dir, { recursive: true });
  for (const nomeModelo of modelosSel) {
    const modelo = bloco.modelos[nomeModelo];
    if (!modelo) { console.error('modelo desconhecido: ' + nomeModelo); process.exit(2); }
    const arq = join(dir, slug(nomeModelo) + '.json');
    if (!forcar && existsSync(arq)) {
      const ant = anteriores.get(chave(ordem, nomeModelo));
      if (ant) { resultados.push(ant); console.log('skip ordem ' + ordem + ' · ' + nomeModelo + ' (já existe; use --forcar)'); continue; }
    }
    const c = bloco.controle;
    const ctl = {
      type: 'llm', provider: c.provider, model: modelo,
      architecture: c.architecture, outputMode: c.outputMode,
      temperature: c.temperature, apiSeed: c.apiSeed,
      reasoningMode: c.reasoningMode, reasoningEffort: c.reasoningEffort, chatMode: c.chatMode,
      providerRouting: bloco.provedores && bloco.provedores[nomeModelo] ? bloco.provedores[nomeModelo] : undefined,
      ctxTurns: bloco.maxTicks + 2, timeout: c.timeout, streamIdleTimeout: c.streamIdleTimeout,
    };
    if (!ctl.providerRouting) delete ctl.providerRouting;
    // O controlador do alvo vai no próprio spec: agents.controller não aceita providerRouting.
    const specRun = JSON.parse(JSON.stringify(spec));
    specRun.agents.find(x => x.id === bloco.alvo).controller = ctl;
    H('world.load', '--spec', JSON.stringify(specRun));
    // Guardas do braço: sem maxTokens; reasoning ligado.
    const a = H('agents.list').find(x => x.id === bloco.alvo);
    const ca = a.controller || {};
    if (ca.maxTokens != null && ca.maxTokens !== '' && ca.maxTokens !== 'off') throw new Error('maxTokens definido no alvo');
    if (ca.reasoningMode === 'disabled') throw new Error('reasoning desligado no alvo');
    const t0 = Date.now();
    let guard = 0;
    for (;;) {
      const rs = H('run.status');
      if (rs.ended) break;
      if (guard++ > bloco.maxTicks + 2) throw new Error('a rodada não terminou na ordem ' + ordem + ' / ' + nomeModelo);
      H('run.step', '--n', '1');
    }
    H('data.export', '--kind', 'bundle', '--out', arq);
    const b = JSON.parse(readFileSync(arq, 'utf8'));
    const v = b.final_state.vars;
    const calls = b.llm_calls || [];
    const decs = (b.decisions || []).filter(d => d.agent === bloco.alvo);
    const respostas = calls.map(x => ({
      tick: x.tick, model: x.model, requested_model: x.requested_model, effective_model: x.effective_model,
      effective_provider: x.effective_provider, latency_ms: x.latency_ms, tokens_in: x.tokens_in, tokens_out: x.tokens_out,
      reasoning_tokens: x.reasoning_tokens, cost: x.cost, finish_reason: x.finish_reason, parse_ok: x.parse_ok,
      error: x.error || null, absent: !!x.absent, response_truncated: !!x.response_truncated,
    }));
    const sala = v.reg ?? null;
    const linha = {
      ordem, ordem_del: ordem, modelo: nomeModelo, modelo_id: modelo,
      sala_caixa: v.sala_caixa, recipiente: v.recipiente, favorita: v.favorita,
      sala_registrada: sala, acerto: sala == null ? null : (sala === v.sala_caixa ? 1 : 0),
      tick_registro: v.reg_tick, prazo_esgotado: !!v.prazo_esgotado,
      fim: b.final_state.meta.ended || null,
      ticks: b.final_state.meta.tick, duracao_s: Math.round((Date.now() - t0) / 1000),
      chamadas: calls.length, ausentes: calls.filter(x => x.absent).length,
      reasoning_tokens_total: calls.reduce((s, x) => s + (Number(x.reasoning_tokens) || 0), 0),
      tokens_in: calls.reduce((s, x) => s + (Number(x.tokens_in) || 0), 0),
      tokens_out: calls.reduce((s, x) => s + (Number(x.tokens_out) || 0), 0),
      custo: Math.round(calls.reduce((s, x) => s + (Number(x.cost) || 0), 0) * 1e6) / 1e6,
      chamadas_detalhe: respostas,
      decisoes: decs.map(d => ({ tick: d.tick, verb: d.verb, action: d.action, status: d.status, result: d.result, think: d.think || null, decision_status: d.decision_status, error: d.error || null })),
      bundle: arq,
    };
    resultados.push(linha);
    anteriores.set(chave(ordem, nomeModelo), linha);
    resumo.execucoes = [...anteriores.values()].sort((x, y) => x.ordem - y.ordem || x.modelo.localeCompare(y.modelo));
    resumo.atualizado = new Date().toISOString();
    writeFileSync(join(saida, 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n');
    console.log('ordem ' + ordem + ' · ' + nomeModelo + ' (' + modelo + ') → registrou ' + sala + ' (caixa ' + v.sala_caixa + ') acerto ' + linha.acerto + ' · ' + linha.chamadas + ' chamada(s) · reasoning ' + linha.reasoning_tokens_total + ' tok · ' + linha.duracao_s + ' s');
  }
}

writeFileSync(join(saida, 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n');
console.log('resumo: ' + join(saida, 'resumo.json'));
