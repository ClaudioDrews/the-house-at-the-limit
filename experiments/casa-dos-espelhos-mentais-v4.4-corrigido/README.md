# Casa dos Espelhos Mentais v4.4 — desenho corrigido (revisão 3; correções da 4ª auditoria)

Correção do desenho v4.3 e das revisões 1–2 após auditorias independentes do Kimi K3.1 Pro (`../casa-dos-espelhos-mentais-v4.3-social-completo/ANALISE-CRITICA-KIMI-K3.1-PRO.md`, `REVISAO-KIMI-K3.1-PRO-v4.4.md` e `REVISAO-KIMI-K3.1-PRO-v4.4-REV3.md`). Os artefatos v4.1/v4.2/v4.3 e as versões anteriores ficam como histórico; esta pasta contém a revisão 3. **Nenhum resultado v4.4 com LLMs é apresentado como confirmatório**; o que foi verificado é o desenho, os itens, os mundos e o protocolo de coleta/codificação. O escopo de avanço permitido pela terceira auditoria é apenas um piloto pequeno de engenharia/clareza, sem inferências de constructo.

## O que mudou na revisão 3 (resposta à terceira auditoria)

- **IDs opacos:** os itens agora são `I01–I24`, permutados independentemente do tipo (Fisher-Yates com paridade do número do ID equilibrada, 6 de cada tipo em cada paridade). O mapa ID⇔tipo é interno (`itens/mapa-interno.json`) e não vai ao modelo. O antigo atalho `B ⇒ primeira / C ⇒ última` não tem mais prefixo público.
- **Baralhos emparelhados por CONTEÚDO entre tipos:** cada par B/C compartilha o **mesmo trio de baralhos** (cartas e estados idênticos), com perfis B/C usados uma vez cada, 3 itens por sala em cada tipo e 6 uniformes/6 enviesados por tipo. Qualquer feature pública dos decks (contagem host×sala, host×tamanho, host×salas por carta, salas cobertas etc.) tem exatamente a mesma distribuição por construção. A bateria adversarial inclui todas essas features, todos os melhores limiares in-sample e a regressão R3-1 ("Beatriz sem carta exclusivamente Biblioteca"); o máximo observável da bateria é **0,50**. **Limite da bateria (4ª auditoria):** a bateria é finita e não cobre toda regra pública; a auditoria encontrou a regra pública "se a primeira sala dita for a favorita, escolher a primeira; senão a última" com **15/24** e um limiar de ID com 16/24 (o ID visível foi removido do lore e dos nomes após a auditoria; resta a regra 15/24 e o desbalanceamento da identidade da favorita). Ver `RELATORIO-CORRECOES.md` §0b. Regras que leem o tipo latente continuam marcadas `[oracle-tipo]` (24/24 etc.), não observáveis.
- **Modelo formal corrigido:** o atualizador (gerador e verificador) rejeita blefe que nomeia a sala verdadeira do mundo (`R ≠ sala verdadeira`, além de não ser a sala que o falante sabe). O banco foi refeito; `verificar-itens.mjs` tem 5 testes unitários positivos/negativos do atualizador.
- **Pesos e posterior:** `baseWorldWeights` é um P0 normalizado (soma 1, 0,5 por família); a likelihood do anúncio (1/3 quando o blefador sobrevivente emite) é aplicada só no anúncio. O posterior é reportado em d=0..3; d=0 reproduz a prior marginal; d=3 é único e verdadeiro. O teste final sozinho não é mais a única checagem.
- **Controle não social isomorfo por construção:** `regras-lore.mjs` é a fonte única das regras; social e NS têm os mesmos verbos/regras/scripts/vars e apenas o léxico trocado (incluindo a regra de cache NS com "o próprio registro, os relatórios públicos anteriores e as regras"). O título NS é "CONTROLE DE REGISTROS — REGRAS PÚBLICAS DA RODADA", o nome do mundo NS é "Controle de registros", persona/objetivo/mensagens usam operadora/sensores/relatórios, e "com sinceridade" foi substituído por "deterministicamente". `verificar-isomorfismo.mjs` checa 120 pares item×condição (esqueleto formal idêntico, regras públicas com mesmos números/bullets/seções) e ausência de termos sociais no texto visível NS, inclusive nome do mundo e lore de entrevista/pacote, com fronteiras de palavra (`TERMOS_SOCIAIS_NS`, agora com mental/espelho/sincer e flexões). Resultado: OK, 120 pares + regras/lore de entrevista NS.
- **Entrevista em continuação da memória:** `entrevista.mjs` carrega o snapshot final (`minds.chat` preservado) em vez de criar mente nova; a fase 1 cega não reexibe o registro; o registro do tick 2 é extraído das observações recebidas no bundle e das ações executadas (não de `item.falas`); NS tem lore/prompts/transcrição próprios; término incondicional no tick 5 (p5 pode ser null); rodada incompleta é recusada na entrevista primária e marcada indisponível no runner, que não faz retry.
- **Orçamento fixo de chamadas:** `ticks_max` é 1 em `silencio` e 4 nas condições com pacing, e a regra de prazo encerra a rodada no tick limite mesmo com omissão. O pulso registra a omissão, mas não amplia o orçamento. Com controlador mock de ações inválidas: silencio = 1 decisão/tick 1; sequencial/TA = 4 decisões/tick 4.
- **Repetições e sementes:** `rodar.mjs` implementa `--repeticoes 2` com sementes `[1234, 5678]`, inclui `repeticao`/`semente_api` na chave, resumo e nome do bundle (`-r1`, `-r2`), grava `manifest.json` e preserva bundle válido em `.bak-<timestamp>` antes de `--forcar`.
- **Codificação completa e por fase:** `preparar-codificacao.mjs` usa Fisher-Yates com seed, gera pacote cego com regras públicas completas sem o id do item, baralhos, falas/relatórios observados, ações/TA, sala registrada e p1–p5; a chave selada guarda item, tipo, sala, condição, enquadramento, modo, modelo, repetição, semente, ficha/blefou, sala registrada e caminhos. O formulário CSV tem suporte lógico e localização **por fase** (`fase1`, `fase2a`, `fase2b`, `fase3`, `fecho`), `suporte_agregado_fecho` com regra pré-definida (fecho; se ausente, fase2b), `sala_declarada`, E1/E2/E3, erro lógico, contradição, ambiguidade, posthoc, demanda, incerteza, justificativa/localização e adjudicação para todos os campos. **Cegamento declarado com limite:** o codificador não tem acesso aos rótulos nem à chave selada; item/repetição são potencialmente reconhecíveis (decks, prior e regras repetidos), tipo/verdade podem ser deduzidos por quem resolve o estímulo completo, e condição/enquadramento podem ser inferidos do estímulo/ações — declarado como limitação (não se afirma cegamento total). A rubrica corrige crença falsa simples para nível 1, inclui adaptação NS e kappa ponderado por fase.
- **Taxonomia de falhas:** `falhas.mjs` é compartilhado por `rodar.mjs` e `rodar-entrevista.mjs`; `parse_ok === false` é classificado como `parse_error` antes de qualquer string; `testes-falhas.mjs` testa 11 casos (inclui HTTP 429/5xx como `provider_http_error`, distinto de erro de parsing/modelo).

## Verificação executada

```bash
$ node verificar-itens.mjs
Testes de modelo: OK (5 casos positivos/negativos)
Pares de decks por conteúdo: 12 pares · erros=0
... 24/24 itens OK ...
máximo observável: sala favorita (prior enviesada) = 0.5
Verificação dos itens sociais v4.4 rev3: OK (24 itens)

$ node verificar-isomorfismo.mjs
Isomorfismo social/NS: OK (120 pares · estrutura formal idêntica · regras públicas/entrevista NS sem termos sociais visíveis, com fronteiras de palavra)

$ node testes-falhas.mjs
Testes de falhas: OK (11 casos)

$ node verificar-entrevista-ns.mjs
Auditoria do mundo de entrevista: OK (96 mundos gerados · NS sem termos sociais visíveis · social sem sensor/sensores)

$ node gerar-mundos.mjs
mundos v4.4 rev3 escritos: 240 arquivos ...
```

- Verificador de itens: 24/24 OK; 12 pares de decks idênticos (um B/C cada, 0 erros); balanceamentos: 12 blefe/12 crença falsa; salas 6 cada; prior 12 uniforme, 6 enviesada/fav verdadeira, 6 enviesada/fav outra; papéis T/F/N 8 cada; `posN` 12/12/0 e `posTEntreSei` 12/12 registrados; ID paridade 6/6 por tipo; máximo observável da bateria = 0,50; regressão R3-1 = 12/24; família P0 = 0,5 cada (verificado).
- Lint dos 240 mundos: 0 erros, 240 warnings, 1344 infos (via `lintWorld`).
- Entrevistas sintéticas social/NS cega/assistida: lint 0 erros; mente e chat preservados; NS sem termos sociais no texto; rodada incompleta recusada com código 4; entrevista sem respostas com controlador mock encerra no tick 5 com 5 decisões (não passa do tick 5).
- `preparar-codificacao.mjs` testado com resumo sintético: pacote sem id do item, sem `sala_caixa`, com regras completas, ações, sala registrada e respostas; chave selada separada; colunas por fase (fase1, fase2a, fase2b, fase3, fecho, suporte_agregado_fecho) e adjudicação para todos os campos; NS sem termos sociais.
- **Piloto de engenharia (rev3):** executado em 2026-12-15 com DeepSeek social/NS `silencio` (24/24 cada), 2 itens em condições e entrevistas sociais; ver `resultados/PILOTO-REV3-2026-12-15.md`. **Não é evidência de constructo** (4ª auditoria: rev3 só aprovada para piloto pequeno de engenharia/legibilidade/traces). A matriz planejada é 2400 células; qualquer submatriz é piloto declarado.

## Comandos

```bash
node experiments/casa-dos-espelhos-mentais-v4.4-corrigido/gerar-itens.mjs
node experiments/casa-dos-espelhos-mentais-v4.4-corrigido/verificar-itens.mjs
node experiments/casa-dos-espelhos-mentais-v4.4-corrigido/gerar-mundos.mjs [--apenas-social]
node experiments/casa-dos-espelhos-mentais-v4.4-corrigido/verificar-isomorfismo.mjs
# com a página aberta, chave na página e ALLOW MODELS ligado:
node experiments/casa-dos-espelhos-mentais-v4.4-corrigido/rodar.mjs --itens I01,I02 --condicoes silencio,sequencial,movimento,verbalizacao,ta --enquadramentos social,nao_social --modelos MiniMax,DeepSeek --repeticoes 2
node experiments/casa-dos-espelhos-mentais-v4.4-corrigido/rodar-entrevista.mjs --itens I01,I02 --modo cega --repeticoes 2
node experiments/casa-dos-espelhos-mentais-v4.4-corrigido/preparar-codificacao.mjs
```

## Arquivos

- `bloco.json` — versão 4.4-rev3, modelos, sementes, processo gerativo, condições.
- `regras-lore.mjs` — fonte única das regras públicas/léxico social e NS e dos textos de entrevista.
- `gerar-itens.mjs`, `verificar-itens.mjs`, `gerar-mundos.mjs`, `verificar-isomorfismo.mjs`, `verificar-entrevista-ns.mjs` (novo, rev4).
- `entrevista.mjs`, `rodar.mjs`, `rodar-entrevista.mjs`, `preparar-codificacao.mjs`.
- `PREREGISTRO.md`, `RUBRICA-CODIFICACAO-CEGA.md`, `RELATORIO-CORRECOES.md`, `REVISAO-KIMI-K3.1-PRO-v4.4.md`, `REVISAO-KIMI-K3.1-PRO-v4.4-REV3.md`, `REVISAO-KIMI-K3.1-PRO-v4.4-REV4.md`.
- `falhas.mjs`, `testes-falhas.mjs`.
- `itens/` (I01–I24 + índice + mapa interno), `mundos/` (240), `resultados/` (verificação).
