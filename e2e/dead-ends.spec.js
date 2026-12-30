import { test, expect } from '@playwright/test'
import { store, settled } from './uiStore.js'

/**
 * The panels lead to each other — #514's automatic half (#483 / ADR-193).
 *
 * A variable reads the same in the Document tab, Properties and the Matrix; a
 * variable with something to decide is one press from its Matrix row, from the
 * Document tab or from Properties, whether the requirements panel is closed or
 * open on another tab; and approving changes all three where they stand.
 * The phone's half is `dead-ends-phone.spec.js`.
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}


async function load(page, template) {
  await settled(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
}

async function documentTab(page) {
  await page.getByRole('button', { name: 'Document', exact: true }).click()
}

async function openProperties(page) {
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
}

const matrixBadge = (page) => page.getByRole('button', { name: /^Matrix/ }).locator('span')

test('a variable reads the same in the Document tab, Properties and the Matrix', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_conflict')
  await documentTab(page)

  // The Document tab says where each variable stands, and how many are open.
  const row = page.locator('[data-variable-row="v_camera_standoff"]')
  await expect(row).toHaveAttribute('data-variable-standing', 'awaiting-approval')
  await expect(row).toContainText('awaiting approval')
  const open = await page.locator('[data-variables-open]').getAttribute('data-variables-open')
  expect(Number(open)).toBeGreaterThan(0)

  await row.click()
  await openProperties(page)
  await expect(page.locator('[data-npanel-standing="awaiting-approval"]')).toContainText('◐ awaiting approval — d_standoff')

  // The Matrix: the whole ref (no `v_` dropped), the same word, the same count.
  // A value that waits for approval goes to the bar under the 3D view first (ADR-211); the panel is its `All steps`.
  await page.locator('[data-resolve-conflict="v_camera_standoff"]').click()
  await page.locator('[data-approval-bar]').getByRole('button', { name: 'All steps ▸' }).click()
  await store(page, `s.actions.contextSetTab('matrix')`)
  const header = page.locator('[data-variable-header="v_camera_standoff"]')
  await expect(header).toHaveText('v_camera_standoff')
  await expect(page.getByText('◐ awaiting approval', { exact: false }).last()).toBeVisible()
  await expect(matrixBadge(page)).toHaveText(open)
  // The top line counts steps (clusters too) and says so; the variable count it
  // adds is the Document tab's, word for word (PR #517 review).
  const docWords = await page.locator('[data-variables-open]').innerText()
  await expect(page.locator('[data-settlement-line]')).toContainText('resolution steps')
  await expect(page.locator('[data-settlement-line]')).toContainText(docWords.replace(/^·\s*/, '').trim())
})

test('Resolve lands on the variable\'s Matrix row — from closed, and from another tab', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_simple')
  await documentTab(page)

  // From the Document tab's mark, with the requirements panel closed.
  await expect(page.locator('[data-variable-row="v_working_distance"]')).toHaveAttribute('data-variable-standing', 'in-conflict')
  await page.locator('[data-open-in-requirements="v_working_distance"]').click()
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
  await expect.poll(() => store(page, 'return s.context.inspectorTab')).toBe('matrix')
  expect(await store(page, 'return s.selection')).toEqual({ kind: 'variables', members: ['v_working_distance'] })
  await expect(page.locator('[data-variable-header="v_working_distance"]')).toBeInViewport()

  // The panel already open on another tab: Resolve still lands (it did nothing before).
  await store(page, `s.actions.contextSetTab('cluster')`)
  await openProperties(page)
  await page.locator('[data-resolve-conflict="v_working_distance"]').click()
  await expect.poll(() => store(page, 'return s.context.inspectorTab')).toBe('matrix')
  await expect(page.locator('[data-variable-header="v_working_distance"]')).toBeInViewport()
  // Pressing it again keeps the variable selected (it is not a toggle).
  await page.locator('[data-resolve-conflict="v_working_distance"]').click()
  expect(await store(page, 'return s.selection')).toEqual({ kind: 'variables', members: ['v_working_distance'] })
})

test('approving changes the standing in all three panels, and Properties says nothing is left', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_conflict')
  await documentTab(page)
  const before = Number(await page.locator('[data-variables-open]').getAttribute('data-variables-open'))

  await page.locator('[data-variable-row="v_camera_standoff"]').click()
  await page.locator('[data-open-in-requirements="v_camera_standoff"]').click()
  await openProperties(page)
  await page.locator('[data-approve-as="vision_engineer"]').click()
  await page.locator('[data-approve-value="d_standoff"]').click()

  await expect(page.locator('[data-variable-row="v_camera_standoff"]')).toHaveAttribute('data-variable-standing', 'resolved')
  await expect(page.locator('[data-variable-row="v_camera_standoff"] [data-open-in-requirements]')).toHaveCount(0)
  await expect(page.locator('[data-variables-open]')).toHaveAttribute('data-variables-open', String(before - 1))
  await expect(page.locator('[data-nothing-to-decide]')).toBeVisible()
  await expect(page.locator('[data-resolve-conflict="v_camera_standoff"]')).toHaveCount(0)
  // The Matrix badge and the Document tab count the same thing.
  await store(page, 's.callbacks.onContextNegotiate()')
  if (before - 1 > 0) await expect(matrixBadge(page)).toHaveText(String(before - 1))
  else await expect(matrixBadge(page)).toHaveCount(0)
})

test('a variable selected in the Matrix is named by the closed panel\'s tab', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_conflict')
  await settled(page, `return s.callbacks.onContextNegotiate()`)
  await store(page, `s.actions.contextSetTab('matrix')`)   // this file opens on Questions
  await page.locator('[data-variable-header="v_camera_standoff"]').click()
  await expect(page.locator('[data-properties-tab]')).toContainText('v_camera_standoff')
})
