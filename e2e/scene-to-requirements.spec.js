import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * Between the 3D view and the requirements, desktop width — #499 / ADR-201.
 * Phone half: `scene-to-requirements-phone.spec.js`.
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}

const load = async (page, id) => {
  await store(page, `s.callbacks.onSelectTemplate('${id}')`)
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
}
/** The single-arm cell: a robot and several boxes in a file with no checks, nothing selected. */
const loadCell = async (page) => {
  await store(page, "s.callbacks.onSelectLayoutTemplate('pick_place')")
  await expect.poll(() => store(page, "return s.outlinerItems.some(i => i.name === 'Workpiece 1')")).toBe(true)
}
const names = (page) => store(page, "return s.outlinerItems.filter(i => i.type === 'cuboid').map(i => i.name)")

test('requirements start from the scene on screen: the boxes stay, a check is added on one, one undo each', async ({ page }) => {
  await boot(page)
  const before = await names(page)
  expect(before.length).toBeGreaterThan(0)

  // Both ways to start are offered; the one that keeps the scene is first.
  await expect(page.locator('[data-checks-hud]').getByRole('button', { name: 'New project from a requirements template' })).toBeVisible()
  await page.locator('[data-checks-hud]').getByRole('button', { name: 'Write requirements for this scene' }).click()
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('none-declared')
  expect(await names(page)).toEqual(before)
  await expect(page.getByText(/Started the requirements with the \d+ things? on the screen\./)).toBeVisible()

  // Opening the requirements panel does not cover the scene with the input form (Overall).
  await store(page, 's.callbacks.onContextNegotiate()')
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
  expect(await store(page, 'return s.docIntake')).toBe(null)
  // The form is one press away, where the unanswerable question is.
  await store(page, "s.callbacks.onOpenRequirementsTab('questions')")
  await page.getByRole('button', { name: 'Add people and requirements' }).click()
  await expect.poll(() => store(page, 'return s.docIntake?.tab')).toBe('wizard')
  await store(page, 's.callbacks.onCloseDocIntake()')
  await store(page, 's.callbacks.onContextExit()')

  await page.keyboard.press('Control+z')
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('unexamined')
  expect(await names(page)).toEqual(before)
})

test('"Add a check" asks which part, then lands on that part’s checks', async ({ page }) => {
  await boot(page)
  await loadCell(page)
  await expect(page.locator('[data-checks-hud]')).toContainText('No checks yet')
  const add = page.locator('[data-checks-hud]').getByRole('button', { name: 'Add a check' })

  await add.click()
  const picker = page.locator('[data-check-part-picker]')
  await expect(picker).toBeVisible()
  await add.click()                       // pressed again, the list closes
  await expect(picker).toHaveCount(0)
  await add.click()
  await picker.getByRole('button', { name: 'Workpiece 1' }).click()

  // Properties opens on the offers themselves, even with the group folded before.
  const offer = page.locator('[data-sensing-row] button').first()
  await expect(offer).toBeInViewport()
  await expect(picker).toHaveCount(0)
  // The way to the offers is not repeated under the offers.
  await expect(page.locator('[data-properties-group="checks"]').getByRole('button', { name: 'Add a check' })).toHaveCount(0)
  await offer.click()
  await expect(page.locator('[data-sensing-verdict]').first()).toBeVisible()
  await expect.poll(() => store(page, 'return (s.context.checks ?? []).length')).toBe(1)
})

test('a resolution step says what its value places in 3D, and what the checks answer', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_conflict')
  await store(page, "s.callbacks.onOpenRequirementsTab('cluster')")
  const joint = page.locator('[data-placed="2"]')
  await expect(joint).toContainText('This value places:')
  await expect(joint.locator('[data-placed-check="pass"]')).toContainText('Can “robot_base” reach “workpiece”?')

  await joint.getByRole('button', { name: 'Robot pedestal' }).click()
  await expect.poll(() => store(page, 'return s.outlinerItems.find(i => i.id === s.outlinerActiveId)?.name')).toBe('Robot pedestal')
  // The step stays: a second name, and the approval, are still where they were.
  await expect(joint).toBeVisible()
  await joint.getByRole('button', { name: 'robot_base' }).click()
  await expect.poll(() => store(page, 'return s.outlinerItems.find(i => i.id === s.outlinerActiveId)?.name')).not.toBe('Robot pedestal')
  await expect(joint).toBeVisible()

  // Why has the answer for it, and does not call a proposal settled.
  await page.getByRole('button', { name: /^Why/ }).click()
  await expect(page.getByText(/is proposed and waits for approval/)).toBeVisible()
  await expect(page.locator('[data-why-gap="proposed"]').first()).toBeVisible()
})
