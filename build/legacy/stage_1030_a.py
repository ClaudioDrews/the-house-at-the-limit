#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""EN-10.3 · Stage A — `canonical_payload` no pacote de exportacao.

O serializador canonico do motor (HL.canonicalSerialize) ja produz a string
exata que o manifest_hash cobre. Em vez de reimplementar essa canonicalizacao
em Python (a fonte de dessincronizacao apontada pela auditoria), o proprio
motor exporta a string canonica no wrapper do pacote. O pipeline pos-run passa
a validar com uma unica linha:

    hashlib.sha256(pkg["canonical_payload"].encode("utf-8")).hexdigest() == pkg["manifest_hash"]

O campo vive no WRAPPER do pacote (fora do manifesto), para nao criar
dependencia circular: o hash cobre o manifesto, nao o proprio payload.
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


# --- 1) o manifesto declara a versao do instrumento -------------------------
sub(
"""      instrument_version: '10.2.4',
      engine_version: '10.2.4',""",
"""      instrument_version: '10.3.0',
      engine_version: '10.3.0',""",
'versao do instrumento no manifesto')

sub(
"""      instrument_version: '10.2.4',
      evaluated_at: new Date().toISOString(),""",
"""      instrument_version: '10.3.0',
      evaluated_at: new Date().toISOString(),""",
'versao do instrumento no relatorio do Evaluator')

# --- 2) o pacote .halrun.json carrega a string canonica --------------------
sub(
"""      format: 'house-at-the-limit/halrun@1',
      instrument_version: '10.2.4',
      manifest_hash: E.manifestHash || null,
      run_manifest: E.runManifest || null,""",
"""      format: 'house-at-the-limit/halrun@1',
      instrument_version: '10.3.0',
      manifest_hash: E.manifestHash || null,
      // EN-10.3: a string canonica do manifesto, exportada pelo proprio serializador
      // do motor. O pipeline Python confere sha256(canonical_payload) == manifest_hash
      // sem reimplementar a canonicalizacao: paridade JS <-> Python por construcao.
      canonical_payload: E.runManifest ? HL.canonicalSerialize(E.runManifest) : null,
      run_manifest: E.runManifest || null,""",
'canonical_payload no pacote .halrun.json')

# --- 3) o bundle (run@2) tambem --------------------------------------------
sub(
"""    const out = { format: 'house-at-the-limit/run@2', instrument_version: '10.2.4', manifest_hash: E.manifestHash || null, run_manifest: E.runManifest || null,""",
"""    const out = { format: 'house-at-the-limit/run@2', instrument_version: '10.3.0', manifest_hash: E.manifestHash || null,
      // EN-10.3: mesma string canonica no bundle — a verificacao de integridade
      // nao depende de qual dos dois exports foi gerado.
      canonical_payload: E.runManifest ? HL.canonicalSerialize(E.runManifest) : null, run_manifest: E.runManifest || null,""",
'canonical_payload no bundle run@2')

# --- 4) o export de metricas tambem ---------------------------------------
sub(
"""      download('metrics_' + E.runId + '.json', JSON.stringify({ format: 'house-at-the-limit/metrics@1', manifest_hash: E.manifestHash || null,""",
"""      download('metrics_' + E.runId + '.json', JSON.stringify({ format: 'house-at-the-limit/metrics@1', manifest_hash: E.manifestHash || null,
        canonical_payload: E.runManifest ? HL.canonicalSerialize(E.runManifest) : null,""",
'canonical_payload no export de metricas')

# --- 5) o cabecalho dos JSONL ---------------------------------------------
sub(
"""    const hdr = JSON.stringify({ _header: true, format: 'house-at-the-limit/jsonl@1', manifest_hash: E.manifestHash || null, run_id: E.runId, instrument_version: '10.2.4' });""",
"""    const hdr = JSON.stringify({ _header: true, format: 'house-at-the-limit/jsonl@1', manifest_hash: E.manifestHash || null, run_id: E.runId, instrument_version: '10.3.0' });""",
'versao do instrumento no cabecalho JSONL')

P.write_text(t, encoding='utf-8')
print('stage_1030_a OK: %d -> %d (+%d bytes)' % (before, len(t), len(t) - before))
