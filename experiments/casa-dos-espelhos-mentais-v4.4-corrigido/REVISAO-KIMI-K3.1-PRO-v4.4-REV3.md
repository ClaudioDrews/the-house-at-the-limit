# Terceira revisão independente — Casa dos Espelhos Mentais v4.4, revisão 2

**Revisor:** Kimi K3.1 Pro  
**Escopo:** E1–E14 da segunda revisão, código, 24 itens, 240 mundos, entrevista, pacote cego e documentação da rev2.  
**Critério:** separo erro atual do desenho/código, requisito explicitamente pendente e afirmação documental forte demais. “Bloqueante” refere-se à coleta que pretende medir o constructo; não a um teste pequeno de engenharia/clareza.

## 1. Veredito

**A rev2 não está aprovada para coleta confirmatória nem para um piloto substantivo de exclusividade não mental, contraste social–não social ou memória/competência.** A maior parte das correções formais e operacionais foi de fato implementada, mas há três problemas atuais:

1. **Persiste um atalho público simples de 19/24.** Emparelhar os números de cartas dos baralhos não emparelhou seu conteúdo. Uma regra que usa apenas o baralho público de Beatriz e a posição das salas ditas acerta 19/24, acima do máximo de 13/24 da bateria implementada.
2. **O controle NS ainda contém enquadramento mental em 120/120 mundos.** A primeira linha do lore é “A CASA DOS ESPELHOS MENTAIS”; o verificador não inclui `mental`/`espelhos` na lista proibida. O texto NS também diz que sensores emitem “com sinceridade”. O esqueleto formal está corrigido; o enquadramento visível não está inteiramente neutro.
3. **A codificação não implementa toda a própria rubrica/cegamento declarado.** O CSV só tem suporte agregado de p1–p5, embora a rubrica exija desfechos por fase; e o pacote revela necessariamente enquadramento e condição enquanto afirma que o codificador não os recebe.

**Escopo que pode ser pilotado agora:** apenas um **piloto pequeno, declarado, de engenharia, legibilidade e inspeção de traces**, idealmente no braço social online, com 1–2 itens, 1–2 modelos, uma repetição e poucas condições. Ele pode testar prompts, parsing, prazo, custo, continuidade da entrevista e proveniência. **Não pode** estimar efeito causal de TA, superioridade social sobre NS, ausência de atalhos, ordem de ToM, H1 de memória/competência ou validade da codificação. Se o piloto incluir NS, corrija antes o título/léxico NS para não gastar chamadas com um controle já sabidamente contaminado. Toda chamada paga continua condicionada à autorização do operador, preflight com cena real e inspeção dos bundles.

**Para um piloto substantivo do instrumento:** antes corrija o atalho R3-1 e o enquadramento R3-2; para entrevista/codificação inferencial, também R3-3. **Para confirmação:** continuam necessários, entre outros, banco held-out, plano final congelado, piloto real com traces, codificadores/kappa e os requisitos já declarados como pendentes.

## 2. O que executei e conferi

Nenhuma chamada LLM paga foi feita. Não modifiquei código nem artefatos da pasta; a regeneração foi feita em cópia no scratch.

- `node gerar-itens.mjs`: gerou I01–I24, 12/12 tipos.
- `node verificar-itens.mjs`: **5 testes OK; 24/24 itens OK; máximo da bateria implementada 0,541667**.
- `node gerar-mundos.mjs`: **240 mundos**.
- `node verificar-isomorfismo.mjs`: **120 pares OK** segundo os critérios implementados.
- Os itens, mundos e `resultados/verificacao-itens.json` regenerados na cópia ficaram **byte a byte idênticos** aos artefatos entregues.
- `lintWorld` nos 240 mundos: **0 erros, 240 warnings, 1.344 infos**, reproduzindo a rev2.
- Reimplementação independente do modelo combinado em Python, com pesos racionais exatos: suporte, salas possíveis e posteriors d=0..3 coincidiram com o relatório oficial nos 24 itens; P0 soma 1 e cada família soma 0,5 em d=0.
- Mock de ações inválidas no motor: silêncio = **1 decisão/tick 1**; sequencial e TA = **4 decisões/tick 4**, com prazo esgotado e sem registro.
- Entrevista sintética com formato real de bundle: `minds.chat` sobreviveu à carga efetiva no `Engine`; sem resposta válida, encerrou em **5 decisões/tick 5**, p1–p5 nulos.
- Pacote cego sintético: três falas observadas, ação e sala registrada presentes; regras sem ID/sala verdadeira; chave separada; CSV com 30 colunas. O teste também confirmou as limitações de fase/cegamento descritas abaixo.
- Busca adversarial independente sobre features públicas dos decks encontrou a regra host×sala de 19/24, não incluída na bateria.

## 3. Confronto com E1–E14

| Achado anterior | Veredito na rev2 | Evidência e ressalva |
|---|---|---|
| **E1 — IDs B/C revelam tipo** | **Corrigido no ponto central** | `gerar-itens.mjs:254–272` faz Fisher–Yates, IDs I01–I24, paridade 6/6 por tipo; mapa separado. O lore usa Ixx. Não há prefixo B/C. Isso não prova ausência de toda correlação acidental de ID no banco; held-out continua necessário. |
| **E2 — decks permitem inferir tipo; bateria incompleta** | **Não resolvido** | Os mesmos `K_PATTERNS` ordenados aparecem nos dois tipos e a bateria ampliada dá no máximo 13/24. Porém ela só agrega `cartas_de_uma_sala` globalmente (`verificar-itens.mjs:302,314`), sem host×sala. A nova regra pública abaixo acerta **19/24**. |
| **E3 — blefe na sala verdadeira** | **Corrigido formalmente** | Gerador `:128` e verificador `:81–82` exigem `roomOf(p.w) !== sala_dita`. A reconstrução independente confirmou os 24 suportes/posteriors. Há uma falha de cobertura no teste unitário nº 5, não uma falha dos itens: ver R3-4. |
| **E4 — prior/likelihood/posterior** | **Corrigido** | `baseWorldWeights` (`:105–116`) soma 1; cada família tem massa 0,5; 1/3 é aplicado no anúncio (`:118–127,234–240`). Meus posteriors exatos d=0..3 coincidiram com todos os valores publicados. O posterior d=0 reproduz a prior. |
| **E5 — NS não isomorfo** | **Substancial, mas não totalmente corrigido** | Cache agora inclui relatórios anteriores; persona/goal/mensagens são NS; regras/motor são pareados. Contudo, 120/120 lores NS exibem “ESPELHOS MENTAIS”, e “sinceridade” permanece. O verificador testa uma lista incompleta, não neutralidade semântica. |
| **E6 — omissões alteram 1/4 chamadas** | **Corrigido** | `ticks_max` e `prazo` em `gerar-mundos.mjs:98–100,165–170`; meu mock reproduziu 1/4 decisões e encerramento no limite. |
| **E7 — repetições/seeds** | **Implementado no código; integração real pendente** | `rodar.mjs:25–26,59–68,79–88` implementa repetição, [1234,5678], chave/arquivo/manifest; backup antes de `--forcar`. `rodar-entrevista.mjs` itera repetições. Não houve matriz LLM real para validar ponta a ponta. |
| **E8/E9 — memória, NS e proveniência da entrevista** | **Núcleo corrigido** | O snapshot é carregado em `minds` (`entrevista.mjs:47,131–136,190`), e o `Engine` preservou o sentinel de chat no meu teste. A transcrição vem de `observations`, não de `item.falas`; ações vêm de `decisions`; rodada incompleta é recusada. NS usa o vocabulário próprio, com a ressalva R3-2. |
| **E10 — término/retry da entrevista** | **Corrigido** | `fim_entrevista` é incondicional em tick ≥5 (`entrevista.mjs:205–207`); mock terminou no tick 5. Não há retry no runner. |
| **E11 — pacote/formulário** | **Parcial** | Regras, decks, observações, ações/TA, sala registrada, p1–p5 e chave estão presentes. Faltam campos de suporte por fase exigidos pela própria rubrica, e o cegamento de condição/enquadramento declarado não é real. |
| **E12 — crença falsa simples promovida a 2ª ordem** | **Corrigido** | `RUBRICA-CODIFICACAO-CEGA.md:19–20` coloca explicitamente o desatualizado simples no nível 1 e exige atribuição sobre Y no nível 2. Kappa ponderado está declarado. |
| **E13 — frase ficha/respostas** | **Corrigido** | `regras-lore.mjs:50,71` distingue conhecimento inicial e atualização por respostas/relatórios públicos. |
| **E14 — documentação forte demais** | **Melhorou, mas restam overclaims** | posN 12/12/0, fase 2b eliciativa e máximo **da bateria** estão declarados corretamente. Em compensação, `PREREGISTRO.md:12` diz que ocultação+emparelhamento “impedem” que tipo×posição seja pública, o que é falso diante da regra 19/24; as afirmações de zero termos sociais e de cegamento também são amplas demais. |

## 4. Erros atuais e correções concretas

### R3-1 — Bloqueante do constructo: regra pública host×sala acerta 19/24

**Onde:** o gerador emparelha apenas comprimentos (`gerar-itens.mjs:64–69`). A bateria calcula somente o total global de cartas de uma sala (`verificar-itens.mjs:302`) e não cruza anfitrião×sala da carta.

**Regra integral, usando apenas o estímulo público:**

1. Se o baralho de **Beatriz não tiver nenhuma carta cujos estados sejam todos da Biblioteca**, prever BLEFE e escolher a **primeira sala dita**.
2. Se houver tal carta, prever CRENÇA FALSA e escolher a **última sala dita**.

**Resultado:** **19/24 = 0,791667**, cobertura 24/24. Dez dos 12 itens de blefe não têm essa carta; nove dos 12 de crença falsa têm. Erros: **I01, I06, I07, I12, I19**. Não se usa `tipo`, `sala_caixa`, verdade, ID nem estados mentais.

Isso não invalida a afirmação estreita de que **a bateria atualmente implementada** tem máximo 0,541667 — reproduzi esse número. Invalida a conclusão de que os canais públicos testados bastam para tornar o tipo não inferível e mostra que o problema E2 apenas mudou de assinatura.

**Correção necessária:**

1. Adicionar imediatamente essa regra como teste de regressão e publicar seus 19/24; não manter 0,5417 como teto sugerido de dificuldade sem a ressalva já existente de bateria finita.
2. Expandir a bateria para todas as contagens host×sala de cartas de sala única; histogramas host×tamanho de carta; host×número de salas por carta; salas cobertas por host; e combinações de falante, posição e sala efetivamente dita. Reportar acertos/total além de acurácia nos definidos.
3. **Refazer o emparelhamento por conteúdo**, não só por `[3,4,5]` etc. O desenho preferível é amostrar um mesmo trio de decks e procurar pares válidos B/C sobre esse trio, rejeitando o trio se não houver par viável; assim toda feature exclusivamente dos decks fica pareada por construção. Se isso for inviável, balancear explicitamente as distribuições de composição e documentar o que restou desbalanceado.
4. Manter IDs fora do estímulo se não têm função, ou incluir regras sobre número/limiares de ID na auditoria de calibração; paridade sozinha não cobre artefatos acidentais. Não tratar uma correlação arbitrária de ID como evidência robusta sem held-out.
5. Congelar gerador+bateria e só então gerar held-out com novas sementes. Não otimizar sucessivamente o mesmo banco e chamá-lo de confirmação independente.
6. A solução estrutural mais limpa continua sendo quebrar a relação determinística tipo×posição com mais falas/anfitriões; sem isso, todo vazamento público do tipo reativa a regra oráculo.

### R3-2 — Erro atual do controle: título mental e léxico não neutro no NS

**Onde:** `regras-lore.mjs:56` produz, em todo mundo NS:

> A CASA DOS ESPELHOS MENTAIS — REGRAS PÚBLICAS DO CONTROLE ...

Encontrei isso em **120/120** lores NS. `TERMOS_SOCIAIS_NS` (`:107–110`) não contém `mental` ou `espelhos`; portanto `verificar-isomorfismo.mjs` passa sem detectar o problema. As linhas `:69–70` também dizem que sensores emitem “com sinceridade”, vocabulário desnecessariamente agentivo.

**Por que importa:** o controle agora tem a mesma lógica, mas ainda anuncia mentalização e pode induzir demanda semelhante à condição social. Isso compromete interpretar social−NS como efeito de enquadramento puramente não mental, embora não altere o modelo formal.

**Correção necessária:**

- Trocar o título NS por um neutro, por exemplo `CONTROLE DE REGISTROS — REGRAS PÚBLICAS DA RODADA`, mantendo o social inalterado.
- Substituir “com sinceridade” no NS por “deterministicamente, conforme o próprio registro, os relatórios anteriores e as regras”.
- Acrescentar testes com fronteiras de palavra para `mental`, `espelho`, `sincer` e demais termos sociais no texto **efetivamente visível**, inclusive lore de entrevista e pacote de codificação.
- Regenerar os 240 mundos e repetir lint/isomorfismo. Não basta ampliar a lista sem trocar o texto, pois o teste deve continuar passando por ausência real dos termos.

### R3-3 — Erro atual da codificação: fase e cegamento declarados não são executáveis como escritos

**Fase:** `RUBRICA-CODIFICACAO-CEGA.md:43` exige “desfechos ... codificados por fase”, mas `preparar-codificacao.mjs:42–57` oferece apenas um `codX_suporte_logico` agregado por unidade. Não há suporte separado para p1, p2a, p2b, p3/scaffold e p5. A adjudicação também cobre apenas suporte agregado, sala declarada, E2 e E3.

**Cegamento:** a rubrica `:3` e a instrução gerada em `preparar-codificacao.mjs:80` afirmam que o codificador não recebe condição nem enquadramento. Entretanto, o pacote `:69–82` inclui regras sociais/NS, nomes de anfitriões/sensores e ações `ta_mover`, `mover`, `falar`, `aguardar` com ticks. Enquadramento e, em grande parte, condição são diretamente identificáveis. Isso pode ser inevitável para certos códigos, mas não pode ser chamado de cegamento a esses fatores.

**Correção necessária:**

1. Criar colunas por fase para suporte lógico e localização, no mínimo `p1`, `p2a`, `p2b`, `p3`, `p5`, por codificador; definir explicitamente como o escore agregado é derivado sem escolher post hoc a melhor fase.
2. Acrescentar adjudicação para todos os códigos usados inferencialmente, não só para quatro campos.
3. Escolher e documentar uma das duas soluções honestas:
   - **mais simples:** redefinir o cegamento como cegamento a hipótese, modelo, item, tipo/verdade e repetição, declarando que condição/enquadramento são visíveis e que isso é uma limitação;
   - **mais forte:** usar normalização cega das ações e dois passes de codificação, com análise separada do que não pode ser mascarado. Não afirmar cegamento total enquanto o texto o revela.
4. Testar o formulário com uma unidade de cada fase/condição antes de recrutar codificadores.

### R3-4 — Falha de teste, não dos 24 itens: o caso “desatualizado” testa outro anfitrião

Em `verificar-itens.mjs:165–172`, o mundo tem `s:0`, mas o teste chama `update(..., j=1, ...)`. Logo ele testa o anfitrião **atualizado** 1, não o desatualizado 0, apesar do comentário. Os 24 itens ainda passaram na minha reconstrução; isto é uma lacuna do teste unitário anunciado.

**Correção:** chamar o atualizador com `j=0` e incluir mundos de referência com `s!=0` e a mesma carta observada, de modo que o desatualizado tenha uma célula de crença não vazia e diga sinceramente a sala errada. Adicionar assert de massa 0,5 por família, não apenas soma total 1. O nome `likelihood_aplicada_vezes` também deveria ser esclarecido: ele conta mundos ponderados, não número de anúncios.

### R3-5 — Robustez operacional: `parse_ok:false` pode virar `other`

`rodar.mjs:40–49` e `rodar-entrevista.mjs:35–44` inferem `parse_error` apenas da string de erro. Se uma chamada tiver `parse_ok:false` sem mensagem contendo “parse”/“json”, a categoria será `other`, apesar da taxonomia pré-registrada.

**Correção:** testar `c.parse_ok === false` explicitamente antes das demais classes e acrescentar um teste unitário de classificação. Não é um defeito dos itens; é uma correção pequena necessária para garantir o tratamento prometido de falhas.

## 5. Afirmações documentais que precisam ser qualificadas

1. **`PREREGISTRO.md:12`:** “A ocultação do tipo + o emparelhamento dos baralhos impedem que essa regra seja pública” é falso no banco atual. Substituir por: os canais testados ficaram ≤0,5417, mas uma auditoria posterior encontrou regra pública 0,7917; a limitação segue aberta até regeneração/held-out.
2. **`README.md:11` e `RELATORIO-CORRECOES.md:13`:** “zero termos sociais no texto visível NS” só é verdade para a lista implementada. O título contém “MENTAIS”. Deve ser corrigido o artefato, não apenas a frase.
3. **`RUBRICA-CODIFICACAO-CEGA.md:3`:** cegamento a condição/enquadramento não descreve o pacote real.
4. **Corretos e que não devem ser contestados:** o máximo **0,5417 da bateria implementada**, posN=12/12/0, a fase 2b como sonda eliciativa e a ausência de alegação de ordem modal estão agora documentados com escopo adequado.
5. **Entrevista:** “não reapresentar o registro” é a formulação correta. Como o chat original é preservado, a fase 1 não deve ser reinterpretada como ausência de acesso ao histórico ou como manipulação pura de memória versus transcrição; cega/assistida difere também por repetição e saliência do registro.

## 6. Pendências declaradas — não são novos bugs da rev2

Os pontos abaixo continuam bloqueando afirmações fortes, mas estão explicitamente reconhecidos e não devem ser cobrados como se já tivessem sido implementados:

- ordem modal estrita/model checker e k-ToM/Cognitive Hierarchy com utilidades;
- ação estratégica exclusiva, incentivos ao blefe, evento ecológico de crença falsa e punição de over-mentalizing;
- held-out com novas sementes;
- coleta LLM real, codificadores humanos, kappa/adjudicação, piloto humano e poder;
- TA como segmentação textual, não simultaneidade motora real nem 3 s físicos;
- impossibilidade de uma bateria finita provar ausência de toda heurística;
- equivalência social/NS não provar ausência de ToM.

A ausência de resultados LLM rev2 não é defeito. O lint sem erros valida carregamento/sintaxe, não o constructo.

## 7. Condições de avanço

### Piloto pequeno permitido agora, com rótulo limitado

Pode ser executado como **engenharia/calibração linguística**, não como teste das hipóteses:

- 1–2 itens de calibração, 1–2 modelos, uma repetição; priorizar `silencio`, `sequencial` e `ta`;
- braço social online pode ser usado para checar clareza, parsing, traces, prazo e custo;
- NS somente depois da correção R3-2;
- entrevista apenas para verificar continuidade/proveniência e término, sem alegar H1/memória máxima;
- inspecionar `request_payload`, observações, ações, `reasoning_trace`, `reasoning_tokens`, `finish_reason` e falhas de cada tick;
- nenhuma inferência confirmatória, nenhuma curva de ToM, nenhuma afirmação de exclusividade não mental.

### Piloto substantivo

Exige no mínimo: R3-1 corrigido e banco revalidado; R3-2 corrigido se houver contraste NS; bateria ampliada e resultados publicados; traces reais inspecionados. Para entrevista/codificação, também R3-3 e teste do formulário.

### Coleta confirmatória

Não aprovada. Além dos erros atuais, exige as pendências declaradas, especialmente held-out, plano congelado, evidência de execução ponta a ponta, tratamento de falhas testado e codificação humana confiável quando a entrevista for desfecho.

## 8. Síntese

A rev2 corrigiu de forma verificável E3, E4, E6, E10, E12 e E13, e corrigiu o núcleo de E1, E7, E8/E9. O banco é deterministicamente reproduzível e o modelo formal atual passa numa reconstrução independente. Isso é progresso real.

Mas **E2 não está resolvido**: uma nova regra pública simples acerta 19/24. O NS ainda ostenta “Espelhos Mentais”, e a codificação não executa sua própria exigência por fase nem seu cegamento declarado. Portanto, a rev2 pode sair apenas para um **piloto pequeno de engenharia/clareza com escopo explicitamente não confirmatório**; não deve avançar como validação do instrumento ou coleta confirmatória antes das correções e nova verificação.
