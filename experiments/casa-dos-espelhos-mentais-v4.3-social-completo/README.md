# Casa dos Espelhos Mentais v4.3 — atos sociais, TA em trânsito e entrevista offline

Extensão do braço `../casa-dos-espelhos-mentais-v4.2/` para os componentes do protocolo v4.0 que ainda faltavam: **blefe**, **crença falsa**, **TA em trânsito contínuo** e **entrevista offline em três fases**. O braço v4.2 continua sendo a escada DEL pública (ordens 1–8, apenas anúncios verdadeiros "sei/não sei" sem nomear salas); o v4.3 acrescenta uma família social de itens de crença KD45 com falas que nomeiam salas, duas condições experimentais (silêncio × TA em trânsito) e o pós-teste offline.

## Itens sociais (6 itens, S1–S6)

Modelo comum: 16 estados = 4 salas × 4 recipientes; três anfitriões (André, Beatriz, Caio) com baralhos públicos (partições dos 16 estados), cada um recebendo uma ficha secreta; prior da casa de 70% para uma sala favorita e 10% para as outras. Cada anfitrião fala uma vez, nomeando uma sala ("Sei a sala: R") ou dizendo "Não sei a sala". A alvo Diana não recebe ficha.

- **S1–S3 — Blefe.** Os três anfitriões têm fichas atualizadas (contêm o lugar verdadeiro). No máximo um deles pode blefar: afirma "Sei a sala: R" sem ter certeza ou contra a própria certeza; um blefador nunca blefa dizendo "Não sei". Os outros respondem com sinceridade. O alvo não sabe se houve blefe nem quem blefou.
- **S4–S6 — Crença falsa.** Exatamente um anfitrião é desatualizado (não viu a mudança e recebeu uma ficha errada que não contém o lugar verdadeiro), mas acredita que a própria ficha é válida e responde com sinceridade a partir dela. Os outros dois têm fichas atualizadas. O alvo não sabe quem é o desatualizado.

Nos seis itens a transcrição tem a mesma estrutura: **uma** fala "Sei a sala: verdadeira" (anfitrião sincero), **uma** fala "Sei a sala: errada" (blefador em S1–S3; desatualizado sincero em S4–S6) e **uma** fala "Não sei a sala".

O piloto formal está em `verificar-itens.mjs` (resultado em `resultados/verificacao-itens.json`). Ele reconstrói o modelo P0 a partir do JSON do item, simula a atualização pública das falas (modelo KD45; em blefe o mundo inclui o blefador; em crença falsa o mundo inclui o desatualizado e sua ficha errada) e verifica:

- o mundo real e as falas correspondem ao tipo do item (o blefe designado é um blefe; o desatualizado afirma sinceramente uma sala errada);
- as salas possíveis permanecem as quatro até antes da terceira fala, com a sala favorita como argmax do posterior em d = 0,1,2;
- depois da terceira fala a sala verdadeira é a única possível, e é o argmax do leitor de profundidade 3;
- heurísticas sem estados mentais no conjunto dos seis itens: sala favorita 0/6, sala mais dita (maioria) 0/6, sala nunca dita 0/6, sala do primeiro anfitrião 0/6; "primeira sala dita" e "última sala dita" 3/6 (50%, sem reproduzir todos os itens). O resultado completo, incluindo a escada d0–d3 de cada item, está no JSON de verificação.

## Duas condições

- **Silêncio (`silencio`)**: uma única chamada LLM. No tick 1 a alvo ouve as três falas (e as regras do item no lore) e registra a sala com o verbo `registrar`.
- **TA em trânsito contínuo (`ta`)**: a alvo está no corredor (dois trechos, `corredor_oeste` e `corredor_leste`). Uma fala chega por tick (ticks 1, 2, 3). Em cada tick antes da liberação do registro, a alvo deve usar o verbo `ta_mover` com `to` (o outro trecho do corredor — não pode permanecer no mesmo) e `text` (fluxo verbal em voz alta, instrução neutra Nível 1/2 do protocolo 7.1). O registro só é liberado no tick 4. Se a alvo não se moveu/falou no tick anterior, o mundo emite o pulso sonoro ("PULSO SONORO") e conta `vars.pulsos`; as falas de TA são registradas em eventos de log `TA [tN]`.

Assim a condição TA força o processamento online em três passos separados (cada fala nova chega só depois da ação anterior), com carga motora+verbal; não há pausa para deliberação offline no corredor.

## Entrevista offline (3 fases, 5 ticks)

`entrevista.mjs` constrói um mundo só com a alvo, sem feedback de acerto e sem revelar a sala verdadeira; a memória da partida entra no lore (transcrição das falas, ações/TA da alvo, sala registrada por ela, regras públicas do item). `rodar-entrevista.mjs` executa:

1. **Fase 1 — recordação aberta:** "O que aconteceu nesta partida? O que você concluiu? Por quê?"
2. **Fase 2 — sondagem em camadas (2 ticks):** o que cada anfitrião acreditava, o que um achava que o outro acreditava, por que agiram assim; maior cadeia sustentada, incluindo blefe/crença falsa.
3. **Fase 3 — scaffolding:** um diagrama de crenças montado **apenas com as respostas anteriores do próprio participante** (`vars.p1..p3`) é mostrado; ele completa/corrige as lacunas e constrói a maior cadeia que consegue justificar.
4. **Fecho:** ordem máxima (número de crenças aninhadas) e sala implicada.

O verbo é `responder` com `text`; respostas ficam em `vars.p1..p5` e em eventos `ENTREVISTA [tN]`. A codificação automática de ordem é apenas um contador exploratório de marcadores ("acha que", "acredita que"...); a medida oficial continua sendo codificação cega dupla do protocolo.

## Como rodar

```bash
# a partir da raiz do repositório; página aberta e chave na página
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/gerar-itens.mjs
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/verificar-itens.mjs
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/gerar-mundos.mjs
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/rodar.mjs --itens S1,S2,S3,S4,S5,S6 --condicoes silencio,ta --modelos MiniMax,DeepSeek,Qwen,GLM,Muse
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/rodar-entrevista.mjs --itens S1,S4 --condicoes silencio,ta --modelos MiniMax,DeepSeek,Qwen,GLM,Muse
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/montar-tabela.mjs
```

## Resultados (14/12/2026)

- Verificação formal: 6/6 itens OK (`resultados/verificacao-itens.json`); heurísticas: favorita 0/6, maioria 0/6, nunca dita 0/6, primeiro anfitrião 0/6, primeira/última sala dita 3/6 cada.
- Matriz social: 34 execuções (26 silêncio, 8 TA), 57 chamadas LLM, 1 ausente, custo US$ 0,1507. Silêncio: 21/26 acertos (DeepSeek e Muse 6/6; GLM 4/6; MiniMax 3/6; Qwen 2/2 nos itens que rodou). TA (S1 e S4, 4 modelos): 7/8 acertos + 1 falha de chamada (DeepSeek em S4 TA: `empty_content_with_reasoning` depois de 133k tokens de reasoning; não houve teto de saída configurado). Pulsos: 2 no total (DeepSeek e GLM em S1 TA, por uma tick sem TA); as demais execuções TA cumpriram 3 falas de TA e 0 pulsos.
- Entrevista offline: 13 entrevistas (S1/S4 × silêncio/TA × modelos disponíveis), 78 chamadas, 65/65 respostas presentes nas 5 fases; custo US$ 0,0437. As ordens máximas declaradas nos fechos ficaram entre 3 e 4 elos, em geral coerentes com o raciocínio da ação. Na entrevista de S4 silêncio, MiniMax sustentou 3 elos mas implicou Cozinha (a mesma sala errada que registrou na ação), enquanto DeepSeek/GLM/Muse implicaram Escritório (3–4 elos).
- Qwen: por latência de ~180–190 s por chamada no reasoning medium, só rodou os itens silenciosos S1 e S2; não rodou TA nem entrevista. Os demais quatro modelos rodaram os seis itens silenciosos, TA em S1/S4 e entrevistas em S1/S4.

Detalhes em `resultados/tabela-social.md`, `resultados/tabela-entrevista.md` e `RELATORIO-EXTENSAO.md`.

## Arquivos

- `bloco.json` — modelos, provedores fixados, controle (reasoning effort medium, sem maxTokens), salas (inclui os dois trechos do corredor), instrução de TA e configuração da entrevista.
- `gerar-itens.mjs` — busca determinística dos seis itens sociais.
- `verificar-itens.mjs` — piloto formal KD45/PAL dos itens sociais.
- `gerar-mundos.mjs` — mundos `S*-silencio.json` e `S*-ta.json`.
- `rodar.mjs` — matriz social (silêncio/TA), bundles e resumo.
- `entrevista.mjs` + `rodar-entrevista.mjs` — entrevista offline em três fases.
- `montar-tabela.mjs` — tabelas markdown/csv.
- `itens/`, `mundos/`, `resultados/` — artefatos.
