import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { openPropertiesGroups } from './propertiesGroups.js'

/**
 * Where a thing may stand is drawn on what it stands on, and pulled up (ADR-270), on a phone.
 */
test.use({ ...devices['Pixel 5'] })
test.setTimeout(300_000)

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }
const shown = (page) => store(page, 'return s.context.drawnBox')
/** A stroke of one finger, as the canvas and the arrows hear it. */
async function stroke(page, from, to) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 6, from.y + (to.y - from.y) * i / 6)
  await page.mouse.up()
}

test('a rectangle drawn on the bench and pulled up is the range of three values, and its places tell their answers', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-take-proposal]')).toBeVisible({ timeout: 60_000 })
  const tray = () => store(page, "return s.outlinerItems.find(i => i.name === 'Tray')?.id ?? null")
  await expect.poll(tray).not.toBeNull()
  await store(page, `s.callbacks.outlinerOnSelect('${await tray()}')`)
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect(page.locator('[data-draw-box]')).toContainText('may stand on')
  await shot(page, 'ask')
  await page.locator('[data-draw-box]').tap()

  // Seen from above, the bench fills the view: a stroke about its middle.
  await expect.poll(() => store(page, 'return s.context.lookDrawing')).toBe(true)
  await page.waitForTimeout(1500)
  await shot(page, 'above')
  const { width, height } = page.viewportSize()
  await stroke(page, { x: width / 2 - 45, y: height / 2 - 78 }, { x: width / 2 + 40, y: height / 2 - 5 })
  const bar = page.locator('[data-many-bar]')
  const outside = page.getByRole('button', { name: 'Move it inside' })
  await expect(bar.or(outside).first()).toBeVisible()
  if (await outside.isVisible()) await outside.tap()
  await expect(bar).toBeVisible()
  await expect.poll(async () => (await shown(page))?.box.height).toBeNull()
  await page.waitForTimeout(1200)
  await shot(page, 'flat')

  const arrow = page.locator('[data-box-arrow="high"]')
  const at = await arrow.boundingBox(), from = { x: at.x + at.width / 2, y: at.y + 14 }
  await stroke(page, from, { x: from.x, y: from.y - 30 })
  await expect.poll(async () => (await shown(page))?.box.height?.[0]).toBe(340)
  const box = (await shown(page)).box
  expect(box.height[1]).toBeGreaterThan(340)
  await expect(page.locator('[data-knob="v_bench_height"]')).toHaveCount(1)
  await expect.poll(async () => (await shown(page))?.count.asked, { timeout: 60_000 }).toBeGreaterThan(20)
  await expect(page.locator('[data-box-sides]')).toContainText(/From the robot: \d+ to \d+ mm ahead/)
  if (process.env.SHOT) await page.locator('[data-box-sides]').screenshot({ path: `${process.env.SHOT}-sides.png` })
  await shot(page, 'pulled')

  // With the other values of the proposal, some places say yes.
  const take = page.locator('[data-take-proposal]')
  await expect(take).toBeEnabled({ timeout: 60_000 })
  await take.tap()
  await expect.poll(async () => { const b = await shown(page); return !!b?.done && b.count.yes > 0 }, { timeout: 90_000 }).toBe(true)
  await shot(page, 'coloured')

  // A finger on a mark puts the tray there.
  const tried = () => store(page, 'return JSON.stringify(s.context.valueBar.values)'), before = await tried()
  const canvas = await arrow.boundingBox()
  for (let dx = -60; dx <= 60 && await tried() === before; dx += 12) await page.touchscreen.tap(canvas.x + 22 + dx, canvas.y + 90)
  expect(await tried()).not.toBe(before)
  await shot(page, 'there')

  const shrink = page.locator('[data-shrink-box]')
  await shrink.scrollIntoViewIfNeeded()
  await shrink.tap()
  await shot(page, 'asked')
  if (await outside.isVisible()) await outside.tap()
  await expect.poll(async () => { const now = (await shown(page))?.box; return now !== undefined && now.x[1] - now.x[0] < box.x[1] - box.x[0] }).toBe(true)
  await expect.poll(async () => { const b = await shown(page); return !!b?.done && b.count.yes > 0 }, { timeout: 90_000 }).toBe(true)
  const smaller = await shown(page)
  for (const side of ['x', 'y', 'height']) {
    expect(smaller.box[side][0]).toBeGreaterThanOrEqual(box[side][0])
    expect(smaller.box[side][1]).toBeLessThanOrEqual(box[side][1])
  }
  await shot(page, 'shrunk')

  // One step back each: the shrink, the pull, the drawing.
  const undo = page.getByRole('button', { name: 'Undo' }).first()
  await undo.tap()
  await expect.poll(async () => (await shown(page))?.box).toEqual(box)
  await undo.tap()
  await expect.poll(async () => (await shown(page))?.box.height).toBeNull()
  await undo.tap()
  await expect.poll(() => shown(page)).toBeNull()

  // Drawn where it does not stand, it is not moved unless somebody says so.
  await store(page, `s.callbacks.onDrawBox('${await tray()}')`)
  await expect.poll(() => store(page, 'return s.context.lookDrawing')).toBe(true)
  await page.waitForTimeout(1500)
  await stroke(page, { x: width / 2 - 45, y: height / 2 - 10 }, { x: width / 2 + 40, y: height / 2 + 30 })
  await expect(page.getByText('is placed outside this range')).toBeVisible()
  await shot(page, 'outside')
  await page.getByRole('button', { name: 'Cancel' }).last().tap()
  await expect(outside).toBeHidden()
  expect(await shown(page)).toBeNull()
  expect(errors).toEqual([])
})
