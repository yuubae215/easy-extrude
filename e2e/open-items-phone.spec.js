import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * What is left to resolve, on a phone (ADR-272, Issue #481): one word and one number in the
 * header, and behind it the kinds in words, each leading to where it is resolved.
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

test('the header says in words how much is unresolved, and each line leads to where it is resolved', async ({ page }) => {
  await boot(page)

  // ◌ — nothing checked yet. The tap opens the template gallery, which says what ◌ means.
  await page.getByRole('button', { name: 'Not checked yet — new project from a requirements template' }).tap()
  const unexamined = page.locator('[data-unexamined-legend]')
  await expect(unexamined).toContainText('◌')
  await expect(unexamined).toContainText('There is no requirements file yet')

  await store(page, `return s.callbacks.onSelectTemplate('cell_region')`)
  const count = page.getByRole('button', { name: /^Unresolved/ })
  await expect(count).toHaveText('Unresolved 7')
  await expect(count).not.toContainText(/[≈⚑◇]/)

  // The lines add up to the number, and a line with nothing in it is there but leads nowhere.
  const lines = page.locator('[data-open-items]').getByRole('button')
  await count.tap()
  await expect(lines).toContainText(['2 conflicts', '0 changes awaiting decision', '5 questions to answer'])
  await expect(lines.nth(1)).toHaveAttribute('aria-disabled', 'true')
  await expect(lines.nth(2)).toContainText('Who is responsible for a requirement: 4.')

  await lines.nth(2).tap()
  await expect(lines).toHaveCount(0)
  await expect.poll(() => store(page, 'return s.context.inspectorTab')).toBe('questions')
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()

  await count.tap()
  await lines.nth(0).tap()
  await expect.poll(() => store(page, 'return s.context.inspectorTab')).toBe('matrix')

  // Raised for a decision, a conflict is still counted once.
  await page.getByLabel('Who raises it').first().selectOption({ index: 1 })
  await page.getByRole('button', { name: 'Raise for a decision' }).first().tap()
  await expect.poll(() => store(page, 'return s.context.discovery.raised')).toBe(1)
  await expect(count).toHaveText('Unresolved 7')
  await count.tap()
  await expect(lines.nth(0)).toContainText('Raised for a decision: 1.')
})
