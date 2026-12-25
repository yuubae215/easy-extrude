import { test, expect, devices } from '@playwright/test'
import { expandAll } from './outlinerRows.js'

/**
 * The left panel names each thing's partners: what it rests on, and what it is linked to
 * (ADR-205). These are the two facts only the LINK NETWORK panel showed before it was retired.
 *
 * Deleting and bringing back is done twice, and the link is removed after it was written:
 * a line that is only ever written once cannot tell a followed scene from a snapshot.
 */

async function openCell(page) {
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude?.robotState?.().length)).toBe(1)
}

/** The lines under a row's name. */
const lines = (page, name) => page.locator('[draggable]')
  .filter({ has: page.locator('[data-row-name]').getByText(name, { exact: true }) }).locator('[data-row-relation]')

test('a row says what its thing rests on and what it is linked to, and follows the scene', async ({ page }) => {
  await openCell(page)
  // In sight while every row is closed.
  await expect(lines(page, 'Robot pedestal')).toHaveText(['resting on Workbench'])
  await expect(lines(page, 'Supply bin (bulk workpieces)')).toHaveText(['resting on Workbench'])
  await expect(lines(page, 'Output tray')).toHaveText(['resting on Workbench'])
  await expect(lines(page, 'Power inlet (100V)')).toHaveText(['connects → Workbench'])
  await expect(lines(page, 'Workbench')).toHaveText(['connects ← Power inlet (100V)'])
  await expect(page.getByText('Link Network', { exact: true })).toHaveCount(0)

  for (let round = 0; round < 2; round++) {
    await page.locator('[data-row-name]').getByText('Workbench', { exact: true }).click()
    await page.keyboard.press('x')
    await expect(lines(page, 'Output tray')).toHaveCount(0)
    await expect(lines(page, 'Power inlet (100V)')).toHaveCount(0)
    const undo = page.locator('button:not([aria-label])').getByText('Undo', { exact: true })
    await undo.click()
    await expect(undo).toHaveCount(0)   // the used toast leaves before the next round raises its own
    await expect(lines(page, 'Output tray')).toHaveText(['resting on Workbench'])
    await expect(lines(page, 'Power inlet (100V)')).toHaveText(['connects → Workbench'])
  }

  // Opened, what the nesting says is not said again.
  await expandAll(page)
  await expect(lines(page, 'Workpiece 1')).toHaveCount(0)
  await expect(lines(page, 'robot_base')).toHaveCount(0)
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone SE']
  test.use(phone)

  test('the partner is read whole in the drawer, and nothing stands on the 3D view', async ({ page }) => {
    await openCell(page)
    await expect(page.getByRole('region', { name: 'Link Network panel' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Toggle outliner' }).tap()
    await expect(lines(page, 'Power inlet (100V)')).toHaveText(['connects → Workbench'])
    await expect(lines(page, 'Power inlet (100V)')).toBeInViewport()
    expect(await page.locator('[data-row-relation]').evaluateAll(els => els
      .filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent))).toEqual([])
  })
})
