// Types for `server/env.mjs`, which `vite.config.ts` imports. Keeps `tsc -b` happy.

export declare function loadServerEnv(dir?: string): Record<string, string | undefined>;
