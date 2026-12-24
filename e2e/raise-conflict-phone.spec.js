import { test, expect, devices } from '@playwright/test'

/** Raising a conflict by touch, on a phone's width (#483). Desktop half: `raise-conflict.spec.js`. */
test.use({ ...devices['Pixel 5'] })

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

test('from the empty Floor tab to a raised conflict by tapping', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await store(page, `return s.callbacks.onSelectTemplate('cell_simple')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, 'return s.callbacks.onContextNegotiate()')

  await page.locator('[data-floor-tabs]').getByRole('button', { name: /^Floor/ }).tap()
  await page.locator('[data-raise-from-matrix]').tap()
  const raise = page.locator('[data-raise-conflict="conflict_v_working_distance"]')
  await expect(raise).toBeInViewport()
  await page.getByLabel('Who raises it').selectOption({ index: 1 })
  await raise.tap()
  await page.locator('[data-raised-conflict="conflict_v_working_distance"]').tap()
  await expect(page.getByText('raised by', { exact: false })).toBeVisible()
})
