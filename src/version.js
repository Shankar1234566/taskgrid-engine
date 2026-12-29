/**
 * Single source of truth for the package version. Kept in its own module so
 * the CLI can report a version without importing the whole public API
 * (which would create an import cycle once `index.js` re-exports the CLI).
 */

export const VERSION = '1.0.0';
