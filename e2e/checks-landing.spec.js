import { test, expect } from '@playwright/test'
import { openRequirementsOnly } from './requirementsOnly.js'
import { store } from './uiStore.js'

/**
 * "Not clear" lands on what did not pass, and a template says what it puts in
 * 3D — ADR-194 D3 / D4 (yuki's phone run of #514, 2026-12-20).
 *
 * The failing checks and their reasons are drawn under the checks HUD; pressing
 * "Show what did not pass" there or in Properties opens that drawer, and a
 * blocked check's "Answer it" opens the Questions tab from any panel state. A
 * requirements-only file says so on its card and in the empty 3D view, and the
 * panel names the file as its card does.
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}

async function load(page, template) {
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
}

test('"Not clear" opens the failing checks with their reasons, from the HUD and from Properties', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_robotics')
  await expect(page.getByText(/1 failed · 1 blocked/)).toBeVisible()

  // From the HUD.
  await page.getByRole('button', { name: 'Show what did not pass' }).first().click()
  await expect(page.locator('[data-check-card="a_fence_clearance"]')).toBeVisible()
  await expect(page.getByText(/3 short/)).toBeVisible()
  // Its measurements are listed in the file, so it names no arm and no part: its name is shown, not a question with holes.
  await expect(page.locator('[data-check-card="a_fence_clearance"]')).toHaveText('a_fence_clearance (touches nothing)')
  // No internal words in the drawer's sentence.
  await expect(page.getByText(/Acceptance verdicts|operands/)).toHaveCount(0)

  // From Properties, with the drawer closed again.
  await page.getByText(/1 failed · 1 blocked/).click()
  await expect(page.locator('[data-check-card="a_fence_clearance"]')).toHaveCount(0)
  await page.getByText('Workpiece', { exact: true }).first().click()
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
  const inProperties = page.getByRole('button', { name: 'Show what did not pass' })
  await inProperties.last().click()
  await expect(page.locator('[data-check-card="a_fence_clearance"]')).toBeVisible()
})

test('a blocked check is one press from its question — with the panel closed or on another tab', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_robotics')
  await store(page, 's.callbacks.onContextExit()')
  await expect.poll(() => store(page, 'return s.context.mode')).toBe(null)
  // With the panel closed the drawer still lists the verdicts — it used to say
  // "declares no checks" under "Not clear" (the list was blanked on close).
  await page.getByRole('button', { name: 'Show what did not pass' }).first().click()
  await expect(page.getByText('This requirements file declares no checks.')).toHaveCount(0)

  await page.locator('[data-answer-blocking="a_gripper_env"]').click()
  await expect.poll(() => store(page, 'return [s.context.mode, s.context.inspectorTab]')).toEqual(['negotiate', 'questions'])

  await store(page, "s.actions.contextSetTab('matrix')")
  await page.locator('[data-answer-blocking="a_gripper_env"]').click()
  await expect.poll(() => store(page, 'return s.context.inspectorTab')).toBe('questions')
})

test('from the regions view, "Answer it" leaves it and lands on Questions (PR #519 review)', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_region')
  await store(page, 's.callbacks.onContextExit()')
  await store(page, 's.callbacks.onContextRegionGhost()')
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('ghost')
  await store(page, "s.callbacks.onOpenRequirementsTab('questions')")
  await expect.poll(() => store(page, 'return [s.context.mode, s.context.inspectorTab]')).toEqual(['negotiate', 'questions'])
})

test('each template card says what it puts in 3D, and an empty view says why', async ({ page }) => {
  await boot(page)
  await openRequirementsOnly(page)
  await expect.poll(() => store(page, 'return s.context.docMeta?.layoutCount')).toBe(0)
  await expect(page.locator('[data-no-layout-note]')).toContainText('Nothing to show in 3D')

  await store(page, 's.callbacks.onOpenTemplateGallery()')
  await expect(page.locator('[data-layout-words="1"]').first()).toHaveText('3D: 1 thing to show')
  await expect(page.locator('[data-layout-words="8"]').first()).toHaveText('3D: 8 things to show')
  await page.getByRole('button', { name: 'Robot Cell — Simple' }).click()
  await expect.poll(() => store(page, 'return s.context.docMeta?.layoutCount')).toBe(1)
  await expect(page.locator('[data-no-layout-note]')).toHaveCount(0)
  // The panel names the file as its card did — no ADR numbers.
  await expect(page.locator('[data-floor-doc-name]')).toHaveText('Robot Cell — Simple')

  // A file with a layout does not get the note.
  await load(page, 'cell_conflict')
  await expect.poll(() => store(page, 'return s.context.docMeta?.layoutCount')).toBe(7)
  await expect(page.locator('[data-no-layout-note]')).toHaveCount(0)
})
