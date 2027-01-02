import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { openPropertiesGroups } from './propertiesGroups.js'

/** A tray measured and pushed against its stops, typed on a phone (ADR-271). */
test.use({ ...devices['Pixel 5'] })
test.setTimeout(120_000)

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

test('what is measured becomes the size of the tray, the side at its stop stays, and it is undone step by step', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-take-proposal]')).toBeVisible({ timeout: 60_000 })
  await page.locator('[data-many-bar]').getByRole('button', { name: /close/i }).first().tap()
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Tray').id)")
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()

  const panel = () => store(page, 'const d = s.nPanelData; return d && d.bodySize && { w: Math.round(d.bodySize.x * 1000) / 1000, x: Math.round(d.centroid.x * 1000) / 1000, inner: d.innerSize.y }')
  await page.locator('[data-measure-tray]').tap()
  // No axis is named: the robot stands in the picture, and a side is called by it.
  await expect(page.locator('[data-tray-robot]')).toHaveCount(2)
  const side = page.getByRole('button', { name: 'Pushed against the side next to the robot' })
  await side.tap()
  await expect(side).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-held]')).toContainText('the side next to the robot (1 point)')
  expect(await panel()).toEqual({ w: 420, x: 650, inner: 300 })

  const type = async (path, value) => { const field = page.locator(`[data-tray="${path}"]`); await field.fill(String(value)); await field.blur() }
  // A place pressed on the picture goes to its field, and the same numbers stand on the tray in the 3D view.
  await page.locator('[data-tray-place="middle"]').tap()
  await expect(page.locator('[data-tray="measured.outer.x.middle"]')).toBeFocused()
  await expect(page.locator('svg[data-tray-lines="3"] text')).toHaveText(['1', '2', '3'])
  await shot(page, 'place')
  await type('measured.outer.x.middle', 416)
  await expect.poll(panel).toEqual({ w: 416, x: 648, inner: 300 })
  await expect(page.locator('[data-tray-said="middle"]')).toHaveText('−4used')
  await expect(page.locator('svg[data-tray-lines="3"] text'), 'the lines stay on the tray while its size is written').toHaveText(['1', '2', '3'])
  await shot(page, 'sizes')
  await page.locator('[data-tray-shell="inner"]').tap()
  await page.locator('[data-tray-axis="z"]').tap()
  await shot(page, 'height')
  await page.locator('[data-tray-axis="y"]').tap()
  await type('measured.inner.y.middle', 295)
  await expect.poll(panel).toEqual({ w: 416, x: 648, inner: 295 })
  await expect(page.locator('[data-not-measured]')).toContainText('inner D at the ends')
  await shot(page, 'inside')
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await shot(page, 'lines')
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.locator('[data-stop="y:low"]').tap()
  await expect(page.locator('[data-held]')).toContainText("the side on the robot's right (2 points)")
  await expect(page.locator('svg[data-tray-lines] text')).toHaveCount(0)
  await page.locator('[data-held]').scrollIntoViewIfNeeded()
  await shot(page, 'stops')

  // No tray: said, and what was there stays.
  await page.locator('[data-tray-shell="inner"]').tap()
  await page.locator('[data-tray-axis="y"]').tap()
  await type('measured.inner.y.middle', 400)
  await expect(page.getByText('has to be less than the outer D')).toBeVisible()
  expect((await panel()).inner).toBe(295)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await shot(page, 'points')
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()

  const undo = page.getByRole('button', { name: 'Undo' }).first()
  await undo.tap()
  await expect.poll(() => store(page, 'return s.nPanelData?.tray?.record.stops')).toEqual({ x: 'low' })
  await undo.tap()
  await expect.poll(async () => (await panel())?.inner).toBe(300)
  await undo.tap()
  await expect.poll(panel).toEqual({ w: 420, x: 650, inner: 300 })
  expect(errors).toEqual([])
})
