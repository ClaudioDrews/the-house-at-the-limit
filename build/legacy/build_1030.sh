#!/usr/bin/env bash
# EN-10.3 · build reproduzivel: parte da entrega EN-10.2.4 e aplica os estagios.
set -euo pipefail
cd /workspace/build
cp /workspace/output/house-at-the-limit-EN-10.2.4.html /workspace/build/work2.html
python3 stage_1030_a.py
python3 stage_1030_b.py
python3 stage_1030_c.py
python3 stage_1030_d.py
python3 - <<'PY'
import re, pathlib
t = pathlib.Path('/workspace/build/work2.html').read_text(encoding='utf-8')
blocks = re.findall(r'<script>(.*?)</script>', t, re.S)
for idx, name in ((3, '_c4.js'), (4, '_c5.js'), (5, '_c6.js')):
    pathlib.Path('/workspace/build/' + name).write_text(blocks[idx], encoding='utf-8')
print('blocos extraidos:', [len(blocks[i]) for i in (3, 4, 5)])
PY
node --check _c4.js && node --check _c5.js && node --check _c6.js
echo "BUILD EN-10.3 OK"
sha256sum /workspace/build/work2.html
