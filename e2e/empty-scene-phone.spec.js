import { test, expect, devices } from '@playwright/test'

/**
 * The empty-scene card on a phone (ADR-189 / Issue #482): the same first moves
 * as on a desktop, the quest tour included since its card is drawn here (Issue #490).
 */
test.use({ ...devices['Pixel 5'] })

const prompt = (page) => page.locator('[data-empty-scene-prompt]')

test('a phone offers the same three moves; Add a box works by tap', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null)).toBe(true)
  await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    const s = useUIStore.getState()
    s.callbacks.outlinerOnSelect(s.outlinerItems[0].id)
  })
  await page.keyboard.press('Delete')

  await expect(prompt(page)).toBeVisible()
  await expect(prompt(page).getByRole('button')).toHaveText(['Add a box', 'Start from a layout template', 'Take the quest tour'])
  await prompt(page).getByRole('button', { name: 'Add a box' }).tap()
  await expect(prompt(page)).toHaveCount(0)
})
