import { test, expect } from '@playwright/test'

/**
 * A new word is explained once, with a figure — Issue #481 (last item), ADR-188.
 *
 * The first time the requirements panel opens, the screen dims and a card shows a
 * figure (raise → decide → record), the word "Requirements panel" and its one line.
 * "Got it" closes it; opening the panel again — even after a reload — does not
 * show it again. Every other lane starts with the words seen (playwright.config.js);
 * this one starts with nothing seen.
 */

test.use({ storageState: { cookies: [], origins: [] } })

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
}

async function loadTemplate(page, name = 'Robot Cell — Simple') {
  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByText('From a requirements template (New Project)', { exact: true }).click()
  await page.getByRole('button', { name }).click()
}

test('the requirements panel is explained once with a figure, and not again after "Got it"', async ({ page }) => {
  await boot(page)
  await loadTemplate(page)

  const coach = page.getByRole('dialog', { name: 'Requirements panel' })
  await expect(coach).toBeVisible()
  await expect(coach.getByText('Where conflicts between requirements and proposed changes wait for a decision.')).toBeVisible()
  // The figure: the three steps, drawn.
  for (const step of ['raise', 'decide', 'record']) await expect(coach.locator('svg text').filter({ hasText: new RegExp(`^${step}$`) })).toHaveCount(1)
  // The popup holds the screen: the panel under it cannot be clicked through.
  await expect(page.locator('[data-term-coach]')).toBeVisible()

  await coach.getByRole('button', { name: 'Got it' }).click()
  await expect(coach).toHaveCount(0)
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()

  // Close and reopen the panel: no second explanation.
  await page.getByTitle('Close', { exact: true }).first().click()
  await page.getByRole('button', { name: 'Requirement counts — open the requirements panel' }).click()
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()
  await expect(page.locator('[data-term-coach]')).toHaveCount(0)

  // …nor after a reload: the word is remembered.
  await page.reload()
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await loadTemplate(page)
  const replace = page.locator('button:text-is("Replace")')
  if (await replace.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false)) await replace.click()
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()
  await expect(page.locator('[data-term-coach]')).toHaveCount(0)
})

test('each Context ▾ word has its own first time: Undecided ranges shows its own figure; Esc closes it', async ({ page }) => {
  await boot(page)
  // Undecided ranges needs a requirements file with region requirements.
  await loadTemplate(page, 'Robot Cell — Regions')
  await page.getByRole('dialog', { name: 'Requirements panel' }).getByRole('button', { name: 'Got it' }).click()
  await page.getByTitle('Close', { exact: true }).first().click()

  await page.getByRole('button', { name: /^Context/ }).click()
  await page.getByText('Undecided ranges', { exact: true }).click()
  const coach = page.getByRole('dialog', { name: 'Undecided ranges' })
  await expect(coach).toBeVisible()
  await expect(coach.locator('svg text', { hasText: 'may still go here' })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(coach).toHaveCount(0)
  // Esc closed the card only — the panel it explained is still open.
  await expect(page.getByText('Undecided ranges', { exact: true }).first()).toBeVisible()
})
