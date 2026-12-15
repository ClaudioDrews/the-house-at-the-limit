#!/usr/bin/env python3
"""
Execution-based verification — camera and views (Phase 1d).

Against the built index.html, in a real (headless) browser:

  1. structure: the toolbar (PLAN / ISO / 1ST / 3RD), the camera pad, the participant bar
  2. the free view: presets, keyboard, mouse (drag, shift + drag, wheel centred on the pointer)
  3. the pad: one press = one step, hold = repeat and stop, keyboard activation
  4. two fingers: pinch = zoom (free view) or distance (third person), twist and drag = rotate and tilt
  5. first person: private perception, journal, HUD, look, zoom, reset, stepping, leaving
  6. third person: the participant in the world, orbit, the walls between the camera and the
     participant, following another participant by clicking it, switching to first person and back
  7. the inspector and a participant that leaves the world
  8. no page error during the whole run

Usage: python3 tests/test_views.py [path-to-html]
"""
import json
import math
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

STEP = math.pi / 12      # one rotation step of the keyboard and of the pad
TILT = math.pi / 18      # one tilt step
WHEEL = math.exp(0.288)  # a wheel notch of 240


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


def near(a, b, tol=1e-6):
    return abs(a - b) <= tol


WORLD = {
    'meta': {'name': 'VIEWS', 'seed': 7, 'spawn': 'r1', 'history': 'full', 'rngMode': 'derived',
             'turnMode': 'simultaneous', 'limitsPreset': 'sandbox'},
    'rooms': [{'id': 'r1', 'name': 'Room One', 'grid': [0, 0]}, {'id': 'r2', 'name': 'Room Two', 'grid': [1, 0]},
              {'id': 'r3', 'name': 'Room Three', 'grid': [2, 0]}, {'id': 'r4', 'name': 'Room Four', 'grid': [0, 1]}],
    'doors': [{'id': 'd12', 'a': 'r1', 'b': 'r2', 'state': 'open'}, {'id': 'd23', 'a': 'r2', 'b': 'r3', 'state': 'open'}],
    'entities': [{'id': 'lamp', 'name': 'Lamp', 'room': 'r1', 'shape': 'box', 'props': {'takeable': True}},
                 {'id': 'key', 'name': 'Key', 'room': 'r2', 'shape': 'box', 'props': {'takeable': True}},
                 {'id': 'box', 'name': 'Box', 'room': 'r3', 'shape': 'box', 'props': {'takeable': True}}],
    'agents': [{'id': 'a1', 'name': 'A1', 'room': 'r1', 'controller': {'type': 'bot'}},
               {'id': 'a2', 'name': 'A2', 'room': 'r1', 'controller': {'type': 'bot'}},
               {'id': 'a3', 'name': 'A3', 'room': 'r2', 'controller': {'type': 'bot'}}],
    'rules': []
}

HELPERS = r"""
window.__views = {
  reset() {
    const a = window.HAL_APP;
    a.loadWorld(JSON.parse(JSON.stringify(this.world)), true);
    a.view.setView('plan'); a.onViewMode('plan');
  },
  cam() {
    const v = window.HAL_APP.view;
    return { mode: v.mode, pov: v.pov, az: v.cam.tAz, pol: v.cam.tPol, zoom: v.cam.zoom, tx: v.cam.tx, tz: v.cam.tz,
             yaw: v.yaw, pitch: v.pitch, fov: v.persp.fov, third: { yaw: v.third.yaw, pitch: v.third.pitch, dist: v.third.dist },
             bar: document.querySelector('#povBar').classList.contains('on'),
             on: ['vPlan', 'v3d', 'vPov', 'vThird'].filter(id => document.getElementById(id).classList.contains('on')) };
  },
  rect(sel) { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; },
  // a world point on the screen (ortho = the free view camera, else the perspective one)
  screen(x, y, z, ortho) {
    const v = window.HAL_APP.view, cam = ortho ? v.ortho : v.persp, r = v.canvas.getBoundingClientRect();
    const p = new THREE.Vector3(x, y, z).project(cam);
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  },
  agentScreen(id, ortho) { const o = window.HAL_APP.view.agents.get(id); return this.screen(o.pos.x, 1.1, o.pos.z, ortho); },
  // a finger on the canvas (synthetic touch pointer)
  ptr(type, id, x, y) {
    document.querySelector('#gl').dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 21,
      clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 }));
  },
  visible(id) { const o = window.HAL_APP.view.agents.get(id); return !!o && o.group.visible; },
  entityVisible(id) { const o = window.HAL_APP.view.ents.get(id); return !!o && o.group.visible; },
  // what a click at a position of the screen would pick (read-only: the same ray as the view's click)
  hitAt(x, y) {
    const v = window.HAL_APP.view, r = v.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    v.raycaster.setFromCamera(ndc, v.personMode() ? v.persp : v.ortho);
    const objs = [];
    for (const o of v.agents.values()) if (o.group.visible) objs.push(o.hit);
    for (const o of v.ents.values()) if (o.group.visible && !o.held) objs.push(o.hit);
    let hits = v.raycaster.intersectObjects(objs, false);
    if (!hits.length && v.mode !== 'pov') hits = v.raycaster.intersectObjects(v.pickStatic, false);
    return hits.length ? hits[0].object.userData : null;
  },
  // a position of the screen where a click picks nothing
  emptySpot() {
    const r = this.rect('#gl');
    for (let gy = 1; gy < 10; gy++) for (let gx = 1; gx < 14; gx++) {
      const x = r.x + r.w * gx / 14, y = r.y + r.h * gy / 10;
      if (!this.hitAt(x, y)) return { x, y };
    }
    return null;
  },
  // third person: which walls the line from the camera to the participant crosses below their top
  // (computed here, wall by wall, independently of the view's own test)
  walls() {
    const v = window.HAL_APP.view, o = v.agents.get(v.pov), P = v.persp.position, H = 2.4, list = [];
    const rx = o.pos.x - P.x, ry = 1.2 - P.y, rz = o.pos.z - P.z;
    let others = 0, othersHidden = 0;
    for (const w of v.walls) {
      let t = -1;
      if (w.z0 === w.z1 && Math.abs(rz) > 1e-12) t = (w.z0 - P.z) / rz;
      else if (w.x0 === w.x1 && Math.abs(rx) > 1e-12) t = (w.x0 - P.x) / rx;
      let crossed = false;
      if (t > 0 && t < 1) {
        const x = P.x + rx * t, z = P.z + rz * t, y = P.y + ry * t;
        const along = w.z0 === w.z1 ? x : z, a0 = Math.min(w.x0, w.x1), a1 = Math.max(w.x0, w.x1);
        crossed = along >= a0 - 1e-9 && along <= a1 + 1e-9 && y < H;
      }
      if (crossed) list.push({ x0: w.x0, z0: w.z0, x1: w.x1, z1: w.z1, hidden: !w.mesh.visible });
      else { others++; if (!w.mesh.visible) othersHidden++; }
    }
    return { total: v.walls.length, crossed: list.length, crossedHidden: list.filter(w => w.hidden).length,
             others, othersHidden, list };
  }
};
"""


def cam(page):
    return page.evaluate("() => window.__views.cam()")


def raf(page):
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))")


def frames(page, ms=150):
    page.wait_for_timeout(ms)


def settle(page):
    """The free camera eases towards its target: wait for it, then leave no remainder."""
    page.wait_for_function("() => { const c = window.HAL_APP.view.cam; return Math.abs(c.az - c.tAz) < 1e-3 && Math.abs(c.pol - c.tPol) < 1e-3; }", timeout=20000)
    page.evaluate("() => { const c = window.HAL_APP.view.cam; c.az = c.tAz; c.pol = c.tPol; }")
    raf(page)


def reset(page):
    page.evaluate("() => window.__views.reset()")
    settle(page)


def centre(page):
    r = page.evaluate("() => window.__views.rect('#gl')")
    # whole pixels: the browser delivers the pointer position of an event as integers
    return round(r['x'] + r['w'] / 2), round(r['y'] + r['h'] / 2)


PINCH = """([cx, cy]) => { const V = window.__views;
  V.ptr('pointerdown', 21, cx - 40, cy); V.ptr('pointerdown', 22, cx + 40, cy);
  for (let i = 1; i <= 4; i++) { V.ptr('pointermove', 21, cx - 40 - 10 * i, cy); V.ptr('pointermove', 22, cx + 40 + 10 * i, cy); }
  V.ptr('pointerup', 22, cx + 80, cy); V.ptr('pointerup', 21, cx - 80, cy); }"""


def main():
    with sync_playwright() as p:
        b = launch(p)
        page = b.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        page.evaluate(HELPERS)
        page.evaluate("w => { window.__views.world = w; }", WORLD)
        reset(page)

        # ============================================================ 1. structure
        st = page.evaluate("""() => {
            const q = s => document.querySelector(s);
            const txt = id => q('#' + id).textContent.trim();
            return {
              labels: [txt('vPlan'), txt('v3d'), txt('vPov'), txt('vThird')],
              pad: [...document.querySelectorAll('#camPad button')].map(b => b.dataset.cam),
              sizes: [...document.querySelectorAll('#camPad button:not(.wide)')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
              bar: ['pvPrev', 'pvState', 'pvNext', 'pvFirst', 'pvThird', 'povBtn'].every(id => !!q('#' + id)),
              three: typeof THREE !== 'undefined'
            };
        }""")
        check('1d.1 structure: the toolbar offers PLAN, ISO, 1ST and 3RD',
              st['labels'] == ['PLAN', 'ISO', '1ST', '3RD'] and st['three'], json.dumps(st['labels']))
        check('1d.1 structure: the camera pad has rotate, tilt, zoom and reset, with touch-sized buttons',
              st['pad'] == ['left', 'up', 'right', 'out', 'down', 'in', 'reset'] and all(w >= 36 and h >= 36 for w, h in st['sizes']),
              json.dumps({'pad': st['pad'], 'sizes': st['sizes']}))
        check('1d.1 structure: the participant bar has previous, state, next, 1ST, 3RD and BACK', st['bar'])

        page.click('#vThird')
        frames(page)
        lay = page.evaluate("""() => {
            const V = window.__views, top = V.rect('#top'), pad = V.rect('#camPad'), bar = V.rect('#povBar');
            return { inside: pad.x >= top.x && pad.y >= top.y && pad.x + pad.w <= top.x + top.w + 0.5 && pad.y + pad.h <= top.y + top.h + 0.5,
                     apart: bar.x + bar.w <= pad.x, pad: pad, bar: bar, top: top };
        }""")
        check('1d.1 layout: the pad sits inside the view and the participant bar does not cover it',
              lay['inside'] and lay['apart'], json.dumps(lay))

        # ============================================================ 2. the free view: presets and keyboard
        reset(page)
        c = cam(page)
        check('1d.2 free view: it starts as the floor plan',
              c['mode'] == 'plan' and near(c['pol'], 0.0001) and near(c['az'], 0) and c['on'] == ['vPlan'], json.dumps(c))
        page.click('#v3d')
        c = cam(page)
        check('1d.2 presets: ISO is the free camera tilted and turned',
              c['mode'] == 'iso' and near(c['pol'], 0.95) and near(c['az'], 0.55) and c['on'] == ['v3d'], json.dumps(c))
        page.click('#vPlan')
        c = cam(page)
        check('1d.2 presets: PLAN is the same camera straight above',
              c['mode'] == 'plan' and near(c['pol'], 0.0001) and near(c['az'], 0) and near(c['zoom'], 1) and c['on'] == ['vPlan'], json.dumps(c))
        page.keyboard.press('ArrowRight')
        c1 = cam(page)
        page.keyboard.press('ArrowDown')
        c2 = cam(page)
        check('1d.2 keyboard: the arrows rotate and tilt the free camera (the view becomes ISO when it leaves the floor plan)',
              near(c1['az'], -STEP) and c1['mode'] == 'plan' and near(c2['pol'], 0.0001 + TILT) and near(c2['az'], -STEP) and c2['mode'] == 'iso' and c2['on'] == ['v3d'],
              json.dumps(c2))
        page.keyboard.press('ArrowUp')
        page.keyboard.press('ArrowLeft')
        c = cam(page)
        check('1d.2 keyboard: the tilt stops at the floor plan and the rotation comes back',
              near(c['pol'], 0.0001) and near(c['az'], 0) and c['mode'] == 'plan', json.dumps(c))
        page.keyboard.press('+')
        z1 = cam(page)['zoom']
        page.keyboard.press('-')
        z2 = cam(page)['zoom']
        page.keyboard.press('=')
        z3 = cam(page)['zoom']
        check('1d.2 keyboard: + and - zoom the free view (= works as +)',
              near(z1, 1.25) and near(z2, 1) and near(z3, 1.25), json.dumps([z1, z2, z3]))
        page.keyboard.press('0')
        c = cam(page)
        check('1d.2 keyboard: 0 resets the free view to its preset',
              near(c['zoom'], 1) and near(c['az'], 0) and near(c['pol'], 0.0001) and c['mode'] == 'plan', json.dumps(c))
        page.click('#tabs button[data-tab="world"]')
        page.focus('#worldText')
        page.keyboard.press('ArrowLeft')
        page.keyboard.press('1')
        page.keyboard.press('0')
        c = cam(page)
        page.evaluate("() => document.activeElement.blur()")
        page.click('#tabs button[data-tab="log"]')
        check('1d.2 keyboard: typing in the world editor does not move the camera or open a person view',
              c['mode'] == 'plan' and c['pov'] is None and near(c['az'], 0) and near(c['zoom'], 1), json.dumps(c))
        page.keyboard.press('Control+ArrowRight')
        c = cam(page)
        check('1d.2 keyboard: a shortcut with Ctrl is left to the browser', near(c['az'], 0), json.dumps(c))

        # ============================================================ 3. the free view: mouse
        reset(page)
        cx, cy = centre(page)
        before = cam(page)
        page.mouse.move(cx - 100, cy - 60)
        page.mouse.down()
        page.mouse.move(cx - 40, cy - 20, steps=5)
        page.mouse.up()
        after = cam(page)
        check('1d.3 mouse: dragging pans the free view',
              (abs(after['tx'] - before['tx']) > 0.5 or abs(after['tz'] - before['tz']) > 0.5)
              and near(after['az'], before['az']) and near(after['pol'], before['pol']) and near(after['zoom'], before['zoom']),
              json.dumps({'before': [before['tx'], before['tz']], 'after': [after['tx'], after['tz']]}))
        page.click('#v3d')
        settle(page)
        before = cam(page)
        page.keyboard.down('Shift')
        page.mouse.move(cx, cy)
        page.mouse.down()
        page.mouse.move(cx + 60, cy + 40, steps=5)
        page.mouse.up()
        page.keyboard.up('Shift')
        after = cam(page)
        check('1d.3 mouse: shift + drag rotates and tilts without moving the target',
              near(after['az'], before['az'] - 60 * 0.006) and near(after['pol'], before['pol'] - 40 * 0.006)
              and near(after['tx'], before['tx']) and near(after['tz'], before['tz']),
              json.dumps({'before': [before['az'], before['pol']], 'after': [after['az'], after['pol']]}))
        settle(page)
        r = page.evaluate("() => window.__views.rect('#gl')")
        pt = [round(r['x'] + r['w'] * 0.3), round(r['y'] + r['h'] * 0.35)]
        read = "([x, y]) => { const v = window.HAL_APP.view, fp = v.floorPoint(x, y); return { x: fp.x, z: fp.z, zoom: v.cam.zoom, tx: v.cam.tx, tz: v.cam.tz }; }"
        b0 = page.evaluate(read, pt)
        page.mouse.move(pt[0], pt[1])
        page.mouse.wheel(0, -240)
        raf(page)
        a0 = page.evaluate(read, pt)
        check('1d.3 mouse: the wheel zooms around the pointer (the floor under it stays put)',
              near(a0['zoom'], b0['zoom'] * WHEEL) and near(a0['x'], b0['x']) and near(a0['z'], b0['z'])
              and not near(a0['tx'], b0['tx']),
              json.dumps({'before': [b0['x'], b0['z'], b0['zoom']], 'after': [a0['x'], a0['z'], a0['zoom']]}))
        page.mouse.move(cx, cy)
        b1 = page.evaluate(read, [cx, cy])
        page.mouse.wheel(0, 240)
        raf(page)
        a1 = page.evaluate(read, [cx, cy])
        # the pointer can only be a whole pixel, so it is never exactly on the centre: the floor under it stays, the target barely moves
        check('1d.3 mouse: the wheel at the centre zooms around the centre (the target barely moves)',
              near(a1['zoom'], b1['zoom'] / WHEEL) and near(a1['x'], b1['x']) and near(a1['z'], b1['z'])
              and abs(a1['tx'] - b1['tx']) < 0.02 and abs(a1['tz'] - b1['tz']) < 0.02,
              json.dumps({'zoom': [b1['zoom'], a1['zoom']], 'floor': [[b1['x'], b1['z']], [a1['x'], a1['z']]],
                          'target': [b1['tx'], b1['tz'], a1['tx'], a1['tz']]}))

        # ============================================================ 4. the pad
        reset(page)
        page.click('#camPad [data-cam="left"]')
        c = cam(page)
        check('1d.4 pad: one press is one step', near(c['az'], STEP), json.dumps(c))
        box = page.locator('#camPad [data-cam="right"]').bounding_box()
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        page.mouse.down()
        page.wait_for_timeout(420)
        page.mouse.up()
        c1 = cam(page)
        page.wait_for_timeout(250)
        c2 = cam(page)
        check('1d.4 pad: holding the button keeps moving the camera and releasing it stops',
              abs(c1['az'] - c['az']) > 2 * STEP and near(c2['az'], c1['az'], 1e-12),
              json.dumps({'before': c['az'], 'held': c1['az'], 'released': c2['az'], 'steps': (c1['az'] - c['az']) / STEP}))
        page.click('#v3d')
        settle(page)
        page.focus('#camPad [data-cam="up"]')
        page.keyboard.press('Enter')
        c = cam(page)
        check('1d.4 pad: a focused button answers the keyboard (Enter) with one step', near(c['pol'], 0.95 - TILT), json.dumps(c))
        page.click('#camPad [data-cam="in"]')
        z1 = cam(page)['zoom']
        page.click('#camPad [data-cam="out"]')
        z2 = cam(page)['zoom']
        page.click('#camPad [data-cam="reset"]')
        c = cam(page)
        check('1d.4 pad: zoom in, zoom out and RESET',
              near(z1, 1.25) and near(z2, 1) and near(c['az'], 0.55) and near(c['pol'], 0.95) and near(c['zoom'], 1) and c['mode'] == 'iso',
              json.dumps({'zoom': [z1, z2], 'reset': [c['az'], c['pol'], c['zoom']]}))

        # ============================================================ 5. two fingers
        reset(page)
        page.evaluate(PINCH, [cx, cy])
        c = cam(page)
        check('1d.5 two fingers: spreading them zooms the free view in',
              near(c['zoom'], 2) and near(c['az'], 0) and near(c['pol'], 0.0001) and c['mode'] == 'plan', json.dumps(c))
        page.click('#v3d')
        settle(page)
        n = 13
        twist = """([cx, cy, n]) => { const V = window.__views, r = 60;
            const at = (k, s) => { const t = k * Math.PI / 36; return [cx + s * r * Math.cos(t), cy + s * r * Math.sin(t)]; };
            let q = at(0, 1); V.ptr('pointerdown', 21, q[0], q[1]); q = at(0, -1); V.ptr('pointerdown', 22, q[0], q[1]);
            for (let k = 1; k <= n; k++) { q = at(k, 1); V.ptr('pointermove', 21, q[0], q[1]); q = at(k, -1); V.ptr('pointermove', 22, q[0], q[1]); }
            V.ptr('pointerup', 22, q[0], q[1]); V.ptr('pointerup', 21, q[0], q[1]); }"""
        page.evaluate(twist, [cx, cy, n])
        c = cam(page)
        check('1d.5 two fingers: twisting them turns the free view (and does not zoom)',
              near(c['az'], 0.55 - n * math.pi / 36) and near(c['zoom'], 1) and near(c['pol'], 0.95) and c['mode'] == 'iso', json.dumps(c))
        page.click('#v3d')
        settle(page)
        drag2 = """([cx, cy]) => { const V = window.__views;
            V.ptr('pointerdown', 21, cx - 40, cy - 20); V.ptr('pointerdown', 22, cx + 40, cy + 20);
            for (let i = 1; i <= 5; i++) { V.ptr('pointermove', 21, cx - 40 + 10 * i, cy - 20 + 6 * i); V.ptr('pointermove', 22, cx + 40 + 10 * i, cy + 20 + 6 * i); }
            V.ptr('pointerup', 22, cx + 90, cy + 50); V.ptr('pointerup', 21, cx + 10, cy + 10); }"""
        page.evaluate(drag2, [cx, cy])
        c = cam(page)
        check('1d.5 two fingers: dragging them rotates and tilts the free view',
              near(c['az'], 0.55 - 50 * 0.006) and near(c['pol'], 0.95 - 30 * 0.006) and near(c['zoom'], 1) and c['mode'] == 'iso', json.dumps(c))

        # ============================================================ 6. first person
        reset(page)
        p1 = page.evaluate("() => window.__views.agentScreen('a1', true)")
        page.mouse.click(p1['x'], p1['y'])
        raf(page)  # let the render loop hide the labels of the first-person view
        c = cam(page)
        ui = page.evaluate("""() => ({ priv: document.body.classList.contains('private-view'), journal: getComputedStyle(document.querySelector('#journal')).display,
            hud: document.querySelector('#hud').classList.contains('on'), state: document.querySelector('#pvState').textContent,
            a1: window.__views.visible('a1'), a2: window.__views.visible('a2'), a3: window.__views.visible('a3'),
            lamp: window.__views.entityVisible('lamp'), key: window.__views.entityVisible('key'), box: window.__views.entityVisible('box'),
            label: window.HAL_APP.view.agents.get('a1').label.visible })""")
        check('1d.6 first person: clicking an agent sees through its eyes',
              c['mode'] == 'pov' and c['pov'] == 'a1' and c['bar'] and c['on'] == ['vPov'] and near(c['fov'], 72), json.dumps(c))
        check('1d.6 first person: the journal replaces the log and the bar names the participant',
              ui['priv'] and ui['journal'] == 'block' and ui['hud'] and 'A1' in ui['state'] and '1/3' in ui['state'], json.dumps(ui))
        check('1d.6 first person: only what the participant perceives is shown',
              not ui['a1'] and ui['a2'] and not ui['a3'] and ui['lamp'] and not ui['key'] and not ui['box'] and not ui['label'], json.dumps(ui))
        page.keyboard.press('ArrowRight')
        c1 = cam(page)
        page.keyboard.press('ArrowUp')
        c2 = cam(page)
        page.mouse.move(cx, cy)
        page.mouse.wheel(0, 240)
        c3 = cam(page)
        check('1d.6 first person: the arrows look around and the wheel widens the field of view',
              near(c1['yaw'], c['yaw'] - STEP) and near(c2['pitch'], c['pitch'] + TILT) and near(c3['fov'], 72 * WHEEL),
              json.dumps({'yaw': [c['yaw'], c1['yaw']], 'pitch': [c['pitch'], c2['pitch']], 'fov': [c['fov'], c3['fov']]}))
        page.keyboard.press('0')
        c4 = cam(page)
        face = page.evaluate("() => window.HAL_APP.view.faceYaw('a1')")
        check('1d.6 first person: 0 faces what the participant faces and restores the field of view',
              near(c4['fov'], 72) and near(c4['pitch'], -0.18) and near(c4['yaw'], face),
              json.dumps({'yaw': c4['yaw'], 'face': face, 'pitch': c4['pitch'], 'fov': c4['fov']}))
        page.keyboard.press('ArrowRight')
        y = cam(page)['yaw']
        page.click('#vPov')
        c5 = cam(page)
        check('1d.6 first person: asking again for the same view keeps the camera',
              c5['mode'] == 'pov' and c5['pov'] == 'a1' and near(c5['yaw'], y), json.dumps({'yaw': [y, c5['yaw']], 'pov': c5['pov']}))
        page.keyboard.press(']')
        s1 = cam(page)
        page.keyboard.press('[')
        s2 = cam(page)
        page.keyboard.press('[')
        s3 = cam(page)
        page.click('#pvNext')
        s4 = cam(page)
        check('1d.6 participants: ] and [ and the bar step through them (and wrap)',
              s1['pov'] == 'a2' and s2['pov'] == 'a1' and s3['pov'] == 'a3' and s4['pov'] == 'a1'
              and all(s['mode'] == 'pov' for s in (s1, s2, s3, s4)),
              json.dumps([s1['pov'], s2['pov'], s3['pov'], s4['pov']]))
        page.keyboard.press('3')
        s5 = cam(page)
        page.keyboard.press('Escape')
        s6 = cam(page)
        ui = page.evaluate("() => ({ priv: document.body.classList.contains('private-view'), journal: getComputedStyle(document.querySelector('#journal')).display })")
        check('1d.6 first person: 3 opens the third participant and Esc returns to the free view',
              s5['pov'] == 'a3' and s6['mode'] == 'plan' and s6['pov'] is None and not s6['bar'] and s6['on'] == ['vPlan']
              and not ui['priv'] and ui['journal'] == 'none',
              json.dumps({'pov': s5['pov'], 'mode': s6['mode'], 'on': s6['on'], 'ui': ui}))

        # ============================================================ 7. third person
        page.click('#vThird')
        frames(page)
        c = cam(page)
        info = page.evaluate("""() => { const v = window.HAL_APP.view, o = v.agents.get(v.pov), p = v.persp.position;
            return { vis: window.__views.visible(v.pov), a1: window.__views.visible('a1'), label: o.label.visible,
                     d: Math.hypot(p.x - o.pos.x, p.y - 1.2, p.z - o.pos.z), priv: document.body.classList.contains('private-view'),
                     log: getComputedStyle(document.querySelector('#log')).display, state: document.querySelector('#pvState').textContent,
                     hud: document.querySelector('#hud').classList.contains('on'), thirdOn: document.querySelector('#pvThird').classList.contains('on') }; }""")
        check('1d.7 third person: the button follows the last participant in the world (it is not a private view)',
              c['mode'] == 'third' and c['pov'] == 'a3' and c['on'] == ['vThird'] and near(c['fov'], 55)
              and info['vis'] and info['a1'] and info['label'] and near(info['d'], 9, 1e-3) and not info['priv']
              and info['log'] != 'none' and not info['hud'] and info['thirdOn'] and 'A3' in info['state'] and '3/3' in info['state'],
              json.dumps({'cam': c, 'info': info}))
        page.keyboard.press('ArrowLeft')
        c1 = cam(page)
        page.keyboard.press('ArrowUp')
        c2 = cam(page)
        page.mouse.move(cx, cy)
        page.mouse.wheel(0, 240)
        c3 = cam(page)
        check('1d.7 third person: the arrows orbit the participant and the wheel moves the camera away',
              near(c1['third']['yaw'], c['third']['yaw'] + STEP) and near(c2['third']['pitch'], c['third']['pitch'] + TILT)
              and near(c3['third']['dist'], 9 * WHEEL),
              json.dumps({'yaw': [c['third']['yaw'], c1['third']['yaw']], 'pitch': [c['third']['pitch'], c2['third']['pitch']],
                          'dist': [c['third']['dist'], c3['third']['dist']]}))
        page.keyboard.press('0')
        c4 = cam(page)
        page.evaluate(PINCH, [cx, cy])
        c5 = cam(page)
        check('1d.7 third person: 0 restores the camera behind the participant, and spreading two fingers brings it closer',
              near(c4['third']['pitch'], 0.5) and near(c4['third']['dist'], 9) and near(c5['third']['dist'], 4.5),
              json.dumps({'reset': c4['third'], 'pinch': c5['third']}))

        page.keyboard.press('1')
        frames(page)
        c = cam(page)
        page.evaluate("() => { const t = window.HAL_APP.view.third; t.yaw = 0; t.pitch = 0.1; t.dist = 9; }")
        frames(page)
        w1 = page.evaluate("() => window.__views.walls()")
        page.evaluate("() => { window.HAL_APP.view.third.pitch = 0.9; }")
        frames(page)
        w2 = page.evaluate("() => window.__views.walls()")
        front = [w for w in w1['list'] if w['z0'] == w['z1'] and near(w['z0'], 6.8)]
        check('1d.7 third person: a wall between the camera and the participant is not filled (even one that faces the camera)',
              c['mode'] == 'third' and c['pov'] == 'a1' and w1['crossed'] >= 2 and w1['crossedHidden'] == w1['crossed']
              and w1['othersHidden'] == 0 and len(front) == 1 and front[0]['hidden'],
              json.dumps(w1))
        check('1d.7 third person: a wall the line of sight passes over stays filled',
              w2['crossed'] == 0 and w2['othersHidden'] == 0 and w2['total'] == w1['total'] and w2['total'] > 0, json.dumps(w2))

        page.evaluate("""() => { const v = window.HAL_APP.view, o1 = v.agents.get('a1').pos, o2 = v.agents.get('a2').pos;
            v.third.yaw = Math.atan2(o2.z - o1.z, -(o2.x - o1.x)); v.third.pitch = 0.5; v.third.dist = 9; }""")
        frames(page)
        p2 = page.evaluate("() => window.__views.agentScreen('a2', false)")
        picked = page.evaluate("([x, y]) => window.__views.hitAt(x, y)", [p2['x'], p2['y']])
        page.mouse.click(p2['x'], p2['y'])
        frames(page)
        c = cam(page)
        check('1d.7 third person: clicking another participant follows it and stays in third person',
              c['mode'] == 'third' and c['pov'] == 'a2', json.dumps({'cam': c, 'picked': picked}))
        p2 = page.evaluate("() => window.__views.agentScreen('a2', false)")
        page.mouse.click(p2['x'], p2['y'])
        insp = page.evaluate("() => ({ on: document.querySelector('#inspector').classList.contains('on'), body: document.querySelector('#iBody').textContent, title: document.querySelector('#iTitle').textContent })")
        spot = page.evaluate("() => window.__views.emptySpot()")
        page.mouse.click(spot['x'], spot['y'])
        insp2 = page.evaluate("() => document.querySelector('#inspector').classList.contains('on')")
        check('1d.7 third person: clicking the participant opens its record, and a click on nothing does not close it',
              insp['on'] and 'TRUTH' in insp['body'] and 'A2' in insp['title'] and insp2,
              json.dumps({'title': insp['title'], 'still_open': insp2, 'spot': spot}))

        page.click('#pvFirst')
        c = cam(page)
        page.click('#pvThird')
        c2 = cam(page)
        page.click('#povBtn')
        frames(page)
        c3 = cam(page)
        walls_all = page.evaluate("() => window.HAL_APP.view.walls.every(w => w.mesh.visible)")
        check('1d.7 bar: 1ST and 3RD switch the view of the same participant, BACK returns to the free view',
              c['mode'] == 'pov' and c['pov'] == 'a2' and c2['mode'] == 'third' and c2['pov'] == 'a2'
              and c3['mode'] == 'plan' and not c3['bar'] and walls_all,
              json.dumps({'first': [c['mode'], c['pov']], 'third': [c2['mode'], c2['pov']], 'back': [c3['mode'], c3['bar']], 'walls': walls_all}))

        page.click('#vThird')
        frames(page)
        who = cam(page)['pov']
        page.evaluate("() => window.HAL_APP.E.removeAgent('a2')")
        frames(page)
        c = cam(page)
        check('1d.7 third person: when the participant leaves the world the view returns to the free one',
              who == 'a2' and c['mode'] == 'plan' and c['pov'] is None and not c['bar'], json.dumps({'who': who, 'cam': c}))

        # ============================================================ 8. the inspector in the free view
        reset(page)
        pe = page.evaluate("() => { const o = window.HAL_APP.view.ents.get('box'); return window.__views.screen(o.group.position.x, o.baseY, o.group.position.z, true); }")
        page.mouse.click(pe['x'], pe['y'])
        i1 = page.evaluate("() => ({ on: document.querySelector('#inspector').classList.contains('on'), title: document.querySelector('#iTitle').textContent })")
        spot = page.evaluate("() => window.__views.emptySpot()")
        page.mouse.click(spot['x'], spot['y'])
        i2 = page.evaluate("() => document.querySelector('#inspector').classList.contains('on')")
        check('1d.8 inspector: in the free view a click on an object opens it and a click on nothing closes it',
              i1['on'] and 'Box' in i1['title'] and not i2, json.dumps({'title': i1['title'], 'closed': not i2}))

        check('1d.9 no page error during the verification', not errs, json.dumps(errs[:5]))

        b.close()

    ok = sum(1 for r in RESULTS if r['ok'])
    print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
    (ARTIFACTS / 'views-report.json').write_text(json.dumps(RESULTS, indent=1, ensure_ascii=False))
    sys.exit(0 if ok == len(RESULTS) else 1)


if __name__ == '__main__':
    main()
