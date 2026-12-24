import { test, expect } from '@playwright/test'
import { openPropertiesGroups } from './propertiesGroups.js'
import { expandAll } from './outlinerRows.js'

/**
 * Render-style appearance E2E — ADR-148.
 *
 * WHY THIS LANE AND NOT A UNIT TEST: `RobotStage` parses its URDF through
 * `URDFLoader.parse`, which needs a `DOMParser`; no `node --test` lane can
 * construct one. The style swap shipped (957b06b / 6483b09) with every line of
 * its async lifecycle uncovered, and two defects lived in exactly that blind
 * spot — both reproduced in this browser before the fix:
 *
 *   B: switch to realistic, then Add ▸ Robot  →  ["realistic","skeleton"]
 *   C: request realistic then skeleton        →  ["realistic"]  (the LOSER won)
 *
 * The assertions below read `window.__easyExtrude.robotAppearance()`, which
 * reports the scene's DECLARATION and each arm's actual style as two separate
 * numbers. A snapshot of intent alone would have been green for both defects,
 * which is the whole reason the read-back exists (ADR-137 `worldSpan()`,
 * ADR-144 `armPreview()` — same move).
 */

const appearance = (page) => page.evaluate(() => window.__easyExtrude.robotAppearance())
const drawnStyles = async (page) => Object.values((await appearance(page)).drawn)

async function boot(page) {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Same launch-overlay escape the smoke suite uses (ADR-089).
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
  return errors
}

async function addRobot(page) {
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.locator('[data-robot-model="ur5e"]').click()   // Add ▸ Robot ▸ UR5e (ADR-179 S3)
  await expandAll(page)   // its frames' rows
}

test('boot declares the realistic UR5e mesh — the first-look default, with 0 arms', async ({ page }) => {
  await boot(page)
  const a = await appearance(page)
  // Cardinality 0 is legitimate and the declaration still exists: this is the
  // case a fan-out over live stages cannot express at all (原則 #31).
  // Default flipped skeleton → realistic in ADR-149 so the first look shows
  // the real UR5e mesh with no user action. Since ADR-164 D5 `skeleton` is
  // reached on screen only as the automatic fallback (the toggle is gone).
  expect(a.declared).toBe('realistic')
  expect(Object.keys(a.drawn)).toHaveLength(0)
})

test('no realistic / lightweight toggle on screen — the skeleton is only a fallback (ADR-164 D5)', async ({ page }) => {
  await boot(page)
  await addRobot(page)
  await expect.poll(async () => (await drawnStyles(page)).length).toBe(1)
  await expect.poll(async () => (await drawnStyles(page)).join(), { timeout: 30_000 }).toBe('realistic')
  // The ADR-149 toggle's two labels: neither is a control any more.
  await expect(page.getByText('REAL', { exact: true })).toHaveCount(0)
  await expect(page.getByText('LITE', { exact: true })).toHaveCount(0)
  // The robot's own panel states what is drawn instead.
  await page.locator('[draggable]').filter({ hasText: 'robot_base' }).first().click()
  await page.keyboard.press('n')
  await expect(page.getByTestId('robot-appearance-status')).toHaveText('appearance: realistic mesh')
})

test('a mesh that cannot load falls back to the skeleton by itself, and the robot panel says so (ADR-164 D5)', async ({ page }) => {
  // Fail the realistic URDF before the boot-time prefetch can fetch it.
  await page.route('**/ur5e.urdf', route => route.abort())
  const errors = await boot(page)
  await addRobot(page)
  await expect.poll(async () => (await drawnStyles(page)).length).toBe(1)
  // The automatic fallback (ADR-150 D3) — not a click — put the skeleton there.
  await expect.poll(async () => (await drawnStyles(page)).join(), { timeout: 30_000 }).toBe('skeleton')
  await page.locator('[draggable]').filter({ hasText: 'robot_base' }).first().click()
  await page.keyboard.press('n')
  // …and it is still said after the toast is gone (原則 #11).
  await expect(page.getByTestId('robot-appearance-status'))
    .toHaveText(/lightweight skeleton — the realistic mesh could not be loaded/)
  expect(errors).toEqual([])
})

test('switching styles moves the arm AND the declaration together', async ({ page }) => {
  const errors = await boot(page)
  await addRobot(page)
  await expect.poll(async () => (await drawnStyles(page)).length).toBe(1)

  await page.evaluate(() => window.__easyExtrude.setRobotAppearance('realistic'))
  const a = await appearance(page)
  expect(a.declared).toBe('realistic')
  expect(Object.values(a.drawn)).toEqual(['realistic'])

  // The realistic asset must land in the SAME mm world the skeleton does
  // (ADR-136/137) — a ~9 MB swap that silently reverts to metres would draw a
  // 0.9-unit arm on a 300mm pedestal.
  const w = await page.evaluate(() => window.__easyExtrude.worldScale())
  expect(w.skeletonHeights[0]).toBeGreaterThan(100)
  expect(w.skeletonHeights[0]).toBeLessThan(10_000)

  await page.evaluate(() => window.__easyExtrude.setRobotAppearance('skeleton'))
  expect(await drawnStyles(page)).toEqual(['skeleton'])
  expect(errors).toEqual([])
})

test('a robot added AFTER the switch adopts the style the scene declared', async ({ page }) => {
  await boot(page)
  await addRobot(page)
  await expect.poll(async () => (await drawnStyles(page)).length).toBe(1)
  await page.evaluate(() => window.__easyExtrude.setRobotAppearance('realistic'))
  expect(await drawnStyles(page)).toEqual(['realistic'])

  // N=2 is the smallest scene that can tell "the set declares a style" from
  // "setRenderStyle happened to touch the stages alive at the time". Before
  // ADR-148 this came back ["realistic","skeleton"] — two arms of the same
  // UR5e, drawn differently, with nothing saying which was right.
  await addRobot(page)
  await expect.poll(async () => (await drawnStyles(page)).length).toBe(2)
  await expect.poll(async () => (await drawnStyles(page)).join(),
    { timeout: 30_000 }).toBe('realistic,realistic')
  expect((await appearance(page)).declared).toBe('realistic')
})

test('two requests back to back: the LAST one wins, not the one that loaded first', async ({ page }) => {
  await boot(page)
  await addRobot(page)
  await expect.poll(async () => (await drawnStyles(page)).length).toBe(1)

  // Fire both without awaiting the first, so the second lands while the ~9 MB
  // realistic load is still in the air. Before ADR-148 the second call matched
  // the DRAWN style ('skeleton', since nothing had committed yet), returned
  // early without bumping the supersession token, and the realistic geometry
  // it was meant to cancel landed and stayed.
  await page.evaluate(() => {
    window.__easyExtrude.setRobotAppearance('realistic').catch(() => {})
    window.__easyExtrude.setRobotAppearance('skeleton').catch(() => {})
  })
  await expect.poll(async () => (await drawnStyles(page)).join(), { timeout: 30_000 })
    .toBe('skeleton')
  expect((await appearance(page)).declared).toBe('skeleton')

  // Give the superseded load time to land, then assert it did NOT clobber.
  await page.waitForTimeout(3000)
  expect(await drawnStyles(page)).toEqual(['skeleton'])
})

test('an undeclared style is refused, not silently drawn as the skeleton', async ({ page }) => {
  await boot(page)
  await addRobot(page)
  await expect.poll(async () => (await drawnStyles(page)).length).toBe(1)
  await page.evaluate(() => window.__easyExtrude.setRobotAppearance('realistic'))
  expect(await drawnStyles(page)).toEqual(['realistic'])

  // `setRobotAppearance` is async, so the vocabulary guard surfaces as a
  // REJECTION rather than a synchronous throw — the caller still cannot miss
  // it, which is the point (原則 #11), but it has to be awaited.
  const rejected = await page.evaluate(() =>
    window.__easyExtrude.setRobotAppearance('realstic').then(() => null, (e) => e.message))
  expect(rejected).toMatch(/undeclared render style/)
  // The typo must change nothing — neither the drawn geometry nor, crucially,
  // the declaration (which previously recorded the typo verbatim).
  const a = await appearance(page)
  expect(a.declared).toBe('realistic')
  expect(Object.values(a.drawn)).toEqual(['realistic'])
})

/**
 * ADR-150 — the spawn flash. Before it, every Add ▸ Robot drew the SKELETON
 * for the ~1 s the realistic mesh took to load, then swapped. `drawn` could not
 * see that: it reports the style each arm is HEADING FOR, which was
 * 'realistic' during exactly the frames the skeleton was on screen. So this
 * samples `shown` — what is actually visible — on EVERY animation frame from
 * the click until the arm is realistic.
 *
 * Spawned twice on purpose: the first spawn can be rescued by the boot-time
 * prefetch alone, the second is only instant if the asset is SHARED (one
 * fetch, cloned per arm) rather than loaded again per stage.
 */
async function framesUntilRealistic(page, index) {
  return page.evaluate((i) => new Promise((resolve, reject) => {
    const seen = []
    const started = performance.now()
    const tick = () => {
      const shown = Object.values(window.__easyExtrude.robotAppearance().shown)
      const style = shown.length > i ? shown[i] : 'absent'
      seen.push(style)
      if (style === 'realistic') return resolve(seen)
      if (performance.now() - started > 30_000) return reject(new Error(`never realistic: ${seen.slice(-5)}`))
      requestAnimationFrame(tick)
    }
    tick()
  }), index)
}

test('a spawned arm never shows the skeleton before its realistic first look (ADR-150)', async ({ page }) => {
  // HOLD the mesh until the arm has been spawned. Left alone, the boot
  // prefetch lands before the click on any fast server and the flash cannot
  // happen whether or not the arm is hidden — the first version of this test
  // was green with the hide rule disabled (a delay did not help either: boot
  // itself outlasts it). Holding the response is the only way to put the
  // spawn inside the load, which is where the dogfooder saw the flash.
  let release
  const gate = new Promise(r => { release = r })
  await page.route('**/robot/ur5e_visual/urdf/ur5e.urdf', async route => {
    await gate
    await route.continue()
  })
  const errors = await boot(page)

  const first = framesUntilRealistic(page, 0)
  await addRobot(page)
  await expect.poll(async () => Object.keys((await appearance(page)).shown).length).toBe(1)
  // The load is still held: the arm exists, is hidden, and the chrome says why.
  await page.waitForTimeout(500)
  expect(Object.values((await appearance(page)).shown)).toEqual([null])
  expect((await appearance(page)).loading).toBe(true)
  await expect(page.getByText('LOADING…', { exact: true })).toBeVisible()
  release()
  const seenFirst = await first
  expect(seenFirst, `arm #1 frames: ${[...new Set(seenFirst)].join(' → ')}`).not.toContain('skeleton')

  // Second spawn: only instant if the asset is SHARED, not fetched per stage.
  const second = framesUntilRealistic(page, 1)
  await addRobot(page)
  const seenSecond = await second
  expect(seenSecond, `arm #2 frames: ${[...new Set(seenSecond)].join(' → ')}`).not.toContain('skeleton')

  expect(Object.values((await appearance(page)).shown)).toEqual(['realistic', 'realistic'])
  await expect.poll(async () => (await appearance(page)).loading).toBe(false)
  expect(errors).toEqual([])
})

test('when the mesh cannot load, the arm is shown as the skeleton and the user is told (ADR-150)', async ({ page }) => {
  await page.route('**/robot/ur5e_visual/urdf/ur5e.urdf', route => route.fulfill({ status: 404, body: '' }))
  await boot(page)
  await addRobot(page)
  // Never an invisible arm: the fallback is the skeleton, visibly.
  await expect.poll(async () => Object.values((await appearance(page)).shown).join(),
    { timeout: 30_000 }).toBe('skeleton')
  await expect(page.getByText(/Could not load the realistic robot mesh/)).toBeVisible()
  await expect.poll(async () => (await appearance(page)).loading).toBe(false)
  // The fallback is a first look too: the waiting light hands the spot over (ADR-166 M4d3b).
  await expect.poll(async () => Object.values((await appearance(page)).beacons).join()).toBe('false')
})

test('while the first look loads, the base shows WHERE the arm is coming; the light goes out when it lands (ADR-166 M4d3b)', async ({ page }) => {
  // Hold the mesh so the spawn sits inside the load (same gate as the ADR-150 test).
  let release
  const gate = new Promise(r => { release = r })
  await page.route('**/robot/ur5e_visual/urdf/ur5e.urdf', async route => {
    await gate
    await route.continue()
  })
  const errors = await boot(page)
  await addRobot(page)
  await expect.poll(async () => Object.keys((await appearance(page)).shown).length).toBe(1)
  await page.waitForTimeout(500)
  // Waiting: the arm is hidden, the light is on its base, and a hidden arm casts nothing.
  let a = await appearance(page)
  expect(Object.values(a.shown)).toEqual([null])
  expect(Object.values(a.beacons)).toEqual([true])
  expect(Object.values(a.shadows)).toEqual([false])
  release()
  // Landed: the arm is drawn, the light has gone out (and been released), the arm casts the stage light's shadow (ADR-166 M6).
  await expect.poll(async () => Object.values((await appearance(page)).shown).join(), { timeout: 30_000 }).toBe('realistic')
  await expect.poll(async () => Object.values((await appearance(page)).beacons).join()).toBe('false')
  a = await appearance(page)
  expect(Object.values(a.shadows)).toEqual([true])
  expect(errors).toEqual([])
})

test('a still cell does not redraw its shadow — only something that moves does (ADR-166 M6)', async ({ page }) => {
  // The pick & place cell links its bodies (fixed joints re-asserted every frame)
  // and carries the realistic arm: the shape that redrew the shadow map — and
  // rebuilt the linked bodies' geometry — 60× a second while nothing moved.
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_tour', 'dismissed') } catch { /* storage denied */ } })
  await page.goto('/easy-extrude/')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect.poll(async () => Object.values((await appearance(page)).shown).join(), { timeout: 60_000 }).toBe('realistic')
  await page.waitForTimeout(2500)   // the boot flight and the arm's arrival have landed
  const redraws = () => page.evaluate(() => window.__easyExtrude.shadowRedraws())
  const before = await redraws()
  expect(before).toBeGreaterThan(0)   // the shadow was drawn at all
  await page.waitForTimeout(1500)
  expect(await redraws()).toBe(before)
  expect(errors).toEqual([])
})

test('a still cell is not redrawn every frame — only when the picture changes (ADR-166 M7)', async ({ page }) => {
  // Under reduced motion nothing in a still cell moves, so the only frames drawn
  // are the safety net's (DURATION.staleCap = 500 ms → ~2/s). Before M7 every
  // tick drew: OrbitControls' round-off, frame axes rewriting the same vertices
  // and three's own two-pass transparency all looked like changes.
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => { try { localStorage.setItem('ee_tour', 'dismissed') } catch { /* storage denied */ } })
  await page.goto('/easy-extrude/')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect.poll(async () => Object.values((await appearance(page)).shown).join(), { timeout: 60_000 }).toBe('realistic')
  await page.waitForTimeout(2500)
  const drawn = () => page.evaluate(() => window.__easyExtrude.framesDrawn())
  const before = await drawn()
  await page.waitForTimeout(3000)
  const still = (await drawn()) - before
  expect(still).toBeGreaterThan(0)       // the safety net still draws
  expect(still).toBeLessThanOrEqual(9)   // ~6 in 3 s; every tick would be far more on a real GPU
  // A camera move is drawn at once, not at the safety net's pace.
  const box = await page.locator('#canvas-container canvas').boundingBox()
  const b2 = await drawn()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  for (let i = 0; i < 6; i++) await page.mouse.move(box.x + box.width / 2 + i * 20, box.y + box.height / 2)
  await page.mouse.up()
  await expect.poll(async () => (await drawn()) - b2, { timeout: 5000 }).toBeGreaterThan(2)
  expect(errors).toEqual([])
})
