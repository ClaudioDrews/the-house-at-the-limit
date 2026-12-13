// src/app/viz/view.js
// Derived from the EN-10.3.1 single-file build.

import { trunc } from './../api.js';
import { FG, DIM, AMBER, FG2 } from './palette.js';
import { clamp } from './../util/dom.js';
import { disposeObj, glowTex, makeSprite, shapeGeo, wrapText } from './graphics.js';
import { say } from './../../world/catalog/registry.js';



// ---------------- 3D view ----------------
export const CELL = 12, ROOM = 10.4, WALL_H = 2.4, GAP = 2.4;

export class View {
  constructor(canvas, app) {
    this.app = app; this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 1);
    this.scene = new THREE.Scene();
    this.ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, -500, 500);
    this.persp = new THREE.PerspectiveCamera(72, 1, 0.05, 300);
    this.static = new THREE.Group(); this.dyn = new THREE.Group(); this.scene.add(this.static, this.dyn);
    this.cam = { tx: 12, tz: 12, az: 0, pol: 0.0001, tAz: 0, tPol: 0.0001, zoom: 1, h0: 20 };
    // mode: 'plan' | 'iso' (the free orthographic camera), 'pov' (first person) or 'third' (third person);
    // pov is the participant the person view follows.
    this.mode = 'plan'; this.pov = null; this.yaw = 0; this.pitch = -0.1;
    this.fov = { pov: 72, third: 55 }; this.third = { yaw: 0, pitch: 0.5, dist: 9 };
    this.walls = [];
    this.showSecrets = false; this.showLabels = true; this.selected = null;
    this.ents = new Map(); this.agents = new Map(); this.pickStatic = []; this.labels = new Set();
    this.sig = ''; this.t = 0;
    const M = this.m = {
      line: new THREE.LineBasicMaterial({ color: FG }),
      lineDim: new THREE.LineBasicMaterial({ color: DIM }),
      grid: new THREE.LineBasicMaterial({ color: 0x0f5a26, transparent: true, opacity: 0.55 }),
      gridDark: new THREE.LineBasicMaterial({ color: 0x0f5a26, transparent: true, opacity: 0.16 }),
      amber: new THREE.LineDashedMaterial({ color: AMBER, dashSize: 0.45, gapSize: 0.3 }),
      floor: new THREE.MeshBasicMaterial({ color: 0x021407 }),
      floorDark: new THREE.MeshBasicMaterial({ color: 0x000000 }),
      thresh: new THREE.MeshBasicMaterial({ color: 0x063a16 }),
      wall: new THREE.MeshBasicMaterial({ color: 0x010a03, side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
      leafFill: new THREE.MeshBasicMaterial({ color: 0x020f05, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
      hit: new THREE.MeshBasicMaterial({ visible: false })
    };
    this.raycaster = new THREE.Raycaster();
    this._bindInput();
    const ro = new ResizeObserver(() => this._resize()); ro.observe(canvas.parentElement);
    this._resize();
    this.clock = new THREE.Clock();
    const loop = () => { requestAnimationFrame(loop); this._frame(); };
    loop();
  }
  setEngine(E) {
    this.E = E;
    for (const o of this.ents.values()) { this.dyn.remove(o.group); disposeObj(o.group); }
    for (const o of this.agents.values()) { this.dyn.remove(o.group); disposeObj(o.group); }
    this.ents.clear(); this.agents.clear(); this.sig = ''; this.shownCount = null;
    if (this.personMode()) this.exitPov();
    this.refresh(true); this.fit();
  }
  // ----- layout -----
  layout() {
    const rooms = Object.values(this.E.w.rooms); const used = new Set(); this.rect = {};
    let maxR = -1; rooms.forEach(r => { if (r.grid) { used.add(r.grid[0] + ',' + r.grid[1]); maxR = Math.max(maxR, r.grid[1]); } });
    let ac = 0, ar = maxR + 1;
    for (const r of rooms) {
      let g = r.grid;
      if (!g) { while (used.has(ac + ',' + ar)) { ac++; if (ac > 4) { ac = 0; ar++; } } g = [ac, ar]; used.add(g.join(',')); }
      const w = r.size ? clamp(Number(r.size[0]) || ROOM, 3, ROOM) : ROOM, d = r.size ? clamp(Number(r.size[1]) || ROOM, 3, ROOM) : ROOM;
      this.rect[r.id] = { cx: g[0] * CELL, cz: g[1] * CELL, w, d, g };
    }
  }
  roomRevealed(rid) { return Object.values(this.E.w.doors).some(d => (d.a === rid || d.b === rid) && !d.hidden); }
  roomShown(rid) { if (this.mode === 'pov' && this.E.w.agents[this.pov]) return this.E.w.agents[this.pov].room === rid; const r = this.E.w.rooms[rid]; if (!r) return false; return !r.hidden || this.roomRevealed(rid) || this.showSecrets; }
  doorGeom(d) {
    const A = this.rect[d.a], B = this.rect[d.b]; if (!A || !B) return null;
    const dx = B.g[0] - A.g[0], dz = B.g[1] - A.g[1];
    if (Math.abs(dx) + Math.abs(dz) === 1) {
      if (dx !== 0) {
        const ea = dx > 0 ? A.cx + A.w / 2 : A.cx - A.w / 2, eb = dx > 0 ? B.cx - B.w / 2 : B.cx + B.w / 2;
        return { adj: true, axis: 'x', x: (ea + eb) / 2, z: (A.cz + B.cz) / 2, gapLen: Math.abs(eb - ea), sideA: dx > 0 ? 'E' : 'W', sideB: dx > 0 ? 'W' : 'E' };
      }
      const ea = dz > 0 ? A.cz + A.d / 2 : A.cz - A.d / 2, eb = dz > 0 ? B.cz - B.d / 2 : B.cz + B.d / 2;
      return { adj: true, axis: 'z', x: (A.cx + B.cx) / 2, z: (ea + eb) / 2, gapLen: Math.abs(eb - ea), sideA: dz > 0 ? 'S' : 'N', sideB: dz > 0 ? 'N' : 'S' };
    }
    return { adj: false, x: (A.cx + B.cx) / 2, z: (A.cz + B.cz) / 2, a: [A.cx, A.cz], b: [B.cx, B.cz] };
  }
  signature() {
    const E = this.E; const parts = [this.showSecrets ? 1 : 0, Object.keys(E.w.rooms).length];
    for (const r of Object.values(E.w.rooms)) parts.push(r.id + (E.isLit(r.id) ? 'L' : 'D') + (this.roomShown(r.id) ? 'S' : 'h') + r.name);
    for (const d of Object.values(E.w.doors)) parts.push(d.id + d.state[0] + (d.hidden ? 'h' : 'v'));
    return parts.join('|');
  }
  refresh(force) {
    if (!this.E) return;
    const s = this.signature();
    if (force || s !== this.sig) {
      this.sig = s; this.rebuildStatic();
      const shown = Object.keys(this.E.w.rooms).filter(id => this.roomShown(id)).length;
      if (this.shownCount != null && shown !== this.shownCount && this.mode === 'plan') this.fit();
      this.shownCount = shown;
    }
    this.syncEntities(); this.syncAgents(); this.applyVisibility();
  }
  rebuildStatic() {
    this.layout();
    for (const c of [...this.static.children]) { this.static.remove(c); disposeObj(c); }
    this.pickStatic = []; this.walls = [];
    const E = this.E; const lineP = [], amberP = [], gridL = [], gridD = [], dimP = [];
    const doors = [];
    for (const d of Object.values(E.w.doors)) { const g = this.doorGeom(d); if (g) doors.push({ d, g, show: this.mode === 'pov' ? (!d.hidden && g.adj && (this.roomShown(d.a) || this.roomShown(d.b))) : ((!d.hidden || this.showSecrets) && this.roomShown(d.a) && this.roomShown(d.b)) }); }
    for (const r of Object.values(E.w.rooms)) {
      if (!this.roomShown(r.id)) continue;
      const R = this.rect[r.id]; const secret = r.hidden && !this.roomRevealed(r.id); const lit = E.isLit(r.id);
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(R.w, R.d), lit ? this.m.floor : this.m.floorDark);
      fl.rotation.x = -Math.PI / 2; fl.position.set(R.cx, 0, R.cz); fl.userData = { kind: 'room', id: r.id };
      this.static.add(fl); this.pickStatic.push(fl);
      const G = lit ? gridL : gridD; const st = 1.3;
      for (let x = R.cx - R.w / 2 + st; x < R.cx + R.w / 2 - 0.05; x += st) G.push(x, 0.01, R.cz - R.d / 2, x, 0.01, R.cz + R.d / 2);
      for (let z = R.cz - R.d / 2 + st; z < R.cz + R.d / 2 - 0.05; z += st) G.push(R.cx - R.w / 2, 0.01, z, R.cx + R.w / 2, 0.01, z);
      for (const side of ['N', 'S', 'W', 'E']) {
        const horiz = side === 'N' || side === 'S';
        const fixed = side === 'N' ? R.cz - R.d / 2 : side === 'S' ? R.cz + R.d / 2 : side === 'W' ? R.cx - R.w / 2 : R.cx + R.w / 2;
        const a0 = horiz ? R.cx - R.w / 2 : R.cz - R.d / 2, a1 = horiz ? R.cx + R.w / 2 : R.cz + R.d / 2;
        const gaps = doors.filter(x => x.show && x.g.adj && ((x.d.a === r.id && x.g.sideA === side) || (x.d.b === r.id && x.g.sideB === side))).map(x => (horiz ? x.g.x : x.g.z)).sort((a, b) => a - b);
        const segs = []; let cur = a0;
        for (const gc of gaps) { const g0 = gc - GAP / 2, g1 = gc + GAP / 2; if (g0 > cur) segs.push([cur, g0]); cur = Math.max(cur, g1); }
        if (cur < a1) segs.push([cur, a1]);
        for (const [s0, s1] of segs) {
          const len = s1 - s0; if (len < 0.05) continue;
          const P = secret ? amberP : lineP;
          const p = (u, y) => (horiz ? [u, y, fixed] : [fixed, y, u]);
          P.push(...p(s0, 0), ...p(s1, 0), ...p(s0, WALL_H), ...p(s1, WALL_H), ...p(s0, 0), ...p(s0, WALL_H), ...p(s1, 0), ...p(s1, WALL_H));
          if (!secret) {
            // The fill faces the inside of the room (the front of the plane is +z): a wall seen from its
            // back is not drawn, so the walls between the camera and the interior never hide it.
            const wm = new THREE.Mesh(new THREE.PlaneGeometry(len, WALL_H), this.m.wall); const mid = (s0 + s1) / 2;
            if (horiz) { wm.position.set(mid, WALL_H / 2, fixed); if (side === 'S') wm.rotation.y = Math.PI; }
            else { wm.position.set(fixed, WALL_H / 2, mid); wm.rotation.y = side === 'W' ? Math.PI / 2 : -Math.PI / 2; }
            this.static.add(wm);
            this.walls.push({ mesh: wm, x0: horiz ? s0 : fixed, z0: horiz ? fixed : s0, x1: horiz ? s1 : fixed, z1: horiz ? fixed : s1 });
          }
        }
      }
      const lbl = this.label([r.name.toUpperCase() + (lit ? '' : ' ◐')], { font: 30, color: secret ? AMBER : FG, bold: true, glow: 8 }, 15, 0, 0.4, [0, 1]);
      lbl.position.set(R.cx - R.w / 2 + 0.25, 0.05, R.cz - R.d / 2 + 0.25); lbl.userData.room = true; lbl.renderOrder = 25;
      this.static.add(lbl);
    }
    for (const { d, g, show } of doors) {
      if (!show) continue;
      const P = d.hidden ? amberP : (d.state === 'locked' ? amberP : lineP);
      if (g.adj) {
        const alongZ = g.axis === 'x';
        const tw = alongZ ? g.gapLen : GAP, td = alongZ ? GAP : g.gapLen;
        const th = new THREE.Mesh(new THREE.PlaneGeometry(tw, td), this.m.thresh); th.rotation.x = -Math.PI / 2; th.position.set(g.x, 0.005, g.z);
        th.userData = { kind: 'door', id: d.id }; this.static.add(th); this.pickStatic.push(th);
        if (d.hidden || d.state !== 'open') {
          const lw = alongZ ? 0.07 : GAP, ld = alongZ ? GAP : 0.07, lh = WALL_H * 0.92;
          if (!d.hidden) { const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, lh, ld), this.m.leafFill); leaf.position.set(g.x, lh / 2, g.z); this.static.add(leaf); }
          const x0 = g.x - lw / 2, x1 = g.x + lw / 2, z0 = g.z - ld / 2, z1 = g.z + ld / 2;
          if (alongZ) P.push(g.x, 0, z0, g.x, 0, z1, g.x, lh, z0, g.x, lh, z1, g.x, 0, z0, g.x, lh, z0, g.x, 0, z1, g.x, lh, z1);
          else P.push(x0, 0, g.z, x1, 0, g.z, x0, lh, g.z, x1, lh, g.z, x0, 0, g.z, x0, lh, g.z, x1, 0, g.z, x1, lh, g.z);
          if (d.state === 'locked' && !d.hidden) { if (alongZ) P.push(g.x, 0.3, z0 + 0.4, g.x, lh - 0.3, z1 - 0.4, g.x, 0.3, z1 - 0.4, g.x, lh - 0.3, z0 + 0.4); else P.push(x0 + 0.4, 0.3, g.z, x1 - 0.4, lh - 0.3, g.z, x1 - 0.4, 0.3, g.z, x0 + 0.4, lh - 0.3, g.z); }
        } else {
          if (alongZ) dimP.push(g.x - g.gapLen / 2, 0.02, g.z - GAP / 2, g.x + g.gapLen / 2, 0.02, g.z - GAP / 2, g.x - g.gapLen / 2, 0.02, g.z + GAP / 2, g.x + g.gapLen / 2, 0.02, g.z + GAP / 2);
          else dimP.push(g.x - GAP / 2, 0.02, g.z - g.gapLen / 2, g.x - GAP / 2, 0.02, g.z + g.gapLen / 2, g.x + GAP / 2, 0.02, g.z - g.gapLen / 2, g.x + GAP / 2, 0.02, g.z + g.gapLen / 2);
        }
      } else {
        (d.hidden ? amberP : dimP).push(g.a[0], 0.05, g.a[1], g.b[0], 0.05, g.b[1]);
      }
    }
    const add = (arr, mat, dashed) => { if (!arr.length) return; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); const ls = new THREE.LineSegments(geo, mat); if (dashed) ls.computeLineDistances(); this.static.add(ls); };
    add(gridL, this.m.grid); add(gridD, this.m.gridDark); add(lineP, this.m.line); add(dimP, this.m.lineDim); add(amberP, this.m.amber, true);
  }
  // labels: constant screen size in plan/3D, world size in the first-person view
  label(lines, o, px, offPx, world, center, offWorld) {
    const s = makeSprite(lines, o, 0.2);
    s.userData = { px, offPx: offPx || 0, offWorld: offWorld || 0, world: world || 0.3, aspect: s.scale.x / s.scale.y, center: center || null, label: true };
    this.labels.add(s); return s;
  }
  // ----- entities -----
  makeEntity(e) {
    const g = new THREE.Group(); const geo = shapeGeo(e.shape);
    const fillMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const edgeMat = new THREE.LineBasicMaterial({ color: FG, transparent: true, opacity: 1 });
    const body = new THREE.Group(); body.add(new THREE.Mesh(geo, fillMat)); body.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat));
    const baseY = -geo.boundingBox.min.y + 0.02; body.position.y = baseY; g.add(body);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), this.m.hit); hit.position.y = baseY; hit.userData = { kind: 'entity', id: e.id }; g.add(hit);
    const label = this.label([trunc(e.name, 26)], { font: 26, color: FG2 }, 15, -6, 0.2, null, -0.35); label.position.y = baseY; g.add(label);
    const head = String(e.name).split(/\s+of\s+/i)[0].trim().split(/\s+/); const short = head[head.length - 1]; // English names: 'Sealed Scroll' -> 'Scroll', 'Seed of Meaning' -> 'Seed'
    const labelShort = this.label([trunc(short, 12)], { font: 26, color: FG2 }, 14, -5, 0.2, null, -0.35); labelShort.position.y = baseY; labelShort.visible = false; g.add(labelShort);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); glow.scale.set(3.2, 3.2, 1); glow.position.y = baseY; glow.visible = false; g.add(glow);
    this.dyn.add(g);
    return { group: g, body, hit, label, labelShort, glow, fillMat, edgeMat, shape: e.shape, name: e.name, baseY, held: null };
  }
  // The engine's layout of the room (entity.pos, or a cell chosen from the id): the map draws the
  // cells the observations report. layout = E.roomLayout(rid); the centre cell (2,2) is the centre of the room.
  entitySlot(e, rid, layout) {
    const R = this.rect[rid], p = layout && layout.get(e.id);
    if (!p) return { x: R.cx, z: R.cz };
    return { x: R.cx + (p.x - 2) * R.w / 5, z: R.cz + (p.y - 2) * R.d / 5 };
  }
  syncEntities() {
    const E = this.E; const seen = new Set();
    const layouts = new Map(), layoutOf = rid => layouts.get(rid) || (layouts.set(rid, E.roomLayout(rid)), layouts.get(rid));
    for (const e of Object.values(E.w.entities)) {
      const rid = E.roomOf(e); if (!rid || !this.rect[rid]) continue;
      seen.add(e.id);
      let o = this.ents.get(e.id);
      if (!o || o.shape !== e.shape || o.name !== e.name) { if (o) { this.dyn.remove(o.group); disposeObj(o.group); } o = this.makeEntity(e); this.ents.set(e.id, o); }
      o.room = rid; o.shown = this.roomShown(rid) && !(e.props && e.props.hidden);
      if (e.holder) { o.held = e.holder; }
      else { o.held = null; const p = this.entitySlot(e, rid, layoutOf(rid)); o.group.position.set(p.x, 0, p.z); o.group.scale.setScalar(1); }
      const glowing = E.emitsLight(e); o.glow.visible = glowing;
      const lit = E.isLit(rid);
      o.edgeMat.color.set(glowing ? '#e8ff9a' : (e.props && e.props.hidden ? AMBER : FG));
      o.edgeMat.opacity = lit || glowing ? 1 : 0.35;
    }
    for (const [id, o] of this.ents) if (!seen.has(id)) { this.dyn.remove(o.group); disposeObj(o.group); this.ents.delete(id); }
  }
  // ----- agents -----
  makeAgent(a) {
    const col = this.app.colorOf(a.id); const g = new THREE.Group();
    const geo = shapeGeo(a.shape || 'octa', 1.8);
    const body = new THREE.Group();
    body.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x000000, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
    body.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 15), new THREE.LineBasicMaterial({ color: col })));
    body.position.y = 1.3; g.add(body);
    const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 0.98, 40), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
    const stem = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0.02, 0, 0, 0.6, 0], 3)), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.5 })); g.add(stem);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(1.25, 8, 6), this.m.hit); hit.position.y = 1.1; hit.userData = { kind: 'agent', id: a.id }; g.add(hit);
    const o = { group: g, body, ring, ringMat, hit, color: col, label: null, bubble: null, bubbleT: 0, think: null, thinking: false, path: [], pos: new THREE.Vector3(), room: a.room, shape: a.shape, phase: Math.random() * 6, labelKey: '' };
    const think = this.label(['thinking · · ·'], { font: 26, color: AMBER, glow: 10 }, 15, 40, 0.24, null, 0.85); think.position.y = 1.3; think.visible = false; g.add(think); o.think = think;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); glow.scale.set(5, 5, 1); glow.position.y = 1.2; glow.visible = false; g.add(glow); o.glow = glow;
    this.dyn.add(g); this.updateAgentLabel(a, o);
    return o;
  }
  updateAgentLabel(a, o) {
    const key = a.name + '|' + a.model;
    if (o.labelKey === key) return; o.labelKey = key;
    if (o.label) { o.group.remove(o.label); disposeObj(o.label); }
    o.label = this.label([a.name, trunc(a.model || '', 26)], { font: 28, colors: [o.color, DIM], bold: true }, 30, 6, 0.55, null, 0.85); o.label.position.y = 1.3; o.group.add(o.label);
  }
  agentSlot(a) {
    const R = this.rect[a.room]; if (!R) return new THREE.Vector3();
    const here = Object.values(this.E.w.agents).filter(x => x.active && x.room === a.room).map(x => x.id).sort();
    const i = here.indexOf(a.id), n = here.length;
    if (n <= 1) return new THREE.Vector3(R.cx, 0, R.cz + 0.4);
    const ang = (i / n) * Math.PI * 2 - Math.PI / 2 + 0.6, rad = Math.min(2.4, 1.7 + n * 0.15);
    return new THREE.Vector3(R.cx + Math.cos(ang) * rad, 0, R.cz + Math.sin(ang) * rad);
  }
  doorPoint(fromRoom, toRoom) {
    const d = Object.values(this.E.w.doors).find(d => (d.a === fromRoom && d.b === toRoom) || (d.b === fromRoom && d.a === toRoom));
    if (!d) return null; const g = this.doorGeom(d); if (!g || !g.adj) return null;
    return new THREE.Vector3(g.x, 0, g.z);
  }
  syncAgents() {
    const E = this.E; const seen = new Set();
    for (const a of Object.values(E.w.agents)) {
      if (!this.rect[a.room]) continue;
      seen.add(a.id);
      let o = this.agents.get(a.id);
      if (o && o.shape !== a.shape) { this.dyn.remove(o.group); disposeObj(o.group); this.agents.delete(a.id); o = null; }
      if (!o) { o = this.makeAgent(a); o.pos.copy(this.agentSlot(a)); o.group.position.copy(o.pos); this.agents.set(a.id, o); }
      this.updateAgentLabel(a, o);
      o.group.visible = a.active;
      const slot = this.agentSlot(a);
      if (o.room !== a.room) {
        const pts = []; const dp = this.doorPoint(o.room, a.room); if (dp) pts.push(dp); pts.push(slot);
        o.path = pts; o.room = a.room;
      } else if (o.path.length) o.path[o.path.length - 1] = slot;
      else if (o.pos.distanceTo(slot) > 0.05) o.path = [slot];
      o.glow.visible = E.inventory(a.id).some(e => E.emitsLight(e));
    }
    for (const [id, o] of this.agents) if (!seen.has(id)) { this.dyn.remove(o.group); disposeObj(o.group); this.agents.delete(id); }
  }
  setThinking(ids) { for (const [id, o] of this.agents) o.thinking = ids.includes(id); }
  say(aid, text, kind) {
    const o = this.agents.get(aid); if (!o) return;
    if (o.bubble) { o.group.remove(o.bubble); disposeObj(o.bubble); }
    const pre = kind === 'whisper' ? '⋯ ' : kind === 'shout' ? '‼ ' : '';
    const lines = wrapText(pre + text, 30, 4);
    o.bubble = this.label(lines, { font: 26, color: kind === 'whisper' ? DIM : FG2, bg: 'rgba(0,12,4,0.88)', border: kind === 'shout' ? AMBER : DIM, pad: 12, glow: 3 }, 15 * lines.length + 14, 40, 0.24 * lines.length + 0.25, null, 0.85);
    o.bubble.position.y = 1.3; o.group.add(o.bubble); o.bubbleT = 5 + Math.min(5, text.length / 30);
  }
  applyVisibility() {
    const E = this.E; const pov = this.mode === 'pov' && this.pov ? E.w.agents[this.pov] : null;
    for (const [id, o] of this.ents) {
      const e = E.w.entities[id]; if (!e) continue;
      let vis = o.shown;
      if (pov) vis = vis && o.room === pov.room && e.holder !== pov.id && E.canSee(pov, e);
      if (o.held && this.agents.has(o.held) && !this.agents.get(o.held).group.visible) vis = false;
      o.group.visible = vis;
    }
    for (const [id, o] of this.agents) {
      const a = E.w.agents[id]; if (!a) continue;
      let vis = a.active && this.roomShown(a.room);
      if (pov) vis = vis && id !== pov.id && E.agentVisible(pov, a);
      o.group.visible = vis;
      o.ringMat.opacity = (this.selected === id || (this.mode === 'third' && this.pov === id)) ? 1 : 0.55;
    }
    const top = this.canvas.parentElement;
    top.classList.toggle('darkpov', !!(pov && !E.isLit(pov.room)));
  }
  // ----- camera -----
  _resize() {
    const el = this.canvas.parentElement; const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    this.renderer.setSize(w, h, false); this.aspect = w / h;
    this.persp.aspect = this.aspect; this.persp.updateProjectionMatrix();
    this._orthoFrustum();
  }
  _orthoFrustum() { const h0 = this.cam.h0, a = this.aspect || 1; this.ortho.left = -h0 * a; this.ortho.right = h0 * a; this.ortho.top = h0; this.ortho.bottom = -h0; this.ortho.zoom = this.cam.zoom; this.ortho.updateProjectionMatrix(); }
  fit() {
    if (!this.E) return; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const r of Object.values(this.E.w.rooms)) { if (!this.roomShown(r.id)) continue; const R = this.rect[r.id]; x0 = Math.min(x0, R.cx - R.w / 2); x1 = Math.max(x1, R.cx + R.w / 2); z0 = Math.min(z0, R.cz - R.d / 2); z1 = Math.max(z1, R.cz + R.d / 2); }
    if (x0 > x1) { x0 = -6; x1 = 6; z0 = -6; z1 = 6; }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, a = this.aspect || 1;
    // The box of the rooms as the orientation the camera is going to sees it: half its width, half its
    // height on the floor, and the walls, which rise above the floor by WALL_H * sin(pol).
    const az = this.cam.tAz, sa = Math.sin(az), ca = Math.cos(az), sp = Math.sin(this.cam.tPol), cp = Math.cos(this.cam.tPol);
    const hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
    const X = hx * Math.abs(ca) + hz * Math.abs(sa), Yf = (hx * Math.abs(sa) + hz * Math.abs(ca)) * cp;
    const Y = Yf + WALL_H * sp / 2, up = WALL_H * sp / 2;
    const el = this.canvas.parentElement, W = el.clientWidth, H = el.clientHeight, shown = W > 0 && H > 0;
    // Framing the box in a rectangle [l, W - r] x [t, H - b] of the view (CSS px).
    const frame = (l, t, r, b) => {
      const h0 = Math.max(Y * H / Math.max(1, H - t - b), X * W / (a * Math.max(1, W - l - r))) * 1.08 + 1;
      return { h0, ppu: H / (2 * h0), cx: (l + W - r) / 2, cy: (t + H - b) / 2 };
    };
    let best = shown ? frame(0, 0, 0, 0) : { h0: Math.max(Y, X / a) * 1.08 + 1, ppu: 1, cx: 0, cy: 0 };
    // The controls drawn over the view (the camera pad, the view modes of a phone): the box is framed in
    // the largest part of the view that they leave free, so that none of them covers a room.
    const over = shown && this.app.viewOverlays ? this.app.viewOverlays() : [];
    if (over.length) {
      const hit = (f, o) => Math.abs(f.cx - (o.x + o.w / 2)) < X * f.ppu + o.w / 2 - 0.5 && Math.abs(f.cy - (o.y + o.h / 2)) < Y * f.ppu + o.h / 2 - 0.5;
      let cands = [[0, 0, 0, 0]];
      for (const o of over) {
        const v = o.bottom ? [0, 0, H - o.y, 0] : [o.y + o.h, 0, 0, 0], h = o.right ? [0, W - o.x, 0, 0] : [0, 0, 0, o.x + o.w];
        cands = cands.flatMap(q => [q, q.map((n, i) => Math.max(n, v[i])), q.map((n, i) => Math.max(n, h[i]))]);
      }
      let h0 = Infinity;
      for (const [t, r, b, l] of cands) { const f = frame(l, t, r, b); if (f.h0 < h0 - 1e-9 && over.every(o => !hit(f, o))) { best = f; h0 = f.h0; } }
    }
    // The centre of the floor goes under the centre of the box, which is `up` above it.
    const wpp = 1 / best.ppu, ox = shown ? best.cx - W / 2 : 0, oy = shown ? best.cy - H / 2 + up * best.ppu : 0, k = 1 / Math.max(cp, 0.35);
    this.cam.tx = cx - ca * ox * wpp - sa * oy * wpp * k;
    this.cam.tz = cz + sa * ox * wpp - ca * oy * wpp * k;
    this.cam.h0 = best.h0; this.cam.zoom = 1; this._orthoFrustum();
  }
  personMode() { return this.mode === 'pov' || this.mode === 'third'; }
  setView(kind) { if (this.personMode()) this.exitPov(); if (kind === 'plan') { this.cam.tPol = 0.0001; this.cam.tAz = 0; } else { this.cam.tPol = 0.95; this.cam.tAz = 0.55; } this.fit(); this.mode = kind; }
  // The direction a participant faces: its last target, else the centre of what is visible, else the room centre.
  faceYaw(id) {
    const E = this.E, a = E.w.agents[id], o = this.agents.get(id), R = this.rect[a.room];
    const last = [...E.log.decisions].reverse().find(d => d.agent === id);
    let tgt = null;
    const tid = last && last.action && (last.action.target || last.action.to);
    if (tid && this.ents.has(tid) && this.ents.get(tid).group.visible && !this.ents.get(tid).held) tgt = this.ents.get(tid).group.position.clone();
    if (!tgt) { const vis = [...this.ents.values()].filter(x => x.group.visible && !x.held); if (vis.length) { tgt = new THREE.Vector3(); vis.forEach(x => tgt.add(x.group.position)); tgt.multiplyScalar(1 / vis.length); } }
    if (!tgt) tgt = new THREE.Vector3(R.cx, 0, R.cz);
    const v = new THREE.Vector3(tgt.x - o.pos.x, 0, tgt.z - o.pos.z);
    return v.length() < 0.3 ? 0 : Math.atan2(-v.x, -v.z);
  }
  // First person: the eyes of the participant, which perceives only what it can perceive.
  enterPov(id) {
    if (!this.agents.has(id)) return;
    const from = this.mode;
    this.mode = 'pov'; this.pov = id; this.refresh(true);
    this.yaw = from === 'third' ? this.third.yaw : this.faceYaw(id); this.pitch = -0.18;
    this.persp.fov = this.fov.pov; this.persp.updateProjectionMatrix();
    this._showWalls();
  }
  // Third person: the participant in the world, the camera behind it and above.
  enterThird(id) {
    if (!this.agents.has(id)) return;
    const from = this.mode;
    this.mode = 'third'; this.pov = id; this.refresh(true);
    this.third.yaw = from === 'pov' ? this.yaw : this.faceYaw(id);
    this.persp.fov = this.fov.third; this.persp.updateProjectionMatrix();
  }
  exitPov() { this.mode = this.cam.tPol > 0.05 ? 'iso' : 'plan'; this.pov = null; this.refresh(true); this._showWalls(); }
  panBy(dx, dy) {
    const wpp = (this.ortho.top - this.ortho.bottom) / this.ortho.zoom / Math.max(1, this.canvas.clientHeight);
    const az = this.cam.az, k = 1 / Math.max(Math.cos(this.cam.pol), 0.35);
    this.cam.tx -= Math.cos(az) * dx * wpp; this.cam.tz -= -Math.sin(az) * dx * wpp;
    this.cam.tx += -Math.sin(az) * dy * wpp * k; this.cam.tz += -Math.cos(az) * dy * wpp * k;
  }
  // The free view: azimuth around the target, polar angle from the vertical (0 = floor plan).
  orbitBy(dAz, dPol) { this.cam.tAz += dAz; this.cam.tPol = clamp(this.cam.tPol + dPol, 0.0001, 1.3); this.mode = this.cam.tPol > 0.05 ? 'iso' : 'plan'; this.app.onViewMode(this.mode); }
  rotateBy(dx, dy) { this.orbitBy(-dx * 0.006, -dy * 0.006); }
  zoomBy(f) { this.cam.zoom = clamp(this.cam.zoom * f, 0.3, 8); this._orthoFrustum(); }
  // The point of the floor (y = 0) under a position of the screen, with the orthographic camera.
  floorPoint(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ortho.updateMatrixWorld(); this.raycaster.setFromCamera(ndc, this.ortho);
    const o = this.raycaster.ray.origin, d = this.raycaster.ray.direction;
    if (Math.abs(d.y) < 1e-6) return null; const t = -o.y / d.y; if (t < 0) return null;
    return { x: o.x + d.x * t, z: o.z + d.z * t };
  }
  // Zoom of the free view around the pointer: the floor under it stays where it is.
  zoomAt(f, cx, cy) {
    const before = cx == null ? null : this.floorPoint(cx, cy);
    this.zoomBy(f);
    if (!before) return;
    const after = this.floorPoint(cx, cy); if (!after) return;
    this.cam.tx += before.x - after.x; this.cam.tz += before.z - after.z;
  }
  // Look around (first person) or orbit around the participant (third person).
  lookBy(dYaw, dPitch) {
    if (this.mode === 'third') { this.third.yaw += dYaw; this.third.pitch = clamp(this.third.pitch + dPitch, 0.05, 1.45); }
    else { this.yaw += dYaw; this.pitch = clamp(this.pitch + dPitch, -1.2, 1.2); }
  }
  // Closer or farther: the field of view in first person, the distance in third person.
  dollyBy(f) {
    if (this.mode === 'third') this.third.dist = clamp(this.third.dist * f, 2.5, 40);
    else { this.fov.pov = clamp(this.fov.pov * f, 35, 100); this.persp.fov = this.fov.pov; this.persp.updateProjectionMatrix(); }
  }
  // One step of the camera pad or of the keyboard: 'left' | 'right' | 'up' | 'down' | 'in' | 'out' | 'reset'.
  nudge(action) {
    const ROT = Math.PI / 12, TILT = Math.PI / 18, ZOOM = 1.25;
    if (action === 'reset') { this.resetView(); return; }
    const s = (action === 'left' || action === 'up' || action === 'in') ? 1 : -1;
    if (this.personMode()) {
      if (action === 'left' || action === 'right') this.lookBy(s * ROT, 0);
      else if (action === 'up' || action === 'down') this.lookBy(0, s * TILT);
      else this.dollyBy(s > 0 ? 1 / ZOOM : ZOOM);
    } else if (action === 'left' || action === 'right') this.orbitBy(s * ROT, 0);
    else if (action === 'up' || action === 'down') this.orbitBy(0, -s * TILT);
    else this.zoomBy(s > 0 ? ZOOM : 1 / ZOOM);
  }
  resetView() {
    if (this.mode === 'pov') { this.yaw = this.faceYaw(this.pov); this.pitch = -0.18; this.fov.pov = 72; this.persp.fov = 72; this.persp.updateProjectionMatrix(); }
    else if (this.mode === 'third') { this.third.yaw = this.faceYaw(this.pov); this.third.pitch = 0.5; this.third.dist = 9; }
    else this.setView(this.mode === 'plan' ? 'plan' : 'iso');
  }
  _showWalls() { for (const w of this.walls) w.mesh.visible = true; }
  // Third person: a wall crossed by the line from the camera to the participant is not filled.
  _cullWalls(cx, cy, cz, tx, ty, tz) {
    const dx = tx - cx, dy = ty - cy, dz = tz - cz;
    for (const w of this.walls) {
      const ex = w.x1 - w.x0, ez = w.z1 - w.z0, den = dx * ez - dz * ex;
      let hide = false;
      if (Math.abs(den) > 1e-9) {
        const s = ((w.x0 - cx) * ez - (w.z0 - cz) * ex) / den, u = ((w.x0 - cx) * dz - (w.z0 - cz) * dx) / den;
        if (s > 0 && s < 1 && u >= 0 && u <= 1 && cy + dy * s < WALL_H) hide = true;
      }
      w.mesh.visible = !hide;
    }
  }
  _bindInput() {
    const el = this.canvas; el.style.touchAction = 'none';
    const ptrs = new Map(); let down = null, moved = 0, pinch = null;
    // two fingers: the distance, the centre and the angle between them
    const fingers = () => { const [a, b] = [...ptrs.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, ang: Math.atan2(b.y - a.y, b.x - a.x) }; };
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => {
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that cannot be captured still moves the camera */ }
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 1) { down = { x: e.clientX, y: e.clientY, btn: e.button, shift: e.shiftKey }; moved = 0; }
      else { down = null; pinch = ptrs.size === 2 ? fingers() : null; }
    });
    el.addEventListener('pointermove', e => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (ptrs.size === 2) {
        // two fingers: pinch = zoom (or distance), twist and drag = rotate and tilt
        const now = fingers();
        if (pinch) {
          const dAng = Math.atan2(Math.sin(now.ang - pinch.ang), Math.cos(now.ang - pinch.ang)), mx = now.cx - pinch.cx, my = now.cy - pinch.cy;
          if (this.personMode()) { this.lookBy(mx * 0.005, my * 0.004); this.dollyBy(pinch.d / now.d); }
          else { this.zoomBy(now.d / pinch.d); this.orbitBy(-dAng - mx * 0.006, -my * 0.006); }
        }
        pinch = now; return;
      }
      if (!down) return; moved += Math.abs(dx) + Math.abs(dy);
      if (this.personMode()) { this.lookBy(dx * 0.005, dy * 0.004); return; }
      if (down.btn === 2 || down.btn === 1 || down.shift || e.shiftKey) this.rotateBy(dx, dy); else this.panBy(dx, dy);
    });
    const up = e => {
      ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
      if (down && moved < 6 && e.type === 'pointerup' && ptrs.size === 0) this.click(e.clientX, e.clientY);
      if (ptrs.size === 0) down = null;
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => {
      e.preventDefault();
      if (this.personMode()) this.dollyBy(Math.exp(e.deltaY * 0.0012));
      else this.zoomAt(Math.exp(-e.deltaY * 0.0012), e.clientX, e.clientY);
    }, { passive: false });
  }
  click(x, y) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.personMode() ? this.persp : this.ortho);
    const objs = [];
    for (const o of this.agents.values()) if (o.group.visible) objs.push(o.hit);
    for (const o of this.ents.values()) if (o.group.visible && !o.held) objs.push(o.hit);
    let hits = this.raycaster.intersectObjects(objs, false);
    if (!hits.length && this.mode !== 'pov') hits = this.raycaster.intersectObjects(this.pickStatic, false);
    const u = hits.length ? hits[0].object.userData : null;
    this.app.onPick(u);
  }
  _frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1); this.t += dt;
    // the participant of a person view may be gone (removed, or a new world)
    if (this.personMode() && (!this.pov || !this.E || !this.E.w.agents[this.pov] || !this.agents.has(this.pov))) this.app.exitPov();
    const isPov = this.mode === 'pov' && !!this.pov, isThird = this.mode === 'third' && !!this.pov, orbit = !isPov && !isThird;
    const H = Math.max(1, this.canvas.clientHeight), orthoWpp = (this.ortho.top - this.ortho.bottom) / this.ortho.zoom / H;
    const tanH = Math.tan(this.persp.fov * Math.PI / 360), refWpp = orbit ? orthoWpp : 2 * tanH * this.third.dist / H;
    const shortLbl = !isPov && ROOM / refWpp < 330;
    for (const o of this.ents.values()) { const show = this.showLabels && !o.held; o.label.visible = show && !shortLbl; o.labelShort.visible = show && shortLbl; }
    for (const [id, o] of this.agents) {
      if (o.path.length) {
        const tgt = o.path[0]; const v = new THREE.Vector3(tgt.x - o.pos.x, 0, tgt.z - o.pos.z); const dist = v.length(); const step = 7 * dt;
        if (dist <= step) { o.pos.set(tgt.x, 0, tgt.z); o.path.shift(); } else o.pos.addScaledVector(v, step / dist);
      }
      o.group.position.set(o.pos.x, 0, o.pos.z);
      o.body.position.y = 1.3 + Math.sin(this.t * 2 + o.phase) * 0.08; o.body.rotation.y += dt * 0.7;
      if (o.label) o.label.visible = !isPov; if (o.bubble) { o.bubble.visible = !isPov; o.bubbleT -= dt; o.bubble.material.opacity = clamp(o.bubbleT, 0, 1); if (o.bubbleT <= 0) { o.group.remove(o.bubble); disposeObj(o.bubble); o.bubble = null; } }
      o.think.visible = !isPov && o.thinking; if (o.thinking) o.think.material.opacity = 0.5 + 0.5 * Math.sin(this.t * 6);
      if (this.selected === id || (isThird && this.pov === id)) { const s = 1 + 0.12 * Math.sin(this.t * 4); o.ring.scale.set(s, s, s); } else o.ring.scale.set(1, 1, 1);
    }
    const heldBy = {};
    for (const [id, o] of this.ents) if (o.held) (heldBy[o.held] = heldBy[o.held] || []).push(o);
    for (const hid in heldBy) {
      const holderObj = this.agents.get(hid); const list = heldBy[hid];
      list.forEach((o, i) => {
        if (!holderObj) { o.group.visible = false; return; }
        const ang = this.t * 1.1 + (i / list.length) * Math.PI * 2;
        o.group.position.set(holderObj.pos.x + Math.cos(ang) * 0.95, 1.55 - o.baseY * 0.5, holderObj.pos.z + Math.sin(ang) * 0.95); o.group.scale.setScalar(0.55);
      });
    }
    // the camera
    if (orbit) {
      const c = this.cam; c.pol += (c.tPol - c.pol) * Math.min(1, dt * 6); c.az += (c.tAz - c.az) * Math.min(1, dt * 6);
      const D = 120, sp = Math.sin(c.pol);
      this.ortho.position.set(c.tx + sp * Math.sin(c.az) * D, Math.cos(c.pol) * D, c.tz + sp * Math.cos(c.az) * D);
      this.ortho.up.set(-Math.sin(c.az), 0, -Math.cos(c.az));
      this.ortho.lookAt(c.tx, 0, c.tz);
    } else if (isThird) {
      const o = this.agents.get(this.pov), t = this.third, cp = Math.cos(t.pitch);
      this.persp.position.set(o.pos.x + Math.sin(t.yaw) * cp * t.dist, 1.2 + Math.sin(t.pitch) * t.dist, o.pos.z + Math.cos(t.yaw) * cp * t.dist);
      this.persp.lookAt(o.pos.x, 1.2, o.pos.z);
    } else {
      const o = this.agents.get(this.pov), cp = Math.cos(this.pitch);
      this.persp.position.set(o.pos.x, 1.55, o.pos.z);
      this.persp.lookAt(o.pos.x - Math.sin(this.yaw) * cp, 1.55 + Math.sin(this.pitch), o.pos.z - Math.cos(this.yaw) * cp);
    }
    // the labels: constant size on the screen in the free and third-person views, world size in first person
    const v = this._v || (this._v = new THREE.Vector3()), dir = this._dir || (this._dir = new THREE.Vector3());
    if (isThird) this.persp.getWorldDirection(dir);
    for (const sp of this.labels) {
      if (!sp.parent) { this.labels.delete(sp); continue; }
      const u = sp.userData; let wpp = orthoWpp;
      // third person: the depth along the line of sight, so a label keeps its size everywhere on the screen
      if (isThird) { sp.getWorldPosition(v); v.sub(this.persp.position); wpp = 2 * tanH * Math.max(0.5, v.dot(dir)) / H; }
      const h = isPov ? u.world : u.px * wpp;
      sp.scale.set(h * u.aspect, h, 1);
      const off = isPov ? u.offPx : u.offPx + u.offWorld / wpp;
      if (u.center) sp.center.set(u.center[0], u.center[1]); else sp.center.set(0.5, off >= 0 ? -off / u.px : 1 - off / u.px);
      if (u.room) sp.visible = !isPov;
    }
    if (isThird) { const o = this.agents.get(this.pov), p = this.persp.position; this._cullWalls(p.x, p.y, p.z, o.pos.x, 1.2, o.pos.z); }
    this.renderer.render(this.scene, orbit ? this.ortho : this.persp);
  }
}
