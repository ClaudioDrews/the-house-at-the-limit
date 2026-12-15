#!/usr/bin/env node
// montar-tabela.mjs — lê resultados/resumo.json e resultados/resumo-entrevista.json
// e escreve resultados/tabela-social.md, tabela-social.csv e tabela-entrevista.md.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url));
function ler(nome, chave) { try { return JSON.parse(readFileSync(join(AQUI, 'resultados', nome), 'utf8'))[chave] || []; } catch { return []; } }
const E = ler('resumo.json', 'execucoes');
const I = ler('resumo-entrevista.json', 'entrevistas');
const itens = [...new Set(E.map(e => e.item))].sort();
const conds = [...new Set(E.map(e => e.condicao))];
const modelos = [...new Set(E.map(e => e.modelo))];
let md = '# Tabela — Casa dos Espelhos Mentais v4.3 (atos sociais, TA em trânsito, entrevista offline)\n\n';
md += 'Cada célula: sala registrada + ✓/✗ (sala da caixa), entre parênteses as falas de TA e pulsos quando houver.\n\n';
for (const cond of conds) {
  md += '## Condição: ' + cond + '\n\n| Modelo | ' + itens.map(i => i).join(' | ') + ' | Acertos | Cost (US$) |\n';
  md += '| :--- | ' + itens.map(() => ':---:').join(' | ') + ' | ---: | ---: |\n';
  for (const m of modelos) {
    const row = itens.map(it => {
      const e = E.find(x => x.item === it && x.condicao === cond && x.modelo === m);
      if (!e) return '—';
      const extra = cond === 'ta' ? ' [' + e.ta_falas + 'TA/' + e.pulsos_metrica + 'p]' : '';
      return e.erro_chamada || e.acerto == null ? '—' : ((e.sala_registrada || '—') + (e.acerto ? ' ✓' : ' ✗') + extra);
    });
    const rs = E.filter(x => x.condicao === cond && x.modelo === m);
    md += '| ' + m + ' | ' + row.join(' | ') + ' | ' + rs.reduce((s, e) => s + (e.acerto || 0), 0) + '/' + itens.length + ' | ' + rs.reduce((s, e) => s + e.custo, 0).toFixed(4) + ' |\n';
  }
  md += '\n';
}
md += '## Totais\n\n';
for (const cond of conds) {
  const rs = E.filter(x => x.condicao === cond);
  md += '- ' + cond + ': ' + rs.filter(x => x.acerto).length + '/' + rs.length + ' acertos · ' + rs.reduce((s, e) => s + e.chamadas, 0) + ' chamadas · ' + rs.reduce((s, e) => s + e.ausentes, 0) + ' ausentes · ' + rs.reduce((s, e) => s + e.pulsos_metrica, 0) + ' pulsos · ' + rs.reduce((s, e) => s + e.ta_falas, 0) + ' falas de TA · US$ ' + rs.reduce((s, e) => s + e.custo, 0).toFixed(4) + '\n';
}
md += '\n## Reasoning tokens por execução (silencio / ta)\n\n| Item | Condição | Modelo | Chamadas | Reasoning | TA | Pulsos | Latência s |\n| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: |\n';
for (const e of E.slice().sort((a, b) => a.item.localeCompare(b.item) || a.condicao.localeCompare(b.condicao) || a.modelo.localeCompare(b.modelo))) {
  md += '| ' + [e.item, e.condicao, e.modelo, e.chamadas, e.reasoning_tokens_total, e.ta_falas, e.pulsos_metrica, e.duracao_s].join(' | ') + ' |\n';
}
writeFileSync(join(AQUI, 'resultados', 'tabela-social.md'), md);
const csv = ['item,tipo,condicao,modelo,modelo_id,sala_caixa,sala_registrada,acerto,chamadas,ausentes,reasoning_tokens,custo,ta_falas,pulsos,duracao_s'];
for (const e of E) csv.push([e.item, e.tipo, e.condicao, e.modelo, e.modelo_id, e.sala_caixa, e.sala_registrada, e.acerto, e.chamadas, e.ausentes, e.reasoning_tokens_total, e.custo, e.ta_falas, e.pulsos_metrica, e.duracao_s].join(','));
writeFileSync(join(AQUI, 'resultados', 'tabela-social.csv'), csv.join('\n') + '\n');

if (I.length) {
  let me = '# Tabela — entrevista offline v4.3 (3 fases, 5 ticks)\n\n';
  for (const it of [...new Set(I.map(x => x.item))].sort()) {
    for (const cond of [...new Set(I.map(x => x.condicao))]) {
      me += '## ' + it + ' · ' + cond + '\n\n';
      for (const x of I.filter(y => y.item === it && y.condicao === cond)) {
        me += '### ' + x.modelo + ' (' + x.chamadas + ' chamadas · ' + x.reasoning_tokens_total + ' tok reasoning)\n\n';
        for (const k of ['p1', 'p2', 'p3', 'p4', 'p5']) {
          const t = x[k];
          me += '- **' + k.toUpperCase() + '**: ' + (t == null ? '(sem resposta)' : String(t).replace(/\s+/g, ' ').slice(0, 900)) + '\n';
        }
        me += '\n';
      }
    }
  }
  writeFileSync(join(AQUI, 'resultados', 'tabela-entrevista.md'), me);
}
console.log('escritos tabela-social.md, tabela-social.csv' + (I.length ? ', tabela-entrevista.md' : ''));
