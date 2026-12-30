import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/** A page left open while a newer version was deployed asks for a worker file that is gone (ADR-215). */
test.use({ ...devices['Pixel 5'] })

test('values are still tried together when the worker file is gone from the server', async ({ page }) => {
  // Without the worker the page itself works the answers out: 32 to 54 s on the runners, and the waits below add up to 90.
  test.setTimeout(150_000)
  await page.route(/manyTrial\.worker/, route => route.fulfill({ status: 404, contentType: 'text/html', body: 'gone' }))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")

  await expect(page.getByText('Part of this page could not be loaded')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 10 say yes', { timeout: 30_000 })
  await page.locator('[data-take-proposal]').tap()
  await expect(page.locator('[data-many-count]')).toHaveText('All 10 say yes', { timeout: 30_000 })
})
