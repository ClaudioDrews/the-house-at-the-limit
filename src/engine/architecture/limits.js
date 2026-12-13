// src/engine/architecture/limits.js
// The internal limits of the P7.8 controller architectures, as the controller declares them.
//
// The engine keeps no limit of its own: a controller that declares nothing is unrestricted. A
// scenario that needs a ceiling declares it on the controller of the agent
// (controller.architectureLimits); the built-in catalog and the default house declare the values
// the engine used to impose (corpusArchitectureLimits in src/world/catalog/registry.js).
//
// Two rules go beyond "no ceiling by default":
//   - the size of the vision frame must be declared: without it the engine refuses to run that
//     controller (decision D10);
//   - the ceilings a controller leaves undeclared are reported by Engine.preflight(), so that the
//     user is warned before a run proceeds without them; proceeding is allowed (decision D11).
//
// No imports: the engine core, the linter and the architectures read this module alike.

export const ARCH_LIMIT_KEYS = ['queryChars', 'recallEpisodes', 'preloadedEpisodes', 'expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'toolRequests', 'draftChars', 'frameSize'];

// The native resolution of the vision frame: what the built-in worlds declare and what the
// interface suggests. The engine draws no frame without a declared size.
export const ARCH_FRAME_SIZE = 112;

// The declarations each architecture reads. A key that is not listed for a mode is not asked of it.
export const ARCH_LIMIT_KEYS_BY_MODE = {
  isolated: [],
  tools: ['expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'toolRequests'],
  memory: ['queryChars', 'recallEpisodes', 'preloadedEpisodes', 'expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'toolRequests'],
  council: ['queryChars', 'recallEpisodes', 'preloadedEpisodes', 'expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'toolRequests', 'draftChars'],
  vision: ['frameSize']
};

// The architecture a controller runs: the mode of the world, else its own; null for a legacy run.
export function archModeOf(controller, meta) {
  const c = controller && typeof controller === 'object' ? controller : {};
  const mode = (meta && meta.architectureMode) || c.architecture;
  return Object.prototype.hasOwnProperty.call(ARCH_LIMIT_KEYS_BY_MODE, mode) ? mode : null;
}

// The ceilings a controller declares, resolved. A key is null when the controller has no ceiling
// for it: null, 'off' and false are read as no ceiling, and so is a value that is not a number
// >= 0. 0 means that nothing passes. frameSize is null unless it is declared with a number > 0.
export function archLimits(controller) {
  const c = controller && typeof controller === 'object' ? controller.architectureLimits : null;
  const src = c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  const out = {};
  for (const k of ARCH_LIMIT_KEYS) {
    const v = src[k];
    if (v == null || v === false || v === 'off' || typeof v === 'boolean') { out[k] = null; continue; }
    const n = Number(v);
    out[k] = Number.isFinite(n) && n >= 0 ? (k === 'statMagnitude' ? n : Math.floor(n)) : null;
  }
  out.frameSize = out.frameSize > 0 ? out.frameSize : null;
  return out;
}

// Whether the controller declares each key. A key that is absent, or present with a value the
// engine cannot read, is not declared; null, 'off' and false are a declaration of no ceiling.
export function archDeclared(controller) {
  const c = controller && typeof controller === 'object' ? controller.architectureLimits : null;
  const src = c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  const out = {};
  for (const k of ARCH_LIMIT_KEYS) {
    const v = src[k];
    if (!Object.prototype.hasOwnProperty.call(src, k)) { out[k] = false; continue; }
    if (k === 'frameSize') { const n = typeof v === 'boolean' ? NaN : Number(v); out[k] = Number.isFinite(n) && n > 0; continue; }
    if (v === null || v === 'off' || v === false) { out[k] = true; continue; }
    const n = typeof v === 'boolean' ? NaN : Number(v); out[k] = Number.isFinite(n) && n >= 0;
  }
  return out;
}

// The declarations the architecture of a controller reads and the controller does not make.
export function archUndeclared(controller, meta) {
  const mode = archModeOf(controller, meta);
  if (!mode) return { mode: null, keys: [] };
  const d = archDeclared(controller);
  return { mode, keys: ARCH_LIMIT_KEYS_BY_MODE[mode].filter(k => !d[k]) };
}
