// src/world/api.js
// Derived from the EN-10.3.1 single-file build.

import { AUTHOR_GUIDE } from './author-guide.js';
import { CATALOG_INDEX } from './catalog/index.js';
import { DEFAULT_WORLD } from './default-world.js';
import { HOUSE_CONDITIONS, HOUSE_INDEX, HOUSE_PLAN, HOUSE_REDESIGN } from './house/house.js';
import { houseCondition, houseSource } from './house/source.js';
import { RESEARCH_INDEX, scenario } from './p8/pilot.js';
import { P8_PILOT, P8_TAPES } from './p8/tapes.js';
import { mulberry32, shuffled } from './util/random.js';


export const API = { DEFAULT_WORLD, AUTHOR_GUIDE, scenario, CATALOG_INDEX, shuffled, mulberry32, HOUSE_PLAN, HOUSE_INDEX, HOUSE_CONDITIONS, HOUSE_REDESIGN, RESEARCH_INDEX, ALL_HOUSE_INDEX: HOUSE_INDEX.concat(RESEARCH_INDEX.map(x=>({...x,layout:"merge",redesign:true}))), houseSource, houseCondition,
  // EN-10.3: the mock://tape calibration tapes of the P8 suite and the pilot matrix
  P8_TAPES, P8_PILOT }
;
