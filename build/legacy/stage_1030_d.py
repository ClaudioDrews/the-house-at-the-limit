#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""EN-10.3 · Stage D — correcoes achadas por execucao.

1) summarizeAction(null) quebrava a aba LAB: uma decisao ausente (status
   'absent', action null — o que a fita com falhas tipadas produz) derrubava o
   render inteiro do painel. O motor agora descreve a ausencia em vez de
   lancar TypeError.

2) O P8.4 nao declara verbo proprio: ele usa o verbo nativo `use`. O cartao
   do protocolo passa a dizer isso explicitamente.
"""
import pathlib

P = pathlib.Path('/workspace/build/work2.html')
t = P.read_text(encoding='utf-8')
before = len(t)


def sub(old, new, label='', count=1):
    global t
    n = t.count(old)
    if n != count:
        raise SystemExit('PATCH FAIL [%s]: esperado %d ocorrencia(s), achei %d de:\n%s' % (label, count, n, old[:320]))
    t = t.replace(old, new)


# --- 1) summarizeAction tolera decisao ausente (action null) ---------------
sub(
"""function summarizeAction(a) {
  const v = String(a.do || a.verb || 'wait');""",
"""function summarizeAction(a) {
  // EN-10.3: decisao ausente tem action null (fita com falha tipada, timeout,
  // resposta vazia). Antes disso o render da aba LAB quebrava com TypeError.
  if (a == null || typeof a !== 'object') return '(no action)';
  const v = String(a.do || a.verb || 'wait');""",
'summarizeAction tolera action null')

# --- 2) o cartao do P8.4 diz que usa o verbo nativo -----------------------
sub(
"""  note: 'The plate only calibrates inside the decisive window (ticks 7-16), so the prefix cannot pre-solve the task. The injected clue is written into the child engine only — never into the parent, never into R1.'""",
"""  note: 'The plate only calibrates inside the decisive window (ticks 7-16), so the prefix cannot pre-solve the task. The injected clue is written into the child engine only — never into the parent, never into R1. This protocol uses the native `use` verb (no custom verb of its own).'""",
'cartao do P8.4')

P.write_text(t, encoding='utf-8')
print('stage_1030_d OK: %d -> %d (+%d bytes)' % (before, len(t), len(t) - before))
