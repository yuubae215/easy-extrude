import { test, expect, devices } from '@playwright/test'

/**
 * On a phone the row's ✕ was transparent but still took a tap (Issue #495): a tap
 * near a row's right end deleted the object unseen. Now the row has no ✕, the eye
 * can be seen, and Delete is the object toolbar's.
 */
test.use({ ...devices['Pixel 5'] })

test('a tap at a row\'s end deletes nothing; the toolbar deletes, and Undo restores', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  const row = page.locator('[data-row-mark="cuboid"]').first().locator('..')
  await expect(row).toBeInViewport()
  await expect(row.getByLabel('Delete')).toHaveCount(0)
  await expect(row.getByLabel('Hide')).toHaveCSS('opacity', '1')
  // A finger's size, and it works.
  const eye = await row.getByLabel('Hide').boundingBox()
  expect(Math.min(eye.width, eye.height)).toBeGreaterThanOrEqual(44)
  await page.touchscreen.tap(eye.x + 4, eye.y + eye.height - 4)
  await expect(row.getByLabel('Show')).toHaveCount(1)
  await row.getByLabel('Show').tap()
  await expect(row.getByLabel('Hide')).toHaveCount(1)

  // Where the ✕ used to be: the last few pixels of the row (the eye's square now).
  const box = await row.boundingBox()
  await page.touchscreen.tap(box.x + box.width - 3, box.y + box.height / 2)
  await expect(page.locator('[data-row-mark="cuboid"]')).toHaveCount(1)

  await page.touchscreen.tap(380, 300)   // the backdrop closes the drawer
  const del = page.getByRole('button', { name: 'Delete' })
  await del.tap()
  await expect(page.locator('[data-row-mark="cuboid"]')).toHaveCount(0)
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).filter({ hasText: 'Undo' })
  await expect(undo).toBeInViewport()
  expect((await undo.boundingBox()).height).toBeGreaterThanOrEqual(44)
  await undo.tap()
  await expect(page.locator('[data-row-mark="cuboid"]')).toHaveCount(1)
})
