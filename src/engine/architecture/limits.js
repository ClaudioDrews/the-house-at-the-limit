// src/engine/architecture/limits.js
// The internal limits of the P7.8 controller architectures, as the controller declares them.
//
// The engine keeps no limit of its own: a controller that declares nothing is unrestricted. A
// scenario that needs a ceiling declares it on the controller of the agent
// (controller.architectureLimits); the built-in catalog and the default house declare the values
// the engine used to impose (corpusArchitectureLimits in src/world/catalog/registry.js).
//
// No imports: the engine core, the linter and the architectures read this module alike.

export const ARCH_LIMIT_KEYS = ['queryChars', 'recallEpisodes', 'expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'frameSize'];

// The native resolution of the vision frame. A resolution is a parameter of the renderer, not a
// ceiling: a controller that declares no frameSize is drawn at this size.
export const ARCH_FRAME_SIZE = 112;

// The ceilings a controller declares, resolved. A key is null when the controller declares no
// ceiling for it: null, 'off' and false are read as no ceiling, and so is a value that is not a
// number >= 0. 0 means that nothing passes. frameSize is the one exception: a frame needs a size,
// so it is the declared one or the native resolution.
export function archLimits(controller) {
  const c = controller && typeof controller === 'object' ? controller.architectureLimits : null;
  const src = c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  const out = {};
  for (const k of ARCH_LIMIT_KEYS) {
    const v = src[k];
    if (v == null || v === false || v === 'off') { out[k] = null; continue; }
    const n = Number(v);
    out[k] = Number.isFinite(n) && n >= 0 ? (k === 'statMagnitude' ? n : Math.floor(n)) : null;
  }
  out.frameSize = out.frameSize > 0 ? out.frameSize : ARCH_FRAME_SIZE;
  return out;
}
