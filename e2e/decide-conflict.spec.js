import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * `Decide` on the Floor tab resolves the conflict itself (ADR-199, #483): with a
 * Decision already proposed, and with none — then the value and the reason are
 * written there. Phone half: `decide-conflict-phone.spec.js`.
 */

async function negotiate(page, template) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, `return s.callbacks.onContextNegotiate()`)
  await expect(page.locator('[data-floor-tabs]')).toBeVisible()
}

/** Every requirement is owned by its author. How the answers are typed is the Questions tab's own test. */
async function declareOwners(page) {
  for (;;) {
    const left = await store(page, `const q = s.context.form.find(q => q.answerKind === 'owner'); if (!q) return 0
      const r = s.context.requirements.find(r => r.ref === q.target)
      s.callbacks.onAnswerQuestion(q.ref, q, { owner: r.by })
      return s.context.form.filter(q => q.answerKind === 'owner').length`)
    if (left === 0) break
    await expect.poll(() => store(page, `return s.context.form.filter(q => q.answerKind === 'owner').length`)).toBeLessThan(left)
  }
}

const tab = (page, name) => page.locator('[data-floor-tabs]').getByRole('button', { name: new RegExp(`^${name}`) })
const resolutionOf = (page, ref) => store(page, `return s.context.resolutionOrder.find(o => o.ref === '${ref}').resolution`)

async function raise(page, conflict, by) {
  await tab(page, 'Floor').click()
  await page.getByTitle(`Approve as ${by}`).click()
  await tab(page, 'Matrix').click()
  await page.locator(`[data-raise-conflict="${conflict}"]`).click()
  await page.locator(`[data-raised-conflict="${conflict}"]`).click()
}

test('a proposed decision: Decide approves it, and one undo takes both back', async ({ page }) => {
  const CONFLICT = 'conflict_v_camera_standoff'
  await negotiate(page, 'cell_region')
  await declareOwners(page)
  await raise(page, CONFLICT, 'robot_engineer')

  // What is being decided, and who gives something up, is on the row before the button is pressed.
  await expect(page.locator('[data-decision-on-table]')).toContainText('v_camera_standoff = 400 mm')
  await expect(page.locator('[data-range-of="r_cam_resolution"]')).toContainText('✕ outside')
  await expect(page.locator('[data-range-of="r_wrist_singularity"]')).toContainText('✓ inside')
  const decide = page.locator(`[data-decide="${CONFLICT}"]`)
  await expect(decide).toBeDisabled()

  await page.getByTitle('Approve as vision_engineer').click()
  await decide.click()
  await expect(page.getByText('Decided: v_camera_standoff = 400 mm')).toBeVisible()
  await expect(page.locator(`[data-decided-value="${CONFLICT}"]`)).toContainText('v_camera_standoff = 400 mm')
  expect(await resolutionOf(page, CONFLICT)).toBe('resolved')
  await expect(page.getByRole('button', { name: /^Requirement counts/ })).toContainText('≈1')

  await page.keyboard.press('Control+z')
  await expect(decide).toBeVisible()
  expect(await resolutionOf(page, CONFLICT)).toBe('proposed')
})

test('no decision yet: the value and the reason are written on the Floor tab', async ({ page }) => {
  const CONFLICT = 'conflict_v_working_distance'
  await negotiate(page, 'cell_simple')
  const [a, b] = await store(page, `return s.context.conflicts[0].between.map(r => s.context.requirements.find(q => q.ref === r).by)`)
  await raise(page, CONFLICT, a)

  // Nobody owns the requirements yet: the row asks who does, and assumes nobody.
  const decide = page.locator(`[data-decide="${CONFLICT}"]`)
  await expect(decide).toBeDisabled()
  await page.getByLabel('Owner of r_resolution').selectOption('vision_engineer')
  await page.getByLabel('Owner of r_wd_floor').selectOption('robot_engineer')
  await expect(page.locator('[data-declare-owners]')).toHaveCount(0)
  await page.getByTitle(`Approve as ${b}`).click()

  // Neither half alone is enough.
  await expect(decide).toBeDisabled()
  await page.getByLabel('Value to decide').fill('500')
  await expect(page.locator('[data-range-of="r_resolution"]')).toContainText('resolution would be 7 px/mm — needs at least 10')
  await expect(decide).toBeDisabled()
  await page.getByLabel('Reason for the decision').fill('A longer lens keeps the resolution')
  await decide.click()

  await expect(page.locator(`[data-decided-value="${CONFLICT}"]`)).toContainText('v_working_distance = 500 mm')
  await expect(page.locator(`[data-decided-value="${CONFLICT}"]`)).toContainText('A longer lens')
  expect(await resolutionOf(page, CONFLICT)).toBe('resolved')
  await tab(page, 'Matrix').click()
  await expect(page.locator(`[data-raise-conflict="${CONFLICT}"]`)).toHaveCount(0)
  await expect(page.locator('[data-settlement-line]')).toContainText('✓')
})

test('a region decision reads per axis before it is decided', async ({ page }) => {
  const CONFLICT = 'conflict_v_base_footprint'
  await negotiate(page, 'cell_region')
  await declareOwners(page)
  await raise(page, CONFLICT, 'mech_engineer')
  await expect(page.locator('[data-decision-on-table]')).toContainText('x 1250 · y 0 mm')
  await expect(page.locator('[data-range-picture="x"] [data-range-of="r_mech_footprint"]')).toContainText('✕ outside')
  await expect(page.locator('[data-range-picture="y"] [data-range-of="r_mech_footprint"]')).toContainText('✓ inside')
})

test('a typed value is shown in 3D, twice, and leaves nothing behind until it is decided (ADR-206)', async ({ page }) => {
  const CONFLICT = 'conflict_v_working_distance'
  await negotiate(page, 'cell_simple')
  await declareOwners(page)
  await raise(page, CONFLICT, 'vision_engineer')
  const label = page.locator('[data-trial-label]')
  const value = page.getByLabel('Value to decide')
  const things = () => store(page, 'return s.outlinerItems.map(i => i.name)')
  const before = await things()

  for (let round = 0; round < 2; round++) {
    await value.fill('120')
    await expect(label).toHaveText('v_working_distance = 120 mm')
    await expect(page.locator('[data-trial-check="fail"]')).toContainText('If 120 mm')
    await value.fill('380')
    await expect(label).toHaveText('v_working_distance = 380 mm')
    await expect(page.locator('[data-trial-check="pass"]')).toContainText('If 380 mm')
    // Only shown: the scene and the file's own checks are as they were.
    expect(await things()).toEqual(before)
    expect(await store(page, `return s.context.checks.map(c => c.status)`)).toEqual(['blocked'])
    if (process.env.SHOT && round === 0) { await page.waitForTimeout(700); await page.screenshot({ path: process.env.SHOT + '-d.png' }) }
    // Leaving the tab without deciding takes it away.
    await tab(page, 'Matrix').click()
    await expect(label).toHaveCount(0)
    await tab(page, 'Floor').click()
    await expect(page.locator('[data-trial-in-3d]')).toContainText('Enter a value')
  }

  await value.fill('380')
  await page.getByTitle('Approve as robot_engineer').click()
  await page.getByLabel('Reason for the decision').fill('Both can live with it')
  await page.locator(`[data-decide="${CONFLICT}"]`).click()
  await expect.poll(things).toContain('Camera')
  await expect(label).toHaveCount(0)
  await expect.poll(() => store(page, `return s.context.checks.map(c => c.status)`)).toEqual(['pass'])

  await page.keyboard.press('Control+z')
  await expect.poll(things).toEqual(before)
  await expect.poll(() => store(page, `return s.context.checks.map(c => c.status)`)).toEqual(['blocked'])
})
