#!/usr/bin/env python3
"""
Execution-based verification — phones and desktops (Phase 1e).

Against the built index.html, in a real (headless) browser:

  1. phone: one bar (VIEW and the panels), one at a time, every tab on screen, nothing outside the screen
  2. phone: the toolbar, the view modes and the pad over the view, the house framed clear of them, the participant bar, the inspector
  3. touch: every control has a hit area of at least 44 x 44 px (every tab, the view, the inspector, the modal)
  4. phone: no panel scrolls sideways as a whole; a wide table scrolls inside its own box
  5. SETTINGS: the options in one place, in sync with the shortcuts, kept across a reload
  6. desktop: stacked by default, side by side and back, the splitter in both, the house clear of the pad, kept across a reload
  7. a window that crosses the phone boundary
  8. no page error during the whole run

Usage: python3 tests/test_layout.py [path-to-html]
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
ARTIFACTS = ROOT / 'artifacts'
ARTIFACTS.mkdir(parents=True, exist_ok=True)
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
RESULTS = []

TABS = ['view', 'log', 'agents', 'world', 'data', 'lab', 'experiment', 'inspect', 'replay', 'help', 'settings']
PANELS = TABS[1:]
MIN = 43.5     # 44 px, less the rounding of the layout engine (the same number is in the page helper)


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


def short(d, n=460):
    s = json.dumps(d, ensure_ascii=False)
    return s if len(s) <= n else s[:n] + '…'


HELPERS = r"""
window.__layout = {
  rect(sel) { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; },
  shown(sel) { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; },
  sig(e) {
    const t = (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    const cls = (typeof e.className === 'string' && e.className.trim()) ? '.' + e.className.trim().split(/\s+/).join('.') : '';
    return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + cls + (t ? ' "' + t + '"' : '');
  },
  // every control that is rendered, with its hit area (a checkbox inside a label is reached through the label)
  targets() {
    const out = [], seen = new Set();
    for (const e of document.querySelectorAll('button, select, input, textarea, summary, .chip, tr[data-insp], #splitter')) {
      let t = e;
      if (e.type === 'checkbox' || e.type === 'radio') { const l = e.closest('label'); if (l) t = l; }
      if (seen.has(t)) continue;
      const r = t.getBoundingClientRect(); if (!r.width || !r.height) continue;
      if (getComputedStyle(t).visibility === 'hidden') continue;
      seen.add(t); out.push({ sig: this.sig(t), w: r.width, h: r.height, x: r.left, y: r.top });
    }
    return out;
  },
  small() { return this.targets().filter(t => t.w < 43.5 || t.h < 43.5); },
  // the box of the rooms that are shown, on the screen (CSS px), and the controls drawn over the view
  house() {
    const v = HAL_APP.view, r = v.canvas.getBoundingClientRect();
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const id of Object.keys(v.E.w.rooms)) { if (!v.roomShown(id)) continue; const R = v.rect[id]; x0 = Math.min(x0, R.cx - R.w / 2); x1 = Math.max(x1, R.cx + R.w / 2); z0 = Math.min(z0, R.cz - R.d / 2); z1 = Math.max(z1, R.cz + R.d / 2); }
    v.ortho.updateMatrixWorld();
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [0, 2.4]) {
      const p = new THREE.Vector3(x, y, z).project(v.ortho), px = r.left + (p.x + 1) / 2 * r.width, py = r.top + (1 - p.y) / 2 * r.height;
      a = Math.min(a, px); b = Math.max(b, px); c = Math.min(c, py); d = Math.max(d, py);
    }
    const box = { x: a, y: c, w: b - a, h: d - c };
    const over = ['#camPad', '#viewModes'].map(s => { const q = document.querySelector(s).getBoundingClientRect(); return { id: s, x: q.left, y: q.top, w: q.width, h: q.height }; }).filter(q => q.w > 0 && q.h > 0);
    const hit = (p, q) => p.x < q.x + q.w - 0.5 && q.x < p.x + p.w - 0.5 && p.y < q.y + q.h - 0.5 && q.y < p.y + p.h - 0.5;
    return { x: a, y: c, w: b - a, h: d - c, canvas: { x: r.left, y: r.top, w: r.width, h: r.height },
             inside: a >= r.left - 0.5 && b <= r.right + 0.5 && c >= r.top - 0.5 && d <= r.bottom + 0.5, over, covered: over.filter(q => hit(box, q)).map(q => q.id) };
  },
  tabs() {
    return [...document.querySelectorAll('#tabs button')].map(b => {
      const r = b.getBoundingClientRect();
      return { tab: b.dataset.tab, on: b.classList.contains('on'), x: r.left, y: r.top, w: r.width, h: r.height, cut: b.scrollWidth - b.clientWidth, text: b.textContent.trim() };
    });
  },
  state() {
    const a = HAL_APP, v = a.view, q = s => document.querySelector(s);
    const cls = id => { const e = q('#' + id); return e ? e.classList.contains('on') : false; };
    const chk = id => { const e = q('#' + id); return e ? e.checked : null; };
    return { compact: a.isCompact(), side: document.body.classList.contains('side'), tab: a.st.tab, lastPane: a.st.lastPane, mode: v.mode, pov: v.pov,
      labels: v.showLabels, secrets: v.showSecrets, speed: a.sim.delay, prompts: a.st.showPrompts, rules: a.st.showRules, auto: a.st.auto,
      crt: !q('#crt').classList.contains('off'),
      wpp: (v.ortho.top - v.ortho.bottom) / v.ortho.zoom / Math.max(1, v.canvas.clientHeight),
      on: { vPlan: cls('vPlan'), v3d: cls('v3d'), vPov: cls('vPov'), vThird: cls('vThird'), vLabels: cls('vLabels'), vSecrets: cls('vSecrets'), vCrt: cls('vCrt'), vSide: cls('vSide'),
            setLabels: chk('setLabels'), setSecrets: chk('setSecrets'), setCrt: chk('setCrt'), setPrompts: chk('setPrompts'), setRules: chk('setRules'), setAuto: chk('setAuto'), setSide: chk('setSide') },
      selSpeed: q('#selSpeed').value, optPrompts: q('#optPrompts').checked, optRules: q('#optRules').checked, optAuto: q('#optAuto').checked };
  }
};
"""

LAYOUT = r"""
() => {
  const L = window.__layout, tabs = document.querySelector('#tabs');
  return { top: L.rect('#top'), bottom: L.rect('#bottom'), tabs: L.rect('#tabs'), splitter: L.shown('#splitter') ? L.rect('#splitter') : null,
           bar: L.rect('#bar'), vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, bodyW: document.body.scrollWidth,
           tabsOverflow: tabs.scrollWidth - tabs.clientWidth };
}
"""

AFTER_TAB = r"""
() => {
  const L = window.__layout, a = HAL_APP, pane = document.querySelector('.pane.on');
  return { tab: a.st.tab, top: L.shown('#top'), panes: [...document.querySelectorAll('.pane')].filter(p => p.classList.contains('on')).map(p => p.id),
           tabs: L.rect('#tabs'), pane: pane ? L.rect('#' + pane.id) : null, canvas: L.rect('#gl'), vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth };
}
"""

BAR = r"""
() => {
  const L = window.__layout, ids = ['btnPlay', 'btnStep', 'btnRestart', 'scenario', 'tickLbl', 'status'];
  const out = { h: L.rect('#bar').h, vw: innerWidth, hidden: ['viewGrp', 'selSpeed', 'brand'].filter(id => L.shown('#' + id)), rects: {}, brand: L.rect('#bar .brand') };
  for (const id of ids) out.rects[id] = L.rect('#' + id);
  const br = document.querySelector('#bar .brand'); out.brandCut = br.scrollWidth - br.clientWidth;
  return out;
}
"""

VMODES = r"""
() => [...document.querySelectorAll('#viewModes button')].map(b => { const r = b.getBoundingClientRect(); return { v: b.dataset.view, on: b.classList.contains('on'), w: r.width, h: r.height, x: r.left, y: r.top }; })
"""

PAD = r"""
() => {
  const L = window.__layout, top = L.rect('#top');
  const bs = [...document.querySelectorAll('#camPad button')].map(b => { const r = b.getBoundingClientRect(); return { a: b.dataset.cam, w: r.width, h: r.height }; });
  const pad = L.rect('#camPad');
  return { bs, pad, inside: pad.x >= top.x - 0.5 && pad.y >= top.y - 0.5 && pad.x + pad.w <= top.x + top.w + 0.5 && pad.y + pad.h <= top.y + top.h + 0.5,
           touch: getComputedStyle(document.querySelector('#camPad')).touchAction };
}
"""

PERSON = r"""
() => {
  const L = window.__layout, top = L.rect('#top'), pad = L.rect('#camPad'), bar = L.rect('#povBar');
  const bs = [...document.querySelectorAll('#povBar button')].map(b => { const r = b.getBoundingClientRect(); return { id: b.id, w: r.width, h: r.height }; });
  const inside = r => r.x >= top.x - 0.5 && r.y >= top.y - 0.5 && r.x + r.w <= top.x + top.w + 0.5 && r.y + r.h <= top.y + top.h + 0.5;
  const hit = (a, c) => a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5;
  return { bs, pad, bar, padInside: inside(pad), barInside: inside(bar), apart: !hit(bar, pad) };
}
"""

INSPECTOR = r"""
() => {
  const L = window.__layout, top = L.rect('#top'), pad = L.rect('#camPad'), bar = L.rect('#povBar'), ins = L.rect('#inspector'), close = L.rect('#iClose');
  const inside = r => r.x >= top.x - 0.5 && r.y >= top.y - 0.5 && r.x + r.w <= top.x + top.w + 0.5 && r.y + r.h <= top.y + top.h + 0.5;
  const hit = (a, c) => a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5;
  return { on: document.querySelector('#inspector').classList.contains('on'), ins, close, inside: inside(ins), overPad: hit(ins, pad), overBar: hit(ins, bar),
           closeInside: close.x >= ins.x - 0.5 && close.x + close.w <= ins.x + ins.w + 0.5 && close.y >= ins.y - 0.5 && close.y + close.h <= ins.y + ins.h + 0.5,
           title: document.querySelector('#iTitle').textContent };
}
"""

FIRST = r"""
() => {
  const L = window.__layout, top = L.rect('#top'), hud = L.rect('#hud'), modes = L.rect('#viewModes'), pad = L.rect('#camPad');
  const hit = (a, c) => a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5;
  return { mode: HAL_APP.view.mode, hud, inside: hud.x >= top.x - 0.5 && hud.y >= top.y - 0.5 && hud.x + hud.w <= top.x + top.w + 0.5 && hud.y + hud.h <= top.y + top.h + 0.5,
           clear: !hit(hud, modes) && !hit(hud, pad), tabs: L.shown('#tabs'), tab: HAL_APP.st.tab };
}
"""

SETTINGS = r"""
() => {
  const ids = ['setSpeed', 'setLabels', 'setSecrets', 'setCrt', 'setPrompts', 'setRules', 'setAuto', 'setSide'];
  const out = { ids: ids.filter(id => !!document.querySelector('#' + id)), described: 0, groups: [...document.querySelectorAll('#pane-settings h3')].map(h => h.textContent.trim()),
                sideShown: window.__layout.shown('#setSide') };
  for (const id of out.ids) { const row = document.querySelector('#' + id).closest('.set'), d = row && row.querySelector('.muted'); if (d && d.textContent.trim().length > 8) out.described++; }
  return out;
}
"""


def open_page(b, w, h, touch=False, dpr=1):
    ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch, device_scale_factor=dpr)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(SRC.as_uri())
    page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
    page.evaluate(HELPERS)
    page.wait_for_timeout(300)
    return ctx, page, errs


def reload(page):
    page.reload()
    page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
    page.evaluate(HELPERS)
    page.wait_for_timeout(300)


def tap(page, sel, wait=140):
    page.tap(sel)
    page.wait_for_timeout(wait)


def reset_view(page):
    page.evaluate("() => { const a = HAL_APP; if (a.view.personMode()) a.exitPov(); a.closeInspector(); a.showTab(a.isCompact() ? 'view' : 'log'); }")
    page.wait_for_timeout(200)


def state(page):
    return page.evaluate("() => window.__layout.state()")


# ---------------------------------------------------------------- 1. one bar on a phone

def one_bar(page, tag):
    s = state(page)
    check(tag + ' phone: the layout is compact and opens on the VIEW tab', s['compact'] and s['tab'] == 'view' and s['mode'] == 'plan', short(s))
    lay = page.evaluate(LAYOUT)
    check(tag + ' phone: the view fills the screen above the bar and the splitter is gone',
          lay['top']['h'] >= 0.5 * lay['vh'] and lay['top']['y'] + lay['top']['h'] <= lay['bottom']['y'] + 0.5 and lay['splitter'] is None
          and abs(lay['bottom']['y'] + lay['bottom']['h'] - lay['vh']) < 1 and lay['bottom']['h'] <= 100, short(lay))
    check(tag + ' phone: nothing is wider than the screen', lay['docW'] <= lay['vw'] and lay['bodyW'] <= lay['vw'],
          short({'docW': lay['docW'], 'bodyW': lay['bodyW'], 'vw': lay['vw']}))
    tabs = page.evaluate("() => window.__layout.tabs()")
    ok = [t['tab'] for t in tabs] == TABS and all(t['x'] >= -0.5 and t['x'] + t['w'] <= lay['vw'] + 0.5 and t['y'] + t['h'] <= lay['vh'] + 0.5
                                                 and t['cut'] <= 0 and t['w'] >= MIN and t['h'] >= MIN for t in tabs)
    overlap = any(a['x'] < c['x'] + c['w'] - 0.5 and c['x'] < a['x'] + a['w'] - 0.5 and a['y'] < c['y'] + c['h'] - 0.5 and c['y'] < a['y'] + a['h'] - 0.5
                  for i, a in enumerate(tabs) for c in tabs[i + 1:])
    check(tag + ' phone: the bar has VIEW and the ten panels, all on screen, none cut, none overlapping', ok and not overlap, short(tabs))
    bar0 = page.evaluate("() => window.__layout.rect('#tabs')")
    bad = []
    for t in TABS:
        tap(page, '#tabs button[data-tab="%s"]' % t)
        m = page.evaluate(AFTER_TAB)
        good = m['tab'] == t and abs(m['tabs']['y'] - bar0['y']) < 0.5 and abs(m['tabs']['h'] - bar0['h']) < 0.5 and m['docW'] <= m['vw']
        if t == 'view':
            good = good and m['top'] and m['panes'] == [] and m['canvas']['h'] >= 0.5 * m['vh'] and abs(m['canvas']['w'] - m['vw']) < 1
        else:
            good = good and (not m['top']) and m['panes'] == ['pane-' + t] and m['pane']['h'] >= 0.5 * m['vh']
        if not good:
            bad.append({'tab': t, 'm': m})
    check(tag + ' phone: every tab shows its own content, one at a time, and the bar stays put', not bad, short(bad))
    tap(page, '#tabs button[data-tab="view"]')


# ---------------------------------------------------------------- 2. the toolbar and the view on a phone

def toolbar(page, tag, max_h):
    portrait = page.viewport_size['height'] > page.viewport_size['width']
    bar = page.evaluate(BAR)
    ids = ['btnPlay', 'btnStep', 'btnRestart', 'scenario', 'tickLbl', 'status']
    ok = (bar['h'] <= max_h and bar['hidden'] == [] and all(bar['rects'][k]['h'] >= MIN for k in ids[:4])
          and all(r['x'] >= -0.5 and r['x'] + r['w'] <= bar['vw'] + 0.5 for r in bar['rects'].values())
          and bar['rects']['scenario']['w'] >= 110 and (not portrait or bar['rects']['tickLbl']['y'] + bar['rects']['tickLbl']['h'] <= bar['rects']['btnPlay']['y'] + 0.5)
          and bar['brand']['x'] >= -0.5 and bar['brand']['x'] + bar['brand']['w'] <= bar['vw'] + 0.5)
    check(tag + ' phone: the toolbar keeps RUN, STEP, restart, scenarios, the tick and the status, inside the screen', ok, short(bar))
    page.evaluate("() => { document.querySelector('#status').textContent = 'waiting for ATLAS, NOVA · 12.3s'; }")
    st = page.evaluate("() => { const s = document.querySelector('#status'), r = s.getBoundingClientRect(); return { cut: s.scrollWidth - s.clientWidth, w: r.width, right: r.right, vw: innerWidth }; }")
    page.evaluate("() => HAL_APP.updateStatus()")
    if portrait:
        check(tag + ' phone: the status has the rest of the row, so a long waiting message is not cut', st['cut'] <= 0 and st['right'] <= st['vw'] + 0.5, short(st))
    else:
        check(tag + ' phone: sideways the status is kept short, so the scenario selector keeps its width', st['w'] <= 170 and bar['rects']['scenario']['w'] >= 110, short(st))


def view_controls(page, tag):
    portrait = page.viewport_size['height'] > page.viewport_size['width']
    vm = page.evaluate(VMODES)
    check(tag + ' phone: the view modes are over the view, touch-sized, and PLAN is on',
          [m['v'] for m in vm] == ['plan', 'iso', 'pov', 'third'] and all(m['w'] >= MIN and m['h'] >= MIN and m['x'] >= 0 for m in vm) and vm[0]['on'], short(vm))
    hp = page.evaluate("() => window.__layout.house()")
    check(tag + ' phone: in the floor plan the house is framed in the view, clear of the pad and the view modes'
          + (', and keeps three quarters of the width' if portrait else ''),
          hp['inside'] and not hp['covered'] and (not portrait or hp['w'] >= 0.75 * hp['canvas']['w']), short(hp))
    tap(page, '#viewModes button[data-view="iso"]', 1300)
    s1 = state(page)
    hi = page.evaluate("() => window.__layout.house()")
    check(tag + ' phone: in the isometric view the whole house is in the view, clear of the pad and the view modes', hi['inside'] and not hi['covered'], short(hi))
    tap(page, '#viewModes button[data-view="plan"]', 900)
    s2 = state(page)
    check(tag + ' phone: a view mode follows the view and the toolbar', s1['mode'] == 'iso' and s1['on']['v3d'] and s2['mode'] == 'plan' and s2['on']['vPlan'], short([s1['mode'], s2['mode']]))
    pad = page.evaluate(PAD)
    check(tag + ' phone: the camera pad has seven touch-sized buttons inside the view',
          [x['a'] for x in pad['bs']] == ['left', 'up', 'right', 'out', 'down', 'in', 'reset'] and all(x['w'] >= MIN and x['h'] >= MIN for x in pad['bs'])
          and pad['inside'] and pad['touch'] == 'none', short(pad))
    tap(page, '#viewModes button[data-view="third"]', 500)
    tp = page.evaluate(PERSON)
    check(tag + ' phone: in third person the participant bar and the pad are touch-sized, inside the view and apart',
          len(tp['bs']) == 6 and all(x['w'] >= MIN and x['h'] >= MIN for x in tp['bs']) and tp['padInside'] and tp['barInside'] and tp['apart'], short(tp))
    modes_on = page.evaluate("() => window.__layout.shown('#viewModes')")
    check(tag + ' phone: in third person the view modes are hidden and the participant bar has the corner', (not modes_on) and tp['barInside'], short(modes_on))
    page.evaluate("() => { const a = HAL_APP; a.inspect('agent', a.view.pov); }")
    page.wait_for_timeout(150)
    ins = page.evaluate(INSPECTOR)
    ok = ins['on'] and ins['inside'] and ins['close']['w'] >= MIN and ins['close']['h'] >= MIN and ins['closeInside'] and 'ATLAS' in ins['title']
    if portrait:
        ok = ok and not ins['overPad'] and not ins['overBar']
    check(tag + ' phone: the inspector is a sheet inside the view with a reachable close button' + ('' if portrait else ' (over the pad, the view being short)'), ok, short(ins))
    tap(page, '#iClose')
    closed = page.evaluate("() => document.querySelector('#inspector').classList.contains('on')")
    check(tag + ' phone: the close button of the inspector closes it', not closed, closed)
    tap(page, '#pvFirst', 500)
    fp = page.evaluate(FIRST)
    check(tag + ' phone: in first person the HUD is in the view, clear of the controls, and the bar stays', fp['mode'] == 'pov' and fp['inside'] and fp['clear'] and fp['tabs'] and fp['tab'] == 'view', short(fp))
    tap(page, '#tabs button[data-tab="log"]')
    j = page.evaluate("() => ({ journal: window.__layout.shown('#journal'), log: window.__layout.shown('#log'), tabs: window.__layout.shown('#tabs'), tab: HAL_APP.st.tab })")
    check(tag + ' phone: in first person the LOG tab shows the journal', j['journal'] and (not j['log']) and j['tabs'] and j['tab'] == 'log', short(j))
    tap(page, '#tabs button[data-tab="view"]')
    tap(page, '#povBtn', 300)


# ---------------------------------------------------------------- 3. touch targets

def touch_targets(page, tag, tabs, compact):
    def act(sel, wait=140):
        page.tap(sel)
        page.wait_for_timeout(wait)
    total, bad, smallest = 0, [], None

    def scan(where):
        nonlocal total, smallest
        m = page.evaluate("() => ({ all: window.__layout.targets(), small: window.__layout.small() })")
        total += len(m['all'])
        for t in m['all']:
            if smallest is None or min(t['w'], t['h']) < min(smallest['w'], smallest['h']):
                smallest = dict(t, where=where)
        for t in m['small']:
            bad.append(dict(t, where=where))

    for t in tabs:
        act('#tabs button[data-tab="%s"]' % t)
        scan('tab ' + t)
    reset_view(page)
    act('#viewModes button[data-view="third"]' if compact else '#vThird', 500)
    scan('third person')
    page.evaluate("() => { const a = HAL_APP; a.inspect('agent', a.view.pov); }")
    page.wait_for_timeout(150)
    scan('inspector')
    page.evaluate("() => HAL_APP.closeInspector()")
    act('#pvFirst', 500)
    scan('first person')
    reset_view(page)
    page.evaluate("() => document.querySelector('#modal').classList.add('on')")
    scan('modal')
    page.evaluate("() => document.querySelector('#modal').classList.remove('on')")
    check(tag + ' touch: every control is at least 44 x 44 px (%d controls in the tabs, the view, the inspector and the modal)' % total,
          not bad and total > 60, short({'small': bad[:8], 'smallest': smallest}))


# ---------------------------------------------------------------- 4. panels that fit a phone

def panels_fit(page, tag):
    bad, wide = [], None
    for t in PANELS:
        tap(page, '#tabs button[data-tab="%s"]' % t)
        m = page.evaluate("""(id) => {
            const p = document.querySelector('#' + id), r = p.getBoundingClientRect();
            return { ox: p.scrollWidth - p.clientWidth, right: r.right, vw: innerWidth,
                     tables: [...p.querySelectorAll('table')].map(tb => ({ w: tb.clientWidth, sw: tb.scrollWidth, ox: getComputedStyle(tb).overflowX })) };
        }""", 'pane-' + t)
        if m['ox'] > 1 or m['right'] > m['vw'] + 0.5:
            bad.append({'tab': t, 'ox': m['ox'], 'right': m['right'], 'vw': m['vw']})
        if t == 'agents' and m['tables']:
            wide = m['tables'][0]
    check(tag + ' phone: no panel scrolls sideways as a whole', not bad, short(bad))
    check(tag + ' phone: a table wider than the panel scrolls inside its own box', wide is not None and wide['sw'] > wide['w'] and wide['ox'] == 'auto', short(wide))
    tap(page, '#tabs button[data-tab="view"]')


# ---------------------------------------------------------------- 5. SETTINGS

def settings_shape(page, tag, compact):
    page.click('#tabs button[data-tab="settings"]')
    page.wait_for_timeout(150)
    st = page.evaluate(SETTINGS)
    check(tag + ' SETTINGS: one tab lists the options of the interface, grouped and described',
          st['ids'] == ['setSpeed', 'setLabels', 'setSecrets', 'setCrt', 'setPrompts', 'setRules', 'setAuto', 'setSide'] and st['described'] == 8
          and st['groups'] == ['RUN', 'VIEW', 'LOG', 'LAYOUT'] and st['sideShown'] == (not compact), short(st))


def settings_desktop(page):
    settings_shape(page, 'desktop', False)
    page.uncheck('#setLabels')
    s = state(page)
    check('1e.5 SETTINGS: a choice applies to the view and to the toolbar shortcut', (not s['labels']) and (not s['on']['vLabels']) and (not s['on']['setLabels']), short(s))
    page.click('#vLabels')
    s = state(page)
    check('1e.5 SETTINGS: the toolbar shortcut and SETTINGS stay in sync', s['labels'] and s['on']['vLabels'] and s['on']['setLabels'], short(s))
    page.select_option('#setSpeed', '1500')
    page.check('#setSecrets')
    page.uncheck('#setCrt')
    page.check('#setRules')
    page.uncheck('#setAuto')
    s = state(page)
    check('1e.5 SETTINGS: speed, secrets, CRT, rules and autoscroll apply and reach the shortcuts',
          s['speed'] == 1500 and s['selSpeed'] == '1500' and s['secrets'] and s['on']['vSecrets'] and (not s['crt']) and (not s['on']['vCrt'])
          and s['rules'] and s['optRules'] and (not s['auto']) and (not s['optAuto']), short(s))
    page.click('#tabs button[data-tab="log"]')
    page.check('#optPrompts')
    page.click('#tabs button[data-tab="settings"]')
    s = state(page)
    check('1e.5 SETTINGS: the log bar and SETTINGS stay in sync', s['prompts'] and s['on']['setPrompts'] and s['optPrompts'], short(s))
    page.uncheck('#setPrompts')
    page.check('#setSide')
    s = state(page)
    page.uncheck('#setSide')
    s2 = state(page)
    check('1e.5 SETTINGS: the layout option switches to side by side and back', s['side'] and s['on']['vSide'] and s['on']['setSide'] and (not s2['side']) and (not s2['on']['vSide']), short([s['side'], s2['side']]))
    reload(page)
    s = state(page)
    check('1e.5 SETTINGS: the choices survive a reload',
          s['speed'] == 1500 and s['selSpeed'] == '1500' and s['labels'] and s['secrets'] and (not s['crt']) and (not s['on']['vCrt']) and (not s['prompts'])
          and s['rules'] and s['optRules'] and (not s['auto']) and (not s['optAuto']) and (not s['side']), short(s))


def settings_phone(page, tag):
    settings_shape(page, tag, True)
    page.select_option('#setSpeed', '150')
    page.uncheck('#setLabels')
    page.check('#setSecrets')
    page.check('#setPrompts')
    s = state(page)
    check(tag + ' SETTINGS: the choices apply on a phone', s['speed'] == 150 and (not s['labels']) and s['secrets'] and s['prompts'], short(s))
    reload(page)
    s = state(page)
    check(tag + ' SETTINGS: the choices survive a reload on a phone',
          s['compact'] and s['tab'] == 'view' and s['speed'] == 150 and s['selSpeed'] == '150' and (not s['labels']) and s['secrets'] and s['prompts'] and s['optPrompts'], short(s))


# ---------------------------------------------------------------- 6. desktop

def drag(page, dx, dy):
    r = page.evaluate("() => window.__layout.rect('#splitter')")
    x, y = r['x'] + r['w'] / 2, r['y'] + r['h'] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy, steps=8)
    page.mouse.up()
    page.wait_for_timeout(200)


def desktop(page, tag):
    s = state(page)
    lay = page.evaluate(LAYOUT)
    tabs = page.evaluate("() => window.__layout.tabs().filter(t => t.w > 0)")
    check(tag + ' desktop: stacked by default, the VIEW tab is not shown',
          (not s['compact']) and (not s['side']) and abs(lay['top']['x'] - lay['bottom']['x']) < 0.5 and lay['top']['y'] + lay['top']['h'] <= lay['bottom']['y'] + 0.5
          and [t['tab'] for t in tabs] == PANELS and lay['splitter'] and lay['splitter']['w'] > lay['splitter']['h'] and lay['docW'] <= lay['vw'], short({'s': s, 'lay': lay}))
    hs0 = page.evaluate("() => window.__layout.house()")
    check(tag + ' desktop: stacked, the house is framed in the view, clear of the pad', hs0['inside'] and not hs0['covered'], short(hs0))
    wpp0 = s['wpp']
    page.click('#vSide')
    page.wait_for_timeout(300)
    s1 = state(page)
    lay1 = page.evaluate(LAYOUT)
    check(tag + ' desktop: SIDE puts the view on the left and the panels on the right, and the house gets bigger',
          s1['side'] and s1['on']['vSide'] and lay1['top']['x'] + lay1['top']['w'] <= lay1['bottom']['x'] + 0.5 and abs(lay1['top']['y'] - lay1['bottom']['y']) < 0.5
          and lay1['splitter']['h'] > lay1['splitter']['w'] and s1['wpp'] < wpp0 * 0.9 and lay1['docW'] <= lay1['vw'], short({'wpp': [wpp0, s1['wpp']], 'lay': lay1}))
    hs1 = page.evaluate("() => window.__layout.house()")
    check(tag + ' desktop: side by side, the house is framed in the view, clear of the pad', hs1['inside'] and not hs1['covered'], short(hs1))
    w0 = lay1['top']['w']
    drag(page, -120, 0)
    sx = page.evaluate("() => ({ v: getComputedStyle(document.documentElement).getPropertyValue('--split-x').trim(), ls: localStorage.getItem('hal_en.splitX'), w: window.__layout.rect('#top').w, total: window.__layout.rect('#main').w })")
    check(tag + ' desktop: in side by side the splitter resizes the view sideways and the size is kept',
          abs(sx['w'] - (w0 - 120)) <= 4 and sx['v'].endswith('%') and sx['ls'] is not None and json.loads(sx['ls']) == sx['v'] and abs(float(sx['v'][:-1]) / 100 * sx['total'] - sx['w']) <= 4, short({'before': w0, 'after': sx}))
    page.click('#vSide')
    page.wait_for_timeout(300)
    s2 = state(page)
    lay2 = page.evaluate(LAYOUT)
    check(tag + ' desktop: SIDE again stacks the view above the panels', (not s2['side']) and (not s2['on']['vSide']) and lay2['top']['y'] + lay2['top']['h'] <= lay2['bottom']['y'] + 0.5
          and abs(lay2['top']['x'] - lay2['bottom']['x']) < 0.5 and abs(s2['wpp'] - wpp0) < 1e-6, short({'s': s2, 'lay': lay2}))
    h0 = lay2['top']['h']
    drag(page, 0, -60)
    sp = page.evaluate("() => ({ v: getComputedStyle(document.documentElement).getPropertyValue('--split').trim(), ls: localStorage.getItem('hal_en.split'), h: window.__layout.rect('#top').h, total: window.__layout.rect('#main').h })")
    check(tag + ' desktop: stacked, the splitter resizes the view vertically and the size is kept',
          abs(sp['h'] - (h0 - 60)) <= 4 and sp['v'].endswith('%') and sp['ls'] is not None and json.loads(sp['ls']) == sp['v'] and abs(float(sp['v'][:-1]) / 100 * sp['total'] - sp['h']) <= 4, short({'before': h0, 'after': sp}))
    reload(page)
    a = page.evaluate("() => ({ v: getComputedStyle(document.documentElement).getPropertyValue('--split').trim(), h: window.__layout.rect('#top').h, side: HAL_APP.st.layout })")
    page.click('#vSide')
    page.wait_for_timeout(300)
    c = page.evaluate("() => ({ v: getComputedStyle(document.documentElement).getPropertyValue('--split-x').trim(), w: window.__layout.rect('#top').w })")
    page.click('#vSide')
    page.wait_for_timeout(200)
    check(tag + ' desktop: the layout and both sizes survive a reload', a['v'] == sp['v'] and abs(a['h'] - sp['h']) <= 1 and a['side'] == 'stack' and c['v'] == sx['v'] and abs(c['w'] - sx['w']) <= 1, short({'stack': a, 'side': c}))


# ---------------------------------------------------------------- 7. the phone boundary

def boundary(page):
    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_timeout(500)
    s = state(page)
    top = page.evaluate("() => window.__layout.shown('#top')")
    check('1e.7 boundary: a window that becomes a phone shows one thing at a time, keeping the panel it had', s['compact'] and s['tab'] == 'log' and (not top), short(s))
    page.click('#tabs button[data-tab="view"]')
    page.wait_for_timeout(200)
    m = page.evaluate(AFTER_TAB)
    check('1e.7 boundary: on the phone the VIEW tab shows the view, at the width of the screen', m['tab'] == 'view' and m['top'] and m['panes'] == [] and abs(m['canvas']['w'] - 390) < 1, short(m))
    page.set_viewport_size({'width': 1280, 'height': 720})
    page.wait_for_timeout(500)
    s = state(page)
    vis = page.evaluate("() => ({ top: window.__layout.shown('#top'), log: window.__layout.shown('#pane-log'), view: window.__layout.shown('#tabs button[data-tab=\"view\"]') })")
    check('1e.7 boundary: back on a large window the view is always shown and the last panel takes the place of VIEW',
          (not s['compact']) and s['tab'] == 'log' and vis['top'] and vis['log'] and (not vis['view']), short({'s': s, 'vis': vis}))
    page.set_viewport_size({'width': 844, 'height': 390})
    page.wait_for_timeout(500)
    s = state(page)
    lay = page.evaluate(LAYOUT)
    page.click('#tabs button[data-tab="view"]')
    page.wait_for_timeout(200)
    m = page.evaluate(AFTER_TAB)
    check('1e.7 boundary: a short window is a phone held sideways: one row of tabs, and the view keeps its height', s['compact'] and lay['tabs']['h'] <= 50 and m['tab'] == 'view' and m['top'] and m['canvas']['h'] >= 250, short({'s': s, 'lay': lay, 'm': m}))
    page.set_viewport_size({'width': 1280, 'height': 720})
    page.wait_for_timeout(400)


def tablet(page, tag):
    s = state(page)
    lay = page.evaluate(LAYOUT)
    tabs = page.evaluate("() => window.__layout.tabs().filter(t => t.w > 0)")
    check(tag + ' tablet: stacked, a header of two rows, the panels in one row of tabs without sideways scroll, the hint hidden, a touch-sized splitter',
          (not s['compact']) and (not s['side']) and [t['tab'] for t in tabs] == PANELS and lay['tabsOverflow'] <= 0 and lay['splitter'] and lay['splitter']['h'] >= MIN
          and lay['bar']['h'] <= 110 and (not page.evaluate("() => window.__layout.shown('#hint')")) and lay['docW'] <= lay['vw'], short({'s': s, 'lay': lay}))
    hs = page.evaluate("() => window.__layout.house()")
    check(tag + ' tablet: the house is framed in the view, clear of the pad', hs['inside'] and not hs['covered'], short(hs))
    touch_targets(page, tag, PANELS, False)


def main():
    all_errs = []
    with sync_playwright() as p:
        b = launch(p)

        # phones: portrait and sideways
        for w, h in [(390, 844), (360, 640), (844, 390)]:
            tag = '%dx%d' % (w, h)
            ctx, page, errs = open_page(b, w, h, True, 3)
            one_bar(page, tag)
            toolbar(page, tag, 90 if h > w else 60)
            view_controls(page, tag)
            panels_fit(page, tag)
            touch_targets(page, tag, TABS, True)
            if w == 390:
                settings_phone(page, tag)
            all_errs += errs
            ctx.close()

        # a tablet: touch, not a phone
        ctx, page, errs = open_page(b, 820, 1180, True, 2)
        tablet(page, '820x1180')
        all_errs += errs
        ctx.close()

        # a tablet held sideways: touch, wider than 1100 px
        ctx, page, errs = open_page(b, 1180, 820, True, 1)
        lay = page.evaluate(LAYOUT)
        hs = page.evaluate("() => window.__layout.house()")
        check('1180x820 tablet held sideways: a header of two rows, the house framed in the view, clear of the pad',
              (not state(page)['compact']) and lay['bar']['h'] <= 110 and hs['inside'] and not hs['covered'], short({'bar': lay['bar'], 'house': hs}))
        all_errs += errs
        ctx.close()

        # desktops
        for w, h in [(1280, 720), (1440, 900)]:
            tag = '%dx%d' % (w, h)
            ctx, page, errs = open_page(b, w, h, False, 1)
            desktop(page, tag)
            if w == 1280:
                settings_desktop(page)
                boundary(page)
            all_errs += errs
            ctx.close()

        check('1e.8 no page error during the verification', not all_errs, short(all_errs[:5]))
        b.close()

    ok = sum(1 for r in RESULTS if r['ok'])
    print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
    (ARTIFACTS / 'layout-report.json').write_text(json.dumps(RESULTS, indent=1, ensure_ascii=False))
    sys.exit(0 if ok == len(RESULTS) else 1)


if __name__ == '__main__':
    main()
