/** Set by vite.config.ts; tests run without it. */
declare const __BUILD_ID__: string | undefined;

/** Version, commit, and `-dirty` for a build with uncommitted changes. Shown on the menu. */
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
