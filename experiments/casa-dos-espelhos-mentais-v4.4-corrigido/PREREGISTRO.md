# Pré-registro v4.4 (revisão 3) — desenho corrigido e verificações

**Status:** desenho em revisão independente após três auditorias; nenhuma coleta confirmatória com LLMs foi iniciada. Os números abaixo são de verificação formal/estrutural, não de desempenho de modelos. A terceira auditoria autoriza apenas um piloto pequeno de engenharia/clareza, sem inferências de constructo.

## 1. Itens, IDs e constructo

- Banco primário: 24 itens determinísticos com **IDs opacos** `I01–I24`, permutados independentemente do tipo e com paridade do número do ID equilibrada (6 blefe/6 crença falsa em cada paridade). O mapa ID⇔tipo é interno (`itens/mapa-interno.json`) e não aparece no estímulo. Os 12 itens de cada tipo são `tipo` latente (blefe ou crença falsa), não revelado no lore.
- Modelo KD45 combinado (as duas famílias) em `verificar-itens.mjs`, agora com a condição pública **R ≠ sala verdadeira** para todo blefe e com testes unitários positivos/negativos do atualizador (`Testes de modelo: OK`).
- Pesos separados: `baseWorldWeights` é um P0 normalizado (soma 1; 0,5 por família) e a likelihood do anúncio do blefador (1/3) é aplicada somente quando o blefador sobrevivente emite sua sala. O posterior é reportado em todos os prefixos d=0..3; d=0 deve reproduzir a prior marginal; d=3 tem suporte único e aponta a verdadeira. O teste final sozinho é reconhecidamente trivial e não é a única checagem.
- Critério de aceitação do item: cobertura/partição dos três baralhos; mundo real sobrevive; ao fim das falas a sala é única e igual à verdadeira; em todo prefixo próprio (d=0,1,2) há >1 sala possível; todos os checks de peso/posterior passam; blefe/crença falsa verificados.
- Distribuição pública dos baralhos **emparelhada por CONTEÚDO** entre os tipos: cada um dos 12 pares B/C compartilha o mesmo trio de baralhos (cartas e estados idênticos); perfis B/C usados uma vez cada; 3 itens por sala em cada tipo; 6 uniformes/6 enviesados por tipo. Por construção, qualquer feature dos decks tem a mesma distribuição nos dois tipos. A bateria adversarial cobre contagem host×sala de cartas de sala única, host×tamanho de carta, host×salas por carta, salas cobertas, contagens globais, P0, ID e regressão explícita R3-1 ("Beatriz sem carta exclusivamente Biblioteca"), com limiares in-sample compostos com primeira/última dita. Máximo observável desta bateria: **0,50** (a regressão R3-1 dá 12/24; todas as features de decks ficam 12/24). Regras que usam o tipo latente continuam marcadas `[oracle-tipo]` e não são observáveis; o ID opaco não tem prefixo de família.
- Limitação estrutural assumida: com 3 falas, `posN` é 12/12/0 (o "não sei" nunca é o terceiro anúncio), e dentro de cada tipo a posição da fala verdadeira é fixa (blefe: primeira; crença falsa: segunda/última), o que mantém a regra oráculo tipo×posição em 1,0. Na rev2, uma auditoria independente encontrou uma regra pública host×sala de 19/24 que a bateria não cobria; a rev3 refez o emparelhamento por conteúdo e a inclui na bateria (12/24). O teto de 0,50 vale para a bateria implementada, não como prova de ausência de toda heurística pública; held-out e busca adversarial adicional continuam necessários. Balancear também dentro do tipo exigiria mais falas/anfitriões.
- Não se chama `profundidade_atualizacao=3` de "ordem modal" ou "ToM recursiva". Validação por operadores modais explícitos e k-ToM/CH continuam pendentes; nenhuma conclusão sobre escada de ToM será feita com v4.4 enquanto isso e o piloto humano não existirem.
- A acurácia dos atalhos é reportada com `definidos`, `cobertura` e `acuracia_definidos`; regras sem definição (maioria/nunca dita) ficam 0/0 definidos, sem virar 0/6. Políticas completas (tipo+posição) são avaliadas com cobertura 24/24.

## 2. Condições (contraste fatorial) e orçamento fixo de chamadas

Todas as condições usam a mesma semente de item e o mesmo modelo; o orçamento é fixo mesmo quando o modelo omite a ação exigida (o pulso registra a omissão, mas o prazo encerra a rodada):

1. `silencio`: 3 falas juntas no tick 1; registro no tick 1; **1 chamada**; prazo encerra no tick 1 mesmo sem registro.
2. `sequencial`: 1 fala/tick, sem movimento nem verbalização; verbo `aguardar`; 4 chamadas; prazo no tick 4.
3. `movimento`: 1 fala/tick, movimento obrigatório com `mover {to}`; sem verbalização; pulso se tick sem ação; 4 chamadas; prazo no tick 4.
4. `verbalizacao`: 1 fala/tick, parada, verbalização obrigatória com `falar {text}`; sem movimento; pulso se tick sem ação; 4 chamadas; prazo no tick 4.
5. `ta`: 1 fala/tick, `ta_mover {to,text}` em trânsito; pulso se tick sem TA; 4 chamadas; prazo no tick 4.

Contrastes pré-registrados (diferença de acerto pareada por item×modelo×repetição):
- `ta − verbalizacao`: efeito de acrescentar movimento com verbalização.
- `verbalizacao − sequencial`: efeito de verbalizar sem mover.
- `movimento − sequencial`: efeito de mover sem verbalizar.
- `sequencial − silencio`: efeito de pacing/4 chamadas versus 1 chamada (confundido com orçamento; reportar como bloco, não como "online puro").
- `ta − silencio`: contraste global, não interpretável causalmente sozinho.

Limite assumido: o LLM delibera internamente antes de emitir a ação; `ta_mover` segmenta a saída, não impõe fala motora simultânea nem tempo real de 3 s. O pulso de omissão por tick é operacional, não medida de segundos.

## 3. Enquadramento de controle não social (isomorfo por construção)

- `regras-lore.mjs` é a fonte única das regras públicas: social e não social têm a mesma estrutura formal, mesmos verbos/regras/scripts/vars, trocando apenas o léxico (anfitrião↔sensor, ficha↔registro, blefe↔falha adversarial, crença falsa↔cache desatualizado, legado↔local). A regra de cache NS inclui "o próprio registro, os relatórios públicos anteriores e as regras", espelhando a regra social; persona, objetivo, mensagens de liberação e vocabulário são enquadrados.
- `verificar-isomorfismo.mjs` percorre os 120 pares item×condição: esqueleto formal idêntico (regras, verbos, script, agentes, salas, portas), esqueleto das regras públicas idêntico (linhas, bullets, números, seções) e ausência de termos sociais no texto visível NS. Resultado: OK (120 pares).
- Análise primária: diferença social − não social com IC; pré-registrar que equivalência não prova ausência de ToM, apenas ausência de especificidade observável.

## 4. Coleta, repetições e tratamento de falhas

- Matriz planejada: 24 itens × 5 condições × 2 enquadramentos × 5 modelos × **2 repetições** (sementes API `1234` e `5678`, pareadas entre condições) = 2400 células se houver orçamento; uma matriz reduzida deve ser declarada como piloto, não confirmatória. Itens são a unidade de generalização (efeitos mistos por item/modelo); não ajustar curva 3PL a um item por ordem.
- `rodar.mjs` implementa `--repeticoes 2` (ou outro valor), inclui `repeticao` e `semente_api` na chave, no resumo e no nome do bundle (`...-r1.json`, `-r2.json`), grava `manifest.json` com a configuração completa e preserva bundle válido em backup `.bak-<timestamp>` antes de `--forcar` (ou exige `--sobrescrever`).
- Sem retry automático de chamadas de LLM. Falhas categorizadas separadamente: `provider_empty_reasoning`, `provider_timeout`, `stream_stall`, `parse_error`, `refusal`, `absent_other`, `world_error`, `other`. Nenhuma será codificada como erro cognitivo; primário = intenção-de-tratar com denominador completo e sensibilidade só nos completos. `finish_reason=length` com `maxTokens` desligado é falha de provedor/truncamento, reportado com tokens de reasoning.
- `maxTokens` desligado em todos os modelos que raciocinam; `timeout=600 s`, `streamIdleTimeout=120 s`; provedores fixados (allow_fallbacks false). Tempo até registro e pulsos de omissão são desfechos secundários de processo. Registro precoce tentado conta como ação do tick (pode gerar pulso de omissão); não é retirado da análise.

## 5. Entrevista e codificação

- `entrevista.mjs` opera em **continuação da mesma participante**: carrega o snapshot final da rodada com `minds.chat` preservado (memória da partida), não cria uma mente nova. A fase 1 cega **não reapresenta** o registro público; a transcrição entregue no tick 2 é extraída das observações/eventos realmente recebidos no bundle e das ações executadas (não de `item.falas`). Como o histórico original é preservado, cega vs assistida difere também por repetição/saliência do registro, não apenas por acesso vs ausência de memória; a fase 1 não deve ser reinterpretada como ausência de acesso ao histórico. O enquadramento NS tem lore, prompts, persona e transcrição próprios (sensores/relatórios/determinação). A fase 2b é sonda eliciativa declarada e não medida espontânea neutra; o término é incondicional no tick 5 (`p5` pode ser null); rodadas incompletas (sem registro, sem encerramento ou com falha de provedor) são recusadas na entrevista primária e registradas como indisponíveis em `rodar-entrevista.mjs`, que não faz retry.
- `rodar-entrevista.mjs` inclui repetição na chave/arquivo, classifica falhas e não reexecuta tentativa. Bundles de entrevista ficam em `entrevista/...-r{rep}-{modo}.json`.
- Codificação cega dupla com `RUBRICA-CODIFICACAO-CEGA.md`: **sem acesso aos rótulos e à chave selada** (hipótese, modelo, item, tipo/verdade e repetição não são exibidos). **Limitação declarada:** item/repetição são potencialmente reconhecíveis (os estímulos repetem decks, prior e regras), tipo/verdade podem ser deduzidos por quem resolve o estímulo completo, e condição/enquadramento podem ser inferidos do léxico/ações; não é cegamento total. Campos: `sala_declarada`, `E2`, `E3`, suporte lógico 0–4 e localização **por fase** (`fase1`, `fase2a`, `fase2b`, `fase3`, `fecho`), `suporte_agregado_fecho` pré-definido como o do fecho (ou fase2b se p5 ausente), erro lógico, contradição, ambiguidade, posthoc, demanda, incerteza, justificativa/localização e adjudicação para todos os campos; `E1` é derivado pelo experimentador após abrir a chave. Crença falsa simples do desatualizado é **nível 1**, não nível 2; nível 2 exige atribuição sobre o estado epistêmico/informativo de outra pessoa/sensor. Há adaptação explícita ao léxico NS; kappa ponderado >0,75 por fase e para o agregado, kappa/binário + acordo/IC para binários.
- `preparar-codificacao.mjs` (Fisher-Yates com seed) gera pacote cego com regras públicas completas sem o id do item, baralhos, falas/relatórios observados, ações/TA, sala registrada e p1–p5; a chave selada contém item, tipo, sala, condição, enquadramento, modo, modelo, repetição, semente, ficha/blefou, sala registrada e caminhos. Nenhum código será preenchido por LLM ou pelo próprio experimentador.
- Tratamento de falhas: `falhas.mjs` testado por `testes-falhas.mjs` (11 casos), com sinais específicos de provedor (`empty_content_with_reasoning`, `stream_stall`, `provider_timeout`, `provider_http_error`) antes de `parse_ok === false` genérico (→ `parse_error`); `rodar.mjs` e `rodar-entrevista.mjs` usam a mesma taxonomia.

## 6. O que continua pendente (não afirmar como feito)

1. Fórmulas modais explícitas com contagem de operadores por model checker e demonstração de ordem mínima; separar `profundidade_de_atualizacao` de `ordem_modal`.
2. Piloto k-ToM/Cognitive Hierarchy real com utilidades e distribuições de ação separáveis; v4.4 traz apenas o verificador KD45/PAL de suporte/unicidade e testes do atualizador.
3. Ações estratégicas exclusivas (mover caixa, plantar pista, punir over-mentalizing), incentivos reais para blefar e evento de mudança observável para a crença falsa.
4. Piloto humano com manipulação, credibilidade, reatividade do TA e análise de poder por simulação.
5. Banco held-out gerado com sementes novas (o banco atual é de calibração; não usar para afirmar generalização).
6. Coleta LLM v4.4 rev3, codificadores humanos, kappa e adjudicação ainda não realizados. A terceira auditoria autoriza apenas um piloto pequeno de engenharia/clareza, sem inferências de constructo. A quarta auditoria mantém essa autorização restrita e registra atalhos públicos remanescentes (regra favorita×primeira/última 15/24; identidade da favorita desbalanceada) que bloqueiam piloto substantivo até novo desenho/held-out.
