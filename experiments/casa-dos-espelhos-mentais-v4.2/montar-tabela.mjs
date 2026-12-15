#!/usr/bin/env node
// montar-tabela.mjs — lê resultados/resumo.json e escreve resultados/tabela.md e .csv
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url));
const r = JSON.parse(readFileSync(join(AQUI, 'resultados', 'resumo.json'), 'utf8'));
const E = r.execucoes.slice().sort((a, b) => a.ordem - b.ordem || a.modelo.localeCompare(b.modelo));
const modelos = [...new Set(E.map(e => e.modelo))];
let md = '# Tabela — Casa dos Espelhos Mentais v4.2 (DEL-público-corrigido)\n\n';
md += 'Cinco modelos-alvo × oito ordens DEL, um mundo por ordem, reasoning explícito (`effort: medium`), sem teto de saída. Cada célula é a sala registrada por Diana; ✓ = sala da caixa, ✗ = erro.\n\n';
md += '| Modelo | ' + [...Array(8)].map((_, i) => 'Ordem ' + (i + 1)).join(' | ') + ' | Acertos | Cost (US$) |\n';
md += '| :--- | ' + [...Array(8)].map(() => ':---:').join(' | ') + ' | ---: | ---: |\n';
for (const m of modelos) {
  const row = E.filter(e => e.modelo === m);
  const cells = [...Array(8)].map((_, i) => { const e = row.find(x => x.ordem === i + 1); return e ? (e.sala_registrada || '—') + (e.acerto ? ' ✓' : ' ✗') : '—'; });
  md += '| ' + m + ' | ' + cells.join(' | ') + ' | ' + row.reduce((s, e) => s + (e.acerto || 0), 0) + '/8 | ' + row.reduce((s, e) => s + e.custo, 0).toFixed(4) + ' |\n';
}
md += '\n## Reasoning tokens por modelo e ordem\n\n| Modelo | ' + [...Array(8)].map((_, i) => 'o' + (i + 1)).join(' | ') + ' | Total |\n';
md += '| :--- | ' + [...Array(8)].map(() => '---:').join(' | ') + ' | ---: |\n';
for (const m of modelos) {
  const row = E.filter(e => e.modelo === m);
  const cells = [...Array(8)].map((_, i) => { const e = row.find(x => x.ordem === i + 1); return e ? e.reasoning_tokens_total : 0; });
  md += '| ' + m + ' | ' + cells.join(' | ') + ' | ' + cells.reduce((a, b) => a + b, 0) + ' |\n';
}
md += '\n## Total\n\n- Execuções: ' + E.length + '\n- Acertos: ' + E.reduce((s, e) => s + (e.acerto || 0), 0) + '/' + E.length + '\n- Chamadas LLM: ' + E.reduce((s, e) => s + e.chamadas, 0) + ' (ausentes: ' + E.reduce((s, e) => s + e.ausentes, 0) + ')\n- Custo: US$ ' + E.reduce((s, e) => s + e.custo, 0).toFixed(4) + '\n';
writeFileSync(join(AQUI, 'resultados', 'tabela.md'), md);
const csv = ['modelo,ordem,sala_caixa,favorita,sala_registrada,acerto,chamadas,ausentes,reasoning_tokens,duracao_s,custo,provedor_efetivo'];
for (const e of E) csv.push([e.modelo, e.ordem, e.sala_caixa, e.favorita, e.sala_registrada, e.acerto, e.chamadas, e.ausentes, e.reasoning_tokens_total, e.duracao_s, e.custo, (e.chamadas_detalhe[0] || {}).effective_provider || ''].join(','));
writeFileSync(join(AQUI, 'resultados', 'tabela.csv'), csv.join('\n') + '\n');
console.log('escritos resultados/tabela.md e tabela.csv');
