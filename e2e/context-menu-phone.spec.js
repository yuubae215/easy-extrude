import { test, expect, devices } from '@playwright/test'
import { expandAll } from './outlinerRows.js'

/**
 * Holding a finger on a thing opens its menu; lifting that finger chooses nothing.
 *
 * Near mid-screen the menu fitted neither above nor below the press, was pushed back
 * over the finger, and the lift pressed the entry under it: Grab started, and Rename
 * and Delete could not be reached. The left panel's rows open the same menu.
 */
test.use({ ...devices['iPhone SE'], browserName: 'chromium', viewport: { width: 375, height: 667 } })

/** Holds a finger at (x, y) until `menu` is open, then lifts it. */
async function hold(page, x, y, menu) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await expect(menu).toBeVisible()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  // The click a lift can cause comes after it; give it time to do harm.
  await page.waitForTimeout(300)
}

/** The lift chose nothing: the menu is open, whole on the screen, and not under the finger. */
async function expectOpenClearOf(menu, y) {
  await expect(menu, `held at ${y}`).toBeInViewport({ ratio: 1 })
  const b = await menu.boundingBox()
  expect(b.y >= y || b.y + b.height <= y, `menu ${b.y} to ${b.y + b.height}, finger ${y}`).toBe(true)
}

test('in the 3D view the lift leaves the menu open, and Delete can be reached', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude)).toBe('object')

  // The first cube starts selected, across the middle of the screen.
  const menu = page.getByRole('menu')
  for (const y of [320, 345, 360, 372]) {
    await hold(page, 160, y, menu)
    await expectOpenClearOf(menu, y)
    await expect(page.getByRole('button', { name: 'Confirm' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  }

  await hold(page, 160, 345, menu)
  await menu.getByRole('menuitem', { name: 'Delete' }).tap()
  await expect(page.locator('[data-row-mark="cuboid"]')).toHaveCount(0)
})

test('on a row of the left panel the lift chooses nothing either', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).tap()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude?.robotState?.().length)).toBe(1)
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await expandAll(page)

  const menu = page.getByRole('menu')
  const names = page.locator('[data-row-name]')
  await expect(names.first()).toBeInViewport()
  const ys = (await names.evaluateAll(els => els.map(e => e.getBoundingClientRect()).map(r => r.y + r.height / 2)))
    .filter(y => y > 200 && y < 500)
  expect(ys.length).toBeGreaterThan(3)
  for (const y of ys) {
    await hold(page, 120, y, menu)
    await expectOpenClearOf(menu, y)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  }
})
