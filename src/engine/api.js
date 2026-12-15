// src/engine/api.js
// Derived from the EN-10.3.1 single-file build.

import { firstNumber, summarizeAction } from './agent/action.js';
import { Bot } from './agent/bot.js';
import { parseDecision } from './agent/decision.js';
import { buildSystemPrompt } from './agent/prompt.js';
import { ARCHITECTURES, archRecall, archTool, archVisualFrame, architectureDecide } from './architecture/architectures.js';
import { ARCH_FRAME_SIZE, ARCH_LIMIT_KEYS, archDeclared, archLimits, archModeOf, archUndeclared } from './architecture/limits.js';
import { BEHAVIOUR_HASH_IGNORE, behaviourHash, behaviourState } from './core/behaviour-hash.js';
import { EFFECT_ORDER, RNG, VERB_ALIASES } from './core/constants.js';
import { Engine } from './core/engine.js';
import { validateInvariants } from './core/invariants.js';
import { stateName, validateSpec } from './core/spec.js';
import { Expr } from './dsl/expression.js';
import { buildEpisode } from './episode/episode.js';
import { applyCondition } from './episode/house-condition.js';
import { rewriteModule } from './episode/rewrite.js';
import { Evaluator } from './eval/evaluator.js';
import { METRIC_META, materialize } from './experiment/params.js';
import { runBranches } from './harness/branches.js';
import { forkEngine } from './harness/fork.js';
import { botDecider, runTicks, stepTick } from './harness/run.js';
import { METRICS, computeMetrics } from './metrics/metrics.js';
import { beliefRows, truthRows } from './metrics/observer.js';
import { ReplayController } from './replay/replay.js';
import { researchBot } from './research/bot.js';
import { applyDeltaTo, canonicalSerialize, clone, deepFreeze, deriveRng, diffStates, engineBundleHash, hashStr, norm, sha256, slug, trunc } from './util/index.js';
import { CODE_HASH, INSTRUMENT_VERSION } from '../version.js';
import { lintWorld } from './lint/lint.js';
import { WORLD_SCHEMA, renderAuthorGuide, renderReference, schemaJson } from './schema/world-schema.js';


export const API = { INSTRUMENT_VERSION, CODE_HASH, Engine, Expr, RNG, Bot, materialize, computeMetrics, truthRows, beliefRows, METRICS, validateSpec, lintWorld,
  // the world format as data, and the renderers generated from it
  WORLD_SCHEMA, renderAuthorGuide, renderReference, schemaJson,
  buildSystemPrompt, parseDecision, summarizeAction, norm, slug, trunc, hashStr, clone, stateName, EFFECT_ORDER, VERB_ALIASES,
  // EN-10.2.4 (#5/#8): the manifest, the hash and the invariants reachable by the UI layer
  sha256, canonicalSerialize, deriveRng, validateInvariants, deepFreeze, engineBundleHash,
  // EN-10.2.4 (#7): replay
  ReplayController, applyDeltaTo, diffStates,
  // EN-10.2.4 (#10): avaliador pos-run
  Evaluator,
  // EN-10.2.4 (#9): the category/source declaration of the catalog's metrics
  METRIC_META,
  buildEpisode, rewriteModule, applyCondition, stepTick, runTicks, botDecider, forkEngine, runBranches, firstNumber, researchBot, ARCHITECTURES, architectureDecide, archRecall, archTool, archVisualFrame, ARCH_LIMIT_KEYS, ARCH_FRAME_SIZE, archLimits, archDeclared, archModeOf, archUndeclared, BEHAVIOUR_HASH_IGNORE, behaviourHash, behaviourState }
