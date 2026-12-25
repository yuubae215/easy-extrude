import { test, expect, devices } from '@playwright/test'
import { openPropertiesGroups } from './propertiesGroups.js'
import { store } from './uiStore.js'
import { seeFromOverhead, placeOnPart, pick, places } from './lookPlaces.js'

/** A place to look at, put on the part with a finger (ADR-208). Desktop half: `look-places.spec.js`. */
test.use({ ...devices['Pixel 5'] })

test('the drawer clears for the tap and comes back with the size to fill in', async ({ page }) => {
  await openPropertiesGroups(page)
  const part = await seeFromOverhead(page)
  await pick(page, part)
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()

  // Beside the part, nothing is placed and the question stays; Cancel ends it.
  await placeOnPart(page, async () => page.touchscreen.tap(20, 120))
  await expect(page.getByText('That was beside the part.')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).tap()
  expect(await places(page)).toEqual([])

  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await placeOnPart(page, async (x, y) => page.touchscreen.tap(x, y))
  await expect.poll(() => places(page)).toEqual(['Place 1'])
  await expect(page.getByLabel('size along X')).toBeInViewport()
  expect(await store(page, 'return s.nPanelVisible')).toBe(true)
})

/**
 * What yuki asked on the phone (2026-12-25): at 100 mm the whole part is not in view. A mark
 * on it is, and the camera can be asked about it while its own distance is still undecided.
 */
test('the undecided camera: 100 mm is "no" for the whole part and "yes" for a mark on it', async ({ page }) => {
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
  await expect.poll(() => store(page, 'return s.outlinerItems.some(i => i.name === "Workpiece")')).toBe(true)
  await pick(page, 'Workpiece')
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await placeOnPart(page, async (x, y) => page.touchscreen.tap(x, y))
  await page.getByLabel('size along X').fill('30')
  await page.getByLabel('size along X').press('Enter')
  await page.getByLabel('size along Y').fill('30')
  await page.getByLabel('size along Y').press('Enter')
  await page.locator('[data-sensing-row^="camera_sees:"]').getByRole('button', { name: /see it\?$/ }).tap()
  await expect(page.locator('[data-sensing-row^="camera_sees:"]')).toContainText('cannot tell yet')
  await page.getByLabel(/pixels needed/).fill('100')
  await page.getByLabel(/pixels needed/).press('Enter')

  const answers = await store(page, 'return s.context.checks.map(c => [c.predicate.target, c.status])')
  expect(answers).toHaveLength(2)
  // At the middle of the top a 30 mm mark is in view from 51 mm (`SensingPreconditions.test.js`).
  for (const axis of ['x', 'y']) await store(page, `s.callbacks.onNPanelFramePositionChange('${axis}', 0)`)
  await store(page, 's.callbacks.onContextNegotiate()')
  if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: process.env.SHOT + '-place.png' }) }
  await store(page, 's.callbacks.onTryValue("conflict_v_working_distance", 100)')
  await expect.poll(() => store(page, 'return (s.context.trial?.checks ?? []).map(c => c.status)')).toEqual(['fail', 'pass'])
  // The rectangle is drawn there with the answer, so it is not listed as "drawn once you decide".
  await expect.poll(() => store(page, 'return s.context.trial.later')).toEqual([])
  if (process.env.SHOT) { await page.waitForTimeout(1200); await page.screenshot({ path: process.env.SHOT + '-trial.png' }) }
})
