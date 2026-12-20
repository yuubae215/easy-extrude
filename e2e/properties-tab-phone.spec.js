import { test, expect, devices } from '@playwright/test'

// The narrow layout opens Properties from the header button; a tab on the edge
// would take width the small screen does not have (#492).
test.use({ ...devices['Pixel 5'] })

test('on a phone there is no edge tab; the header button opens Properties', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await expect(page.locator('[data-properties-tab]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect(page.locator('[data-properties-heading]')).toBeInViewport()
  await expect(page.locator('[data-properties-heading]')).toContainText('Properties')
  await page.locator('[data-properties-close]').tap()
  await expect(page.locator('[data-properties-heading]')).not.toBeInViewport()
})
