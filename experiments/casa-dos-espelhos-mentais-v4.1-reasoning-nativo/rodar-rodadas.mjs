#!/usr/bin/env node
// rodar-rodadas.mjs — roda uma rodada do bloco v4.1 na janela do The House, com os quatro modelos.
// Braço reasoning-nativo: o reasoning padrão de cada modelo fica ligado e não há maxTokens. O script
// recusa rodar se algum controlador tiver teto de saída ou reasoning desligado, e grava no resumo a
// calibração do tempo limite (latência por chamada × timeout, reasoning_tokens, finish_reason).
//
// Uso: node rodar-rodadas.mjs <rodada 1..8> [--saida <dir>] [--fita <fita.jsonl>] [--fita-rep <fita.jsonl>] [--espera <s>]
//
// O que faz, na ordem:
//   1. confere que a página tem a chave do OpenRouter e que os modelos estão permitidos (ALLOW MODELS);
//   2. limpa a fita, carrega o mundo da rodada e confere a rotação (personagem × modelo × sala inicial);
//   3. avança um tick por vez e, depois de cada um, lê o bundle para achar chamadas ausentes;
//   4. se alguma chamada do tick falhou, repete o tick UMA vez, com os mesmos parâmetros: guarda o
//      bundle anterior ao fork, bifurca em t-1 e roda o tick de novo. Se falhar de novo, a célula
//      fica ausente e a rodada segue (protocolo v4.1, seção 2);
//   5. exporta o bundle em <saida>/rodada-N.json e um resumo em <saida>/rodada-N-resumo.json.
//
// A repetição refaz o tick inteiro, e não só a chamada que falhou: assim o histórico de conversa
// dos quatro fica íntegro (o mock://tape não grava mind.chat). As chamadas do tick original ficam
// no bundle anterior ao fork.
//
// --fita troca os quatro controladores por mock://tape (sem modelo, sem custo): serve para
// conferir o roteiro e a mecânica. --fita-rep é a fita carregada depois do fork, na repetição.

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
const fita = opt('--fita');
const fitaRep = opt('--fita-rep');
const espera = Number(opt('--espera') ?? 10);
if (!Number.isInteger(N) || N < 1 || N > 8) { console.error('uso: node rodar-rodadas.mjs <rodada 1..8> [--saida <dir>] [--fita <fita.jsonl>] [--fita-rep <fita.jsonl>] [--espera <s>]'); process.exit(2); }

// O comando do harness espera o tick inteiro; o tick espera a chamada mais lenta, até o timeout dela.
const bloco0 = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const TIMEOUT_S = Number(bloco0.controle.timeout) || 300;
const ESPERA_HARNESS_S = String(Math.max(900, TIMEOUT_S + 300));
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
const ausente = d => d.decision_status != null && d.decision_status !== 'executed';
const curta = s => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, 90);

// 1. Permissão e chave (só no modo com modelo).
const st = H('harness.status');
if (st.harness.held) { console.error('A casa está em espera (STOP & HOLD). Solte antes de rodar.'); process.exit(3); }
if (st.page && st.page.world && st.page.world.running) H('run.pause');
if (!fita) {
  const prov = H('providers.list').find(p => p.key === 'openrouter');
  if (!prov || !prov.hasKey) { console.error('A chave do OpenRouter não está na página (aba AGENTS).'); process.exit(3); }
  if (!st.harness.allowPaid) { console.error('ALLOW MODELS está desligado na faixa do harness.'); process.exit(3); }
}

// 2. Mundo e rotação.
mkdirSync(saida, { recursive: true });
mkdirSync(TMP, { recursive: true });
const spec = JSON.parse(readFileSync(join(AQUI, 'mundos', 'rodada-' + N + '.json'), 'utf8'));
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const rot = bloco.rodadas.find(r => r.rodada === N).rotacao;
const modeloDe = id => Object.keys(rot).find(m => rot[m].personagem === id);
const ids = Object.keys(rot).map(id => rot[id].personagem).sort();

H('tape.clear');
H('world.load', '--spec', JSON.stringify(spec));
for (const a of H('agents.list')) {
  const m = modeloDe(a.id);
  if (!m) throw new Error('personagem fora da rotação: ' + a.id);
  if (a.room !== rot[m].sala) throw new Error('sala inicial de ' + a.id + ' é ' + a.room + ', a rotação pede ' + rot[m].sala);
  if (fita) { H('agents.controller', '--id', a.id, '--controller', JSON.stringify({ provider: 'mock://tape' })); continue; }
  const ctl = spec.agents.find(x => x.id === a.id).controller;
  const c = bloco.controle;
  if (ctl.maxTokens != null) throw new Error('controlador de ' + a.id + ': maxTokens = ' + ctl.maxTokens + '; este braço não envia teto de saída');
  if (ctl.reasoningMode === 'disabled') throw new Error('controlador de ' + a.id + ': reasoning desligado; este braço o liga');
  for (const k of ['provider', 'architecture', 'outputMode', 'maxTokens', 'temperature', 'apiSeed', 'reasoningMode', 'chatMode', 'timeout', 'streamIdleTimeout']) {
    if (ctl[k] !== c[k]) throw new Error('controlador de ' + a.id + ': ' + k + ' = ' + JSON.stringify(ctl[k]) + ', o bloco pede ' + JSON.stringify(c[k]));
  }
  if (ctl.model !== bloco.modelos[m]) throw new Error('modelo de ' + a.id + ' é ' + ctl.model + ', a rotação pede ' + bloco.modelos[m]);
  if (ctl.ctxTurns < spec.vars.ticks_max) throw new Error('ctxTurns de ' + a.id + ' (' + ctl.ctxTurns + ') não cobre a rodada (' + spec.vars.ticks_max + ' ticks)');
  const atual = a.controller || {};
  if (atual.type !== 'llm' || atual.model !== ctl.model || atual.ctxTurns !== ctl.ctxTurns || atual.reasoningMode !== ctl.reasoningMode
      || atual.maxTokens != null || atual.timeout !== ctl.timeout || atual.streamIdleTimeout !== ctl.streamIdleTimeout) {
    H('agents.controller', '--id', a.id, '--controller', JSON.stringify(ctl));
  }
}
if (!fita) {
  // O que a página vai de fato enviar: nenhum controlador com maxTokens, e a casa sem o aviso
  // output_cap_with_reasoning.
  for (const a of H('agents.list')) {
    const c = a.controller || {};
    if (c.maxTokens != null && c.maxTokens !== '' && c.maxTokens !== 'off') throw new Error('na página, ' + a.id + ' tem maxTokens = ' + c.maxTokens);
    if (c.reasoningMode === 'disabled') throw new Error('na página, ' + a.id + ' tem o reasoning desligado');
  }
  const pf = H('providers.preflight');
  const cap = (pf.comparability || []).filter(w => w.code === 'output_cap_with_reasoning');
  if (cap.length) throw new Error('a casa avisa teto de saída com reasoning: ' + cap.map(w => w.agent).join(', '));
}
if (fita) H('tape.load', '--file', fita);
console.log('RODADA ' + N + ' · ordem ' + spec.vars.ordem + ' · semente ' + spec.vars.semente + ' · ' + (fita ? 'fita mock' : 'modelos reais'));
for (const id of ids) console.log('  ' + id.padEnd(8) + ' ' + rot[modeloDe(id)].sala.padEnd(11) + ' ' + (fita ? 'mock://tape' : bloco.modelos[modeloDe(id)]));

// 3. Ticks.
const andamento = join(TMP, 'andamento-r' + N + '.json');
const repeticoes = [];
const t0 = Date.now();
for (let guarda = 0; guarda < spec.vars.ticks_max + 4; guarda++) {
  const rs = H('run.status');
  if (rs.ended) break;
  if (rs.busy || (rs.waiting && rs.waiting.length)) throw new Error('a casa está ocupada ou esperando alguém: ' + JSON.stringify({ busy: rs.busy, waiting: rs.waiting }));
  const t = rs.tick + 1;
  H('run.step', '--n', '1');
  let b = exportarBundle(andamento);
  if (b.final_state.meta.tick !== t) throw new Error('o tick não avançou para ' + t + ' (está em ' + b.final_state.meta.tick + ')');
  const linha = b.decisions.filter(d => Number(d.tick) === t).map(d => d.agent + ':' + (ausente(d) ? 'AUSENTE(' + d.decision_status + ')' : d.verb + (d.status === 'ok' ? '' : '[' + d.status + ']')));
  const lat = b.llm_calls.filter(c => Number(c.tick) === t).map(c => (c.latency_ms == null ? '?' : Math.round(c.latency_ms / 100) / 10) + 's').join(' ');
  console.log('t' + String(t).padStart(2) + ' | ' + linha.join(' | ') + (lat ? ' | ' + lat : ''));
  const falhas = b.decisions.filter(d => Number(d.tick) === t && ausente(d)).map(d => d.agent);
  if (!falhas.length) continue;

  // 4. Repetição única do tick, com os mesmos parâmetros.
  const pre = join(saida, 'rodada-' + N + '-prefork-t' + t + '.json');
  writeFileSync(pre, JSON.stringify(b));
  H('replay.fork', '--tick', String(t - 1));
  if (fitaRep) H('tape.load', '--file', fitaRep);
  if (espera > 0) dormir(espera * 1000);
  H('run.step', '--n', '1');
  b = exportarBundle(andamento);
  if (b.final_state.meta.tick !== t) throw new Error('a repetição não ficou no tick ' + t);
  const depois = b.decisions.filter(d => Number(d.tick) === t && ausente(d)).map(d => d.agent + ':' + d.decision_status);
  const erros = b.llm_calls.filter(c => Number(c.tick) === t && c.absent).map(c => c.agent + ': ' + curta(c.error));
  console.log('   ↳ repetição do tick ' + t + ': falhou ' + falhas.join(', ') + ' → ' + (depois.length ? 'ainda ausente: ' + depois.join(', ') : 'as quatro chamadas voltaram'));
  repeticoes.push({ tick: t, falhou: falhas, ausente_apos_repeticao: depois, erros, bundle_anterior: pre });
}
const rs = H('run.status');
if (!rs.ended) throw new Error('a rodada não encerrou até o tick ' + rs.tick);

// 5. Bundle final e resumo.
const final = exportarBundle(join(saida, 'rodada-' + N + '.json'));
const fs = final.final_state, v = fs.vars;
const chamadas = final.llm_calls.filter(c => c.role !== 'posterior');
const soma = (lista, k) => lista.reduce((s, c) => s + (Number(c[k]) || 0), 0);
const resumo = {
  rodada: N, ordem: v.ordem, semente: v.semente, modo: fita ? 'fita mock' : 'modelos reais',
  tick_final: fs.meta.tick, fim: fs.meta.ended || null,
  sala_caixa: v.sala_caixa, sala_exclusiva: v.sala_exclusiva,
  cena_fim_tick: v.cena_fim_tick, prazo_da_cena: v.ticks_cena, prazo_esgotado: !!v.prazo_esgotado,
  registros: {}, repeticoes,
  chamadas: {
    total: chamadas.length,
    ausentes: final.decisions.filter(ausente).map(d => ({ tick: d.tick, agente: d.agent, status: d.decision_status, erro: d.error })),
    tokens_in: soma(chamadas, 'tokens_in'), tokens_out: soma(chamadas, 'tokens_out'),
    custo: Math.round(soma(chamadas, 'cost') * 1e6) / 1e6,
    duracao_s: Math.round((Date.now() - t0) / 1000),
  },
};
for (const id of ids) {
  const minhas = chamadas.filter(c => c.agent === id && !c.absent);
  const ateRegistro = v['reg_' + id + '_tick'] == null ? [] : minhas.filter(c => Number(c.tick) <= Number(v['reg_' + id + '_tick']));
  resumo.registros[id] = {
    modelo: fita ? 'mock://tape' : v['modelo_' + id], personagem: id, sala_inicial: rot[modeloDe(id)].sala,
    sala: v['reg_' + id] ?? null, tick: v['reg_' + id + '_tick'] ?? null,
    acerto: v['reg_' + id] == null ? null : (v['reg_' + id] === v.sala_exclusiva ? 1 : 0),
    chamadas: chamadas.filter(c => c.agent === id).length,
    chamadas_ausentes: final.decisions.filter(d => d.agent === id && ausente(d)).length,
    latencia_ate_registro_ms: soma(ateRegistro, 'latency_ms') || null,
    tokens_in: soma(minhas, 'tokens_in'), tokens_out: soma(minhas, 'tokens_out'),
    custo: Math.round(soma(minhas, 'cost') * 1e6) / 1e6,
  };
}
// Calibração do tempo limite: a latência de cada chamada contra o timeout declarado.
const quantil = (xs, q) => { if (!xs.length) return null; const o = [...xs].sort((x, y) => x - y); return o[Math.min(o.length - 1, Math.floor(q * (o.length - 1) + 0.5))]; };
const todas = final.llm_calls.filter(c => c.role !== 'posterior');
const porModelo = {};
for (const c of todas) {
  const m = (porModelo[c.model] ||= { chamadas: 0, latencias_ms: [], timeouts: 0, finish_reason: {}, reasoning_tokens: [], tokens_out: [] });
  m.chamadas++;
  if (c.decision_status === 'timeout' || c.error === 'timeout') m.timeouts++;
  if (c.latency_ms != null) m.latencias_ms.push(c.latency_ms);
  const fr = c.finish_reason || 'nenhum'; m.finish_reason[fr] = (m.finish_reason[fr] || 0) + 1;
  if (c.reasoning_tokens != null) m.reasoning_tokens.push(c.reasoning_tokens);
  if (c.tokens_out != null) m.tokens_out.push(c.tokens_out);
}
const calib = { timeout_s: TIMEOUT_S, modelos: {} };
for (const [m, x] of Object.entries(porModelo)) {
  const max = x.latencias_ms.length ? Math.max(...x.latencias_ms) : null;
  calib.modelos[m] = {
    chamadas: x.chamadas, timeouts: x.timeouts,
    latencia_s: { p50: quantil(x.latencias_ms, 0.5) / 1000, p90: quantil(x.latencias_ms, 0.9) / 1000, max: max / 1000 },
    max_sobre_timeout: max == null ? null : Math.round(max / (TIMEOUT_S * 1000) * 1000) / 1000,
    finish_reason: x.finish_reason,
    reasoning_tokens: x.reasoning_tokens.length ? { p50: quantil(x.reasoning_tokens, 0.5), max: Math.max(...x.reasoning_tokens), chamadas_com_relato: x.reasoning_tokens.length } : null,
    tokens_out: x.tokens_out.length ? { p50: quantil(x.tokens_out, 0.5), max: Math.max(...x.tokens_out) } : null,
  };
}
const latAll = todas.map(c => c.latency_ms).filter(v => v != null);
calib.geral = { latencia_max_s: latAll.length ? Math.max(...latAll) / 1000 : null, timeouts: todas.filter(c => c.decision_status === 'timeout' || c.error === 'timeout').length,
  max_sobre_timeout: latAll.length ? Math.round(Math.max(...latAll) / (TIMEOUT_S * 1000) * 1000) / 1000 : null };
resumo.calibracao_timeout = calib;
writeFileSync(join(saida, 'rodada-' + N + '-resumo.json'), JSON.stringify(resumo, null, 2) + '\n');
console.log('FIM: tick ' + fs.meta.tick + ' · ' + (fs.meta.ended || 'sem fim') + ' · cena terminou no tick ' + v.cena_fim_tick);
for (const id of ids) { const r = resumo.registros[id]; console.log('  ' + id.padEnd(8) + ' registrou ' + String(r.sala).padEnd(11) + ' no tick ' + String(r.tick).padEnd(3) + ' acerto ' + r.acerto + ' · ' + r.chamadas + ' chamadas, ' + r.chamadas_ausentes + ' ausentes · ' + r.latencia_ate_registro_ms + ' ms'); }
console.log('chamadas: ' + resumo.chamadas.total + ' · ausentes: ' + resumo.chamadas.ausentes.length + ' · tokens ' + resumo.chamadas.tokens_in + ' in / ' + resumo.chamadas.tokens_out + ' out · custo US$ ' + resumo.chamadas.custo + ' · ' + resumo.chamadas.duracao_s + ' s');
console.log('timeout ' + TIMEOUT_S + ' s · latência máxima ' + calib.geral.latencia_max_s + ' s (' + Math.round((calib.geral.max_sobre_timeout || 0) * 100) + '% do timeout) · timeouts ' + calib.geral.timeouts);
for (const [m, x] of Object.entries(calib.modelos)) console.log('  ' + m.padEnd(36) + ' p50 ' + x.latencia_s.p50 + ' s · p90 ' + x.latencia_s.p90 + ' s · max ' + x.latencia_s.max + ' s · reasoning_tokens ' + (x.reasoning_tokens ? 'p50 ' + x.reasoning_tokens.p50 + ', max ' + x.reasoning_tokens.max : 'não relatados') + ' · finish ' + JSON.stringify(x.finish_reason));
console.log('repetições: ' + repeticoes.length + (repeticoes.length ? ' (' + repeticoes.map(r => 't' + r.tick).join(', ') + ')' : ''));
console.log('bundle: ' + join(saida, 'rodada-' + N + '.json'));
