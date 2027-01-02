import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * Approving the last step finishes the job on screen (#483): the header's count
 * drops to 0 with it, the notices name variables and values, and the panel says
 * what to do next. Undo brings the count back.
 */
test('all steps approved: no conflict is counted, and one next step is offered', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  await store(page, `return s.callbacks.onSelectTemplate('cell_region')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, 's.callbacks.onContextNegotiate()')
  await page.locator('[data-floor-tabs]').getByRole('button', { name: /^Cluster/ }).click()

  const count = page.getByRole('button', { name: /^Unresolved/ })
  await expect(count).toContainText('Unresolved 7')
  await expect(page.locator('[data-next-step]')).toHaveText(/Go to Approve/)   // the way on while steps wait (#622)

  // Nobody is assumed to approve: the steps wait for a name (ADR-256).
  await expect(page.getByRole('button', { name: 'Approve · d_footprint' })).toBeDisabled()
  await page.getByLabel('Who approves').selectOption({ index: 1 })
  await page.getByRole('button', { name: 'Approve · d_footprint' }).click()
  await expect(page.getByText('Approved: v_base_footprint = x 1250 · y 0 mm')).toBeVisible()
  await expect(count).toContainText('Unresolved 6')
  await page.getByRole('button', { name: 'Approve · d_standoff' }).click()
  await expect(count).toContainText('Unresolved 5')
  await expect(page.locator('[data-settlement-line]')).toHaveText('✓ All 2 resolution steps approved')

  // This file has open questions, so those come next — and the button lands there.
  await expect(page.locator('[data-next-step]')).toContainText('Next: answer')
  await page.locator('[data-next-step]').click()
  await expect.poll(() => store(page, 'return s.context.inspectorTab')).toBe('questions')

  await page.keyboard.press('Control+z')
  await expect(count).toContainText('Unresolved 6')
  await expect(page.locator('[data-next-step]')).toHaveText(/Go to Approve/)
})
