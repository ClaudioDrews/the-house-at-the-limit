// src/app/viz/graphics.js
// Derived from the EN-10.3.1 single-file build.

import { trunc } from './../api.js';
import { FG, FONT } from './palette.js';



// ---------------- graphics helpers ----------------
export function wrapText(text, n, maxLines) {
  const words = String(text).split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > n) { if (cur) lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); if (lines.length >= maxLines) break; }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = trunc(lines[maxLines - 1], n - 1) + '…';
  return lines;
}

export function textCanvas(lines, o = {}) {
  const font = o.font || 28, padd = o.pad == null ? 8 : o.pad;
  const c = document.createElement('canvas'); const g = c.getContext('2d');
  const F = (o.bold ? 'bold ' : '') + font + 'px ' + FONT; g.font = F;
  const w = Math.ceil(Math.max(1, ...lines.map(l => g.measureText(l).width))) + padd * 2;
  const h = Math.ceil(lines.length * font * 1.22) + padd * 2;
  c.width = w; c.height = h; g.font = F;
  if (o.bg) { g.fillStyle = o.bg; g.fillRect(0, 0, w, h); }
  if (o.border) { g.strokeStyle = o.border; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3); }
  g.textBaseline = 'top'; g.shadowColor = o.color || FG; g.shadowBlur = o.glow == null ? 6 : o.glow;
  lines.forEach((l, i) => { g.fillStyle = (o.colors && o.colors[i]) || o.color || FG; g.fillText(l, padd, padd + i * font * 1.22); });
  return c;
}

export function canvasTex(c) { const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; }

export function makeSprite(lines, o, lineH) {
  const c = textCanvas(lines, o); const tex = canvasTex(c);
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const s = new THREE.Sprite(m); const h = lineH * lines.length * 1.22 + lineH * 0.5; s.scale.set(h * c.width / c.height, h, 1); s.renderOrder = 30;
  return s;
}

export let _glowTex = null;

export function glowTex() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(220,255,160,0.9)'); gr.addColorStop(0.35, 'rgba(120,255,120,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); _glowTex = canvasTex(c); return _glowTex;
}

export function shapeGeo(shape, k = 1) {
  let g;
  switch (shape) {
    case 'sphere': g = new THREE.IcosahedronGeometry(0.32, 1); break;
    case 'cylinder': g = new THREE.CylinderGeometry(0.15, 0.15, 0.55, 8); break;
    case 'cone': g = new THREE.ConeGeometry(0.3, 0.7, 8); break;
    case 'torus': g = new THREE.TorusGeometry(0.28, 0.07, 6, 18); break;
    case 'octa': g = new THREE.OctahedronGeometry(0.4); break;
    case 'icosa': g = new THREE.IcosahedronGeometry(0.4); break;
    case 'tetra': g = new THREE.TetrahedronGeometry(0.46); break;
    case 'dodeca': g = new THREE.DodecahedronGeometry(0.4); break;
    case 'panel': g = new THREE.BoxGeometry(0.8, 0.6, 0.06); break;
    case 'book': g = new THREE.BoxGeometry(0.55, 0.12, 0.4); break;
    case 'page': g = new THREE.BoxGeometry(0.42, 0.02, 0.52); break;
    case 'scroll': g = new THREE.CylinderGeometry(0.08, 0.08, 0.55, 8); g.rotateZ(Math.PI / 2); break;
    case 'key': g = new THREE.TorusGeometry(0.12, 0.04, 5, 10); break;
    case 'seed': g = new THREE.IcosahedronGeometry(0.15, 0); break;
    case 'tree': g = new THREE.ConeGeometry(0.65, 1.7, 7); break;
    case 'fruit': g = new THREE.IcosahedronGeometry(0.15, 0); break;
    case 'dice': g = new THREE.BoxGeometry(0.3, 0.3, 0.3); break;
    case 'dial': g = new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12); break;
    case 'bell': g = new THREE.ConeGeometry(0.42, 0.6, 10, 1, true); break;
    case 'rod': g = new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6); break;
    case 'coil': g = new THREE.TorusGeometry(0.2, 0.06, 6, 14); break;
    case 'lens': g = new THREE.CylinderGeometry(0.25, 0.25, 0.06, 16); g.rotateX(Math.PI / 2); break;
    case 'can': g = new THREE.CylinderGeometry(0.2, 0.24, 0.4, 10); break;
    case 'table': g = new THREE.BoxGeometry(1.4, 0.5, 0.7); break;
    case 'anvil': g = new THREE.BoxGeometry(0.8, 0.45, 0.4); break;
    case 'vault': g = new THREE.BoxGeometry(1.2, 1.2, 1.0); break;
    case 'socket': g = new THREE.BoxGeometry(0.4, 0.4, 0.1); break;
    default: g = new THREE.BoxGeometry(0.38, 0.38, 0.38);
  }
  if (k !== 1) g.scale(k, k, k);
  g.computeBoundingBox();
  return g;
}

export function disposeObj(o) {
  o.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material) { const ms = Array.isArray(x.material) ? x.material : [x.material]; ms.forEach(m => { if (m.map && m.map !== _glowTex) m.map.dispose(); m.dispose(); }); } });
}
