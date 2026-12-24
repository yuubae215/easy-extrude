import { expect } from '@playwright/test'

/** Open every row of the left panel — they start closed (Issue #495). A no-op when none is. */
export async function expandAll(page) {
  // Pressed inside the page, a level at a time: a mouse click per row waits for frames,
  // about a second each where WebGL is drawn in software, and twelve rows ate the test's time.
  const closed = page.locator('[aria-label="Expand"]')
  await expect.poll(async () => {
    await closed.evaluateAll(els => els.forEach(e => e.click()))
    return closed.count()
  }).toBe(0)
}

/** Select the first robot by its own row — it may sit inside what it is fixed to. */
export async function selectRobotRow(page) {
  await expandAll(page)
  await page.locator('[data-row-mark="robot"]').first().locator('..').click()
}
