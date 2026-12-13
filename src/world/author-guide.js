// src/world/author-guide.js
// The authoring guide, generated from the world schema. Do not edit the text here:
// edit src/engine/schema/world-schema.js and run "node tools/export_schema.mjs"
// (the test suite fails when the generated files are out of date).

import { WORLD_SCHEMA, renderAuthorGuide } from '../engine/schema/world-schema.js';

export const AUTHOR_GUIDE = renderAuthorGuide(WORLD_SCHEMA);
