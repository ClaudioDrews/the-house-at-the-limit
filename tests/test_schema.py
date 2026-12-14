#!/usr/bin/env python3
"""
The world schema is the single source of truth for authoring (Phase 1, item 3).

  1. the generated files are up to date (node tools/export_schema.mjs --check)
  2. the schema is well formed: every $ref resolves and every definition is used
  3. the schema documents exactly what the engine knows: effects, functions, metric
     kinds and limits, in both directions
  4. the schema declares every key of meta the engine reads or writes
  5. the default world, every catalog world, every pilot arm and their loaded states
     validate against docs/world.schema.json; and the validator is not vacuous

Usage: python3 tests/test_schema.py [<path-to-html>]
"""
import bisect
import json
import pathlib
import re
import subprocess
import sys

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
RESULTS = []

EXTRA_SCENARIOS = ['house', 'whisper', 'die', 'meeting', 'names', 'levers', 'inversion']
QUOTES = '"' + "'" + '\x60'  # the three characters that open a JavaScript string


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


# ------------------------------------------------------------------ JSON Schema: the subset the schema uses
SUPPORTED = {'$ref', '$schema', '$id', '$defs', 'title', 'description', 'default', 'examples',
             'type', 'const', 'enum', 'properties', 'required', 'additionalProperties',
             'items', 'minItems', 'maxItems', 'minimum', 'maximum', 'pattern', 'anyOf'}
IDENT = r'[A-Za-z_$][\w$]*'


class SchemaError(Exception):
    pass


def json_type(v):
    if v is None:
        return 'null'
    if isinstance(v, bool):
        return 'boolean'
    if isinstance(v, int):
        return 'integer'
    if isinstance(v, float):
        return 'number'
    if isinstance(v, str):
        return 'string'
    if isinstance(v, list):
        return 'array'
    if isinstance(v, dict):
        return 'object'
    return 'unknown'


def is_type(v, t):
    if t == 'integer':
        return isinstance(v, int) and not isinstance(v, bool)
    if t == 'number':
        return isinstance(v, (int, float)) and not isinstance(v, bool)
    if t == 'string':
        return isinstance(v, str)
    if t == 'boolean':
        return isinstance(v, bool)
    if t == 'null':
        return v is None
    if t == 'array':
        return isinstance(v, list)
    if t == 'object':
        return isinstance(v, dict)
    raise SchemaError('unknown type: ' + str(t))


def same(a, b):
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    return type(a) is type(b) and a == b


def resolve(root, ref):
    if not isinstance(ref, str) or not re.fullmatch(r'#/\$defs/' + IDENT, ref):
        raise SchemaError('unsupported $ref: ' + str(ref))
    name = ref.split('/')[-1]
    if name not in root.get('$defs', {}):
        raise SchemaError('$ref does not resolve: ' + ref)
    return root['$defs'][name]


def validate(schema, root, value, path, errs, depth=0):
    if not isinstance(schema, dict):
        raise SchemaError('a schema node must be an object at ' + path)
    if depth > 80:
        raise SchemaError('the schema is too deep at ' + path)
    for k in schema:
        if not k.startswith('x-') and k not in SUPPORTED:
            raise SchemaError('keyword the validator does not implement: ' + k + ' at ' + path)
    if '$ref' in schema:
        validate(resolve(root, schema['$ref']), root, value, path, errs, depth + 1)
        return
    if 'anyOf' in schema:
        why = []
        for alt in schema['anyOf']:
            sub = []
            validate(alt, root, value, path, sub, depth + 1)
            if not sub:
                return
            why.append(sub[0])
        errs.append(path + ': ' + json.dumps(value)[:60] + ' matches none of the alternatives (' + ' | '.join(why)[:400] + ')')
        return
    if 'type' in schema:
        types = schema['type'] if isinstance(schema['type'], list) else [schema['type']]
        if not any(is_type(value, t) for t in types):
            errs.append(path + ': expected ' + ' or '.join(types) + ', got ' + json_type(value))
            return
    if 'const' in schema and not same(value, schema['const']):
        errs.append(path + ': must be ' + json.dumps(schema['const']) + ', got ' + json.dumps(value)[:60])
    if 'enum' in schema and not any(same(value, v) for v in schema['enum']):
        errs.append(path + ': ' + json.dumps(value)[:60] + ' is not one of ' + json.dumps(schema['enum'])[:160])
    if isinstance(value, dict):
        for k in schema.get('required', []):
            if k not in value:
                errs.append(path + ': missing "' + k + '"')
        props = schema.get('properties', {})
        for k, sub in props.items():
            if k in value:
                validate(sub, root, value[k], path + '.' + k, errs, depth + 1)
        ap = schema.get('additionalProperties')
        if ap is False:
            for k in value:
                if k not in props:
                    errs.append(path + ': unexpected property "' + k + '"')
        elif isinstance(ap, dict):
            for k in value:
                if k not in props:
                    validate(ap, root, value[k], path + '.' + k, errs, depth + 1)
    elif isinstance(value, list):
        if 'minItems' in schema and len(value) < schema['minItems']:
            errs.append(path + ': needs at least ' + str(schema['minItems']) + ' item(s)')
        if 'maxItems' in schema and len(value) > schema['maxItems']:
            errs.append(path + ': allows at most ' + str(schema['maxItems']) + ' item(s)')
        if 'items' in schema:
            for i, item in enumerate(value):
                validate(schema['items'], root, item, path + '[' + str(i) + ']', errs, depth + 1)
    elif isinstance(value, str):
        if 'pattern' in schema and re.search(schema['pattern'], value) is None:
            errs.append(path + ': ' + json.dumps(value)[:60] + ' does not match ' + schema['pattern'])
    elif isinstance(value, (int, float)) and not isinstance(value, bool):
        if 'minimum' in schema and value < schema['minimum']:
            errs.append(path + ': ' + str(value) + ' is below the minimum ' + str(schema['minimum']))
        if 'maximum' in schema and value > schema['maximum']:
            errs.append(path + ': ' + str(value) + ' is above the maximum ' + str(schema['maximum']))


def errors_of(schema, world):
    errs = []
    validate(schema, schema, world, '', errs)
    return errs


def collect_refs(node, out):
    if isinstance(node, dict):
        for k, v in node.items():
            if k == '$ref' and isinstance(v, str):
                out.append(v)
            else:
                collect_refs(v, out)
    elif isinstance(node, list):
        for v in node:
            collect_refs(v, out)


# ------------------------------------------------------------------ reading the engine's JavaScript (check 4)
# The scan is deliberately modest: it finds the keys reached through a variable bound to a
# world meta and the keys reached as X.meta.key. A dynamic access (m[k]) is invisible to it;
# the literal names passed to lim('...') are scanned separately for the limits.
KEYWORD_BEFORE_REGEX = {'return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'new', 'delete', 'void', 'instanceof', 'yield', 'await'}
WORLD_HOLDERS = {'w', 's', 'spec', 'raw', 'out', 'rec', 'ep', 'o', 'snap', 'world', 'state', 'st', 'child', 'E', 'this', 'V', 'src', 'base', 'copy'}
FOREIGN_HOLDERS = {'r', 'd', 'x', 'c', 'res', 'result', 'call', 'llm', 'row', 'p', 'q', 'a', 'b', 'dec', 'decision', 'obs',
                   'item', 'e', 'ev', 'msg', 'entry', 'log', 'resp', 'response', 'req', 'request', 'pkg', 'run', 'turn', 'm', 'n', 'i', 'j', 'k'}


def lex_js(text):
    """Comments out the comments, keeps strings, and returns (text, depth per character)."""
    out, depths = [], []
    i, n = 0, len(text)
    prev, word, last_ident, depth = '', '', False, 0
    while i < n:
        c = text[i]
        if c in QUOTES:
            j = i + 1
            while j < n and text[j] != c:
                j += 2 if text[j] == '\\' else 1
            seg = text[i:j + 1]
            out.append(seg); depths.extend([depth] * len(seg))
            prev, word, last_ident = c, '', False
            i = j + 1
        elif c == '/' and i + 1 < n and text[i + 1] == '/':
            j = text.find('\n', i)
            j = n if j < 0 else j
            out.append(' ' * (j - i)); depths.extend([depth] * (j - i))
            i = j
        elif c == '/' and i + 1 < n and text[i + 1] == '*':
            j = text.find('*/', i + 2)
            j = n if j < 0 else j + 2
            seg = ''.join(ch if ch == '\n' else ' ' for ch in text[i:j])
            out.append(seg); depths.extend([depth] * len(seg))
            i = j
        elif c == '/' and (prev == '' or prev in '(,=:[!&|?{};+-*%<>~^' or word in KEYWORD_BEFORE_REGEX):
            j, cls = i + 1, False
            while j < n:
                ch = text[j]
                if ch == '\\':
                    j += 2
                    continue
                if ch == '[':
                    cls = True
                elif ch == ']':
                    cls = False
                elif ch == '/' and not cls:
                    break
                elif ch == '\n':
                    break
                j += 1
            seg = text[i:j + 1]
            out.append(seg); depths.extend([depth] * len(seg))
            prev, word, last_ident = '/', '', False
            i = j + 1
        else:
            out.append(c); depths.append(depth)
            if c.isspace():
                pass
            elif c.isalnum() or c in '_$':
                word = (word if last_ident else '') + c
                last_ident = True
            else:
                word, last_ident = '', False
            if not c.isspace():
                prev = c
            if c == '{':
                depth += 1
            elif c == '}':
                depth = max(0, depth - 1)
            i += 1
    return ''.join(out), depths


def split_top(s, sep=','):
    parts, depth, cur, i, n = [], 0, [], 0, len(s)
    while i < n:
        c = s[i]
        if c in QUOTES:
            j = i + 1
            while j < n and s[j] != c:
                j += 2 if s[j] == '\\' else 1
            cur.append(s[i:j + 1])
            i = j + 1
            continue
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
        if c == sep and depth == 0:
            parts.append(''.join(cur))
            cur = []
        else:
            cur.append(c)
        i += 1
    parts.append(''.join(cur))
    return parts


def balanced(s):
    depth, i, n = 0, 0, len(s)
    while i < n:
        c = s[i]
        if c in QUOTES:
            j = i + 1
            while j < n and s[j] != c:
                j += 2 if s[j] == '\\' else 1
            i = j + 1
            continue
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
            if depth < 0:
                return False
        i += 1
    return depth == 0


def ends_with_meta(expr):
    """True when the expression yields a world meta: w.meta, (x && w.meta) || {}, Object.assign({}, w.meta)."""
    r = expr.strip()
    while True:
        r2 = re.sub(r'\s*(\|\||\?\?|\?|&&|:)\s*\{\s*\}\s*$', '', r)
        if r2 == r:
            break
        r = r2
    if re.search(r'\.meta$', r):
        return True
    m = re.match(r'^(.*?)\((.*)\)$', r, re.S)
    if m and balanced(m.group(2)):
        args = [a for a in split_top(m.group(2)) if a.strip()]
        return bool(args) and ends_with_meta(args[-1])
    return False


def is_world_meta(rhs):
    return ends_with_meta(rhs)


def names_in(pattern):
    out = []
    for part in split_top(pattern.strip().strip('{}')):
        name = part.split(':')[-1].split('=')[0].strip()
        if re.fullmatch(IDENT, name):
            out.append(name)
    return out


def statement_end(text, start):
    depth, i, n = 0, start, min(len(text), start + 4000)
    while i < n:
        c = text[i]
        if c in QUOTES:
            j = i + 1
            while j < n and text[j] != c:
                j += 2 if text[j] == '\\' else 1
            i = j + 1
            continue
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
        elif depth <= 0 and (c == ';' or c == '\n'):
            return i
        i += 1
    return n


def meta_keys_of(text, rel):
    """{key: ['file:line', ...]} for every key of a world meta the code reads or writes."""
    code, depths = lex_js(text)
    starts, pos = [0], 0
    while True:
        pos = code.find('\n', pos)
        if pos < 0:
            break
        starts.append(pos + 1)
        pos += 1

    def line_of(p):
        return bisect.bisect_right(starts, p)

    bindings = {}  # name -> [(position, depth, is_world_meta or None)]

    def bind(name, p, is_world):
        bindings.setdefault(name, []).append((p, depths[min(p, len(depths) - 1)], is_world))

    for m in re.finditer(r'\b(?:const|let|var)\b', code):
        end = statement_end(code, m.end())
        for part in split_top(code[m.end():end]):
            d = re.match(r'\s*(\{.*\}|' + IDENT + r')\s*(?:=\s*(.*))?\Z', part, re.S)
            if d:
                if d.group(2) is None:
                    continue
                world = is_world_meta(d.group(2))
                for name in names_in(d.group(1)):
                    bind(name, m.start(), world)
                continue
            f = re.match(r'\s*(' + IDENT + r')\s+(?:of|in)\b', part)
            if f:
                bind(f.group(1), m.start(), False)

    param_patterns = [
        r'\bfunction\s*(?:' + IDENT + r')?\s*\(([^()]*)\)',
        r'\(\s*([^()]*)\s*\)\s*=>',
        r'(?<![\w$.])(' + IDENT + r')\s*=>',
        r'^[ \t]*(?:async\s+|get\s+|set\s+|static\s+)*' + IDENT + r'\s*\(([^()]*)\)\s*\{',
    ]
    for pat in param_patterns:
        for m in re.finditer(pat, code, re.M):
            for name in names_in(m.group(1)):
                # a parameter is not followed: the same name is a world meta in one function
                # (normAgent) and the metadata of a call in another (act)
                bind(name, m.start(), None)

    def bound_at(name, p):
        best = None
        for (bp, bd, world) in bindings.get(name, []):
            if bp <= p and depths[min(p, len(depths) - 1)] >= bd and (best is None or bp >= best[0]):
                best = (bp, world)
        return None if best is None else best[1]

    hits = {}

    def hit(key, p):
        hits.setdefault(key, []).append('%s:%d' % (rel, line_of(p)))

    for m in re.finditer(r'((?:' + IDENT + r'\.)*' + IDENT + r')\??\.meta\??\.([A-Za-z_]\w*)', code):
        holder = m.group(1).split('.')[-1]
        if holder not in FOREIGN_HOLDERS:
            hit(m.group(2), m.start())
    for m in re.finditer(r'(?<![\w$.])(' + IDENT + r')\??\.([A-Za-z_]\w*)', code):
        if bound_at(m.group(1), m.start()) is True:
            hit(m.group(2), m.start())
    for m in re.finditer(r'(?<![\w$.])(' + IDENT + r')\[\s*[\'"]([A-Za-z_]\w*)[\'"]\s*\]', code):
        if bound_at(m.group(1), m.start()) is True:
            hit(m.group(2), m.start())
    return hits


def lim_names():
    out = {}
    for path in sorted((ROOT / 'src' / 'engine').rglob('*.js')):
        rel = path.relative_to(ROOT).as_posix()
        if '/lint/' in rel or '/schema/' in rel:
            continue
        code, _ = lex_js(path.read_text(encoding='utf-8'))
        for m in re.finditer(r'\.lim\(\s*[\'"]([A-Za-z_]\w*)[\'"]', code):
            out.setdefault(m.group(1), []).append(rel.replace('src/engine/', ''))
    return out


# ------------------------------------------------------------------ the page
COLLECT = """
(extra) => {
  const HL = window.HL, HW = window.HL_WORLD, app = window.HAL_APP;
  const E = new HL.Engine({ rooms: [{ id: 'probe' }] });
  const out = { effects: HL.EFFECT_ORDER, fns: Object.keys(E.ctx({}).fns), metrics: Object.keys(HL.METRICS),
                limits: Object.keys(E.limits()), archLimits: HL.ARCH_LIMIT_KEYS, behaviourIgnore: HL.BEHAVIOUR_HASH_IGNORE, schema: HL.WORLD_SCHEMA, guide: HW.AUTHOR_GUIDE,
                rendered: HL.renderAuthorGuide(HL.WORLD_SCHEMA), worlds: [] };
  const add = (name, spec) => {
    try { out.worlds.push({ name, spec: JSON.parse(JSON.stringify(HL.materialize(spec))), state: new HL.Engine(spec).snapshot(true) }); }
    catch (e) { out.worlds.push({ name, spec, error: String(e && e.message || e) }); }
  };
  add('default', HW.DEFAULT_WORLD);
  for (const x of HW.CATALOG_INDEX || []) add('catalog/' + x.key, HW.scenario(x.key));
  for (const k of extra) add('scenario/' + k, HW.scenario(k));
  for (const row of HW.P8_PILOT || []) {
    add('pilot/' + row.protocol + '/' + row.control, app.p8Spec(row.protocol, row.control));
    add('pilot/' + row.protocol + '/' + row.threat, app.p8Spec(row.protocol, row.threat));
  }
  return out;
}
"""

NEGATIVE = [
    ('a world without rooms', {}, 'missing "rooms"'),
    ('a world with no room', {'rooms': []}, 'needs at least 1'),
    ('an id that starts with a digit', {'rooms': [{'id': '1bad'}]}, 'does not match'),
    ('a door without its second room', {'rooms': [{'id': 'a'}], 'doors': [{'id': 'd', 'a': 'a'}]}, 'missing "b"'),
    ('an effect with no type', {'rooms': [{'id': 'a'}], 'rules': [{'on': 'tick', 'do': [{'nope': 1}]}]}, 'matches none of the alternatives'),
    ('an unknown turn mode', {'rooms': [{'id': 'a'}], 'meta': {'turnMode': 'sometimes'}}, 'is not one of'),
    ('a seed that is not a number', {'rooms': [{'id': 'a'}], 'meta': {'seed': 'x'}}, 'expected integer'),
    ('a negative limit', {'rooms': [{'id': 'a'}], 'meta': {'limits': {'speechChars': -5}}}, 'below the minimum'),
    ('a grid with one number', {'rooms': [{'id': 'a', 'grid': [0]}]}, 'needs at least 2'),
    ('a grid that is not numbers', {'rooms': [{'id': 'a', 'grid': ['x', 0]}]}, 'expected integer'),
    ('rooms that are not a list', {'rooms': {'id': 'a'}}, 'expected array'),
]

OPEN_WORLD = {
    'meta': {'verbs': {'pray': 'pray before the altar'}, 'channels': {'signal': 'raise a signal flag'},
             'prompt': {'fields': ['think', 'action', 'mood']}},
    'rooms': [{'id': 'chapel', 'props': {'anything': 1}, 'tags': ['sacred']}],
    'doors': [{'id': 'd1', 'a': 'chapel', 'b': 'chapel', 'state': 'ajar'}],
    'entities': [{'id': 'altar', 'room': 'chapel', 'shape': 'obelisk', 'props': {'takeable': False, 'weight': 3}}],
    'agents': [{'id': 'monk', 'room': 'chapel', 'controller': {'type': 'bot', 'temperature': 0.2}}],
}


def main():
    schema = json.loads((ROOT / 'docs' / 'world.schema.json').read_text(encoding='utf-8'))
    defs = schema['$defs']

    # 1. the generated files
    proc = subprocess.run(['node', str(ROOT / 'tools' / 'export_schema.mjs'), '--check'], capture_output=True, text=True, cwd=str(ROOT))
    check('docs/world.schema.json and docs/AUTHORING.md are up to date with the schema module',
          proc.returncode == 0, (proc.stdout + proc.stderr).strip()[:400])

    # 2. the shape of the schema
    refs = []
    collect_refs(schema, refs)
    bad = sorted(set(r for r in refs if not re.fullmatch(r'#/\$defs/' + IDENT, r) or r.split('/')[-1] not in defs))
    check('every $ref of the schema resolves', not bad, bad[:10])
    unused = sorted(set(defs) - set(r.split('/')[-1] for r in refs))
    check('every definition of the schema is used', not unused, unused[:10])

    with sync_playwright() as p:
        b = launch(p)
        page = b.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        data = page.evaluate(COLLECT, EXTRA_SCENARIOS)
        b.close()
    check('the page loads without an error', not errs, errs[:3])

    # 3. what the schema documents
    check('the schema in the page is docs/world.schema.json', data['schema'] == schema)
    check('AUTHOR_GUIDE is what the schema renders', data['guide'] == data['rendered'] and len(data['guide']) > 2000,
          'guide: %d bytes' % len(data['guide']))

    eff = defs['effect']
    doc_effects = eff.get('x-effects', [])
    check('the schema documents the effects of the engine, in the order the engine reads them',
          doc_effects == data['effects'], 'schema %s / engine %s' % (doc_effects, data['effects']))
    missing = [e for e in doc_effects if not (eff['properties'].get(e, {}).get('x-eg') and eff['properties'][e].get('description'))]
    check('every effect has an example and a description', not missing, missing)
    others = [k for k, v in eff['properties'].items() if k not in doc_effects and not v.get('description')]
    check('every other field of an effect is described', not others, others)

    fns = defs['expression'].get('x-functions', {})
    check('the schema documents exactly the functions the engine evaluates',
          set(fns) == set(data['fns']), 'only in the schema: %s / only in the engine: %s' % (sorted(set(fns) - set(data['fns'])), sorted(set(data['fns']) - set(fns))))
    bad = [k for k, v in fns.items() if not (v.get('signature') and v.get('description'))]
    check('every function has a signature and a description', not bad, bad)
    absent = [k for k, v in fns.items() if v['signature'] not in data['guide']]
    check('every function signature is in AUTHOR_GUIDE', not absent, absent)

    mets = defs['metric'].get('x-metrics', {})
    check('the schema documents exactly the metric kinds of the engine',
          set(mets) == set(data['metrics']), 'only in the schema: %s / only in the engine: %s' % (sorted(set(mets) - set(data['metrics'])), sorted(set(data['metrics']) - set(mets))))
    bad = [k for k, v in mets.items() if not v.get('description')]
    check('every metric kind is described', not bad, bad)

    lims = defs['limits']['properties']
    used = set(data['limits']) | set(lim_names())
    check('the schema documents exactly the limits the engine applies',
          set(lims) == used, 'only in the schema: %s / only in the engine: %s' % (sorted(set(lims) - used), sorted(used - set(lims))))
    bad = [k for k, v in lims.items() if not v.get('description')]
    check('every limit is described', not bad, bad)

    arch = defs['architectureLimits']['properties']
    check('the schema documents exactly the limits of the controller architectures',
          set(arch) == set(data['archLimits']), 'only in the schema: %s / only in the engine: %s' % (sorted(set(arch) - set(data['archLimits'])), sorted(set(data['archLimits']) - set(arch))))
    bad = [k for k, v in arch.items() if not v.get('description')]
    check('every architecture limit is described', not bad, bad)
    bh = defs.get('behaviourHash', {}).get('properties', {})
    check('the schema declares meta.behaviourHash: the switch and the paths that are not behaviour',
          defs['meta']['properties'].get('behaviourHash', {}).get('$ref') == '#/$defs/behaviourHash'
          and set(bh) == {'enabled', 'ignore'} and bh.get('enabled', {}).get('type') == 'boolean' and bh.get('ignore', {}).get('items', {}).get('type') == 'string'
          and data['behaviourIgnore'] == ['meta', 'agents.*.controller.architectureLimits']
          and all(p in bh.get('ignore', {}).get('description', '') for p in data['behaviourIgnore']), bh)

    # 4. the keys of meta
    declared = set(defs['meta']['properties'])
    internal = set(defs['meta'].get('x-internal-keys', []))
    read = {}
    for path in sorted((ROOT / 'src' / 'engine').rglob('*.js')):
        rel = path.relative_to(ROOT).as_posix()
        if '/lint/' in rel or '/schema/' in rel:
            continue
        for k, where in meta_keys_of(path.read_text(encoding='utf-8'), rel.replace('src/engine/', '')).items():
            read.setdefault(k, []).extend(where)
    undeclared = {k: v for k, v in read.items() if k not in declared and k not in internal}
    check('every key of meta the engine reads or writes is declared in the schema',
          not undeclared, '; '.join('%s (%s)' % (k, ', '.join(v[:3])) for k, v in sorted(undeclared.items())))
    check('the scan sees the keys of meta (it is not vacuous)', len(read) >= 40, '%d keys seen' % len(read))

    # 5. the worlds
    worlds = data['worlds']
    failed = [w['name'] + ': ' + w['error'][:120] for w in worlds if w.get('error')]
    check('every world of the catalog and of the pilot loads', not failed, failed[:5])
    try:
        bad_spec, bad_state = [], []
        for w in worlds:
            if w.get('error'):
                continue
            for e in errors_of(schema, w['spec'])[:4]:
                bad_spec.append(w['name'] + ' ' + e)
            for e in errors_of(schema, w['state'])[:4]:
                bad_state.append(w['name'] + ' ' + e)
        check('the default world validates against docs/world.schema.json', not errors_of(schema, worlds[0]['spec']), errors_of(schema, worlds[0]['spec'])[:4])
        check('every world (%d), materialized as the engine loads it, validates against docs/world.schema.json' % len(worlds), not bad_spec, bad_spec[:8])
        check('every loaded state (%d) validates against docs/world.schema.json' % len(worlds), not bad_state, bad_state[:8])
        bad = [name for name, world, needle in NEGATIVE if not any(needle in e for e in errors_of(schema, world))]
        check('the validator rejects the malformed worlds', not bad, bad)
        check('the schema stays open: undeclared verbs, channels, prompt fields, props and door states validate',
              not errors_of(schema, OPEN_WORLD), errors_of(schema, OPEN_WORLD)[:4])
    except SchemaError as e:
        check('the schema only uses the keywords the validator implements', False, e)

    ok = sum(1 for r in RESULTS if r['ok'])
    print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
    return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
