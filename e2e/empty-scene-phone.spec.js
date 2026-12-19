import { test, expect, devices } from '@playwright/test'

/**
 * The empty-scene card on a phone (ADR-189 / Issue #482): the quest tour's card is
 * drawn only in the wide layout (Issue #497), so the empty scene does not offer a
 * tour nobody would see.
 */
test.use({ ...devices['Pixel 5'] })

const prompt = (page) => page.locator('[data-empty-scene-prompt]')

test('the tour is not offered where its card is not drawn; Add a box still works by tap', async ({ page }) => {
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
  await expect(prompt(page).getByRole('button')).toHaveText(['Add a box', 'Start from a layout template'])
  await prompt(page).getByRole('button', { name: 'Add a box' }).tap()
  await expect(prompt(page)).toHaveCount(0)
})
