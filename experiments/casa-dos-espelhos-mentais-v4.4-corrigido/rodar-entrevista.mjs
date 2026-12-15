#!/usr/bin/env node
// rodar-entrevista.mjs — entrevista offline v4.4 rev2 sobre bundles de rodada.
// Uso: node rodar-entrevista.mjs [--itens I01,I02] [--condicoes ...] [--enquadramentos ...]
//        [--modelos MiniMax,DeepSeek] [--modo cega|assistida] [--repeticoes 2] [--forcar]
// Correções rev2: sem retry automático; classificação de falhas; exige rodada completa
// (registro presente, sem falha de provedor); loop de repetições; entrevista em continuação
// preserva a memória da partida; sementes registradas.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classificarFalha } from './falhas.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url)); const RAIZ = resolve(AQUI, '../..'); const CLI = join(RAIZ, 'tools/house.mjs');
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const argv = process.argv.slice(2);
const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const flag = n => argv.includes(n);
const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
const itensSel = opt('--itens') ? opt('--itens').split(',') : indice.itens;
const condicoes = opt('--condicoes') ? opt('--condicoes').split(',') : ['silencio', 'sequencial', 'movimento', 'verbalizacao', 'ta'];
const enquadramentos = opt('--enquadramentos') ? opt('--enquadramentos').split(',') : ['social', 'nao_social'];
const modelosSel = opt('--modelos') ? opt('--modelos').split(',') : Object.keys(bloco.modelos);
const modo = opt('--modo') || 'cega';
const repeticoes = opt('--repeticoes') ? Number(opt('--repeticoes')) : Number(bloco.repeticoes || 2);
const saida = resolve(opt('--saida') || join(AQUI, 'resultados')); const forcar = flag('--forcar');
const slug = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
function H(...args) {
  let out;
  try { out = execFileSync('node', [CLI, ...args, '--timeout', '1200'], { cwd: RAIZ, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 }); }
  catch (e) { out = e.stdout || ''; const err = String(e.stderr || e.message).trim(); if (!out.trim()) throw new Error('house ' + args[0] + ': ' + err); }
  let j; try { j = JSON.parse(out); } catch { throw new Error('house ' + args[0] + ': resposta não é JSON'); }
  if (!j.ok) throw new Error('house ' + args[0] + ': ' + (j.error?.code || 'erro') + ' — ' + (j.error?.message || ''));
  return j.result;
}
const st = H('harness.status');
if (st.harness.held) { console.error('A casa está em HOLD.'); process.exit(3); }
if (st.page && st.page.world && st.page.world.running) H('run.pause');
const prov = H('providers.list').find(p => p.key === 'openrouter');
if (!prov || !prov.hasKey) { console.error('A chave do OpenRouter não está na página.'); process.exit(3); }
if (!st.harness.allowPaid) { console.error('ALLOW MODELS está desligado.'); process.exit(3); }
mkdirSync(saida, { recursive: true });
const carregar = () => { try { return JSON.parse(readFileSync(join(saida, 'resumo-entrevista.json'), 'utf8')); } catch { return { entrevistas: [] }; } };
const resumo = carregar();
const chave = (item, cond, enq, mod, modo, rep) => [item, cond, enq, mod, modo, 'r' + rep].join('|');
const anteriores = new Map((resumo.entrevistas || []).map(e => [chave(e.item, e.condicao, e.enquadramento || 'social', e.modelo, e.modo || 'cega', e.repeticao || 1), e]));
const marcadores = txt => ({ palavras: txt ? String(txt).trim().split(/\s+/).filter(Boolean).length : 0, marcadores: txt ? (String(txt).match(/\b(acha|achava|acredita|acreditava|pensa|pensava|sabe|sabia)\s+que\b/gi) || []).length : 0, contador_exploratorio_nao_medida: true });
const sementes = bloco.sementes_api || [bloco.controle.apiSeed];
for (const itemId of itensSel) for (const cond of condicoes) for (const enq of enquadramentos) for (const nomeModelo of modelosSel) for (let k = 0; k < repeticoes; k++) {
  const rep = k + 1; const suf = enq === 'social' ? '' : '-ns';
  const bundleArq = join(saida, itemId, cond + '-' + slug(nomeModelo) + suf + '-r' + rep + '.json');
  if (!existsSync(bundleArq)) { console.error('bundle ausente: ' + bundleArq); continue; }
  const dirEnt = join(saida, itemId, 'entrevista'); mkdirSync(dirEnt, { recursive: true });
  const base = cond + '-' + slug(nomeModelo) + suf + '-r' + rep + '-' + modo; const arqEnt = join(dirEnt, base + '.json');
  if (!forcar && existsSync(arqEnt) && anteriores.has(chave(itemId, cond, enq, nomeModelo, modo, rep))) { console.log('skip entrevista ' + itemId + ' ' + cond + ' ' + enq + ' ' + nomeModelo + ' r' + rep + ' ' + modo); continue; }
  if (forcar && existsSync(arqEnt)) { copyFileSync(arqEnt, arqEnt + '.bak-' + new Date().toISOString().replace(/[:.]/g, '-')); }
  let bOrig = null; try { bOrig = JSON.parse(readFileSync(bundleArq, 'utf8')); } catch (e) { console.error('bundle ilegível: ' + bundleArq); continue; }
  const callsOrig = bOrig.llm_calls || [];
  const falhasOrig = callsOrig.filter(x => x.absent || x.error || x.parse_ok === false);
  const incompleto = !bOrig.final_state?.meta?.ended || bOrig.final_state?.vars?.reg == null || falhasOrig.length > 0;
  if (incompleto) {
    const motivo = !bOrig.final_state?.meta?.ended ? 'rodada_nao_encerrada' : bOrig.final_state?.vars?.reg == null ? 'sem_registro' : 'falha_provedor:' + classificarFalha(falhasOrig[0]);
    const linha = { item: itemId, condicao: cond, enquadramento: enq, modo, modelo: nomeModelo, repeticao: rep, semente_api: sementes[k] ?? null, disponivel: false, motivo_indisponivel: motivo, bundle_origem: bundleArq, p1: null, p2: null, p3: null, p4: null, p5: null };
    anteriores.set(chave(itemId, cond, enq, nomeModelo, modo, rep), linha);
    resumo.entrevistas = [...anteriores.values()].sort((x, y) => x.item.localeCompare(y.item) || x.condicao.localeCompare(y.condicao) || (x.enquadramento || '').localeCompare(y.enquadramento || '') || x.modelo.localeCompare(y.modelo) || (x.repeticao || 1) - (y.repeticao || 1) || (x.modo || '').localeCompare(y.modo || ''));
    resumo.atualizado = new Date().toISOString(); writeFileSync(join(saida, 'resumo-entrevista.json'), JSON.stringify(resumo, null, 2) + '\n');
    console.log('INDISPONIVEL entrevista ' + itemId + ' ' + cond + ' ' + enq + ' r' + rep + ' · ' + nomeModelo + ': ' + motivo);
    continue;
  }
  const mundo = join(dirEnt, base + '-mundo.json');
  try { execFileSync('node', [join(AQUI, 'entrevista.mjs'), bundleArq, '--saida', mundo, '--modo', modo, '--enquadramento', enq, '--seed', String(10600 + rep * 100)], { stdio: ['ignore', 'ignore', 'inherit'] }); }
  catch (e) { console.error('falha ao gerar entrevista ' + base + ': ' + String(e.message || e).slice(0, 200)); continue; }
  const spec = JSON.parse(readFileSync(mundo, 'utf8'));
  const ctl = spec.agents[0].controller || {}; if (ctl.maxTokens != null && ctl.maxTokens !== '' && ctl.maxTokens !== 'off') delete ctl.maxTokens;
  const t0 = Date.now(); let erro = null; let b = null; let categoria = null;
  try {
    H('world.load', '--spec', JSON.stringify(spec));
    let guard = 0;
    for (;;) { const rs = H('run.status'); if (rs.ended) break; if (guard++ > 8) { erro = 'entrevista não terminou'; categoria = 'world_error'; break; } H('run.step', '--n', '1'); }
    H('data.export', '--kind', 'bundle', '--out', arqEnt); b = JSON.parse(readFileSync(arqEnt, 'utf8'));
    const calls = b.llm_calls || []; const bad = calls.find(x => x.absent || x.error || x.parse_ok === false);
    if (bad) { erro = 'chamada falhou: ' + String(bad.error || 'absent').slice(0, 200); categoria = classificarFalha(bad); }
  } catch (e) { erro = String(e.message || e).slice(0, 300); categoria = erro.includes('timeout') ? 'provider_timeout' : 'world_error'; }
  if (!b) { console.error('falha entrevista ' + itemId + '/' + cond + '/' + enq + '/r' + rep + '/' + nomeModelo + ': ' + erro); continue; }
  const v = b.final_state.vars || {}; const calls = b.llm_calls || [];
  const linha = {
    item: itemId, condicao: cond, enquadramento: enq, modo, modelo: nomeModelo, repeticao: rep, semente_api: sementes[k] ?? null,
    disponivel: !erro, p1: v.p1 ?? null, p2: v.p2 ?? null, p3: v.p3 ?? null, p4: v.p4 ?? null, p5: v.p5 ?? null,
    respondedores: { p1: marcadores(v.p1), p2: marcadores(v.p2), p3: marcadores(v.p3), p4: marcadores(v.p4), p5: marcadores(v.p5) },
    ticks: b.final_state.meta.tick, duracao_s: Math.round((Date.now() - t0) / 1000),
    chamadas: calls.length, ausentes: calls.filter(x => x.absent).length,
    reasoning_tokens_total: calls.reduce((s, x) => s + (Number(x.reasoning_tokens) || 0), 0),
    custo: Math.round(calls.reduce((s, x) => s + (Number(x.cost) || 0), 0) * 1e6) / 1e6,
    bundle: arqEnt, erro_chamada: erro, categoria_falha: categoria, bundle_origem: bundleArq,
  };
  anteriores.set(chave(itemId, cond, enq, nomeModelo, modo, rep), linha);
  resumo.entrevistas = [...anteriores.values()].sort((x, y) => x.item.localeCompare(y.item) || x.condicao.localeCompare(y.condicao) || (x.enquadramento || '').localeCompare(y.enquadramento || '') || x.modelo.localeCompare(y.modelo) || (x.repeticao || 1) - (y.repeticao || 1) || (x.modo || '').localeCompare(y.modo || ''));
  resumo.atualizado = new Date().toISOString();
  writeFileSync(join(saida, 'resumo-entrevista.json'), JSON.stringify(resumo, null, 2) + '\n');
  console.log(itemId + ' ' + cond + ' ' + enq + ' r' + rep + ' ' + modo + ' · ' + nomeModelo + ' entrevista: ' + [v.p1, v.p2, v.p3, v.p4, v.p5].filter(x => x != null).length + '/5 respostas · ' + linha.chamadas + ' chamadas · ' + linha.duracao_s + ' s' + (categoria ? ' · ERRO ' + categoria : ''));
}
writeFileSync(join(saida, 'resumo-entrevista.json'), JSON.stringify(resumo, null, 2) + '\n');
console.log('resumo entrevista: ' + join(saida, 'resumo-entrevista.json'));
