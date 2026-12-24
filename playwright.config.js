import { SEEN_KEY, COACH_BY_FLOOR_MODE, serializeSeen } from './src/view/TermCoach.js'
import { defineConfig, devices } from '@playwright/test'

/**
 * Playwright smoke config — ADR-064 Phase 4.
 *
 * A minimal round-trip that verifies the experience layer's wiring is not
 * silently dead (boot → box add → undo → demo context → negotiation-capable
 * inspector). It is NOT a coverage suite (PHILOSOPHY #20) — the CI `e2e` job is
 * separate from the unit `gate` so its flakiness never blocks the type/contract
 * gate.
 *
 * Server: `pnpm dev`. The dev server sets the COOP/COEP headers
 * (vite.config.js), so `crossOriginIsolated` is true and the coi-serviceworker
 * self-skips — no registration/reload loop under headless Chromium.
 *
 * Sharding: CI splits the suite over 6 machines (`--shard=i/6`, ci.yml `e2e`
 * matrix). `fullyParallel: true` is what lets a shard cut INSIDE a file —
 * without it Playwright shards per file and `smoke.spec.js` (7.1m of 11.2m)
 * would stay one indivisible block. Tests are already independent (each one
 * boots its own page; no serial describes, no shared module state). Within a
 * shard `workers` stays 1: software WebGL is CPU-bound, so two workers on one
 * runner fight for the same cores instead of halving the time.
 *
 * Browser: default Playwright resolution (CI runs `playwright install
 * chromium`). A sandbox with a pre-installed Chromium can point at it via
 * `PW_CHROMIUM` without a download.
 */
const BASE = 'http://localhost:5173/easy-extrude/'

/**
 * Every lane starts with the term coach's words already seen (ADR-188). The coach
 * dims the screen the first time the requirements panel opens in each mode, and
 * most lanes open it to test something else — they would have to click through a
 * popup that is not what they test. `e2e/term-coach.spec.js` starts empty instead
 * (its own `test.use({ storageState })`), so the first appearance is still tested.
 * The key and the words are read from the module, not copied (§1.1).
 */
const COACHED_SEEN = {
  cookies: [],
  origins: [{
    origin: new URL(BASE).origin,   // derived, so a port change cannot silently un-see the words
    localStorage: [{ name: SEEN_KEY, value: serializeSeen(new Set(Object.values(COACH_BY_FLOOR_MODE).filter(Boolean))) }],
  }],
}
const executablePath = process.env.PW_CHROMIUM || undefined
// Chromium on Linux writes a download's name in the locale's encoding; under
// the C locale of a bare container it cannot, and saves every non-ASCII name
// as "download". People's systems are UTF-8, so the browser runs as theirs do
// (PR #516: a Japanese file name must come back as typed).
const browserEnv = { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : 'list',
  use: {
    baseURL: BASE,
    headless: true,
    storageState: COACHED_SEEN,
    launchOptions: { env: browserEnv, ...(executablePath ? { executablePath } : {}) },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `pnpm dev --port ${new URL(BASE).port}`,
    url: BASE,
    // Locally an already-running `pnpm dev` is reused. One that lived through a
    // `git stash` / branch switch can serve a half-updated module graph (HMR),
    // and specs then fail for reasons main does not have (PR #500: two specs
    // looked broken on main until a fresh server ran them green). Stop your own
    // dev server before a run whose verdict you will report.
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Forwarded so `VITE_GRASP_STUB=1 pnpm test:e2e` boots the dev server in the
    // stub lane and `e2e/grasp-stub.spec.js` becomes runnable (ADR-117). Without
    // the passthrough the spec would silently skip forever — a suite that can
    // never run is indistinguishable from one that always passes.
    env: { VITE_GRASP_STUB: process.env.VITE_GRASP_STUB ?? '' },
  },
})
