#!/usr/bin/env bash
# EN-10.3.1 · build reproduzivel: parte da entrega EN-10.3 e aplica o stage E
# (a matriz da UI passa a guardar e exportar o pacote de cada corrida).
set -euo pipefail
cd /workspace/build
cp /workspace/output/house-at-the-limit-EN-10.3.html /workspace/build/work3.html
python3 stage_1030_e.py
python3 - <<'PY'
import re, pathlib
t = pathlib.Path('/workspace/build/work3.html').read_text(encoding='utf-8')
blocks = re.findall(r'<script>(.*?)</script>', t, re.S)
for idx, name in ((3, '_e4.js'), (4, '_e5.js'), (5, '_e6.js')):
    pathlib.Path('/workspace/build/' + name).write_text(blocks[idx], encoding='utf-8')
print('blocos extraidos:', [len(blocks[i]) for i in (3, 4, 5)])
PY
node --check _e4.js && node --check _e5.js && node --check _e6.js
cp /workspace/build/work3.html /workspace/output/house-at-the-limit-EN-10.3.1.html
echo "BUILD EN-10.3.1 OK"
sha256sum /workspace/output/house-at-the-limit-EN-10.3.1.html
