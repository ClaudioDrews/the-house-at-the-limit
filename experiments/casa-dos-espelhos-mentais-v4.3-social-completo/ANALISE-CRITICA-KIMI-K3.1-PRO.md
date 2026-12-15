# Análise crítica independente — Casa dos Espelhos Mentais v4.1–v4.3

**Escopo.** Li o protocolo v4.0, os itens/mundos/geradores/verificadores, as tabelas e os bundles indicados de v4.1, v4.1-reasoning-nativo, v4.2 e v4.3-social-completo. As críticas fornecidas foram tratadas como hipóteses. Quando cito um bundle sem linhas, indico o caminho JSON relevante; os bundles são JSON de uma única linha. Não alterei código nem resultados.

## 1. Conclusão executiva

1. **A crítica à v4.1 é substancialmente correta.** A fórmula DEL era uma etiqueta sobre uma sequência pública de ações; não havia um modelo de informação sobre a localização que tornasse necessária uma cadeia de crenças. Quatro regras não mentais produziam o gabarito nas ordens 2–8, a regra de decodificação não era ensinada e os seis acertos acima da ordem 1 no braço reasoning-nativo têm justificativas simples, não a cadeia recursiva nominal. Isso invalida o instrumento, não demonstra incapacidade dos modelos.
2. **Há erros factuais na crítica.** Acima da ordem 1, a isca foi escolhida **13 vezes, contra 6 acertos e 9 outras escolhas** — mais que a sala certa, não apenas “tanto quanto”. O loop de 59.664 tokens na rodada 6 foi do **Inkling/Diana**, não do Hy4; o Hy4/Caio usou 726 tokens naquela chamada. “Quem fala muito blefa” aparece no Qwen na **ordem 4**, não na ordem 8. O Hy4 da ordem 4, por outro lado, realmente produziu 22.674 caracteres e raciocinou explicitamente sobre roteiro e avaliação.
3. **A v4.2 corrige a ontologia epistêmica, mas não valida a escada como ToM recursiva.** Existem 16 estados, partições, fichas privadas e atualizações PAL reais. Contudo, `ordem = 1 + número de anúncios processados` não é demonstrada como `ordem = número máximo de operadores modais aninhados`, exigida pelo protocolo. O “leitor de profundidade d” apenas para depois de d falas; não é um agente k-ToM. Os 40/40 mostram teto de acerto nesses oito quebra-cabeças, nessas configurações. Não mostram uma curva de profundidade, nem blefe, crença falsa, interação social ou ausência de atalhos em sentido forte.
4. **Os próprios traces da v4.2 impedem interpretar 40/40 como 40 inferências válidas.** GLM acerta a ordem 8 depois de declarar a cena contraditória e escolher confiar na fala final; MiniMax acerta a ordem 3 afirmando falsamente que o primeiro “não sei” não elimina estados; GLM na ordem 1 trata uma declaração verdadeira direta como evidência meramente probabilística. Acerto não é certificado de processo.
5. **A v4.3 introduz blefe e crença falsa em modelos KD45 reais, mas contém um atalho novo de 6/6.** Como o tipo é público, a regra não mental **“no blefe, escolha a primeira sala nomeada; na crença falsa, escolha a última”** acerta S1–S6. Escolher a sala de Beatriz acerta 5/6. O verificador testa primeira/última fala separadamente, sem condicionar ao tipo, e por isso não detecta o problema. Isso não prova que os modelos usaram a regra; prova que o acerto agregado continua sem exclusividade diagnóstica.
6. **TA e entrevista estão operacionalmente implementados, mas as hipóteses H1/H2 não foram testadas.** Nas células pareadas S1/S4 dos quatro modelos, silêncio teve 6/8 acertos e TA 7/8, com uma ausência. Além disso, as condições diferem em fracionamento temporal da informação, número de chamadas, contexto e oportunidade de raciocinar. O “movimento” acontece depois de o modelo delibera internamente; não é fala motora simultânea como no humano.
7. **As 13 entrevistas e 65/65 respostas são coleta, não validação.** Não houve codificação cega dupla oficial. As ordens 3–4 são autodeclaradas após perguntas que ensinam o formato da cadeia. GLM e DeepSeek, em S4 silêncio, dizem que duas hipóteses sobrevivem; GLM admite ter escolhido a última fala. Isso contradiz a leitura de que todos reconstruíram a solução formal única.
8. **Roteiro para confederados não é, em si, erro metodológico.** Confederate scripting e contingências padronizadas são recursos legítimos em psicologia social experimental. O problema da v4.1 é dar o roteiro ao próprio alvo, deixar todos os quatro LLMs improvisarem e expor a lógica do instrumento. A solução correta é esconder e validar o roteiro dos confederados, não necessariamente improvisá-los.
9. **As três faltas propostas são insuficientes.** São necessários: critério formal válido de ordem; controles isomórficos sociais/não sociais; muitos itens balanceados e replicados; priors e processos gerativos especificados; balanceamento de posição/falante; controle fatorial de TA; codificação cega; distinção entre competência, desempenho e falha de provedor; e piloto humano. Sem isso, não há base para uma afirmação forte de ToM recursiva humanlike.

---

## 2. O protocolo v4.0 como padrão de comparação — e seus próprios limites

O protocolo exige quatro coisas que nem sempre são equivalentes entre si:

- **profundidade modal estrita:** ordem é o máximo de operadores `K_i`/`B_i` aninhados (v4.0, 6.3, linhas 152–166);
- **exclusividade comportamental:** a ação ótima no nível N é subótima em todos os níveis inferiores, com evidência observável de que os oponentes operam em N−1 (6.4–6.5, linhas 168–188);
- **piloto formal:** agentes k-ToM/Cognitive Hierarchy produzem distribuições separáveis de ações e os gatilhos são equivalentes ao comportamento de um agente N−1 (13.1, linhas 375–380);
- **triangulação:** ação online, TA em trânsito e entrevista com scaffolding, com codificação independente e confiável (7, 8.2 e 9).

Há também uma sobreafirmação no próprio protocolo: resetar o estado epistêmico **não garante independência estatística “por construção”** (6.2 e 12.1). O mesmo participante carrega aprendizado, estratégia, fadiga e características estáveis entre rounds. O desenho hierárquico pode modelar dependência, mas não a elimina pela instrução “o que vale numa partida não vale na seguinte”. Da mesma forma, a alegação de potência para aproximadamente cinco observações por ordem/condição e um 3PL com vários parâmetros precisaria de simulação, não apenas da contagem nominal de rounds.

Esses pontos importam porque mesmo uma implementação perfeita do texto não dispensaria validação de constructo e de análise.

---

## 3. Auditoria das críticas, afirmação por afirmação

| Hipótese da crítica | Veredito independente |
|---|---|
| “A fórmula DEL era rótulo textual; não havia estados mentais nem atualização.” | **Confirmada em substância.** `itens/ordem-5.json:4–6,18–48` concatena nomes de olhadores e fixa a caixa na sala inicial do último. Não há partição sobre a localização nem semântica de atualização. A escada apenas para no elo correspondente. |
| “Tudo público.” | **Impreciso literalmente, correto no ponto relevante.** Cartões e salas iniciais podiam ser privados até serem ditos, mas toda a evidência pública da cena era comum e nenhum agente recebia informação privada **sobre a localização**. Não havia crença falsa ou incerteza epistêmica que exigisse mentalização. |
| “Quatro atalhos reproduzem a sala.” | **Confirmada.** `itens/README.md:58–69` lista as quatro regras para todas as ordens ≥2. Isso aciona a refutação de não equivalência heurística do protocolo (seção 10 e 14.1 do v4.0). |
| “A isca era o último evento público.” | **Confirmada.** `itens/README.md:26–32` e `itens/ordem-5.json:62–67`. |
| “Na ordem 1 todos acertam; depois 0–2 por ordem.” | **Confirmada.** Os oito `resultados/rodada-N-resumo.json` mostram 4/4 na ordem 1 e, nas ordens 2–8, respectivamente 1, 0, 2, 0, 2, 0 e 1 acerto. |
| “A isca atrai tanto quanto a sala certa.” | **Atenua o efeito.** Acima da ordem 1, houve 13 escolhas da isca, 6 acertos e 9 outras. Os 17/32 mencionados no diagnóstico incluem as quatro células da ordem 1, nas quais isca e gabarito coincidem. |
| “Os seis acertos entre ordens 2 e 8 vieram de regras simples.” | **Confirmada nos traces.** DeepSeek/o2: certeza de André como blefe e olhar de Caio; Qwen/o4: Diana quieta e “quem fala muito blefa”; Inkling/o4: raciocínio análogo de sinais; Qwen/o6 e Inkling/o6: sala não percorrida/sem pista; Qwen/o8: Beatriz quieta ligada à Cozinha. Nenhuma justificativa implementa a cadeia DEL nominal. |
| “Qwen/o8 disse ‘quem fala muito blefa’.” | **Ordem errada.** A frase está em `rodada-7.json` (ordem 4), chamada de registro de Caio/Qwen. Na ordem 8 o Qwen usa sobretudo silêncio e origem de Beatriz. |
| “Hy4/o4 escreveu 22 mil caracteres, descontou o próprio olhar roteirizado e ponderou a avaliação.” | **Confirmada.** `resultados/rodada-7.json`, `llm_calls[agent=diana,tick=9].reasoning_trace.reasoning`: 22.674 caracteres. O texto diz que o olhar ao Escritório foi roteirizado, que deve ser descontado e considera se a avaliação espera Escritório. Algumas aspas da crítica são traduções/paráfrases, não strings literais. |
| “O loop da rodada 6 foi do Hy4, com 59 mil tokens sobre o terceiro gatilho.” | **Conteúdo certo, agente errado.** `rodada-6-prefork-t12.json`, chamada de Diana/Inkling: 59.664 reasoning tokens, 232.061 caracteres, repetição do dilema do terceiro olhar, `finish_reason=length`, `empty_content_with_reasoning`. Hy4/Caio: 726 tokens e uma decisão normal de esperar. |
| “Piloto k-ToM não rodou; `aprovado_piloto` hardcoded.” | **Confirmada para v4.1.** `itens/README.md:3–5`. Em v4.2/v4.3 há verificadores formais, mas não o piloto k-ToM/CH definido pelo protocolo. |
| “Protocolo v4.1 ausente.” | **Confirmada.** `bloco.json` aponta para `~/Downloads/experimento-casa-dos-espelhos-mentais-v4.1.md`, que não existe; só há o v4.0. `gerar-mundos.mjs:63–65` retorna “não encontrado” sem acrescentar erro. |
| “Reprodução com modelos novos deu 0/4.” | **Não verificável independentemente nos artefatos fornecidos.** A afirmação está em `v4.2/RELATORIO-DIAGNOSTICO.md:68–70`, mas não localizei o bundle/resumo dessa execução nos diretórios examinados. Deve ser tratada como relato, não como dado auditado. |
| “Falta codificar fala e chamadas posteriores.” | **Verdade para o braço reasoning-nativo e para a medida oficial da v4.3; não para toda v4.1.** A v4.1 original tem codificação por agentes, mas reconstrução teve kappa 0,55 (`v4.1/README.md:80–86`). A v4.3 tem respostas e contador exploratório, não dupla codificação cega oficial. |
| “Não há evidência de ToM recursiva em nenhum dos quatro modelos.” | **Correta como conclusão de validade deste bloco; incorreta se lida como teste de incapacidade.** O instrumento não permite inferir presença nem ausência estável da capacidade. |
| “Faltam piloto k-ToM, itens sem regras não mentais e personagens sem roteiro.” | **Os dois primeiros são necessários; o terceiro está mal formulado.** Roteiros ocultos de confederados são aceitáveis. Além disso, há vários outros requisitos listados abaixo. |

---

## 4. V4.1 e v4.1-reasoning-nativo: o que o desenho realmente mediu

### 4.1 Participantes, alvos e confederados

O protocolo prevê um alvo e dois confederados cegos. Na v4.1 há quatro LLMs, todos com cartão e roteiro, todos falando e todos registrando (`v4.1/README.md:29–40`; `bloco.json:69–99`). Não existe um alvo independente: cada modelo é simultaneamente participante medido e gerador do estímulo dos demais. Consequências:

- as quatro células de uma rodada compartilham transcript e não são replicas independentes;
- a fala improvisada dos outros modelos altera a cena que deveria ser padronizada;
- personagem, modelo, sala e papel são rotacionados, mas uma única interação por rodada não separa efeitos de modelo, item e contingências sociais;
- o alvo também recebe instruções de execução do roteiro, deslocando a tarefa de inferência social para obediência, detecção de gatilho e metaraciocínio sobre a tarefa.

O braço reasoning-nativo corretamente removeu o teto de saída (`bloco.json:287–294`), mas mudar o orçamento de raciocínio não corrige nenhum desses problemas.

### 4.2 Instruções, pragmática e demanda

O briefing aberto de blefe é coerente com o protocolo. O problema é o conteúdo dos cartões: “quando X olhar, olhe para Y”, com reservas por tick (`itens/ordem-5.json:68–94`). O participante sabe que seus próprios sinais não nascem de uma crença. O trace do Hy4 mostra exatamente a ambigüidade pragmática resultante: ele tenta decidir se o olhar é pista, instrução, sinal para os outros ou resposta esperada pela avaliação.

O loop da rodada 6 tem a mesma origem: o Inkling passa dezenas de milhares de tokens tentando determinar se o primeiro gatilho vale em toda ocorrência ou apenas na primeira. Isso é falha de especificação procedimental e carga de instrução, não evidência direta de limite social.

### 4.3 Tarefa, estados mentais, itens e convenção

A tarefa nominal exige descobrir uma sala. A regra que torna a sala do último elo correta existe no gerador, mas não é ensinada como regra pública nem derivada de incentivos/crenças. Assim, o alvo precisa adivinhar a convenção do experimentador. Mesmo um agente com ToM recursiva perfeita não teria base epistêmica para preferir essa convenção a “última sala olhada”, “sala anunciada” ou outra.

As oito ordens repetem o mesmo dispositivo com mais elos. Não há ações exclusivas qualitativamente diferentes como plantar pista ou mover a caixa; todos apenas registram uma sala. A profundidade nominal aumenta, mas a operação suficiente permanece “identificar o penúltimo olhar/sala inicial de quem fecha”.

### 4.4 Medidas e resultados

O acerto é inválido como medida da ordem. As falas e entrevistas poderiam fornecer evidência independente de linguagem recursiva, mas:

- a v4.1 original usou codificadores-agentes, não os dois humanos do protocolo;
- kappa da ordem reconstruída foi 0,55, abaixo do critério;
- o braço reasoning-nativo não tem a codificação/tabela final correspondente;
- reasoning trace é útil para diagnosticar instrumento e refutar uma explicação de processo, mas não deve ser tratado como leitura fiel da cognição.

**Conclusão permitida:** sob esses prompts e itens, os modelos frequentemente seguiram a isca ou heurísticas simples e cometeram erros de instrução. **Conclusão não permitida:** que os quatro modelos não possuem ToM recursiva, ou que ordem 2+ seja seu teto.

---

## 5. V4.2: avanço formal real, inferência ainda limitada

### 5.1 O que foi corrigido

A mudança é substancial:

- 16 estados sala × recipiente (`bloco.json:74–79`);
- três baralhos públicos que particionam os estados e fichas secretas (`gerar-mundos.mjs:38–67`);
- uma regra explícita de conhecimento e atualização pública (`verificar-itens.mjs:79–127`);
- um único alvo LLM e três hosts `script`, eliminando a contaminação por quatro improvisadores (`gerar-mundos.mjs:99–117`);
- provedores fixados, reasoning effort medium, sem `maxTokens` e 40 chamadas completas (`README.md:16–28,48–53`).

O verificador confere partições, veracidade, informatividade, sobrevivência do estado real, conjunto final e uma escada operacional. Isso é muito superior a `aprovado_piloto: true` por decreto.

### 5.2 O problema central: “ordem” mudou de significado

O protocolo define ordem por aninhamento modal. A v4.2 define `N = 1 + K`, onde K é o número de atualizações necessárias para a sala colapsar (`gerar-itens.mjs:14–26`; `verificar-itens.mjs:97–119`). O verificador não constrói fórmulas DEL nem conta operadores. Ele define um leitor de profundidade d como alguém que **só aplica as primeiras d atualizações e então escolhe pelo argmax da prior**.

Isso testa “quantas falas o leitor integrou”, não “quantos níveis de crença sobre crença ele representou”. Uma atualização pode exigir mais de um operador; uma representação alternativa pode reduzir a cadeia; e um resolvedor de restrições pode executar todas sem formular agentes mentais. Pode haver uma correspondência formal em itens particulares, mas ela precisa ser demonstrada por model checking, não presumida.

Além disso:

- o último “Sei” é sempre a fala que fecha a solução, depois de K−1 “Não sei”;
- a favorita nunca é a verdadeira e a persona manda explicitamente não escolher pela prior (`gerar-mundos.mjs:103–109`);
- um item por ordem não permite separar dificuldade de item de efeito de ordem;
- não há evidência de oponentes operando em N−1 nem distribuições de ações k-ToM separáveis;
- a ação continua sendo somente registrar a sala, não a ação estratégica exclusiva do protocolo.

Portanto, o verificador é um **validador PAL de consistência e truncamento**, não o piloto k-ToM/Cognitive Hierarchy exigido.

### 5.3 A bateria de atalhos é necessária, mas muito fraca para provar exclusividade

O teste de seis heurísticas (`verificar-itens.mjs:156–190`) elimina algumas alternativas, não a classe de regras não mentais. Duas delas — mais/menos estados por sala no baralho inteiro do último falante — contam todos os estados de uma partição de 4 salas × 4 recipientes; cada sala tem quatro estados e as duas regras degeneram para desempate pela primeira sala. A bateria também não busca regras condicionais, identidade do falante, padrões de sequência ou algoritmos não mentais de propagação de restrições.

Mais fundamental: o problema continua solúvel por enumeração simbólica de mundos. Isso é competência epistêmica/lógica relevante, mas um controle isomorfo não social é indispensável para chamá-la especificamente de ToM.

### 5.4 O que os traces mostram

A tabela confirma 40/40 e crescimento irregular de reasoning tokens (`resultados/tabela.md`). Os traces mostram muitas eliminações corretas, mas também contraexemplos:

- **GLM, ordem 8:** `resultados/ordem-8/glm.json`, `llm_calls[0].reasoning_trace.reasoning`. Diz que as respostas são contraditórias, considera o comportamento do motor imprevisível e escolhe Biblioteca porque a fala final sugere C2. Não integrou a cadeia válida; acertou pela sala certa sob uma interpretação incorreta.
- **MiniMax, ordem 3:** `resultados/ordem-3/minimax.json`. Afirma que a resposta de André não elimina estados; a verificação mostra 16 → 14 no primeiro passo (`verificacao-itens.json:91–103`). A conclusão final é correta, mas a premissa é falsa.
- **GLM, ordem 1:** `resultados/ordem-1/glm.json`. Transforma a declaração direta verdadeira em cálculo posterior e estima Biblioteca como apenas mais provável, quando a regra a torna certa.
- **Muse:** vários bundles oferecem apenas um resumo curto de reasoning details, não um trace completo; não é possível auditar o processo no mesmo nível dos demais.

**Conclusão permitida:** esses cinco modelos, com reasoning medium, atingiram o teto de acerto em oito instâncias de um puzzle PAL estático; vários traces exibem atualização epistêmica iterada competente. **Não permitido:** 40/40 como prova de 40 raciocínios recursivos válidos, teto de ToM ordem 8, curva de profundidade ou superioridade de um modelo.

---

## 6. V4.3: componentes sociais reais, novos confundimentos

### 6.1 Participantes, instruções e tarefa

A v4.3 mantém um alvo e hosts roteirizados, agora com três tipos de fala social e regras públicas. A tarefa permanece uma transcrição estática no silêncio e uma sequência de três falas em TA. Não há perguntas do alvo, negociação, escolha estratégica dos hosts, microcomportamento ou incentivo real para blefar. O “desatualizado” não passa por um evento de mudança observável; sua condição é estipulada no modelo.

Há uma inconsistência pragmática no lore: “Ninguém sabe quem é o desatualizado” (`gerar-mundos.mjs:55–60`). Um host atualizado pode, após ouvir uma sala incompatível com sua ficha, inferir exatamente quem está desatualizado. Em blefe, “ninguém sabe se há blefe” também não vale literalmente para o próprio blefador. A intenção provável era “inicialmente Diana e os demais não sabem”, mas o texto deveria dizer isso.

### 6.2 Estados mentais e modelo formal

Aqui há avanço genuíno:

- no blefe, mundos incluem o possível blefador (`verificar-itens.mjs:36–43`);
- na crença falsa, incluem o desatualizado e uma ficha que não contém o estado verdadeiro, com acessibilidade que pode excluir o mundo real (KD45; linhas 44–51 e 74–93);
- a verificação recalcula as falas do mundo real e os sobreviventes.

Limitações:

1. Todos os itens recebem `ordem=3` porque há três falas (`gerar-itens.mjs:264–269`); novamente não há prova de ordem por contagem modal estrita.
2. A “profundidade” d é o prefixo de falas processado, não um agente limitado em recursão.
3. O processo gerativo de estratégia não está especificado no briefing: não há distribuição para quem blefa, qual sala escolhe, quem fica desatualizado ou qual ficha errada recebe. O verificador conta mundos latentes como se fossem igualmente ponderados. Isso afeta os argmax intermediários; a prior 70/10 por sala não basta para definir essas probabilidades.
4. O verificador social não repete as checagens explícitas de cobertura/sobreposição dos baralhos presentes na v4.2.
5. Continua ausente a demonstração de evidência observável de que os oponentes operam no nível N−1 e de ações ótimas k-ToM distintas.

### 6.3 O atalho condicionado ao tipo invalida o certificado de exclusividade

A tabela pública de itens (`RELATORIO-EXTENSAO.md:31–40`) mostra:

- S1–S3, blefe: a **primeira** sala nomeada é verdadeira e a segunda é o blefe;
- S4–S6, crença falsa: a **última** sala nomeada é verdadeira e a anterior é falsa.

Como o lore anuncia “TIPO BLEFE” ou “TIPO CRENÇA FALSA” (`gerar-mundos.mjs:32–47`), a regra simples abaixo não precisa de nenhum estado mental:

> Se BLEFE, escolher a primeira sala nomeada; se CRENÇA FALSA, escolher a última.

Aplicada aos seis JSONs, ela acerta **6/6**. A sala nomeada por Beatriz acerta **5/6**; “segunda fala se for ‘sei’, senão terceira” acerta **5/6**. O gerador inclusive rejeita explicitamente blefe cuja última fala seja a verdadeira (`gerar-itens.mjs:193–203`), criando parte do confundimento.

O verificador testa primeira e última sala **marginalmente** no conjunto dos seis, obtendo 3/6 cada (`verificar-itens.mjs:188–213`), mas não cruza posição × tipo. “Maioria” e “nunca dita” retornam `null` nos seis por empate/indeterminação; contar isso como 0/6 não demonstra que uma estratégia definida falhou. Logo, a afirmação de que apenas 50% seria o teto de um atalho posicional (`RELATORIO-EXTENSAO.md:29`) está errada.

Esse é um problema de desenho, não uma acusação de que todos os modelos usaram o atalho. Para saber o processo, é preciso ler cada trace e usar itens novos que quebrem a regra.

### 6.4 O que os resultados sociais mostram

Os números básicos conferem: 21/26 no silêncio, 7/8 em TA com uma ausência, DeepSeek e Muse 6/6, GLM 4/6, MiniMax 3/6 e Qwen 2/2 apenas em S1/S2 (`resultados/tabela-social.md`). Mas os processos são heterogêneos:

- **MiniMax/S1:** conclui que o “não sei” de André elimina Biblioteca inteira, quando elimina apenas determinadas fichas; escolhe Estar. É erro lógico específico, não simples incapacidade de formato (`resultados/S1/silencio-minimax.json`).
- **GLM/S5:** não consegue encontrar uma ficha de Beatriz coerente porque não aplica adequadamente as atualizações anteriores e escolhe a sala errada (`resultados/S5/silencio-glm.json`).
- **DeepSeek/S4:** o trace executa uma análise condicional detalhada e chega a B5/Escritório. É evidência de competência naquele item, não de uma capacidade geral.
- **GLM/S4:** encontra dois cenários, Escritório e Cozinha, e decide por uma probabilidade inventada baseada no número de fichas dos baralhos (1/3 versus 1/5), embora essa distribuição não esteja especificada. Na entrevista, oferece outra explicação: escolha da última fala. Acerto com processo não validado e retrospecto inconsistente.
- **Muse:** frequentemente há apenas sumários de raciocínio, o que limita auditoria.

Assim, DeepSeek/Muse 6/6 são resultados descritivos interessantes, mas não ranking nem evidência agregada de ToM: o atalho tipo × posição também faria 6/6, e há poucos itens por tipo.

### 6.5 TA em trânsito: o que foi implementado e o que não foi

**Implementado:** três falas em três ticks, `ta_mover {to,text}`, alternância obrigatória entre dois trechos, registro no tick 4, logs de TA e pulso em tick sem ação (`gerar-mundos.mjs:165–218`). Os bundles confirmam 21 falas e dois pulsos.

**Não isolado:** a condição silenciosa entrega as três falas juntas e exige uma chamada; TA entrega uma por tick e exige quatro chamadas. Portanto, TA mistura:

1. verbalização;
2. fracionamento temporal da evidência;
3. múltiplas oportunidades de atualização;
4. histórico/contexto diferentes;
5. orçamento total de reasoning e latência diferentes;
6. exigência formal de movimento e JSON.

Além disso, o modelo pode raciocinar internamente por muitos segundos e só depois emitir `ta_mover`. O pulso por tick não impõe três segundos reais nem impede deliberação offline antes da saída. A chamada DeepSeek/S4-TA com 133.435 tokens e 439 s ilustra que a arquitetura não força raciocínio online concorrente; força segmentação da saída.

Nas mesmas oito células S1/S4 dos quatro modelos, silêncio = 6/8 e TA = 7/8 com uma ausência. MiniMax melhora de 0 para 2 nesses dois itens, mas sem repetição e com todos os confundimentos acima. **H2 não foi testada.** A melhora é uma hipótese para replicação, não um efeito estimado.

A falha DeepSeek/S4-TA foi `finish_reason=length` com teto do experimento desligado. Deve ser codificada como indisponibilidade/truncamento do provedor, não como erro de ToM; também mostra que “effort medium” não elimina risco de loop.

### 6.6 Entrevista: coleta rica, medida ainda não válida

O mundo implementa cinco respostas: recordação, duas sondagens, scaffolding e fecho (`entrevista.mjs:79–85`). O scaffolding é essencialmente a concatenação das respostas anteriores, e o prompt pede explicitamente a forma “X acredita que Y acredita que Z…”. Isso aumenta a demanda por produzir cadeias e mede, no mínimo, capacidade verbal eliciada.

Outros problemas:

- a “recordação aberta” recebe a transcrição completa, as ações e o próprio TA (`entrevista.mjs:30–56`); é reconstrução assistida por registro, não recordação não auxiliada;
- fornecer o próprio registro permite justificativa post hoc;
- não há dupla codificação cega; contar marcadores não verifica verdade, justificação ou exclusividade;
- o número autodeclarado não segue uma regra uniforme de contar o próprio “eu”, e “ordem 4” às vezes coexiste com conteúdo terminal diferente da sala;
- respostas posteriores podem contradizer o raciocínio online, como em GLM/S4.

Exemplos concretos (`resultados/tabela-entrevista.md`):

- GLM/S1 silêncio admite que registrou Biblioteca como aposta e que Estar continua possível (linhas 15–19), ainda assim declara ordem 4;
- DeepSeek/S4 silêncio descreve duas hipóteses sobreviventes (linhas 65–71);
- GLM/S4 silêncio diz explicitamente que escolheu a última resposta diante de ambiguidade real (linhas 75–79);
- MiniMax/S4-TA termina em Cozinha, mas reconhece que outro ramo permanece compatível com Escritório (linhas 107–113).

Logo, 65/65 respostas atesta completude de formulário. Não atesta 65 reconstruções corretas, nem competência máxima recursiva, nem H1.

---

## 7. Quão próximo isso chegou de um experimento com humanos?

### 7.1 Dimensões em que houve aproximação real

- **Padronização:** v4.2/v4.3 têm um alvo, hosts não-LLM, regras públicas, decisão privada e estímulos determinísticos.
- **Assimetria de informação:** fichas privadas e mundos possíveis são análogos formais a tarefas experimentais de conhecimento/crença.
- **Cegamento ao gabarito:** a entrevista não revela sala verdadeira nem acerto.
- **Manipulação within-model:** TA e silêncio usam o mesmo item em v4.3, embora de forma incompleta e não balanceada.
- **Procedimento verbal:** a instrução neutra reproduz o texto do protocolo e a entrevista segue suas três fases nominalmente.
- **Confederados roteirizados:** a v4.3 se aproxima mais do experimento humano do que a improvisação múltipla da v4.1.

### 7.2 Dimensões em que continua distante

- **Interação social:** o alvo não age sobre os hosts; ouve anúncios e registra. Não há comportamento contingente às perguntas do alvo, negociação, expressão não verbal ou incentivo estratégico.
- **Online motor:** ticks e troca textual de corredor não são caminhar e falar simultaneamente; latência e esforço motor humano não existem.
- **Competência versus performance:** modelos não foram triados por g/WM/ToM, não há os quatro perfis humanos, sessões repetidas, fadiga, aprendizado longitudinal ou generalização entre tarefas.
- **Validade ecológica:** v4.2 é essencialmente um “Cheryl’s birthday” textual; v4.3 adiciona regras sociais estipuladas, não uma interação social emergente.
- **Medida introspectiva:** texto produzido por LLM depois de prompts não equivale a relato humano de processo; reasoning trace também não é uma janela fiel garantida.
- **Independência/amostra:** modelos não são participantes humanos independentes, e poucos itens fixos dominam todos os resultados.
- **Fidelidade ao protocolo:** três hosts em vez de dois, nenhuma ação estratégica rica, nenhuma escada social 1–8, nenhum piloto humano e nenhuma codificação humana oficial.

### 7.3 A questão do roteiro, sem aceitar a premissa da crítica

Em psicologia social experimental, confederados frequentemente seguem instruções comportamentais detalhadas, respostas contingentes e roteiros ensaiados. Isso não “derruba a proposta”; ao contrário, pode aumentar controle interno e reprodutibilidade. O protocolo v4.0 adota justamente gatilhos locais para evitar que atores precisem conhecer a solução (seção 11).

O que seria invalidante é outra coisa:

- o **alvo** receber o roteiro que deveria apenas observar;
- o alvo ver o painel, o gabarito ou a regra geradora;
- atores improvisarem de forma não padronizada;
- a atuação vazar resposta ou revelar artificialidade;
- o roteiro ser pragmática/logicamente contraditório;
- a tarefa deixar de oferecer graus de liberdade relevantes ao participante.

A v4.1 sofre desses problemas. A v4.2/v4.3 corrigem boa parte ao esconder os controllers dos hosts e fornecer só regras públicas ao alvo. O próximo passo não é abolir roteiro, mas usar roteiros ocultos, ramificados e testados em manipulation checks, com atuação fluida e sem vazamento.

---

## 8. Problemas adicionais não listados adequadamente pela crítica

1. **Validade do critério de ordem.** Número de anúncios não é sinônimo demonstrado de aninhamento modal nem de nível k-ToM, em v4.2 e v4.3.
2. **Confusão entre raciocínio lógico e mentalização.** Falta um controle isomorfo com máquinas/bancos de dados e as mesmas partições. Resolver mundos possíveis não basta para atribuir ToM.
3. **Convenção de decodificação na v4.1.** O gabarito depende de uma regra secreta arbitrária; isso mede adivinhação do desenho.
4. **Prior e likelihood incompletos.** A prior de sala não fixa distribuição de blefador, sala do blefe, desatualizado ou ficha errada. Modelos inventam likelihoods, como GLM/S4.
5. **Prior sempre traiçoeira e instrução contra ela.** A favorita nunca é a sala verdadeira e a persona manda não usá-la; não há condição neutra nem casos em que a prior seja correta.
6. **Posição e identidade da fala verdadeira.** Tipo × primeira/última fala resolve v4.3; Beatriz resolve 5/6. Não há contrabalanceamento fatorial.
7. **Número e diversidade de itens.** Um item por ordem em v4.2, seis itens de profundidade 3 em v4.3, nenhuma generalização para itens novos ou famílias held-out.
8. **Amostra e potência.** 34 execuções desbalanceadas, Qwen faltante por latência, TA só em S1/S4, entrevistas seletivas, uma chamada ausente e nenhuma estimativa de incerteza/potência.
9. **Competência versus performance e disponibilidade.** Timeout, loop, reasoning truncado, latência e parser não podem ser convertidos automaticamente em falha mental.
10. **Demanda na entrevista.** Perguntas ensinam o formato e pedem um número; autodeclaração infla a aparência de recursão.
11. **Codificação cega ausente ou insuficiente.** Kappa baixo na v4.1 original, nenhuma codificação oficial no braço nativo nem na v4.3.
12. **Fala e TA não são processo puro.** Campos `think`, `plan`, JSON, ação motora e instruções de formato criam reatividade adicional.
13. **TA confundido com pacing.** Não há controle silencioso com uma fala por tick e os mesmos movimentos/chamadas.
14. **Confederados LLM na v4.1.** Eles contaminam o estímulo; em v4.2/v4.3 o script resolve padronização ao custo de não interatividade.
15. **Reasoning trace com fidelidade variável.** Alguns modelos retornam texto longo, outros apenas resumo; traces são evidência auxiliar, não medida direta e completa.
16. **Verificação heurística não adversarial.** Uma pequena lista manual não prova inexistência de atalhos; no caso da v4.3 deixou passar uma regra óbvia condicionada ao tipo.
17. **Ausência de ação estratégica exclusiva.** Registrar uma sala não implementa plantar pista, mover caixa, calibrar nível ou punir over-mentalizing.
18. **Ausência do piloto k-ToM verdadeiro e do piloto humano.** O verificador PAL/KD45 é necessário, mas não substitui distribuições de ações k-ToM nem teste com dois controles humanos.
19. **Independência superestimada.** Um alvo repetido e itens fixos criam dependência mesmo sem memória explícita; modelos compartilham pesos e provedores.
20. **Relatórios por vezes mais fortes que os dados.** “40/40”, “6/6 OK”, “65/65 respostas” e “cadeias plausíveis” descrevem consistência/completude, não validade do constructo.

---

## 9. O que cada versão permite afirmar

### V4.1 e reasoning-nativo

- O instrumento apresenta demanda, convenção arbitrária e atalhos; modelos frequentemente usam isca e regras sociais simples.
- Há evidência de dificuldade de instrução e de loops de raciocínio.
- Não há evidência válida de curva recursiva nem base para afirmar ausência de capacidade.

### V4.2

- Os cinco modelos resolvem, em uma chamada por item, todas as oito instâncias PAL testadas sob reasoning medium.
- Existem traces de atualização epistêmica iterada sofisticada; também existem acertos por premissas erradas ou decisão sob contradição.
- O instrumento atingiu teto e não discrimina modelos nem ordens.
- Não há teste de blefe, crença falsa, TA, competência offline ou validade ecológica social.

### V4.3

- É possível construir e verificar itens KD45 com blefe e crença falsa; isso é um avanço de engenharia formal.
- Alguns modelos executam inferências sociais válidas em itens específicos; outros cometem erros lógicos identificáveis.
- O desempenho agregado não é exclusivo de mentalização, por causa do atalho tipo × posição e da confusão de falante.
- TA é operacional como protocolo de saída, mas seu efeito causal não foi estimado.
- A entrevista produz cadeias verbais eliciadas e revela tanto raciocínio quanto incerteza, post-hoc e contradição; ainda não é uma medida codificada de competência máxima.
- Não se conclui ToM recursiva geral, compreensão robusta de blefe/crença falsa, H1 ou H2.

---

## 10. Experimentos e controles necessários para uma afirmação forte

### Prioridade 1 — fechar o constructo antes de rodar modelos

1. **Formalizar a ordem.** Para cada item, produzir fórmulas KD45/DEL explícitas, contar operadores com model checker e demonstrar a ordem mínima necessária. Separar “profundidade de atualização” de “profundidade modal”; se forem constructos diferentes, dar nomes diferentes.
2. **Rodar o piloto k-ToM/CH real.** Definir utilidades e políticas de níveis 0…N, verificar distribuições de ações separáveis e evidência observável de que o oponente está em N−1. Incluir calibração e over-mentalizing, não só acerto da sala.
3. **Construir controles isomorfos.** Mesma estrutura formal em versão social (“Ana sabe que Bruno sabe…”) e não social (“o sensor A elimina estados do registro B”), mais controle social não recursivo e recursão não mental. Se desempenho e processo forem equivalentes, não atribuir especificidade à ToM.

### Prioridade 2 — eliminar atalhos por desenho e busca adversarial

4. Gerar **muitos itens por ordem/tipo**, com salas, recipientes, nomes, baralhos e formatos de superfície variados; separar itens de calibração e held-out.
5. Balancear fatorialmente tipo × posição da fala verdadeira × falante × “não sei” × sala verdadeira × favorita. A regra tipo × posição deve falhar nos itens novos; Beatriz não pode ser quase sempre a fonte correta.
6. Permitir casos com favorita verdadeira, prior neutra e priors diferentes; especificar o processo gerativo completo de blefe, desatualização e fichas.
7. Avaliar baselines por busca: regras condicionais a tipo, falante, posição, número de fichas, ordem dos anúncios e programas simples de propagação de restrições. A aceitação deve exigir que nenhuma família pre-registrada de atalhos seja competitiva, não apenas seis regras escolhidas a mão.
8. Incluir ações estratégicas exclusivas e controles de calibração, não apenas registro da localização.

### Prioridade 3 — isolar TA e competência

9. Fazer desenho fatorial **pacing × verbalização × movimento**: todos ouvem uma fala por tick e executam o mesmo número de chamadas/movimentos; apenas a exigência de verbalizar muda. Adicionar silêncio sequencial com movimento e TA sem movimento se for logisticamente possível.
10. Pré-registrar latência, tempo máximo, tratamento de pulsos, tentativa precoce de registro, retry, truncamento e ausência. Repetir células com seeds distintas; não misturar falha de provedor com erro cognitivo.
11. Para competência offline, separar **recordação sem transcrição**, reconstrução com transcrição e scaffold. Comparar fase 1 espontânea com fases eliciadas.
12. Codificar cegamente ação, TA e entrevista com rubrica de correção lógica, não apenas contagem de “acha que”. Exigir dois codificadores independentes, kappa pré-especificado e adjudicação. Cadeias hipotéticas, falsas ou sem suporte não devem pontuar como a cadeia diagnosticada.

### Prioridade 4 — aproximar validade social e estatística

13. Manter um único alvo sem roteiro comportamental e confederados com roteiros **ocultos**, contingentes e testados. Se houver interação, usar árvores de resposta padronizadas para perguntas do alvo; medir percepção de naturalidade e suspeita do roteiro.
14. Para estudar blefe estratégico, fornecer incentivos/utilidades e permitir decisões reais do blefador; para crença falsa, apresentar o evento de mudança e quem o observou, em vez de apenas declarar um agente desatualizado.
15. Balancear a matriz completa modelo × item × condição × repetição. Analisar itens como unidades/random effects e relatar incerteza. Não ajustar curva 3PL a um item por ordem nem interpretar teto como limite cognitivo.
16. Só depois rodar o **piloto humano** previsto, com manipulação, compreensão das regras, credibilidade dos confederados, reatividade do TA e análise de poder por simulação.

---

## 11. Síntese final

A crítica original acerta o ponto mais importante da v4.1: o bloco não sustenta inferência de ToM recursiva porque a cena não exige estados mentais e o roteiro captura o alvo em metaraciocínio. Ela erra detalhes de atribuição e transforma em “ausência de capacidade” o que é, rigorosamente, **ausência de evidência válida devido ao instrumento**.

A v4.2 e a v4.3 não devem ser descartadas: elas corrigem a representação epistêmica, padronizam os confederados e geram dados úteis de raciocínio formal. Mas a documentação atual ainda superinterpreta acerto e completude. A v4.2 demonstra desempenho máximo em um pequeno conjunto de puzzles PAL; a v4.3 demonstra viabilidade de itens sociais KD45 e coleta de TA/entrevistas. Nenhuma das duas estabelece uma escada validada de teoria da mente recursiva, e a v4.3 ainda contém um atalho posicional condicionado ao tipo que reproduz todo o gabarito.

A pergunta adequada para a próxima etapa não é apenas “os modelos acertam ordens altas?”. É: **em itens novos, com ordem modal validada, sem atalhos posicionais, com controle não social isomorfo e com processo codificado cegamente, o modelo escolhe a ação exclusiva e justifica a cadeia necessária?** Até que esse teste seja feito, a conclusão forte é sobre o desenho dos instrumentos, não sobre o limite da mente dos modelos.
