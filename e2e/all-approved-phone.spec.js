import { test, expect, devices } from '@playwright/test'

/** The next step after the last approval, by touch on a phone's width (#483). Desktop half: `all-approved.spec.js`. */
test.use({ ...devices['Pixel 5'] })

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

test('the next step is in reach of a finger and lands where it says', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await store(page, `return s.callbacks.onSelectTemplate('cell_region')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, 's.callbacks.onContextNegotiate()')
  await page.locator('[data-floor-tabs]').getByRole('button', { name: /^Cluster/ }).tap()
  await page.getByRole('button', { name: 'Approve · d_footprint' }).tap()
  await page.getByRole('button', { name: 'Approve · d_standoff' }).tap()

  const next = page.locator('[data-next-step]')
  await expect(next).toBeInViewport({ ratio: 1 })
  expect((await next.boundingBox()).height).toBeGreaterThanOrEqual(44)
  await next.tap()
  await expect.poll(() => store(page, 'return s.context.inspectorTab')).toBe('questions')
})
