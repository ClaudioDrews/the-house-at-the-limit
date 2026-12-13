// The instrument version.
//
// The single source is the "version" field of package.json. build/build.mjs
// replaces the marker below with that value while it assembles the artifact,
// so this file never carries a version of its own: bumping package.json is
// the only edit a release needs.

export const INSTRUMENT_VERSION = '@INSTRUMENT_VERSION@';
