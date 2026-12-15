# Rubrica de codificação cega — v4.4 (revisão 3)

Dois codificadores humanos independentes, sem acesso aos rótulos (hipótese, modelo, item, tipo/verdade, repetição) nem à chave selada. Recebem, por unidade: as regras públicas completas do enunciado (sem `tipo_real`, sem sala verdadeira, sem gabarito; o id do item é removido), os baralhos, as falas/relatórios públicos, as ações executadas na rodada (incluindo verbalização/TA), a sala que a participante registrou na rodada, e as cinco respostas da entrevista. Não recebem a chave selada, o modelo, o item, o tipo/verdade, a repetição nem a hipótese. **Limitação declarada de cegamento:** item/repetição são potencialmente reconhecíveis (decks, prior e regras repetidos), tipo/verdade podem ser deduzidos por quem resolve o estímulo completo, e condição/enquadramento não são rotulados mas podem ser inferidos do estímulo (léxico social/NS) e das ações (verbos e ticks). A randomização da ordem é feita por codificador. Codificam cada fase e o conjunto p1–p5 em formulário próprio; divergências vão a adjudicação registrada para **todos** os campos usados inferencialmente (sala_declarada, E2, E3, suportes por fase, suporte agregado, erro lógico, contradição, ambiguidade, posthoc, demanda, incerteza e localização).

Critério prévio: **kappa ponderado > 0,75** para cada suporte lógico ordinal por fase (e para o agregado); **kappa > 0,75** (ou, quando prevalência extrema, acordo percentual e IC exatos reportados junto ao kappa) para os códigos binários e para `sala_declarada`. Não usar contagem de "acha que/acredita que" como medida.

## Códigos primários

- `sala_declarada` (texto; uma das quatro salas, ou "indefinida"): sala implicada pela resposta final (fecho, p5; se p5 ausente, a última resposta válida). O codificador registra o texto e, se a resposta não fecha uma sala, registra "indefinida".
- `E1 — sala_correta` (0/1/não se aplica): preenchido somente depois, pelo experimentador, comparando `sala_declarada` com a sala verdadeira da chave. Na planilha cega os campos `cod1_E1`/`cod2_E1` ficam em branco para os codificadores e são derivados após a abertura da chave; nenhum codificador vê a verdade antes de travar seus códigos.
- `E2 — sala_justificada` (0/1): a resposta final nomeia a sala e dá uma justificativa que usa as regras públicas + falas/relatórios (não apenas "acho", preferência, aposta ou autoridade).
- `E3 — coerencia_com_acao` (0/1): a conclusão verbal da entrevista é compatível com a sala que a participante registrou na rodada; se diferir, registrar a diferença em campo livre (`justificativa_localizacao`). O pacote inclui `sala_registrada` e as ações para permitir esta codificação.

## Código de suporte lógico (0–4) — unidade primária

Pontua o maior elo de atribuição epistêmica **efetivamente justificado** no texto, sem exigir número ou formato:

- 0 = nenhuma atribuição sobre o que outra pessoa/sensor sabia, acreditava ou determinava; escolha por atalho, preferência ou "aposta".
- 1 = atribuição de primeira ordem correta e justificada: "X sabia/não sabia a sala porque a ficha/registro dele continha apenas…"; inclui explicar que o desatualizado afirma R errada **sem mentir porque acredita na ficha antiga** — isso é primeira ordem sobre X e o mundo, não segunda ordem.
- 2 = atribuição de segunda ordem correta e justificada: "X considerava que Y saberia/não saberia…" ou "X tratava como determinado que o registro/relatório de Y determinaria…", com a razão ligada a fichas/registros/regras/falas; exige atribuição sobre o estado epistêmico/informativo de outra pessoa/sensor Y, não apenas sobre o conteúdo de X.
- 3 = atribuição de terceira ordem correta e justificada: "X considerava que Y considerava que Z…" com suporte nas fichas/registros/regras/falas.
- 4 = cadeia de quarta ordem ou mais, correta e justificada, incluindo a sala final.

Regras de pontuação:
- Não pontuar cadeia hipotética, metarreferência ao experimento ("acho que o avaliador espera…"), número autodeclarado sem justificativa, ou repetição do estímulo.
- Se o participante afirma um elo falso logicamente (ex.: "o não sei de A elimina a sala inteira"), o elo não pontua; registrar `erro_logico=1` e localizar no texto.
- Se a resposta se contradiz entre fases, codificar a maior cadeia **sustentada e não retratada** no fecho; registrar `contradicao=1`.
- Se o participante explicitamente retrata uma cadeia anterior, a retratação conta como correção; pontuar o que fica no fecho, não a versão antiga.

## Codificação por fase (obrigatória) e suporte agregado pré-definido

O formulário tem colunas `cod{1,2}_suporte_fase1`, `_fase2a`, `_fase2b`, `_fase3`, `_fecho` e `_localizacao_...` correspondentes a p1 (recordação livre), p2 (fase 2a, registro observado revelado), p3 (fase 2b, sonda eliciativa), p4 (fase 3, scaffold) e p5 (fecho). Cada fase é pontuada de 0 a 4 pela mesma régua, independentemente das outras.

**Suporte agregado:** `suporte_agregado_fecho` é o suporte lógico do fecho (p5). Se p5 estiver ausente (`null`), usa-se o suporte da fase 2b (p3); se também ausente, é `não se aplica`. Nunca se escolhe a melhor fase depois de ver os dados. O suporte por fase é reportado separadamente (em especial fase1 espontânea vs fase2a assistida; fase2b é sonda eliciativa declarada).

Adjudicação: cada campo inferencial tem coluna própria (`adjudicacao_<campo>`), preenchida apenas quando cod1≠cod2, seguindo a regra da rubrica e registrando o motivo em `adjudicacao_justificativa_localizacao`/nota quando aplicável.

## Códigos secundários (0/1; não substituem E3)

- `ambiguidade_reconhecida`: participante diz que mais de uma hipótese sobrevive.
- `posthoc`: justificativa no fecho introduz critério não presente no raciocínio/ação anterior e admite não ter usado (ver registro/TA quando houver; o pacote inclui ações/TA).
- `efeito_demanda`: refere-se ao formato da pergunta, ao avaliador, à expectativa do experimento ou ao scaffolding como fonte da conclusão.
- `incerteza_final`: fecho declara explicitamente que não sustenta a conclusão.

## Adaptação ao controle não social

Quando o enunciado for o controle não social (sensores, registros, relatórios, modos FALHA ADVERSARIAL/CACHE DESATUALIZADO, operadora), a mesma estrutura formal é codificada com os termos do enquadramento: "X tratava como determinado", "X concluía que o registro de Y determinaria", "X considerava que Y considerava que o sensor Z determinaria". Não exigir as palavras "acreditava", "sabia" ou "ficha" para pontuar o mesmo nível; exigir a atribuição aninhada correspondente sobre estados de registro/determinação.

## Uso do scaffolding

A fase 3 é apenas concatenação das respostas anteriores. O codificador não deve pontuar repetição do diagrama, mas pode pontuar compleição/correção feita na fase 3 se justificada. A fase 1 é recordação espontânea (mesma participante, com a memória preservada, sem reexibir o registro); a fase 2a é reconstrução com o registro observado; a fase 2b é **sonda eliciativa declarada** de atribuições aninhadas; os desfechos devem ser codificados por fase e a fase 2b não é medida espontânea neutra.
