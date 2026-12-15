// The instrument version and the build-injected code hash.
//
// The single source of the version is the "version" field of package.json.
// build/build.mjs replaces the markers below while it assembles the artifact,
// so this file never carries a version or a code hash of its own: bumping
// package.json is the only edit a release needs. CODE_HASH is computed over
// the bundle with the version neutralized, so it stays the same across
// version-only bumps; engine_hash keeps identifying the final artifact.

export const INSTRUMENT_VERSION = '@INSTRUMENT_VERSION@';
export const CODE_HASH = '@CODE_HASH@';
