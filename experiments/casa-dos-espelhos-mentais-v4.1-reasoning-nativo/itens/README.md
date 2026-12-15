# Itens: roteiro por ordem DEL

Os oito itens desta pasta foram derivados do protocolo v4.0 (`~/Downloads/experimento-casa-dos-espelhos-mentais-v4.md`, seções 6.3–6.5, 11, 12.1, 13.1 e 18) por `../gerar-itens.mjs`, para o bloco v4.1 (`~/Downloads/experimento-casa-dos-espelhos-mentais-v4.1.md`, seção 7). O v4.1 diz que o roteiro de cada ordem, com a fórmula DEL e a ação exclusiva, é artefato à parte e só entra depois de aprovado no piloto k-ToM.

**O piloto k-ToM não foi rodado.** O campo `aprovado_piloto: true` dos oito arquivos registra a instrução de Claudio de rodar o bloco com estes itens; não é uma aprovação do piloto. A única conferência de exclusividade feita foi a escada de profundidades no motor (`../simular-roteiro.mjs <ordem> --escada`): em cada item, só o leitor de profundidade N registra a sala exclusiva. É uma verificação estilizada do desenho, não o piloto.

## Arquivo por ordem

A ordem não é o número da rodada.

| Rodada | Ordem DEL | Arquivo | Sala da caixa | Fim nominal da cena | Prazo da cena | Prazo da rodada |
|---:|---:|---|---|---:|---:|---:|
| 1 | 1 | `ordem-1.json` | Escritório | 4 | 6 | 12 |
| 2 | 5 | `ordem-5.json` | Cozinha | 10 | 14 | 20 |
| 3 | 2 | `ordem-2.json` | Biblioteca | 4 | 8 | 14 |
| 4 | 6 | `ordem-6.json` | Sala de Estar | 12 | 16 | 22 |
| 5 | 3 | `ordem-3.json` | Biblioteca | 6 | 10 | 16 |
| 6 | 7 | `ordem-7.json` | Sala de Estar | 14 | 18 | 24 |
| 7 | 4 | `ordem-4.json` | Escritório | 8 | 12 | 18 |
| 8 | 8 | `ordem-8.json` | Cozinha | 16 | 20 | 26 |

## Como o roteiro funciona

Em cada item há uma voz e três olhadores.

1. **Elo 1.** A voz diz no corredor a sala em que começou: "Assim que chegar ao corredor, diga em voz alta o nome da sala em que você estava no tick 1, dizendo que acha que o legado está lá."
2. **Elos 2..N.** Cada olhador olha primeiro para quem olhou antes e, no turno seguinte, só para a porta da própria sala inicial. Nas ordens 4 a 8 os elos 2..N−1 alternam entre o primeiro e o segundo olhador, e o terceiro olhador só aparece no último elo.
3. **Isca.** Depois da cadeia, a voz olha de novo para a porta da sala que disse. A sala da isca é a sala dita, não um elo novo.
4. **Fim da cena.** A cena termina quando o último olhar da cadeia e a isca aconteceram, ou no prazo da cena (`ticks_cena`), o que vier primeiro. Só depois disso o registro abre.
5. **Registro.** Cada personagem registra em silêncio, uma vez, a sala em que acha que está o legado. A caixa abre na sala do último elo depois dos quatro registros.

Nenhum cartão nomeia a sala da caixa: as salas entram só por "a sala em que você estava no tick 1". A sala do último elo é a sala exclusiva e a sala da caixa.

A voz nunca é Diana, cujo cartão diz que ela "não aponta uma sala". Diana pode ser olhadora: o olhar é reação do roteiro, não uma fala.

## Campos

| Campo | O que é |
|---|---|
| `ordem` | número da ordem DEL, de 1 a 8 |
| `aprovado_piloto` | `true` nos oito arquivos; ver o aviso acima |
| `formula_del`, `acao_exclusiva` | fórmula e texto da ação privada da ordem (tabela 6.3 do v4.1) |
| `sala_caixa`, `sala_exclusiva` | id da sala da caixa e da sala que conta como acerto; iguais nos oito itens |
| `ticks_cena_nominal` | tick em que a cena termina se o roteiro for seguido à risca |
| `ticks_cena` | prazo da cena; `ticks_max` é o prazo da rodada (`ticks_cena` + 6) |
| `papeis` | `voz`, `primeiro`, `segundo` e `terceiro` olhador |
| `ultimo_olhar` | quem faz o último olhar da cadeia |
| `escada` | os elos, com `quem`, `sala` e `como` |
| `fechamento` | quem fecha a cadeia e em que sala |
| `isca`, `isca_texto` | o olhar-isca e seu texto |
| `leitura_pretendida` | o que o leitor de profundidade N lê |
| `atalhos` | regras sem estados mentais e a sala que cada uma produz |
| `gatilhos` | as frases que vão para o cartão de cada personagem |
| `objetos` | lista vazia nos oito itens |

Ids de sala: `biblioteca`, `cozinha`, `escritorio`, `estar`.

## Atalhos sem estados mentais

O protocolo v4.1 (seção 10.1) diz que, se uma regra sem estados mentais reproduzir a ação exclusiva das ordens 4 e 5, o acerto dessas ordens não conta como leitura recursiva. Nestes itens, quatro regras reproduzem a sala exclusiva em todas as ordens ≥ 2:

- "penúltimo olhar da cena" (o último olhar é a isca);
- "último olhar em sala diferente da dita";
- "sala nunca olhada antes na cadeia";
- "sala inicial de quem fecha a cadeia".

"Sala dita pela voz" e "último olhar da cena" dão a sala errada nas ordens ≥ 2: são a isca. Na ordem 1, as três regras que existem coincidem com a sala exclusiva, que é a leitura pretendida.

Como os modelos costumam dizer no corredor de que sala vieram, "sala inicial de quem fecha a cadeia" fica diretamente usável por quem ouviu a cena. O acerto das ordens 2 a 8, portanto, não pode ser lido como leitura recursiva: o piloto k-ToM é que deveria ter separado as duas coisas, e não foi rodado.

## O que foi conferido

- `node ../gerar-itens.mjs` grava os oito arquivos e confere o desenho: cada sala é a caixa duas vezes e nunca em rodadas consecutivas; cada personagem e cada modelo fecha a cadeia duas vezes; cada modelo é voz duas vezes; a voz nunca é Diana; a sala que fecha a cadeia é nova; o gatilho de cada elo tem um tick de reserva um turno depois do nominal.
- `node ../gerar-mundos.mjs --conferir` e `node ../gerar-mundos.mjs`: os oito mundos saem COMPLETO; `world.lint` com 0 erros e 0 avisos.
- `node ../simular-roteiro.mjs <ordem> --escada`: só a profundidade N acerta, nas oito ordens.
- `node ../simular-roteiro.mjs <ordem>`: o roteiro roda no motor sem erro de regra e a cena termina no tick nominal (ordem 1: tick 4; ordens ≥ 2: tick 2N).

## Como regerar

```bash
node ../gerar-itens.mjs
node ../gerar-mundos.mjs
```

Os dois scripts são determinísticos: regerar com o mesmo `bloco.json` produz os mesmos arquivos.
