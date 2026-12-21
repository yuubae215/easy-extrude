import { test, expect } from '@playwright/test'

/**
 * Decide the gripper opening against the workpiece — ADR-195 (Issue #518).
 *
 * Robotics Checks declares that the gripper's stroke is read against the
 * workpiece across its y side. The question card offers a slider; moving it
 * draws two jaws on either side of the workpiece in 3D and says how the opening
 * compares. Nothing is written until Answer; answering unblocks a_gripper_env.
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

const preview = page => page.evaluate(() => window.__easyExtrude.openingPreviewState())

test('the slider draws the jaws against the workpiece, and Answer unblocks the check', async ({ page }) => {
  await boot(page)
  await store(page, "return s.callbacks.onSelectTemplate('cell_robotics')")
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
  await store(page, "s.actions.contextSetTab('questions')")

  const card = page.locator('[data-against="workpiece"]')
  await expect(card).toContainText('Workpiece is 40 mm across (y)')
  expect(await preview(page)).toBe(null)          // nothing drawn before the slider moves

  const slider = card.getByRole('slider')
  await slider.fill('32')
  await expect(card.locator('[data-opening-words]')).toHaveText(/8 mm narrower: it cannot open around the workpiece/)
  await expect.poll(() => preview(page)).toEqual({ questionRef: 'oq_unknown_f_gripper_stroke', opening: 32, inScene: true })

  await slider.fill('52')
  await expect(card.locator('[data-opening-words]')).toHaveText('Opening 52 mm — 12 mm wider than the workpiece')
  await expect.poll(() => preview(page).then(p => p?.opening)).toBe(52)
  // A draft is not an answer: the file still says unknown.
  await expect(page.getByText(/1 failed · 1 blocked/)).toBeVisible()

  await card.getByRole('button', { name: 'Answer' }).click()
  await expect.poll(() => store(page, "return s.context.form.some(q => q.ref === 'oq_unknown_f_gripper_stroke')")).toBe(false)
  await expect.poll(() => preview(page)).toBe(null)                 // the jaws went with the question
  await expect.poll(() => store(page, 'return s.context.quantityDraft')).toBe(null)
  await expect(page.getByText(/1 blocked/)).toHaveCount(0)          // a_gripper_env is judged now
})

test('closing the panel ends the draft and takes the jaws away', async ({ page }) => {
  await boot(page)
  await store(page, "return s.callbacks.onSelectTemplate('cell_robotics')")
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
  await store(page, "s.actions.contextSetTab('questions')")
  await page.locator('[data-against="workpiece"]').getByRole('slider').fill('60')
  await expect.poll(() => preview(page).then(p => p?.opening)).toBe(60)
  await store(page, 's.callbacks.onContextExit()')
  await expect.poll(() => preview(page)).toBe(null)
  expect(await store(page, 'return s.context.quantityDraft')).toBe(null)
})
