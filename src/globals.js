// The globals the single-file build used to publish.
//
// The original EN-10.3.1 build published `window.HL` and `window.HL_WORLD`
// from the IIFEs that wrapped the engine and the world. In the modular build
// the same globals are published here, so anything that reached for them
// (the browser console, a bookmarklet, a test harness) keeps working.

import { HL } from './engine/index.js';
import { HL_WORLD } from './world/index.js';

if (typeof window !== 'undefined') {
  window.HL = HL;
  window.HL_WORLD = HL_WORLD;
}

export { HL, HL_WORLD };
