import { test, expect, devices } from '@playwright/test'

/**
 * The header counters' legend on a phone — Issue #481 (remainder).
 *
 * The header shows the discovery counters as glyphs only (`≈ ⚑ ◇`, or `◌` while
 * nothing is checked). Their meaning used to live in the button's `title` only,
 * and touch has no hover (PHILOSOPHY #13): a phone user saw three symbols and no
 * way to read them. Tapping the counters opens the requirements panel (or, while
 * nothing is checked, the template gallery), so that is where the legend is now
 * printed. This lane taps its way there and reads it as a user would.
 */

// Touch + a phone viewport. File-level: device options force their own worker.
test.use({ ...devices['Pixel 5'] })

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
}

test('tapping the counters shows what each glyph means, and ⓘ opens the explanation', async ({ page }) => {
  await boot(page)

  // ◌ — nothing checked yet. The tap opens the template gallery, which says what ◌ means.
  await page.getByRole('button', { name: 'Not checked yet — new project from a requirements template' }).tap()
  const unexamined = page.locator('[data-unexamined-legend]')
  await expect(unexamined).toContainText('◌')
  await expect(unexamined).toContainText('Not checked yet')
  await expect(unexamined).toContainText('There is no requirements file yet')

  await page.getByRole('button', { name: 'Robot Cell — Simple' }).tap()
  const replace = page.locator('button:text-is("Replace")')
  if (await replace.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false)) await replace.tap()
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()

  // Close the panel, then reach it the way the legend promises: by tapping the counters.
  await page.getByTitle('Close', { exact: true }).first().tap()
  await expect(page.getByText('Resolve conflicts', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Requirement counts — open the requirements panel' }).tap()

  const legend = page.locator('[data-counter-legend]')
  await expect(legend).toBeVisible()
  for (const label of ['conflicts', 'awaiting decision', 'no owner']) {
    await expect(legend.getByText(label, { exact: true })).toBeVisible()
  }

  // The explanation is one tap away — not behind a hover.
  await legend.getByRole('button', { name: 'What is no owner?' }).tap()
  await expect(legend.getByRole('note')).toBeVisible()
  await expect(legend.getByRole('note')).not.toBeEmpty()
})
