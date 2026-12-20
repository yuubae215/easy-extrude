import { test, expect } from '@playwright/test'

/**
 * The Properties panel can be found without the N key, and has one name — #496
 * (first part: "how to open it, and what it is called").
 *
 * Closed, it keeps a tab on the right edge that names what it would show; the
 * tab and the close button open and close it, and N still toggles.
 */

const tab   = (page) => page.locator('[data-properties-tab]')
const close = (page) => page.locator('[data-properties-close]')

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}

const select = (page, name) => page.evaluate(async (name) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  const s = useUIStore.getState()
  s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === name).id)
}, name)

test('closed, the panel keeps a Properties tab that names the selection; the tab and × open and close it', async ({ page }) => {
  await boot(page)
  await expect(tab(page)).toBeVisible()
  await expect(tab(page)).toContainText('Properties')
  await expect(tab(page)).toHaveAttribute('aria-expanded', 'false')

  await select(page, 'Cube')
  await expect(page.locator('[data-properties-tab-subject]')).toHaveText('Cube')

  // The tab sits under the axis gizmo and the PERSP toggle, not on them.
  const persp = await page.getByText('PERSP', { exact: true }).boundingBox()
  const t = await tab(page).boundingBox()
  expect(t.y).toBeGreaterThanOrEqual(persp.y + persp.height)

  await tab(page).click()
  await expect(tab(page)).toHaveCount(0)
  await expect(page.locator('[data-properties-heading]')).toBeVisible()
  await expect(page.locator('[data-properties-heading]')).toContainText('Properties')
  await expect(page.getByText('Item', { exact: true })).toHaveCount(0)

  await close(page).click()
  await expect(tab(page)).toBeVisible()

  // N still toggles, both ways.
  await page.locator('#canvas-container canvas').hover({ position: { x: 300, y: 300 } })
  await page.keyboard.press('n')
  await expect(tab(page)).toHaveCount(0)
  await page.keyboard.press('n')
  await expect(tab(page)).toBeVisible()
})

test('with nothing selected the tab still says Properties, and names nothing', async ({ page }) => {
  await boot(page)
  await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    const s = useUIStore.getState()
    s.callbacks.outlinerOnSelect(s.outlinerItems[0].id)
  })
  // A click on empty ground deselects.
  await page.locator('#canvas-container canvas').click({ position: { x: 320, y: 120 } })
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.selectionState().count)).toBe(0)
  await expect(tab(page)).toContainText('Properties')
  await expect(page.locator('[data-properties-tab-subject]')).toHaveCount(0)
})
