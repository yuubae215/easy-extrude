import { test, expect, devices } from '@playwright/test'

/**
 * The `Start` menu says what each way of starting gives you, and why a way is
 * closed, as soon as it opens — Issue #480.
 *
 * Both used to need a hover (the tooltip) or a failed press (the toast). The
 * sentences are read here without either, on a desktop and on a phone, and the
 * menu must stay inside the screen now that its rows are taller.
 *
 * What this cannot see: whether the sentences are understood. That is a person's call.
 */

const HEADINGS = ['Start a project', 'Learn how it works', 'Fill in the open requirements file']

async function boot(page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ }
  })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
}

/** The open menu can be read and pressed to its last row. */
async function expectReachable(page) {
  const { width, height } = page.viewportSize()
  const last = page.getByRole('button', { name: 'Collect the criteria (end users)', exact: true })
  await last.scrollIntoViewIfNeeded()
  await expect(async () => {
    const box = await last.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y + box.height).toBeLessThanOrEqual(height)
  }).toPass()
}

test('desktop: groups, what you get, and why a row is closed are all printed', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: /Start/ }).click()

  for (const h of HEADINGS) await expect(page.getByText(h, { exact: true })).toHaveCount(1)
  await expect(page.getByText(/^You get a 3D cell/)).toBeVisible()
  await expect(page.getByText(/^You get a requirements file/)).toBeVisible()
  await expect(page.getByText(/^No requirements file yet/)).toHaveCount(2)
  await expectReachable(page)
})

test('a requirements file opens the closed rows, and their reasons go away', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByRole('button', { name: 'From a layout template', exact: true }).click()
  await page.getByRole('button', { name: /Single-arm pick & place cell/ }).click()
  await expect(page.getByText('Single-arm pick & place cell')).toHaveCount(0)

  await page.getByRole('button', { name: /^Start/ }).first().click()
  await expect(page.getByRole('button', { name: 'Guided intake (wizard)', exact: true })).not.toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByText(/^No requirements file yet/)).toHaveCount(0)
})

test.describe('phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone SE']
  test.use(phone)

  test('the same words are printed inside the ⋯ menu, and the last row is reachable', async ({ page }) => {
    await boot(page)
    await page.getByRole('button', { name: 'More actions' }).tap()
    await page.getByRole('button', { name: 'Start', exact: true }).tap()

    for (const h of HEADINGS) await expect(page.getByText(h, { exact: true })).toHaveCount(1)
    await expect(page.getByText(/^You get a 3D cell/)).toBeVisible()
    const quest = page.getByRole('button', { name: 'Quest tour (5 quests)', exact: true })
    await expect(quest).not.toHaveAttribute('aria-disabled', 'true')
    const wizard = page.getByRole('button', { name: 'Guided intake (wizard)', exact: true })
    await expect(wizard).toHaveAttribute('aria-disabled', 'true')
    await expect(wizard).toHaveAccessibleDescription(/No requirements file yet/)
    await expectReachable(page)
  })
})
