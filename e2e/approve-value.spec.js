import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/** A proposed value is approved under the 3D view it is drawn in, from the word that says it waits (ADR-211 / #514). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const statuses = (page) => store(page, 'return s.context.docMeta && [s.context.variableStandings.v_camera_standoff, s.context.active]')
const bar = (page) => page.locator('[data-approval-bar]')

async function open(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_conflict')")
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, 's.callbacks.onContextExit?.()')
}

test('from awaiting approval to approved in one place, step by step, and Undo takes one step back — twice', async ({ page }) => {
  await open(page)
  for (let round = 0; round < 2; round++) {
    await page.getByRole('button', { name: 'Toggle outliner' }).tap()
    await page.getByRole('button', { name: 'Document', exact: true }).tap()
    await page.locator('[data-open-in-requirements="v_camera_standoff"]').tap()

    // The value, what it places, the answers and Approve, with no panel in between.
    await expect(bar(page)).toHaveAttribute('data-approval-bar', 'd_standoff')
    await expect(page.locator('[data-to-approve="v_camera_standoff"]')).toContainText('400 mm')
    await expect(page.locator('[data-trial-check]')).toBeInViewport()
    await expect(page.locator('[data-approve-who]')).toBeInViewport()
    expect(await statuses(page)).toEqual(['awaiting-approval', false])
    await page.waitForTimeout(700)
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-1.png' })
    await bar(page).locator('[data-show-tried="imaging_camera"]').first().tap()
    await expect.poll(() => page.evaluate(() => window.__easyExtrude.selectionState().activeName)).toBe('camera at the imaging pose')

    // The joint step waited for this one; it takes the bar next.
    // Who approves is asked, once for all the steps: the record names them, with the time and the condition (ADR-256).
    await page.locator('[data-approve-as="vision_engineer"]').tap()
    await page.locator('[data-approval-condition]').fill('After the lens is measured')
    if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: process.env.SHOT + '-who.png' }) }
    await expect(page.locator('[data-approve-value]')).toBeInViewport({ ratio: 1 })
    await page.locator('[data-approve-value]').tap()
    await expect(bar(page)).toHaveAttribute('data-approval-bar', 'd_cell_joint')
    await expect(page.locator('[data-to-approve]')).toHaveCount(2)
    if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: process.env.SHOT + '-2.png' }) }
    await store(page, 's.callbacks.onUndoClick()')
    await expect(bar(page)).toHaveAttribute('data-approval-bar', 'd_standoff')
    await page.locator('[data-approve-value]').tap()
    await page.locator('[data-approve-value="d_cell_joint"]').tap()
    await expect(bar(page)).toHaveCount(0)
    expect(await statuses(page)).toEqual(['resolved', false])
    await store(page, 's.callbacks.onUndoClick()')
    await store(page, 's.callbacks.onUndoClick()')
    await expect.poll(() => statuses(page)).toEqual(['awaiting-approval', false])
  }
})

test('All steps opens the Cluster tab, and the panel and the bar are never open together', async ({ page }) => {
  await open(page)
  await store(page, "s.callbacks.onOpenVariableInRequirements('v_camera_standoff')")
  await bar(page).getByRole('button', { name: 'All steps ▸' }).tap()
  await expect(bar(page)).toHaveCount(0)
  expect(await store(page, 'return [s.context.active, s.context.inspectorTab]')).toEqual([true, 'cluster'])
  await store(page, "s.callbacks.onOpenVariableInRequirements('v_camera_standoff')")
  await expect(bar(page)).toBeVisible()
  expect(await store(page, 'return s.context.active')).toBe(false)
  await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
  await expect(bar(page)).toHaveCount(0)
})

test('the record says who approved, when, on what condition; one more is added; an old one has no date', async ({ page }) => {
  await open(page)
  await store(page, "s.callbacks.onOpenVariableInRequirements('v_camera_standoff')")
  await page.locator('[data-approve-as="vision_engineer"]').tap()
  await page.locator('[data-approval-condition]').fill('After the lens is measured')
  await page.locator('[data-approve-value]').tap()
  await store(page, 's.callbacks.onContextNegotiate()')
  await page.locator('[data-floor-tabs]').getByRole('button', { name: /^Floor/ }).tap()
  const entry = page.locator('[data-approved="d_standoff"]')
  await entry.scrollIntoViewIfNeeded()
  await expect(entry.locator('[data-approval="ap_1"]')).toHaveText(/^vision_engineer · \d{4}-\d{2}-\d{2} \d{2}:\d{2}Condition: After the lens is measured$/)
  await entry.locator('[data-add-approval]').tap()
  await expect(entry.locator('[data-add-approval-now]')).toBeDisabled()
  await entry.getByLabel('Who approves').selectOption('robot_engineer')
  if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: process.env.SHOT + '-add.png' }) }
  await entry.locator('[data-add-approval-now]').tap()
  await expect(entry.locator('[data-approval]')).toHaveCount(2)
  await entry.scrollIntoViewIfNeeded()
  if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: process.env.SHOT + '-record.png' }) }
  await store(page, 's.callbacks.onUndoClick()')
  await expect(entry.locator('[data-approval]')).toHaveCount(1)
})
