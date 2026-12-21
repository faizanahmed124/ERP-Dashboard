import { defineConfig } from 'vitest/config'
import { loadServerEnv } from './server/env.mjs'

const env = loadServerEnv()

// `npm test` runs the reconciliations against the live Frappe site (see
// src/api/*.test.ts). There is no server under Vitest and therefore no relay,
// so those tests dial Frappe directly. The names have no NEXT_PUBLIC_ prefix on
// purpose, so the secret can never reach the browser bundle.
export default defineConfig({
  test: {
    env: {
      FRAPPE_API_BASE_URL: env.FRAPPE_API_BASE_URL ?? '',
      FRAPPE_API_KEY: env.FRAPPE_API_KEY ?? '',
      FRAPPE_API_SECRET: env.FRAPPE_API_SECRET ?? '',
    },
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
})
