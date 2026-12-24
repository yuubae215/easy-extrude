import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'
import { selectRobotRow } from './outlinerRows.js'

/**
 * Issue #498 — how much a panel says at once, and icons without words.
 *
 * Asked of the shipped pick-and-place cell, whose 20 things made the robot's
 * dropdowns the longest text in the panel and pushed two of them past its edge.
 *
 * Misses: whether a person finds the folded declarations, and a phone whose
 * system font is enlarged.
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
}

const group = (page, id) => page.locator(`[data-properties-group="${id}"]`)

async function openRobot(page) {
  await store(page, `s.callbacks.onSelectLayoutTemplate('pick_place')`)
  await expect.poll(() => store(page, `return s.outlinerItems.some(i => i.name === 'robot_base')`)).toBe(true)
  await selectRobotRow(page)
  if (!(await store(page, 'return s.nPanelVisible'))) await store(page, 's.callbacks.onNPanelToggle()')
  await expect(group(page, 'shape')).toBeVisible()
}

/** Controls of the panel that reach past its right edge. */
const pastTheEdge = (page) => page.evaluate(() => {
  const groups = [...document.querySelectorAll('[data-properties-group]')]
  const right = groups[0].getBoundingClientRect().right
  return groups.flatMap(g => [...g.querySelectorAll('button, select, input')])
    .filter(e => e.getBoundingClientRect().right > right + 1).map(e => e.dataset.testid ?? e.textContent)
})

test('a robot reads in the same four groups as a box, and its long lists are searched, twice', async ({ page }) => {
  await boot(page)
  await openRobot(page)
  expect(await page.locator('[data-properties-group]').evaluateAll(els => els.map(e => e.dataset.propertiesGroup)))
    .toEqual(['shape', 'checks', 'relations', 'declarations'])
  await expect(group(page, 'declarations')).toHaveAttribute('data-open', 'false')
  await expect(group(page, 'declarations').getByRole('button')).toContainText('arm model')

  await group(page, 'declarations').getByRole('button').first().click()
  expect(await pastTheEdge(page)).toEqual([])

  // Two transfers, so the second choice is made on a form the first one left behind.
  const picker = page.getByTestId('npanel-picker')
  for (const [n, to] of [[1, 'Output tray'], [2, 'Workbench']]) {
    await page.getByTestId('robot-transfer-from').click()
    await picker.getByRole('textbox').fill('BIN bulk')
    await expect(picker.getByRole('option')).toHaveCount(1)
    await picker.getByRole('option').click()
    await expect(picker).toHaveCount(0)
    await page.getByTestId('robot-transfer-to').click()
    await picker.getByRole('option', { name: to, exact: true }).click()
    await page.getByTestId('robot-transfer-add').click()
    await expect(page.getByTestId('robot-transfer-row')).toHaveCount(n)
    await expect(page.getByTestId('robot-transfer-row').last()).toContainText(to)
  }
  expect(await pastTheEdge(page)).toEqual([])
})

test('Edit Mode marks what a click can pick, and leaving it clears the marks, twice', async ({ page }) => {
  await boot(page)
  const marks = () => page.evaluate(() => Object.values(window.__easyExtrude.pickMarks()))
  for (let round = 0; round < 2; round++) {
    expect(await marks()).toEqual([false, false, 0])
    await page.keyboard.press('Tab')
    await expect.poll(marks).toEqual([true, false, 0])
    await expect(page.getByText('Click a face, then E to pull it out')).toBeVisible()
    await page.keyboard.press('1')
    await expect.poll(marks).toEqual([false, false, 8])
    await page.keyboard.press('2')
    await expect.poll(marks).toEqual([false, true, 12])
    await page.keyboard.press('Tab')
    await expect.poll(marks).toEqual([false, false, 0])
  }
})

test('the questions say a shared explanation once', async ({ page }) => {
  await boot(page)
  await store(page, `s.callbacks.onSelectTemplate('cell_conflict')`)
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
  await page.getByRole('button', { name: /^Questions/ }).click()
  await expect(page.getByText('Nobody has declared who owns "r_cam_mount"')).toBeVisible()
  await expect(page.getByText('Nobody has declared who owns "r_cycle_time"')).toHaveCount(1)
  await expect(page.getByText(/Until someone does, changing it can only be proposed/)).toHaveCount(1)
})

test.describe('phone', () => {
  test.use({ viewport: { width: 320, height: 667 }, hasTouch: true, isMobile: true })

  test('every icon in the header has a word under it, whole, at 320px', async ({ page }) => {
    await boot(page)
    const words = () => page.locator('header [data-icon-word]').evaluateAll(els => els.map(e => {
      const r = e.getBoundingClientRect()
      return { text: e.textContent, whole: r.left >= 0 && r.right <= innerWidth && r.bottom <= 40 }
    }))
    const all = ['Scene', 'Undo', 'Redo', 'More', 'Properties'].map(text => ({ text, whole: true }))
    expect(await words()).toEqual(all)
    await store(page, `s.callbacks.onSelectTemplate('cell_conflict')`)
    await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
    expect(await words()).toEqual(all)
  })
})
