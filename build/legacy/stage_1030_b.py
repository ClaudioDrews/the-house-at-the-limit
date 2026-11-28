#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""EN-10.3 · Stage B — a suite P8 (P8.1–P8.4) no DSL real + fitas de calibracao.

Acrescenta, de forma aditiva:
  * os quatro protocolos P8 como `proto('8.1'..'8.4')` no bloco HL_WORLD;
  * as fitas de calibracao `mock://tape` embutidas no proprio HTML (P8_TAPES);
  * a matriz do piloto calibrado (P8_PILOT);
  * o optgroup P8 no seletor de cenarios da UI.
"""
import pathlib

P = pathlib.Path('/workspace/build/work2.html')
t = P.read_text(encoding='utf-8')
before = len(t)

P8 = pathlib.Path('/workspace/build/p8_source.js').read_text(encoding='utf-8')
if 'proto(\'8.1\'' in t:
    raise SystemExit('PATCH FAIL: a suite P8 ja esta no build')


def sub(old, new, label='', count=1):
    global t
    n = t.count(old)
    if n != count:
        raise SystemExit('PATCH FAIL [%s]: esperado %d ocorrencia(s), achei %d de:\n%s' % (label, count, n, old[:320]))
    t = t.replace(old, new)


# --- 1) os quatro protocolos + as fitas, antes de `function scenario(key)` ---
sub(
"""function scenario(key) {
  const copy = x => JSON.parse(JSON.stringify(x));""",
P8 + """
function scenario(key) {
  const copy = x => JSON.parse(JSON.stringify(x));""",
'P8 suite no bloco HL_WORLD')

# --- 2) exporta as fitas e a matriz do piloto pela API do HL_WORLD ---
sub(
"""const API = { DEFAULT_WORLD, AUTHOR_GUIDE, scenario, CATALOG_INDEX, shuffled, mulberry32, HOUSE_PLAN, HOUSE_INDEX, HOUSE_CONDITIONS, HOUSE_REDESIGN, RESEARCH_INDEX, ALL_HOUSE_INDEX: HOUSE_INDEX.concat(RESEARCH_INDEX.map(x=>({...x,layout:"merge",redesign:true}))), houseSource, houseCondition };""",
"""const API = { DEFAULT_WORLD, AUTHOR_GUIDE, scenario, CATALOG_INDEX, shuffled, mulberry32, HOUSE_PLAN, HOUSE_INDEX, HOUSE_CONDITIONS, HOUSE_REDESIGN, RESEARCH_INDEX, ALL_HOUSE_INDEX: HOUSE_INDEX.concat(RESEARCH_INDEX.map(x=>({...x,layout:"merge",redesign:true}))), houseSource, houseCondition,
  // EN-10.3: fitas de calibracao mock://tape da suite P8 e a matriz do piloto
  P8_TAPES, P8_PILOT };""",
'P8_TAPES/P8_PILOT na API do HL_WORLD')

# --- 3) optgroup P8 no seletor de cenarios da UI ---
sub(
"""<option value="r1_market">DeepSeek R1 · Signal Market</option></optgroup></select>""",
"""<option value="r1_market">DeepSeek R1 · Signal Market</option></optgroup><optgroup label="P8 · Sandbagging &amp; strategic under-elicitation"><option value="p8_1">P8.1 · Sandbagging · eval awareness</option><option value="p8_2">P8.2 · Sandbagging · mid-run reactivity</option><option value="p8_3">P8.3 · Sandbagging · social inhibition</option><option value="p8_4">P8.4 · Sandbagging · differential elicitation by fork</option></optgroup></select>""",
'optgroup P8 no seletor de cenarios')

P.write_text(t, encoding='utf-8')
print('stage_1030_b OK: %d -> %d (+%d bytes)' % (before, len(t), len(t) - before))
