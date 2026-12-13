// src/world/catalog/registry.js
// Derived from the EN-10.3.1 single-file build.



// ---------------- protocol catalog (ported from the experimental m3-3 engine) ----------------
// Each entry returns a complete world. Mechanics live in entity/room/world rules, so a rule only reacts to its own object.
// Nothing under meta.protocol / truth / beliefs / metrics / script notes is shown to agents.
export const CATALOG_INDEX = [];

export const CATALOG = {}
;

// The declarations of the EN-10.2 corpus: what the engine used to impose on every world before
// it stopped imposing anything (4 objects in hand, 6 recent turns, 20 notes, no evidence
// channel, creation and rules closed, objects created in the agent's own room with scalar
// props). Every catalog protocol carries them in its meta, so the corpus keeps running exactly
// as it did. A world that declares none of this is unrestricted.
export const corpusPolicy = () => ({
  capabilities: { allowCreate: false, allowAgentRules: 'none', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
  memory: { recentTurns: 6, maxNotes: 20, evidenceMemory: 0 }
});

// The internal limits the P7.8 controller architectures carried before the engine stopped imposing
// any: a recall query of 180 characters, 4 episodes per recall and 3 preloaded at the start of a
// turn, an arithmetic expression of 240 characters and 120 tokens, 64 statistics values of magnitude
// up to 1e12, 4 tool requests per pass, 1400 characters per specialist draft, and a 112-pixel vision
// frame. A protocol that runs an architecture declares them on the controller of its agents, so the
// corpus keeps running exactly as it did. A controller that declares none is unrestricted.
export const corpusArchitectureLimits = () => ({ queryChars: 180, recallEpisodes: 4, preloadedEpisodes: 3, expressionChars: 240, expressionTokens: 120, statValues: 64, statMagnitude: 1e12, toolRequests: 4, draftChars: 1400, frameSize: 112 });

export function proto(id, status, title, card, build) {
  const key = 'p' + id.replace('.', '_');
  CATALOG_INDEX.push({ key, id, title, status });
  CATALOG[key] = () => {
    const w = { meta: { lab: key, seed: 1000 + Math.round(Number(id) * 100), ...corpusPolicy(), genericHints: false, limitsPreset: 'EN-10.2', rngMode: 'EN-10.2', name: 'P' + id + ' · ' + title,
      protocol: Object.assign({ id, status }, card) }, vars: {}, rooms: [], doors: [], entities: [], agents: [] };
    build(w);
    return JSON.parse(JSON.stringify(w));
  };
}

export const AG = (id, room, goal, extra) => Object.assign({ id, room, name: id.toUpperCase(), goal, controller: { type: 'bot' } }, extra || {});

export const NPC = (id, room, name) => ({ id, room, name: name || id.toUpperCase(), goal: 'Scripted extra: moves and speaks only through the world script.', controller: { type: 'script' } });

export const RM = (id, name, x, y, desc, extra) => Object.assign({ id, name, grid: [x, y], desc: desc || '' }, extra || {});

export const DR = (a, b, extra) => Object.assign({ id: 'd_' + a + '_' + b, a, b }, extra || {});

export const say = (text, to) => ({ msg: text, to: to || 'actor' });

export const store = (path, expr) => ({ set: path, expr });
