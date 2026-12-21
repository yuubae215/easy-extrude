import { test, expect, devices } from '@playwright/test'

/** The opening slider works with a finger on a phone — ADR-195 (Issue #518). */
test.use({ ...devices['Pixel 5'] })

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

test('on a phone the slider is reachable and a tap on its track sets the opening', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await store(page, "return s.callbacks.onSelectTemplate('cell_robotics')")
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
  await store(page, "s.actions.contextSetTab('questions')")

  const slider = page.locator('[data-against="workpiece"]').getByRole('slider')
  await slider.scrollIntoViewIfNeeded()
  await expect(slider).toBeInViewport()
  const box = await slider.boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(24)       // a finger-sized track
  // Tap near the right end of the track: the opening goes past the workpiece.
  await page.touchscreen.tap(box.x + box.width * 0.9, box.y + box.height / 2)
  await expect.poll(() => store(page, 'return s.context.quantityDraft?.value ?? 0')).toBeGreaterThan(40)
  await expect(page.locator('[data-opening-words]')).toContainText('wider than the workpiece')
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.openingPreviewState()?.inScene)).toBe(true)
})
