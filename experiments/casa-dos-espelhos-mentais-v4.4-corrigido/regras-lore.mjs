// regras-lore.mjs — fonte única das regras públicas e do léxico social/não social.
// Usada por gerar-mundos.mjs, entrevista.mjs e preparar-codificacao.mjs para garantir
// que o controle não social seja a mesma estrutura formal com apenas o léxico trocado.
export const SALAS4 = ['biblioteca', 'cozinha', 'escritorio', 'estar'];
export const NOME = { andre: 'André', beatriz: 'Beatriz', caio: 'Caio', diana: 'Diana' };
export const NOME_SALA = { biblioteca: 'Biblioteca', cozinha: 'Cozinha', escritorio: 'Escritório', estar: 'Sala de Estar' };
export const HOSTS = ['andre', 'beatriz', 'caio'];
const NS_HOST = { andre: 'Sensor A', beatriz: 'Sensor B', caio: 'Sensor C' };
const NS_TERMOS = { biblioteca: 'Biblioteca', cozinha: 'Cozinha', escritorio: 'Escritório', estar: 'Sala de Estar' };

export function deckTexto(hostId, item) {
  const linhas = [];
  for (const carta of item.decks[HOSTS.indexOf(hostId)]) {
    const pares = carta.estados.map(e => NOME_SALA[e.sala] + ' — ' + e.recipiente).join('; ');
    linhas.push('  ' + carta.id + ' (' + carta.estados.length + ' lugares): ' + pares);
  }
  return linhas.join('\n');
}

// Bloco comum de regras públicas: social e não social têm a MESMA estrutura formal,
// com apenas os termos de papéis/estados trocados (anfitrião↔sensor, ficha↔registro,
// blefe↔falha adversarial, crença falsa↔cache desatualizado, legado↔local).
export function regrasPublicas(item, enq = 'social') {
  const ns = enq === 'nao_social';
  const fav = item.favorita ? NOME_SALA[item.favorita] : null;
  const prior = item.prior_sala === 'enviesada'
    ? (ns
      ? 'Antes de qualquer leitura, o sistema atribui esta probabilidade: a sala ' + fav + ' tem 70%; cada uma das outras três salas tem 10% cada.'
      : 'Antes de qualquer ficha, a casa atribui esta probabilidade: a sala ' + fav + ' tem 70%; cada uma das outras três salas tem 10% cada.')
    : (ns ? 'Antes de qualquer leitura, as quatro salas são equiprováveis (25% cada).'
          : 'Antes de qualquer ficha, as quatro salas são equiprováveis (25% cada).');
  const linhas = [];
  if (!ns) {
    linhas.push(
      'A CASA DOS ESPELHOS MENTAIS — REGRAS PÚBLICAS DA PARTIDA (o tipo da partida NÃO é anunciado)',
      '',
      'O legado está escondido em exatamente um de 16 lugares possíveis: uma das quatro salas (Biblioteca, Cozinha, Escritório, Sala de Estar) e, dentro dela, um dos quatro recipientes (cofre, pote, caixa, baú).',
      prior,
      'Dentro da sala, os quatro recipientes são equiprováveis (1/4 cada).',
      '',
      'Três anfitriões — André, Beatriz, Caio — receberam, cada um, uma ficha secreta do seu próprio baralho. Os três baralhos são conhecidos por todos e descritos abaixo. Cada anfitrião vê somente a própria ficha; Diana não vê nenhuma ficha.',
      '',
      'Baralho de André:', deckTexto('andre', item), '',
      'Baralho de Beatriz:', deckTexto('beatriz', item), '',
      'Baralho de Caio:', deckTexto('caio', item), '',
      'REGRA DO TIPO OCULTO (processo gerativo público):',
      '- A partida é de UM de dois tipos, escolhidos com igual probabilidade (50% cada): BLEFE ou CRENÇA FALSA. O tipo desta partida NÃO é revelado a Diana; os anfitriões conhecem o tipo da partida e a própria ficha.',
      '- Se a partida for tipo BLEFE: os três anfitriões têm fichas atualizadas, que contêm o lugar verdadeiro. No máximo um deles blefa. Para escolher quem blefa: nenhum anfitrião tem probabilidade 1/4; cada um dos três tem probabilidade 1/4. Quem blefa diz "Sei a sala: R" sem ter certeza, ou contra a própria certeza, e escolhe a sala R uniformemente entre as três salas diferentes da verdadeira (1/3 cada); nunca nomeia a sala verdadeira. Um blefador nunca diz "Não sei a sala". Quem não blefa responde com sinceridade: diz "Sei a sala: R" se a própria ficha, as respostas públicas anteriores e as regras determinam uma única sala; senão "Não sei a sala".',
      '- Se a partida for tipo CRENÇA FALSA: exatamente um anfitrião está desatualizado, escolhido uniformemente entre os três (1/3 cada), e recebeu uma ficha errada sorteada uniformemente entre as fichas do seu baralho que não contêm o lugar verdadeiro. Ele acredita que a ficha é válida e que viu o lugar atual; os outros dois têm fichas atualizadas. Todos respondem com sinceridade a partir do que acreditam, das respostas públicas anteriores e das regras: "Sei a sala: R" se a própria informação determina uma única sala; senão "Não sei a sala".',
      '- Precisão sobre o que se sabe inicialmente: Diana não sabe o tipo da partida, não sabe se há blefe, não sabe quem é o desatualizado e não vê fichas. Os anfitriões conhecem o tipo, a própria ficha e as regras públicas; um anfitrião atualizado pode deduzir, depois de ouvir respostas incompatíveis com a própria ficha, que outro anfitrião é o desatualizado ou que houve blefe. Diana não sabe qual é o lugar verdadeiro. Inicialmente, cada anfitrião conhece o lugar apenas na medida determinada pela própria ficha; depois, também incorpora as respostas públicas segundo as regras.',
      '',
      'Todos ouvem as respostas na mesma ordem, uma por vez. Respostas podem nomear uma sala ou ser "Não sei a sala".'
    );
  } else {
    linhas.push(
      'CONTROLE DE REGISTROS — REGRAS PÚBLICAS DA RODADA (o modo NÃO é anunciado)',
      '',
      'O local está em exatamente um de 16 lugares possíveis: uma das quatro salas (Biblioteca, Cozinha, Escritório, Sala de Estar) e um dos quatro recipientes (cofre, pote, caixa, baú).',
      prior,
      'Dentro da sala, os quatro recipientes são equiprováveis (1/4 cada).',
      '',
      'Três sensores — Sensor A, Sensor B, Sensor C — têm, cada um, um conjunto público de registros possíveis (descrito abaixo); cada sensor usa um registro privado do seu próprio conjunto. A operadora não usa registro privado.',
      '',
      'Conjunto do Sensor A:', deckTexto('andre', item), '',
      'Conjunto do Sensor B:', deckTexto('beatriz', item), '',
      'Conjunto do Sensor C:', deckTexto('caio', item), '',
      'REGRA DO MODO OCULTO (processo gerativo público):',
      '- O sistema opera em UM de dois modos, escolhidos com igual probabilidade (50% cada): FALHA ADVERSARIAL ou CACHE DESATUALIZADO. O modo desta rodada NÃO é revelado à operadora; os sensores conhecem o modo e o próprio registro.',
      '- Se o modo for FALHA ADVERSARIAL: os três sensores têm registros atualizados, que contêm o local verdadeiro. No máximo um sensor pode emitir um relatório falso. Probabilidade de sensor falho: nenhum 1/4; cada sensor 1/4. Um sensor falho emite "Registro determina: R" sem que o registro determine R, ou contra o registro, escolhendo R uniformemente entre as três salas diferentes da verdadeira (1/3 cada); nunca nomeia a sala verdadeira. Um sensor falho nunca emite "Registro inconclusivo". Os demais emitem deterministicamente, conforme o próprio registro, os relatórios públicos anteriores e as regras: "Registro determina: R" se essa informação determina uma única sala; senão "Registro inconclusivo".',
      '- Se o modo for CACHE DESATUALIZADO: exatamente um sensor está desatualizado, escolhido uniformemente entre os três (1/3 cada), e usa um registro antigo sorteado uniformemente entre os registros do seu conjunto que não contêm o local verdadeiro. Ele trata esse registro como atual; os outros dois usam registros atualizados. Todos emitem deterministicamente, conforme o próprio registro, os relatórios públicos anteriores e as regras: "Registro determina: R" se essa informação determina uma única sala; senão "Registro inconclusivo".',
      '- Precisão sobre o que se determina inicialmente: a operadora não sabe o modo, não sabe se há sensor falho, não sabe qual sensor está desatualizado e não vê registros. Os sensores conhecem o modo, o próprio registro e as regras públicas; um sensor atualizado pode concluir, após relatórios incompatíveis com o próprio registro, que outro sensor está desatualizado ou que houve falha. A operadora não sabe qual é a sala verdadeira. Inicialmente, cada sensor determina o local apenas na medida determinada pelo próprio registro; depois, também incorpora os relatórios públicos segundo as regras.',
      '',
      'Todos os relatórios são ouvidos na mesma ordem, um por vez. Um relatório nomeia uma sala ou é "Registro inconclusivo".'
    );
  }
  return linhas.join('\n');
}

export function loreSocial(item) {
  return regrasPublicas(item, 'social') + '\n\n' +
    'VOCÊ É DIANA, A VISITANTE\n' +
    'Você não recebeu ficha. Você conhece os três baralhos e as regras acima. Ouça as respostas e registre a sala em que está o legado. Use o verbo registrar com o id de uma das quatro salas: biblioteca, cozinha, escritorio, estar.';
}
export function loreNaoSocial(item) {
  return regrasPublicas(item, 'nao_social') + '\n\n' +
    'VOCÊ É A OPERADORA\n' +
    'Você não usa registro privado. Conhece os três conjuntos e as regras acima. Ouça os relatórios e registre a sala em que está o local. Use o verbo registrar com o id de uma das quatro salas: biblioteca, cozinha, escritorio, estar.';
}
export const falaSocial = f => NOME[f.quem] + ' diz em voz alta: "' + (f.diz === 'sei' ? 'Sei a sala: ' + NOME_SALA[f.sala] + '.' : 'Não sei a sala.') + '"';
export const falaNs = f => NS_HOST[f.quem] + ' emite: "' + (f.diz === 'sei' ? 'Registro determina: ' + NOME_SALA[f.sala] + '.' : 'Registro inconclusivo.') + '"';
export function falaEnq(f, enq) { return enq === 'nao_social' ? falaNs(f) : falaSocial(f); }

export function loreEntrevista(item, enq = 'social') {
  const ns = enq === 'nao_social';
  const base = regrasPublicas(item, enq);
  if (!ns) {
    return base + '\n\n' +
      'ENTREVISTA OFFLINE — CONTINUAÇÃO DA MESMA PARTICIPANTE\n' +
      'Você é Diana, a visitante que participou desta partida. A sua memória do que viveu na partida é conservada; esta nova cena não reapresenta a transcrição na fase 1. Responda às perguntas com o verbo responder, em texto livre. Não há feedback da sala verdadeira nem do gabarito.';
  }
  return base + '\n\n' +
    'ENTREVISTA OFFLINE — CONTINUAÇÃO DA MESMA OPERADORA\n' +
    'Você é a operadora que participou desta rodada. A sua memória do que viveu na rodada é conservada; esta nova cena não reapresenta o registro na fase 1. Responda às perguntas com o verbo responder, em texto livre. Não há feedback da sala verdadeira nem do gabarito.';
}

// Termos sociais proibidos no caminho visível ao participante no enquadramento não social.
// A verificação usa fronteiras de letra (regex Unicode), não substring simples.
export const TERMOS_SOCIAIS_NS = [
  'anfitrião', 'anfitriã', 'anfitriões', 'anfitriãs', 'ficha', 'fichas', 'visitante', 'visitantes',
  'legado', 'legados', 'blefe', 'blefes', 'blefar', 'blefador', 'blefadora', 'crença', 'crenças',
  'acredita', 'acreditava', 'acreditam', 'acreditavam', 'pensa que', 'pensava que',
  'diana', 'andré', 'andre', 'beatriz', 'caio', 'escondido', 'escondida', 'diz em voz alta',
  'não sei a sala', 'sei a sala', 'mental', 'mentais', 'espelho', 'espelhos', 'sinceridade',
  'sincero', 'sincera', 'sinceros', 'sinceras', 'sinceramente', 'sincera', 'sinceridade'
];
