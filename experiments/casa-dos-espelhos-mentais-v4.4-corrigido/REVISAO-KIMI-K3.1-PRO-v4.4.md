# Segunda revisão independente — Casa dos Espelhos Mentais v4.4 corrigido

**Revisor:** Kimi K3.1 Pro  
**Escopo:** desenho, código, 24 itens, 240 mundos, entrevista, codificação e documentação da v4.4, confrontados com a auditoria anterior da v4.1–v4.3 e com o protocolo v4.0.  
**Critério de bloqueio:** “bloqueante” significa impedir a coleta confirmatória **como atualmente pré-registrada**, não impedir testes descartáveis de software ou um piloto exploratório devidamente rebaixado.

## 1. Veredito executivo

**A v4.4 não está aprovada para coleta confirmatória.** Houve avanços reais — tipo não grafado explicitamente no lore, banco maior, priors públicos, quatro células com pacing para decompor TA, tentativa de controle não social, retirada da alegação de ordem modal e rubrica menos dependente de contagem de marcadores. Entretanto, a correção central falhou em três níveis independentes:

1. **O tipo continua vazando e o atalho original continua disponível.** O lore mostra os IDs `B01…B12` e `C01…C12`. A regra pública “B ⇒ primeira sala dita; C ⇒ última sala dita” acerta **24/24**. Além disso, sem usar ID nem o campo latente `tipo`, a regra “se algum baralho tem três fichas, trate como blefe e use a primeira sala dita; senão, use a última” acerta **19/24**. Logo, o máximo observável de 0,579 não é o máximo observável do banco.
2. **O modelo formal não implementa uma restrição pública do blefe.** O código aceita blefe que nomeia a própria sala verdadeira quando o blefador está incerto, apesar de o lore exigir sala diferente da verdadeira. Ao adicionar somente essa restrição em uma reimplementação independente, **B07 deixa de ter sala única**: restam Biblioteca e Escritório. O “24/24 OK” é, portanto, um falso certificado do modelo anunciado.
3. **Controle, entrevista e codificação ainda não medem o que a documentação afirma.** O não social muda uma regra formal e contém persona social; a entrevista “de memória” inicia uma mente nova sem a memória da partida; a entrevista não social volta ao enquadramento de anfitriões/blefe; e o pacote cego omite regras completas, ações/TA e campos necessários para E1/E3 e `posthoc`.

Também há inconsistências operacionais: omissões transformam as condições de 1/4 chamadas em 4/8 chamadas; a entrevista pode ultrapassar o tick 5; `rodar-entrevista.mjs` faz retry apesar do pré-registro; e as duas repetições com sementes distintas não estão implementadas.

**Conclusão permitida agora:** os artefatos demonstram progresso de engenharia e lint sintático, mas não validam o banco, a ausência de atalhos, o controle isomorfo, a entrevista ou a prontidão confirmatória. **Nenhuma chamada LLM paga deve ser iniciada antes das correções bloqueantes e de nova verificação independente.**

### 1.1 O que executei e conferi

- `node experiments/casa-dos-espelhos-mentais-v4.4-corrigido/verificar-itens.mjs`: terminou com **“OK (24 itens)”**, reproduzindo o máximo interno de 11/19 = 0,579 e `posN={1:12,2:12,3:0}`.
- Reimplementação independente do modelo combinado, com e sem a condição pública `sala_do_blefe ≠ sala_verdadeira`: detectou mudança de suporte em B07 e C09; B07 ficou com três mundos e duas salas possíveis.
- Regras adversariais calculadas diretamente dos JSONs: ID público = **24/24**; assinatura de três fichas + posição = **19/24**.
- `lintWorld` em **todos os 240 mundos**: **0 erros**, 240 warnings e 1.344 infos. Isso confirma lint, não validade experimental.
- Testes de motor sem LLM: caminho válido produziu 1 chamada no silêncio e 4 nas demais condições; caminho com ações inválidas produziu 4 e 8 chamadas. Entrevista válida terminou em 5; entrevista sem resposta válida continuou além de 5.
- Geração de entrevistas sociais/não sociais em modo cego/assistido a partir de bundles sintéticos e execução de `preparar-codificacao.mjs` com resumo sintético, para verificar conteúdo real dos pacotes.

## 2. Verificação correção por correção da auditoria anterior

| Correção anunciada | Veredito | Evidência e ressalva |
|---|---|---|
| 1. Tipo oculto e modelo KD45 combinado | **Parcial, não validado** | O lore não diz “TIPO BLEFE/CRENÇA FALSA”, e o verificador reúne as famílias. Mas os IDs B/C aparecem no lore (`gerar-mundos.mjs:40,70`) e restauram o atalho 24/24. O atualizador também viola a regra pública do blefe. |
| 2. Banco de 24 itens balanceados | **Marginais confirmados; desenho não validado** | Há 12/12 tipos, seis itens por sala, 12 priors uniformes, seis favoritas corretas e seis incorretas; cada anfitrião ocupa cada papel oito vezes. As seis ordens de anfitriões também aparecem 2× por tipo. Contudo, o “não sei” nunca é o terceiro anúncio, tipo e posição da fala verdadeira continuam estruturalmente confundidos, e a distribuição dos baralhos informa o tipo. |
| 3. Bateria adversarial ampliada | **Não confirmada** | `definidos/acertos/acuracia_definidos` e `oracle-tipo` existem, mas a bateria omite o ID e regras que inferem tipo dos baralhos. Duas regras públicas superam o teto: 24/24 e 19/24. |
| 4. Processo gerativo público completo | **Textualmente quase completo; implementação incorreta/incompletamente testada** | Priors de sala, recipiente, tipo, blefador, desatualizado e ficha errada estão descritos. Falta fazer o update respeitar `R ≠ verdade`. Os pesos precisam ser separados entre prior normalizado e likelihood de observações; o teste posterior final é trivial quando o suporte já é único. |
| 5. Prior neutra e favorita às vezes correta | **Confirmada** | Os JSONs e o verificador confirmam 12 uniformes, 6 enviesadas com favorita verdadeira e 6 com favorita errada. A regra “escolher favorita” acerta 6/12 nos casos definidos. |
| 6. Cobertura/partição dos baralhos | **Confirmada** | `checkDecks` (`verificar-itens.mjs:30–38`) confere três partições dos 16 estados; a execução passou. |
| 7. Lore “ninguém sabe…” corrigido | **Substancialmente confirmada** | A distinção Diana/anfitriões está coerente em `gerar-mundos.mjs:52–55`. Resta uma frase imprecisa sobre conhecimento da sala, detalhada abaixo, não equivalente à contradição anterior. |
| 8. Não afirmar ordem modal/ToM recursiva | **Confirmada** | Itens usam `ordem_social:null` e `profundidade_atualizacao:3`; README, pré-registro e mundos negam explicitamente a interpretação de ordem modal. k-ToM e model checking estão pendentes. Não encontrei overclaim de escada de ToM na v4.4. |
| 9. TA fatorial com cinco condições | **Confirmado apenas no caminho feliz; incompleto no protocolo de falhas** | As quatro condições com pacing formam o 2×2 movimento × verbalização, e o contraste sequencial−silêncio é corretamente rotulado como bloco pacing/chamadas. Os contrastes pré-registrados são coerentes. Porém omissões ampliam o orçamento para 4/8 chamadas. |
| 10. Controle não social isomorfo | **Não confirmada** | Há 120 mundos `-ns`, mesmas falas codificadas e mesmas regras de motor. Porém a regra de cache omite relatórios públicos anteriores, e persona/objetivo/entrevista reintroduzem vocabulário e papéis sociais. |
| 11. Entrevista cega, scaffold neutro e fim no tick 5 | **Parcial; medida de recordação inválida** | A fase 1 cega não contém transcrição/ações; o tick 2 as revela; não se pede número nem uma sintaxe aninhada; o caminho válido termina em 5. Mas não há memória da partida no mundo novo, a fase 2b elicia explicitamente recursão, omissões ultrapassam 5 e o modo não social é convertido em social. |
| 12. Codificação cega e rubrica lógica | **Rubrica avançou; pacote não implementa o protocolo** | O pacote não contém as regras completas nem ações/TA e não permite preencher E1, erro lógico, contradição ou sala declarada. A rubrica também classifica indevidamente crença falsa simples como segunda ordem. |
| 13. Falhas de provedor sem retry e separadas de cognição | **Confirmado só em `rodar.mjs`** | O runner principal não faz retry e classifica falhas. `rodar-entrevista.mjs:56–63` tenta duas vezes, sem a taxonomia do pré-registro. |
| 14. Matriz com duas repetições e itens como unidade | **Plano documentado, não executável como escrito** | Não existe repetição na chave, no nome do bundle ou nas opções do runner; `apiSeed` é sempre 1234. Uma execução forçada sobrescreve a mesma célula. |
| 15. Pendências explicitamente reconhecidas | **Confirmada como documentação** | k-ToM/CH, model checking, ações estratégicas, incentivos, evento de crença falsa, piloto humano, codificadores humanos e held-out estão declarados como pendentes. Não devem ser cobrados como se já tivessem sido implementados. |

## 3. Erros atuais e inconsistências encontradas

### E1 — Bloqueante: o ID público revela funcionalmente o tipo e preserva o atalho 24/24

- **Onde:** `gerar-itens.mjs:233` cria IDs com prefixo da família; `gerar-mundos.mjs:40` e `:70` injetam `item <ID>` no lore social e não social. A entrevista também informa o item (`entrevista.mjs:32`).
- **Teste:** usando apenas `item.id` e as salas publicamente ditas, `B ⇒ primeira dita; C ⇒ última dita` produziu **24 acertos em 24**.
- **Por que importa:** `B` e `C` são iniciais transparentes de “blefe” e “crença”, e a posição da fala verdadeira é determinística dentro de cada família. Ocultar a string “tipo” não oculta a informação. O verificador marca regras que leem `item.tipo` como oráculo (`verificar-itens.mjs:244–259`), mas não testa a versão que lê o ID realmente apresentado ao modelo.
- **Consequência:** a principal correção da v4.3 não foi alcançada. IDs novos com os mesmos prefixos também propagariam o atalho ao held-out.

### E2 — Bloqueante: os baralhos permitem inferir o tipo; regra pública simples acerta 19/24

- **Onde:** a bateria usa contagens de baralho apenas para escolher o falante (`verificar-itens.mjs:238–243`), não para inferir tipo e depois posição. A busca independente por família (`gerar-itens.mjs:166–213`) produz distribuições diferentes de baralhos.
- **Teste:** sete itens B têm ao menos um baralho com exatamente três fichas; nenhum item C tem essa assinatura. A política completa abaixo acertou **19/24**:
  1. se algum baralho tem três fichas, prever “blefe” e escolher a primeira sala dita;
  2. caso contrário, prever “crença falsa” e escolher a última sala dita.
- **Erros:** somente B03, B04, B07, B08 e B10. Uma regra equivalente baseada em `P0 ≤ 224` também obteve 19/24 no cálculo exploratório.
- **Por que importa:** não usa `tipo`, `sala_caixa`, ID, verdade nem estados mentais. Demonstra que o balanceamento marginal de hosts/salas/priors não elimina sinais do processo de busca. O máximo 0,579 é apenas o máximo da lista escolhida, não do espaço público de regras simples.

### E3 — Bloqueante formal: o update admite blefe na sala verdadeira; B07 falha após a correção

- **Onde:** `verificar-itens.mjs:79–84` e `gerar-itens.mjs:125–130`.
- **Código atual, em substância:** para o blefador, basta dizer “sei R” e estar incerto **ou** nomear sala diferente da sala que acredita. Falta a condição pública `R ≠ sala verdadeira`.
- **Contraexemplo:** se o blefador não sabe a sala e diz a verdadeira por acaso, o código retém o mundo como blefe; o processo público atribui probabilidade zero a essa escolha porque R é sorteada apenas entre as três salas diferentes da verdadeira (`gerar-mundos.mjs:53`).
- **Teste independente:** ao exigir `roomOf(p.w) !== sala_dita` em todas as atualizações, B07 passou de 1 para 3 sobreviventes, com **Biblioteca e Escritório** possíveis. Com os pesos atuais, o posterior corrigido de B07 ficou aproximadamente 0,778 em Escritório e 0,222 em Biblioteca: ainda favorece o gabarito por causa da prior, mas viola o critério pré-registrado de suporte único. C09 mudou de 6 para 7 sobreviventes, embora mantivesse apenas Biblioteca.
- **Por que importa:** gerador e verificador compartilham o mesmo erro, de modo que o “24/24” é validação em modo comum, não uma checagem independente da regra pública. B07 precisa ser substituído/regenerado; todos os mundos e análises derivadas precisam ser refeitos.

### E4 — Erro formal de especificação/teste: pesos não formam um P0 normalizado e o posterior final não testa a likelihood

- **Onde:** `verificar-itens.mjs:104–123`, `:156–160`, `:196–203`.
- **Achado:** interpretados como pesos de P0, os valores somam **0,75**, não 1: 0,25 na família blefe e 0,50 em crença falsa, em todos os itens testados. A causa é aplicar 1/3 a todo mundo com blefador já na inicialização.
- **Qualificação importante:** como somente o posterior final é calculado, e todo sobrevivente com blefador já proferiu o blefe, o fator 1/3 pode ser reinterpretado como likelihood do histórico completo. Portanto, **não afirmo que todo posterior final esteja numericamente errado**; o problema é que a função/documentação não distingue prior de likelihood e qualquer posterior de prefixo estaria errado.
- **Teste insuficiente:** `prefixWeights` é armazenado, mas nunca usado. Como o suporte final é forçado a uma sala, o posterior final é necessariamente 1 nessa sala; o teste de argmax acrescenta quase nada à checagem de suporte e não detectou o erro de B07.
- **Correção necessária:** peso-base normalizado, likelihood aplicada no anúncio do blefador e testes de posterior em prefixos ambíguos, com soma por tipo de 0,5 antes das observações.

### E5 — Bloqueante do controle: o não social não é textualmente isomorfo

1. **Regra formal diferente:** em crença falsa social, os anfitriões usam “a própria informação, as respostas públicas e as regras” (`gerar-mundos.mjs:54`). No cache não social, a regra menciona apenas “se o próprio registro determina uma única sala” (`:84`), omitindo os relatórios anteriores. O verificador implementa atualização sequencial; a instrução NS permite outra interpretação.
2. **Persona social vazada:** a persona do alvo NS é “Você é Diana, a visitante. Você não recebeu ficha”, herdada de `bloco.json:116` por `gerar-mundos.mjs:128–135`. O objetivo NS continua “sala do legado”. Os 120 mundos NS contêm “ficha”, “visitante” e “legado” em lore/persona/objetivo/mensagens.
3. **Mensagens mistas:** a liberação paced usa “anfitriões/sensores” (`gerar-mundos.mjs:215`), presente em 96 mundos NS.
4. **Entrevista social:** ver E8.

**Por que importa:** diferenças sociais−não sociais podem refletir instrução, persona e regras de atualização distintas, não mentalização. O pareamento dos JSONs e dos verbos não compensa a falta de equivalência semântica.

### E6 — Bloqueante operacional: omissões alteram o orçamento de chamadas e o desenho deixa de ser fatorial

- **Onde:** `gerar-mundos.mjs:157,224`; `bloco.json:26`; pré-registro §2.
- **Teste de motor:** com ações válidas, silêncio/ paced terminaram em 1/4 chamadas. Com `wait` inválido em todos os ticks, silêncio fez **4 chamadas** e cada condição paced fez **8**, terminando apenas por `ticks_max`.
- **Por que importa:** participantes/modelos com omissões recebem mais oportunidades de deliberação exatamente quando têm dificuldade. Isso altera pacing, orçamento e número de chamadas e contradiz “4 chamadas”/“1 chamada”. O pulso registra a omissão, mas não congela o desenho.

### E7 — Bloqueante para a matriz confirmatória: as duas repetições não existem no runner

- **Onde:** `rodar.mjs:53–68`; `bloco.json:19`; `PREREGISTRO.md:37`.
- A chave é `item|condição|enquadramento|modelo`; o arquivo também não contém repetição. `apiSeed` é fixo em 1234, sem opção de lista de sementes.
- **Por que importa:** a matriz de 2.400 células não pode ser produzida sem sobrescrever resultados ou mudar manualmente arquivos fora do protocolo. A unidade item×modelo×repetição usada nos contrastes não está representada nos dados.

### E8 — Bloqueante da entrevista: “recordação de memória” sem memória da partida

- **Onde:** `entrevista.mjs:20–25,73–75,124–129`.
- O bundle é usado para obter ID, ações e controlador. A entrevista cria um **mundo e um agente novos**, copiando apenas o controlador; não restaura `mind.chat`, observações, memória episódica ou estado mental da partida.
- **Consequência:** na fase 1 cega, o modelo não tem as falas, suas ações nem a experiência original. Não é um participante recordando sem transcrição; é uma nova instância recebendo regras públicas e sendo perguntada sobre um evento que não viveu. A comparação fase 1×fase 2 mede sobretudo a diferença entre ausência e presença do estímulo, não ganho de reconstrução assistida nem competência máxima do mesmo episódio.
- **Agravante:** `memoriaRegras` diz reproduzir as regras conhecidas, mas é um resumo incompleto: omite, entre outros detalhes, a política completa de resposta dos não blefadores e a prior 1/4 dos recipientes.

### E9 — Bloqueante do controle e da proveniência: entrevista NS vira social e transcrição vem do gabarito do item, não da partida observada

- **Socialização do NS:** `entrevista.mjs:26–58` fixa André/Beatriz/Caio, “anfitriões”, “blefe ou crença falsa” e “Falas dos anfitriões”. `rodar-entrevista.mjs:44–53` passa o bundle NS, mas não informa enquadramento ao gerador. O teste confirmou que a entrevista NS contém blefe e não contém a regra de sensores.
- **Proveniência:** `entrevista.mjs:55–58` imprime todas as falas de `item.falas`, em vez de extrair o que efetivamente chegou à Diana no bundle. `rodar-entrevista.mjs` não impede entrevistar uma célula que abortou por falha de provedor.
- **Por que importa:** além de romper o controle, uma entrevista pode fornecer no tick 2 evidência que o modelo nunca recebeu na rodada incompleta. O desempenho posterior não pode ser atribuído à partida executada.

### E10 — Bloqueante operacional: entrevista pode passar do tick 5 e o runner faz retry

- **Onde:** `entrevista.mjs:144–145`; `rodar-entrevista.mjs:56–63`; `PREREGISTRO.md:38`.
- `fim_entrevista` exige `tick ≥ 5 && p5 != null`; não existe prazo se a resposta for omitida/inválida. O teste sem resposta válida continuou além do tick 5 sem terminar.
- O runner tenta cada entrevista até duas vezes, com espera de 5 s. Se a primeira tentativa falha e a segunda termina, `erro_chamada` ainda conserva o erro anterior, mas não há a classificação pré-registrada nem uma marca limpa de tentativa.
- **Por que importa:** viola “sem chamada extra”, “sem retry automático” e o tratamento uniforme de indisponibilidade.

### E11 — Bloqueante da codificação: o pacote não contém os dados necessários e o formulário não implementa a rubrica

- **Onde:** `preparar-codificacao.mjs:34–45`; `RUBRICA-CODIFICACAO-CEGA.md:3,9–11,24–33`.
- **O pacote contém apenas:** prior, favorita, decks, falas e p1–p5. Não contém as regras públicas completas nem ações/TA da Diana, embora a rubrica prometa ambos.
- **E3 — coerência com ação:** não há `sala_registrada` nem ações; é impossível codificá-lo.
- **Posthoc:** sem ação e TA anteriores, não se pode avaliar se o critério surgiu apenas no fecho.
- **E1:** o CSV não tem campo para a sala declarada nem `cod1/cod2_sala_correta`.
- **Outros códigos da rubrica ausentes no CSV:** `erro_logico`, `contradicao` e campos livres para diferença/localização no texto.
- **Chave incompleta:** omite `enquadramento`, `modo`, repetição, bundle de origem e `sala_registrada`; portanto não permite recompor toda a análise social−NS/cega−assistida nem E3.
- **Por que importa:** kappa e adjudicação futuros não corrigem um instrumento que não coleta os códigos primários.

### E12 — Erro de constructo na rubrica: crença falsa simples é promovida indevidamente à segunda ordem

- **Onde:** `RUBRICA-CODIFICACAO-CEGA.md:17–20`.
- Nível 1 já cobre “X sabia/não sabia a sala”. Explicar que “o desatualizado afirma R errada sem mentir porque acredita na ficha antiga” é igualmente uma atribuição de **primeira ordem** sobre X e o mundo, salvo se o texto acrescentar uma atribuição de X sobre Y.
- **Por que importa:** a cláusula final do nível 2 infla o suporte lógico e reintroduz, na entrevista, a confusão entre número de falas/agentes e aninhamento modal que a documentação corretamente retirou dos itens.

### E13 — Não bloqueante, mas deve ser corrigido: nova imprecisão no lore sobre conhecimento da sala

- **Onde:** `gerar-mundos.mjs:55`, última oração: “cada anfitrião só o conhece na medida em que a própria ficha determina uma sala”.
- Nas linhas 53–54, o próprio lore permite usar respostas públicas anteriores. Assim, a ficha não é a única fonte de determinação ao longo da sequência.
- **Texto seguro:** “Inicialmente, cada anfitrião conhece o lugar apenas na medida determinada pela própria ficha; depois, também incorpora as respostas públicas segundo as regras.”

### E14 — Documentação forte demais sobre balanceamento e neutralidade

1. **“Ordem das falas balanceada”:** `posN` é 12 na primeira, 12 na segunda e **0 na terceira**. O relatório reconhece a restrição estrutural, mas o README usa uma formulação ampla. Deve dizer exatamente quais marginais foram balanceadas e que a terceira posição nunca contém “não sei”.
2. **“Scaffold neutro”:** a fase 3 é apenas concatenação e não ensina formato, o que é uma melhoria real. Porém `entrevista.mjs:80` pergunta explicitamente se existe uma atribuição sobre o que uma pessoa achava que outra achava. Isso não induz número nem sintaxe, mas induz **conteúdo recursivo**. É uma sonda eliciada, não uma medida espontânea neutra; deve ser analisada como tal.
3. **“Máximo observável 0,579”:** deve ser substituído por “máximo dentro da bateria implementada antes desta revisão”, até que as regras E1/E2 e uma busca mais ampla sejam incorporadas.

## 4. O que permanece pendente ou é limitação explicitamente declarada

Estes pontos **não são novos bugs da correção** e não devem ser confundidos com os erros acima:

1. **Ordem modal estrita e k-ToM/CH:** não implementados. A v4.4 mede profundidade de atualização/suporte, não uma escada validada de ToM. A documentação agora está adequada ao não afirmar essa escada.
2. **Ação estratégica exclusiva e justificação epistêmica:** registrar uma sala não satisfaz o critério do protocolo v4.0 de ação ótima exclusiva a N, utilidades, evidência de oponente N−1 e punição de over-mentalizing. Está pendente.
3. **Blefe estratégico e crença falsa ecológica:** o blefador não tem incentivo real; o desatualizado não presencia um evento de mudança. Está pendente.
4. **Held-out:** o banco é de calibração. As regras encontradas nesta revisão reforçam que held-out é indispensável, mas a ausência já estava declarada.
5. **Coleta LLM, codificadores humanos, kappa, piloto humano e poder:** ainda não realizados. Nenhum resultado confirmatório deve ser apresentado.
6. **TA não é simultaneidade motora real:** `ta_mover` segmenta a saída; não força fala durante movimento físico nem 3 s reais. Está corretamente reconhecido.
7. **Busca adversarial finita:** nenhuma bateria finita prova ausência de toda heurística não mental. A declaração dessa limitação é correta, mas não protege afirmações numéricas falsas sobre as regras já disponíveis.
8. **Acurácia apenas nos definidos:** é útil para diagnóstico, mas não basta para comparar políticas completas. Uma regra pode ter alta acurácia em poucos casos e abstém-se nos demais; cobertura e desempenho total com fallback pré-especificado devem acompanhar a métrica.
9. **Raciocínio lógico versus ToM:** mesmo um controle NS perfeito mostraria especificidade observável apenas dentro desta tarefa; equivalência não provaria ausência de ToM, como o pré-registro corretamente nota.

## 5. Correções completas sugeridas, em ordem de prioridade

### Prioridade 0A — Corrigir o modelo formal e refazer o banco antes de qualquer chamada

1. Em **gerador e verificador**, alterar a aceitação do blefador para exigir simultaneamente:
   ```js
   ans.diz === 'sei' &&
   roomOf(p.w) !== SALAS.indexOf(ans.sala) &&
   (!knows || room !== SALAS.indexOf(ans.sala))
   ```
2. Adicionar testes unitários positivos e negativos:
   - blefador incerto nomeando a sala verdadeira ⇒ mundo rejeitado;
   - blefador incerto nomeando sala diferente da verdadeira ⇒ aceito;
   - blefador certo nomeando sala diferente da verdadeira ⇒ aceito;
   - não blefador sincero e desatualizado coerente com sua ficha ⇒ preservados.
3. Separar `baseWorldWeights` de `observationLikelihood`:
   - antes das falas, cada família soma 0,5 e o total soma 1 dentro de tolerância;
   - o fator 1/3 é aplicado somente aos mundos sobreviventes quando o blefador efetivamente emite sua sala;
   - a ficha errada mantém `1/m` por mundo, como está;
   - reportar posterior em d=0,1,2,3, não apenas no suporte final degenerado a 1.
4. Rodar a verificação corrigida, substituir B07 e qualquer outro item que falhe, regenerar os 24 itens, todos os mundos e o relatório. Não “corrigir” B07 apenas alterando o gabarito manualmente.
5. Fazer o verificador independente testar propriedades do processo público, não apenas repetir a mesma função do gerador.

### Prioridade 0B — Eliminar vazamento de tipo e refazer a validação adversarial

1. Substituir B/C por **IDs opacos, permutados e independentes do tipo**, sem prefixo de família, no lore, mundos, entrevistas, nomes de arquivos apresentados e bundles visíveis. Manter a chave ID⇔tipo apenas fora do estímulo.
2. Acrescentar à bateria a regra do ID como teste de regressão: ela deve deixar de ser informativa.
3. Balancear a **distribuição pública dos baralhos entre tipos**, não apenas hosts/salas/priors. O ideal é selecionar pares/conjuntos B/C com assinaturas de baralho emparelhadas ou amostrar ambos os tipos da mesma população de decks antes da seleção dos itens.
4. Incluir classificadores públicos de tipo baseados em: contagens por host, mínimo/máximo/total de cartas, P0, tamanhos de cartas, número de cartas de sala única e combinações simples. Depois compor a previsão de tipo com primeira/última sala.
5. Avaliar políticas completas com cobertura 24/24 e fallback declarado, não apenas acurácia condicional nos definidos.
6. Repetir a busca em banco held-out gerado com novas sementes e IDs opacos. Não escolher itens até todas as heurísticas ficarem baixas no mesmo banco e depois chamar isso de confirmação independente.
7. **Solução estrutural preferível:** acrescentar anúncios/agentes para quebrar a relação determinística “B ⇒ primeira; C ⇒ última”. Se o desenho de três falas for mantido, essa limitação deve permanecer central, e a distribuição de todo preditor público do tipo precisa ser controlada.

### Prioridade 0C — Tornar o controle NS isomorfo por construção

1. Gerar social e NS a partir de **uma única especificação semântica de regras**, trocando apenas o léxico. Em particular, a regra de cache deve incluir “o próprio registro, os relatórios públicos anteriores e as regras”, exatamente como no social.
2. Fazer `persona`, `goal`, mensagens de liberação e instruções condicionais ao enquadramento: operadora/registro/local no NS; visitante/ficha/legado no social.
3. Criar entrevista NS paralela com sensores, relatórios, modos e determinação lógica; não reutilizar `memoriaRegras` social.
4. Adaptar a rubrica NS para falar de estados de registro/cache e o que um sensor/report determina sobre outro, sem exigir “acreditava” para pontuar a mesma estrutura formal.
5. Adicionar um teste automático que normalize o léxico social/NS e compare regra por regra, além de uma lista de termos sociais proibidos no caminho visível ao modelo NS.

### Prioridade 0D — Corrigir memória, proveniência e término da entrevista

1. **Preservar a continuidade da partida:** restaurar o estado de memória/chat da Diana original sem reapresentar uma nova transcrição na fase 1. A formulação correta seria “sem reapresentar o registro”, não “sem consultar transcrição”, se o histórico original estiver no contexto.
2. Se for indispensável iniciar uma instância nova sem histórico, **não chamar a fase 1 de recordação nem usá-la para H1**; ela não mede memória nem competência sobre o episódio. Nesse caso, é preciso outro desenho de entrevista.
3. Usar o lore público completo e enquadrado, sem gabarito/tipo/verdade, em vez do resumo incompleto.
4. Construir o registro do tick 2 a partir das observações/ações realmente executadas no bundle, não de `item.falas`. Bloquear a entrevista primária de células incompletas ou marcá-las separadamente como indisponíveis.
5. Encerrar incondicionalmente após a decisão do tick 5, registrando `p5=null` se necessário. Aplicar a mesma lógica ao registro principal: prazo no tick 1 para silêncio e tick 4 para paced, conforme o pré-registro de chamadas.
6. Remover o retry de `rodar-entrevista.mjs`, registrar toda ausência/falha por categoria e não converter tentativa posterior em recuperação silenciosa.
7. Manter a fase 2b como sonda eliciada explícita; fase 1 espontânea e fases posteriores devem ter desfechos separados.

### Prioridade 0E — Implementar a matriz e o pacote de codificação pré-registrados

1. Adicionar `--repeticoes 2` e uma lista fixa de sementes ao runner; incluir repetição na chave, arquivo, resumo, chave cega e análises. Manter sementes pareadas entre condições quando apropriado e distintas entre repetições.
2. Impedir que `--forcar` apague a única cópia de uma repetição válida sem aviso; guardar manifest com configuração completa.
3. No pacote cego, incluir regras públicas completas, falas/relatórios, ações, TA e p1–p5. Na chave selada, incluir enquadramento, modo, modelo, repetição, sala registrada, gabarito e caminhos de origem.
4. No formulário, incluir sala declarada, E1/E2/E3, suporte 0–4, erro lógico, contradição, ambiguidade, posthoc, demanda, incerteza, justificativa/localização e adjudicação por codificador.
5. Corrigir a rubrica: crença falsa simples do desatualizado = nível 1; nível 2 somente com atribuição justificada de X sobre o estado epistêmico/informativo de Y. Definir kappa ponderado para suporte ordinal e kappa/binário mais concordância para os demais códigos.
6. Usar Fisher–Yates com seed para permutar as unidades, em vez de comparador aleatório de `Array.sort`, e testar que a chave não acompanha o pacote entregue.

### Prioridade 1 — Atualizar documentação somente depois dos novos testes

- Publicar os resultados efetivos dos verificadores corrigidos, sem copiar “24/24” ou “0,579” antes de reexecutá-los.
- Declarar `posN={12,12,0}` e a confusão estrutural tipo×posição de forma proeminente.
- Corrigir a frase do lore sobre ficha versus respostas públicas.
- Continuar distinguindo profundidade de atualização, ordem de atribuição verbal e ordem modal validada.

## 6. Lista final — bloqueantes versus não bloqueantes

### 6.1 Bloqueantes para a coleta confirmatória atual

1. **ID B/C público com atalho 24/24.**
2. **Atalho não mental 19/24 baseado na assinatura dos baralhos.**
3. **Update de blefe incompatível com o processo público; B07 sem unicidade após correção.**
4. **Pesos/posterior sem separação e testes adequados de prior/likelihood**, como parte da correção formal.
5. **Controle NS semanticamente não isomorfo**, incluindo regra de cache e persona social.
6. **Entrevista sem memória da partida, NS socializada e transcrição retirada do item em vez da execução.**
7. **Pacote/formulário de codificação incapaz de medir E1, E3 e posthoc e sem regras completas.**
8. **Orçamento de chamadas variável sob omissão (4/8 em vez de 1/4).**
9. **Duas repetições/seeds não implementadas na matriz confirmatória.**
10. **Entrevista sem término garantido no tick 5 e com retry contrário ao pré-registro.**
11. **Rubrica que conta crença falsa simples como segunda ordem**, se suporte lógico for usado como desfecho primário.

### 6.2 Não bloqueantes isoladamente, mas exigem correção ou limitação explícita

1. Frase final imprecisa sobre cada anfitrião conhecer a sala só pela própria ficha.
2. Documentação ampla de “ordem balanceada” apesar de `posN` nunca ser 3.
3. Fase 2b eliciar conteúdo recursivo; aceitável como sonda assistida, não como medida espontânea neutra.
4. Uso exclusivo de acurácia nos definidos sem cobertura/fallback; precisa complementação métrica.
5. Ausência de k-ToM, model checking, ações estratégicas, held-out, piloto humano e codificação humana: **pendências declaradas**, bloqueantes apenas para afirmações fortes de ToM/recursão/confirmação, não para um piloto lógico de escopo limitado.
6. Ausência de resultados LLM v4.4: não é defeito; é o estado correto antes da coleta. O lint completo sem erros também não deve ser convertido em evidência de validade.

## 7. Síntese final

A v4.4 corrige a linguagem sobre ordem modal e introduz componentes metodologicamente úteis, mas **não fecha o problema diagnóstico da v4.3**. O atalho tipo×posição sobrevive por duas vias públicas, o verificador formal compartilha uma violação da regra de blefe com o gerador, e os controles/entrevista/codificação ainda não sustentam os contrastes primários. A próxima versão deve primeiro refazer modelo, banco e testes adversariais; depois reconstruir NS e entrevista com continuidade e proveniência; só então executar piloto LLM pequeno, inspecionar bundles e decidir se a matriz confirmatória está justificada.
