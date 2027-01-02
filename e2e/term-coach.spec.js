import { test, expect } from '@playwright/test'

/**
 * A new word is explained once, on the real screen — Issue #481 (last item), ADR-188.
 *
 * The first time the requirements panel opens, the screen dims except the panel
 * itself, and a card beside it says "Requirements panel" and its one line.
 * "Got it" closes it; opening the panel again — even after a reload — does not
 * show it again. Every other lane starts with the words seen (playwright.config.js);
 * this one starts with nothing seen.
 */

test.use({ storageState: { cookies: [], origins: [] } })

const box = (loc) => loc.boundingBox()
/** a contains b, give or take the light's padding. */
function contains(a, b, slack = 12) {
  return a.x <= b.x + slack && a.y <= b.y + slack &&
    a.x + a.width >= b.x + b.width - slack && a.y + a.height >= b.y + b.height - slack
}
function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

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

test('the requirements panel is lit up and explained once, and not again after "Got it"', async ({ page }) => {
  await boot(page)
  await loadTemplate(page)

  const coach = page.getByRole('dialog', { name: 'Requirements panel' })
  await expect(coach).toBeVisible()
  await expect(coach.getByText('Where conflicts between requirements and proposed changes wait for a decision.')).toBeVisible()
  // The light is on the real panel, and the card stands beside it, not over it.
  const light = page.locator('[data-coach-light="panel"]')
  await expect(light).toBeVisible()
  const [lit, panel, card] = [await box(light), await box(page.locator('[data-coach-target="panel"]')), await box(coach)]
  expect(contains(lit, panel), `light ${JSON.stringify(lit)} covers the panel ${JSON.stringify(panel)}`).toBe(true)
  expect(overlaps(card, lit), 'the card does not hide what it explains').toBe(false)
  // The popup holds the screen: the panel under it cannot be clicked through.
  await expect(page.locator('[data-term-coach]')).toBeVisible()

  await coach.getByRole('button', { name: 'Got it' }).click()
  await expect(coach).toHaveCount(0)
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()

  // Close and reopen the panel: no second explanation.
  await page.getByTitle('Close', { exact: true }).first().click()
  await page.getByRole('button', { name: /^Unresolved/ }).click()
  await page.locator('[data-open-items]').getByRole('button', { name: /conflict/ }).click()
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

test('each Context ▾ word has its own first time: Undecided ranges lights the ranges in 3D; Esc closes it', async ({ page }) => {
  await boot(page)
  // Undecided ranges needs a requirements file with region requirements.
  await loadTemplate(page, 'Robot Cell — Regions')
  await page.getByRole('dialog', { name: 'Requirements panel' }).getByRole('button', { name: 'Got it' }).click()
  await page.getByTitle('Close', { exact: true }).first().click()

  await page.getByRole('button', { name: /^Context/ }).click()
  await page.getByText('Undecided ranges', { exact: true }).click()
  const coach = page.getByRole('dialog', { name: 'Undecided ranges' })
  await expect(coach).toBeVisible()
  // The light is on the ranges in the 3D view — above the panel, inside the canvas.
  const light = page.locator('[data-coach-light="regions"]')
  await expect(light).toBeVisible()
  const [lit, canvas, panel, card] = [
    await box(light), await box(page.locator('#canvas-container canvas')),
    await box(page.locator('[data-coach-target="panel"]')), await box(coach),
  ]
  expect(contains(canvas, lit), 'the ranges are lit where the 3D view draws them').toBe(true)
  expect(lit.y < panel.y, 'the light is in the 3D view, not on the panel').toBe(true)
  expect(overlaps(card, lit), 'the card does not hide what it explains').toBe(false)
  // The card says aria-modal: Tab and Shift+Tab stay on its one control, and do
  // nothing behind it (Tab is otherwise the app's Object ⇄ Edit key).
  const gotIt = coach.getByRole('button', { name: 'Got it' })
  const modeBefore = await page.getByText(/^(Object|Edit) Mode$/).first().textContent()
  await expect(gotIt).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(gotIt).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(gotIt).toBeFocused()
  await expect(page.getByText(/^(Object|Edit) Mode$/).first()).toHaveText(modeBefore)
  await page.keyboard.press('Escape')
  await expect(coach).toHaveCount(0)
  // Esc closed the card only — the panel it explained is still open.
  await expect(page.getByText('Undecided ranges', { exact: true }).first()).toBeVisible()
})
