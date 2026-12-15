# Quarta revisão independente — Casa dos Espelhos Mentais v4.4, revisão 3

**Revisor:** Kimi K3.1 Pro  
**Escopo:** R3-1–R3-5, código, 24 itens, 240 mundos, entrevista, pacote cego e documentação da rev3.  
**Critério:** separo (a) erro/inconsistência atual, (b) requisito explicitamente pendente e (c) afirmação documental forte demais. “Bloqueante” é qualificado pelo escopo da coleta.

## 1. Veredito

**A rev3 está aprovada somente para um piloto pequeno de engenharia, legibilidade e inspeção de traces. Não está aprovada para piloto substantivo do instrumento nem para coleta confirmatória.**

As cinco correções anunciadas têm implementação real, mas duas estão incompletas no escopo que a documentação sugere:

1. **R3-1 corrigiu o canal dos baralhos, não eliminou os atalhos públicos.** Reproduzi o emparelhamento por conteúdo e o máximo 0,50 **da bateria implementada**. Entretanto, uma regra binária muito simples, usando apenas a prior pública e a posição da sala favorita entre as falas, acerta **15/24**. Um limiar do ID público acerta **16/24**. Logo, a exclusividade não mental continua não demonstrada no banco fixo.
2. **R3-2 neutralizou os mundos online NS, mas não o mundo de entrevista NS.** O mundo efetivamente gerado ainda contém “Casa dos Espelhos Mentais”, “A Casa” e “Seja sincera”. O verificador audita o lore-fonte, não esses campos do mundo de entrevista.

Há ainda uma **incorreção latente da acessibilidade epistêmica no tipo BLEFE**: o código não condiciona os mundos ao fato de o anfitrião conhecer o próprio papel de blefador/não blefador. Minha reconstrução corrigida mostrou que **isso não altera falas, suportes ou posteriores dos 24 itens atuais**; portanto não é um novo bloqueante desses artefatos, mas deve ser corrigido antes de gerar held-out ou reutilizar o atualizador.

### Escopo permitido agora

Pode-se executar **1–2 itens, 1–2 modelos, uma repetição e poucas condições**, com autorização de custo e cena real de preflight, para testar carregamento, parsing, prazo, custo, observações, ações e continuidade. O braço **online NS pode participar**: seus 120 mundos estão neutralizados nos campos testados. A **entrevista NS deve aguardar R4-2**. Nenhuma inferência sobre ToM, exclusividade, efeito causal de TA, social−NS ou memória/competência é válida nesse piloto.

## 2. Verificações executadas

Nenhuma chamada LLM paga foi feita. Não modifiquei código nem artefatos da pasta original, exceto este relatório. A regeneração ocorreu em cópia no scratch.

- `node gerar-itens.mjs`: 24 itens, 12/12 tipos.
- `node verificar-itens.mjs`: **5 testes OK; 12 pares de decks idênticos/0 erros; 24/24 itens OK; regressão R3-1 = 12/24; máximo da bateria = 0,50**.
- `node gerar-mundos.mjs`: **240 mundos**.
- `node verificar-isomorfismo.mjs`: **OK, 120 pares + regras/lore-fonte de entrevista NS**.
- `node testes-falhas.mjs`: **OK, 10 casos**.
- Itens, mundos e `resultados/verificacao-itens.json` regenerados ficaram **byte a byte idênticos** aos entregues (`diff`, sem diferenças).
- `lintWorld` nos 240 mundos: **0 erros, 240 warnings, 1.344 infos**.
- Não há `maxTokens` nos 240 mundos.
- Pacote sintético social+NS: **2 unidades, 67 colunas**, respostas p1–p5 e aliases por fase; sem `I01`, `sala_caixa`, `tipo_real` ou modelo no pacote; chave separada.
- Mundo de entrevista NS sintético: memória/chat carregados e lint sem erro, mas a auditoria textual independente encontrou os vazamentos descritos em R4-2.
- Busca independente confirmou que **ordem pública dos anfitriões + padrão sei/não** está emparelhada entre tipos e dá apenas **12/24**; esse canal específico não é um novo atalho.
- Reimplementação independente com acessibilidade corrigida por papel: **0/24 divergências nas falas reais, na sobrevivência do mundo real ou na unicidade final; 0 divergências de contagens/posteriores d=0..3**.

## 3. Confronto com R3-1–R3-5

| Achado da terceira revisão | Veredito na rev3 | Evidência e limite |
|---|---|---|
| **R3-1 — emparelhamento por conteúdo e bateria** | **Implementado no canal visado; problema geral persiste** | `gerar-itens.mjs:205–223` busca B e C sobre o mesmo trio; `par_decks_idx` é gravado em `:283`; o verificador `:400–415` exige 12 pares, um de cada tipo, decks idênticos. Bateria e regressão reproduzidas. Novos atalhos usam prior/falas e ID, não diferenças de decks: ver R4-1. |
| **R3-2 — neutralidade NS** | **Online corrigido; entrevista incompleta** | Título/léxico NS, `meta.name` e `agentWorldName` online estão corretos (`regras-lore.mjs:56,68–73`; `gerar-mundos.mjs:185–188`). A entrevista gerada ainda vaza enquadramento mental: R4-2. |
| **R3-3 — codificação por fase e cegamento honesto** | **Núcleo implementado** | `preparar-codificacao.mjs:42–50` gera 67 colunas; `:72–75` explicita fases e a limitação condição/enquadramento; `:74–75` traz p1–p5 e aliases. Adjudicação existe para todos os campos. Resta qualificar a vinculabilidade de item/repetição: §6. |
| **R3-4 — teste do desatualizado, massas e nome** | **Corrigido** | `verificar-itens.mjs:169–182` usa `s=0`, falante `j=0`, referência `s=1` e mesma carta; `:116–119` assevera 0,5 por família; `:277` usa `mundos_com_likelihood`. |
| **R3-5 — taxonomia de falhas** | **Corrigido** | `falhas.mjs:3` testa `parse_ok === false` antes das strings; ambos os runners importam a função; os 10 casos passam. |

## 4. Erros atuais e correções necessárias

### R4-1 — Bloqueante substantivo: ainda há atalhos públicos fora da bateria

#### Regra principal, simples e com cobertura total

Para cada item, sejam **P** a primeira sala dita e **U** a última sala dita:

> **Se P for a sala favorita declarada na prior, escolher P; caso contrário, escolher U.**

Resultado: **15/24, cobertura 24/24**. Não usa `tipo`, verdade, ID, baralhos nem estados mentais.

| Relação pública | Itens | Regra | Acertos |
|---|---:|---|---:|
| primeira sala dita = favorita | 3, todos BLEFE | primeira | 3/3 |
| demais casos | 21 | última | 12/21 |
| **Total** | **24** |  | **15/24** |

Erros: **I01, I06, I07, I11, I16, I19, I21, I22, I24**. A regra explora justamente a assimetria estrutural já reconhecida: em BLEFE a fala verdadeira é a primeira; em CRENÇA FALSA é a última. Emparelhar decks não emparelha a relação entre prior, salas ditas e tipo.

Outras regras independentes encontradas, todas com cobertura 24/24:

| Regra pública | Acertos | Observação |
|---|---:|---|
| `ID > 10 ⇒ primeira sala dita; ID ≤ 10 ⇒ última` | **16/24** | Correlação arbitrária do banco, mas atualmente observável; erros I01, I06, I07, I13, I15, I17, I18, I20. |
| Mapear apenas a categoria da sala favorita para primeira/última | **16/24** | Mostra desbalanceamento da identidade da favorita entre tipos. |
| Mapear apenas a sala dita por Beatriz (ou “não”) para primeira/última | **16/24** | Canal falante×sala efetivamente dita, ausente da bateria. |
| Ordem dos anfitriões + par ordenado de salas ditas, com categorias ajustadas in-sample | **24/24** | Regra muito sobreajustada (21 grupos); não a apresento como atalho robusto, apenas como razão para exigir held-out. |

O ID está efetivamente no estímulo em `regras-lore.mjs:35,56`; também aparece em `gerar-mundos.mjs:186–187`. Paridade equilibrada não elimina limiares numéricos.

**Consequência:** a frase “máximo 0,50 **da bateria implementada**” continua tecnicamente verdadeira e foi reproduzida. O erro é tratar essa bateria como validação suficiente do instrumento. O banco atual ainda permite solução acima desse teto por regras simples que não computam estados mentais.

**Correção completa:**

1. Adicionar como regressões a regra favorita×primeira/última, limiares numéricos do ID, categoria da favorita, primeira/última/par de salas ditas e cruzamentos falante/posição×sala dita. Reportar sempre acertos/total e cobertura.
2. Remover o ID do lore e de qualquer nome visível ao participante; mantê-lo apenas em vars, arquivos e chave interna. Não há função cognitiva para expor `Ixx`.
3. Balancear a **identidade da sala favorita** entre tipos, não apenas favorita verdadeira/outra, e auditar as distribuições condicionais de salas ditas×posição×falante×prior. Se necessário, regenerar pares com essas restrições.
4. Manter os perfis públicos ordem×sei/não emparelhados — verifiquei que atualmente estão — e incluir esse pareamento como assert do verificador.
5. Congelar a bateria ampliada e testar num banco novo com sementes novas. Não chamar sucessivos ajustes in-sample de confirmação independente.
6. Considerar a solução estrutural já declarada como pendente: quebrar tipo×posição com mais falas/anfitriões. Sem isso, cada novo vazamento do tipo reativa a regra oráculo 24/24.

### R4-2 — Bloqueante da entrevista NS: o mundo gerado ainda não é neutro

**Onde:**

- `entrevista.mjs:141`: `meta.name` é sempre `Casa dos Espelhos Mentais v4.4 ...`, inclusive com `enq=nao_social`.
- `entrevista.mjs:142`: `agentWorldName` é sempre `A Casa`, não `O Sistema`.
- `entrevista.mjs:185`: a persona NS contém **“Seja sincera”**, termo expressamente proibido por `TERMOS_SOCIAIS_NS`.
- `verificar-isomorfismo.mjs:79–85` testa apenas `regrasPublicas` e `loreEntrevista`; não testa o objeto de entrevista gerado, sua meta, persona, verbos, scripts ou salas.

Meu mundo NS sintético contém literalmente:

```text
name = Casa dos Espelhos Mentais v4.4 · entrevista offline (cega, nao_social) · I01
agentWorldName = A Casa
persona = ... Seja sincera sobre o que conseguiu ou não sustentar ...
```

Assim, as afirmações amplas de “NS sem termos sociais no texto” em `README.md:40` e `RELATORIO-CORRECOES.md:42` não valem para o mundo completo de entrevista.

Há também mistura lexical menor no braço social: `entrevista.mjs:123,129` pergunta sobre “pessoa/sensor” e “pessoas/sensores” mesmo no social. Deve usar apenas pessoas/anfitriões nesse braço.

**Correção completa:**

- Condicionar `meta.name` e `agentWorldName` ao enquadramento, como já ocorre em `gerar-mundos.mjs`.
- Trocar a formulação NS por algo neutro, por exemplo “Relate com precisão o que conseguiu ou não sustentar”.
- Remover “sensor” das sondas sociais.
- Extrair/reutilizar uma função de texto visível e aplicar `TERMOS_SOCIAIS_NS` ao **mundo de entrevista efetivamente gerado**, nos dois modos e para todos os itens, cobrindo meta, lore, persona/goal, verbos, scripts, regras, salas e portas. Não procurar apenas no lore-fonte.
- Regenerar os mundos de entrevista usados no piloto e repetir lint + auditoria. Não é necessário regenerar os 240 mundos online para esta correção.

### R4-3 — Erro latente do atualizador BLEFE; sem efeito nos 24 artefatos atuais

**Onde:** `gerar-itens.mjs:97–118` e `verificar-itens.mjs:52–74`.

No bloco BLEFE, `knowledge` agrupa os mundos apenas pela carta observada de `j`. Ele inclui tanto mundos `b=j` quanto `b≠j`. Entretanto, o anfitrião sabe se **ele próprio** é o blefador. Sua célula de acessibilidade deve condicionar esse papel, além do tipo e da própria carta.

Encontrei mundos contrafactuais em prefixos reais do banco nos quais a função atual diz `knows=false`, enquanto a acessibilidade por papel diz `knows=true`; exemplo: I01, prefixo 1, mundo 182 (`w=12`, `b=2`), anfitrião Caio. Isso mostra que a função não implementa a semântica privada geral.

**Controle importante contra uma conclusão forte demais:** minha reconstrução com `(q.b===j) === (p.b===j)` produziu, para os 24 itens:

- exatamente as mesmas falas públicas;
- sobrevivência do mundo real em todos os prefixos;
- mesma sala única final;
- **mesmas contagens e posteriores d=0..3**.

Logo, não contesto os JSONs/posteriores atuais por esse motivo. O defeito é latente no gerador/verificador e pode afetar novos itens ou contraexemplos.

**Correção:** calcular o conhecimento de cada mundo `idx` com referências que tenham a mesma carta de `j` e o mesmo papel privado de `j` em BLEFE. Adicionar testes unitários após um anúncio que diferencie `b=j` de `b≠j`, tanto para o blefador quanto para um não blefador. Corrigir antes de gerar held-out; depois regenerar/reverificar qualquer banco novo.

### R4-4 — Metadados e relatório misturam rev2/rev3

Não afeta o constructo, mas prejudica proveniência:

- `README.md:59` chama `bloco.json` de `4.4-rev2`, embora `bloco.json:3` diga `4.4-rev3`.
- `RELATORIO-CORRECOES.md:35–43`, intitulado “Verificação executada nesta revisão”, ainda informa máximo **0,541667** e perfis de comprimento da rev2; a execução rev3 dá **0,50 e conteúdo idêntico**.
- `gerar-mundos.mjs:209` grava protocolo `...rev2`; `entrevista.mjs:174,212` grava/imprime `rev2`.

Corrigir os rótulos antes dos bundles reais para que manifest/protocolo não atestem a versão errada.

## 5. Requisitos pendentes explicitamente declarados — não são novos bugs

Os documentos já reconhecem corretamente:

- ausência de model checker de ordem modal e de pilotos k-ToM/CH com utilidades;
- ausência de ação estratégica exclusiva, incentivo real ao blefe e evento ecológico de crença falsa;
- caráter estrutural tipo×posição e `posN` 12/12/0;
- banco atual de calibração e necessidade de held-out;
- ausência de coleta LLM rev3, piloto humano, codificadores, kappa/adjudicação e poder;
- TA como segmentação textual, não simultaneidade motora real nem três segundos físicos;
- impossibilidade de uma bateria finita provar ausência de toda heurística;
- fase 2b eliciativa e diferença cega/assistida também por repetição/saliência.

Essas pendências bastam para impedir coleta confirmatória, mas não devem ser apresentadas como promessas já cumpridas ou como defeitos recém-descobertos.

## 6. Afirmações documentais que ainda precisam de precisão

1. **Cegamento de item/repetição:** `RUBRICA-CODIFICACAO-CEGA.md:3` e `PREREGISTRO.md:52–53` dizem “cego ao item/repetição”. O pacote não mostra os rótulos, mas unidades do mesmo item repetem decks, prior e regras; o codificador pode reconhecê-las e vinculá-las. Tipo/verdade também podem ser deduzidos por quem resolver o estímulo completo. A formulação correta é **“sem acesso aos rótulos e à chave selada”**, acrescentando que item/repetição são potencialmente reconhecíveis e tipo/verdade dedutíveis. Randomizar a ordem separadamente por codificador e avaliar reconhecimento/ancoragem.
2. **Máximo 0,50:** está corretamente escopo-limitado na maior parte dos textos e não deve ser substituído por “prova de ausência de atalhos”. Acrescentar o histórico da quarta auditoria: regra favorita×posição 15/24 e ID 16/24.
3. **NS neutro:** restringir a afirmação positiva aos 120 mundos online até R4-2 ser corrigido; atualmente não vale para a entrevista completa.
4. **Versões:** corrigir os pontos de R4-4; não deixar o relatório da rev3 citar a saída da rev2 como se fosse atual.

## 7. Condições de avanço

### Piloto pequeno de engenharia — aprovado com limites

- 1–2 itens de calibração, 1–2 modelos, uma repetição e poucas condições.
- Online social e/ou NS permitidos; entrevista social apenas para engenharia; **entrevista NS somente após R4-2**.
- Autorização prévia de custo, provedor/cena real de preflight, `maxTokens` desligado e inspeção de `request_payload`, observações, ações, `reasoning_trace`, `reasoning_tokens`, `finish_reason`, parsing e bundles por tick.
- Nenhuma estimativa de ausência de atalhos, validade social−NS, ordem de ToM, efeito de TA ou H1 de memória/competência.

### Piloto substantivo do instrumento — não aprovado

Exige, no mínimo:

1. corrigir R4-1, ampliar a bateria e revalidar/regenerar o banco conforme necessário;
2. retirar IDs do estímulo e congelar a nova bateria;
3. corrigir R4-2 para qualquer contraste/entrevista NS;
4. corrigir R4-3 antes de novos itens;
5. inspecionar traces do piloto de engenharia e testar o formulário/coders com unidades de cada condição/fase;
6. documentar as limitações residuais sem chamar o resultado de validação de exclusividade ou ToM recursiva.

### Coleta confirmatória — não aprovada

Além dos erros atuais, exige as pendências já declaradas: banco held-out novo, plano congelado, execução ponta a ponta, evidência de falhas tratadas, piloto humano/poder quando aplicável e codificação humana confiável. Os 240 lint OK e os 24 itens formalmente únicos não suprem esses requisitos.

## 8. Síntese

A rev3 é deterministicamente reproduzível e implementa de forma verificável o emparelhamento de decks, a neutralidade online NS, a codificação por fase, os testes do desatualizado/massas e a taxonomia de falhas. O modelo corrigido por papel confirma os artefatos atuais. Isso é progresso real.

Mas **o problema dos atalhos públicos não está resolvido fora do canal dos decks**, e **a entrevista NS ainda contém enquadramento mental**. Portanto, a resposta prática é: **sim para um piloto pequeno estritamente de engenharia; não para piloto substantivo ou coleta confirmatória antes de nova correção e verificação.**
