// The public world API.

import './catalog/p1.js';
import './catalog/p2.js';
import './catalog/p3.js';
import './catalog/p4.js';
import './catalog/p5.js';
import './catalog/p6.js';
import './catalog/p7.js';
// The P8 sandbagging protocols register last, after P1-P7, exactly like the
// original single-file build: the catalog order is part of the instrument.
import './p8/protocols.js';

import { API } from './api.js';

export const HL_WORLD = API;
export { API };
export { DEFAULT_WORLD } from './default-world.js';
export { AUTHOR_GUIDE } from './author-guide.js';
export { scenario } from './p8/pilot.js';
export { CATALOG_INDEX } from './catalog/registry.js';
export { shuffled } from './util/random.js';
export { mulberry32 } from './util/random.js';
export { HOUSE_PLAN } from './house/house.js';
export { HOUSE_INDEX } from './house/house.js';
export { HOUSE_CONDITIONS } from './house/house.js';
export { HOUSE_REDESIGN } from './house/house.js';
export { RESEARCH_INDEX } from './p8/pilot.js';
export { houseSource } from './house/source.js';
export { houseCondition } from './house/source.js';
export { P8_PILOT } from './p8/tapes.js';
