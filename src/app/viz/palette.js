// src/app/viz/palette.js
// Derived from the EN-10.3.1 single-file build.


export const FONT = getComputedStyle(document.documentElement).getPropertyValue('--font') || 'monospace';

export const FG = '#39ff6a', FG2 = '#9dffb8', DIM = '#1f8a3e', AMBER = '#ffb000', RED = '#ff5a3c';

export const PALETTE = ['#39ff6a', '#c6ff4a', '#3fffd0', '#f0ff8a', '#8dffb0', '#9cf7ff', '#66e05c', '#e2ff3a', '#5affe4', '#b8ffcf'];

export const GLYPH = { octa: '◆', icosa: '⬢', tetra: '▲', sphere: '●', box: '■', cone: '▼', torus: '◎', dodeca: '⬟' }
;
