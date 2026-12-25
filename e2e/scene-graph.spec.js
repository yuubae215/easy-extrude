import { test, expect, devices } from '@playwright/test'

/**
 * The left panel shows the scene as rows or as a graph (ADR-205): the top-down tree that
 * stood on the 3D view until then, with the links laid over it.
 *
 * Selection is checked both ways and more than once: a graph that only ever took one press
 * cannot tell a node that lives through the press from one rebuilt under it (ADR-099).
 */

async function openCell(page) {
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude?.robotState?.().length)).toBe(1)
}

const node = (page, name) => page.locator(`[data-graph-node="${name}"]`)
const show = (page, form) => page.getByRole('group', { name: 'Show the scene as' }).getByRole('button', { name: form })
const selected = (page) => page.evaluate(() => window.__easyExtrude.selectionState().names)
const place = async (page, name) => node(page, name).locator('circle').boundingBox()

test('the graph hangs things from what holds them, and shares the selection with the 3D view and the list', async ({ page }) => {
  await openCell(page)
  await show(page, 'Graph').click()
  await expect(page.locator('[data-row-name]')).toHaveCount(0)

  const bench = await place(page, 'Workbench')
  for (const name of ['Robot pedestal', 'Output tray', 'Supply bin (bulk workpieces)']) {
    expect((await place(page, name)).y, `${name} is below what it rests on`).toBeGreaterThan(bench.y + 20)
  }
  // Side by side, and the whole width of it in the panel (ADR-205 D5).
  expect(Math.abs((await place(page, 'Robot pedestal')).y - (await place(page, 'Output tray')).y)).toBeLessThan(1)
  expect(await page.locator('[data-scene-graph-scroll]').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await expect(page.locator('[data-graph-link]')).toHaveCount(1)
  // The one thing nobody linked is counted, not dropped.
  await expect(node(page, 'Cell footprint')).toHaveCount(0)
  await expect(page.locator('[data-scene-graph-unlinked]')).toHaveText('1 not linked to anything: see List')

  for (const name of ['Output tray', 'Robot pedestal', 'Output tray']) {
    await node(page, name).hover()
    await node(page, name).click()
    expect(await selected(page)).toEqual([name])
    await expect(node(page, name)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('[data-graph-node][aria-pressed="true"]')).toHaveCount(1)
  }

  // Selected in the list, a node out of sight is brought into view when the graph opens.
  await show(page, 'List').click()
  await page.locator('[data-row-name]').getByText('Workbench', { exact: true }).click()
  await show(page, 'Graph').click()
  await expect(node(page, 'Workbench')).toHaveAttribute('aria-pressed', 'true')
  await expect(node(page, 'Workbench')).toBeInViewport({ ratio: 0.99 })
})

test('the graph follows the scene, and says so when there is nothing to draw', async ({ page }) => {
  await openCell(page)
  await show(page, 'Graph').click()
  for (let round = 0; round < 2; round++) {
    await node(page, 'Workbench').click()
    await page.keyboard.press('x')
    await expect(node(page, 'Workbench')).toHaveCount(0)
    await expect(page.locator('[data-graph-link]')).toHaveCount(0)
    const undo = page.locator('button:not([aria-label])').getByText('Undo', { exact: true })
    await undo.click()
    await expect(undo).toHaveCount(0)   // the used toast leaves before the next round raises its own
    await expect(node(page, 'Workbench')).toHaveCount(1)
    await expect(page.locator('[data-graph-link]')).toHaveCount(1)
  }
})

test('while a link target is picked the rows are shown, then the graph comes back', async ({ page }) => {
  await openCell(page)
  await show(page, 'Graph').click()
  await node(page, 'Output tray').click()
  await page.keyboard.press('l')
  await expect(page.locator('[data-row-name]').getByText('Cell footprint', { exact: true })).toBeVisible()
  await expect(show(page, 'Graph')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(node(page, 'Output tray')).toHaveCount(1)
  await expect(show(page, 'Graph')).toHaveAttribute('aria-pressed', 'true')
})

test('a scene with no relations says why the graph is empty, and the list still has everything', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ee_home', 'skip'))
  await page.goto('./')
  await show(page, 'Graph').click()
  await expect(page.locator('[data-scene-graph-empty]')).toContainText('Nothing to draw yet')
  await show(page, 'List').click()
  await expect(page.locator('[data-row-name]').first()).toBeVisible()
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone SE']
  test.use(phone)

  test('the whole width of the graph is in the drawer, and a tap selects', async ({ page }) => {
    await openCell(page)
    await page.getByRole('button', { name: 'Toggle outliner' }).tap()
    for (const form of ['List', 'Graph']) expect((await show(page, form).boundingBox()).height).toBeGreaterThanOrEqual(44)
    await show(page, 'Graph').tap()
    await node(page, 'Robot pedestal').tap()
    expect(await selected(page)).toEqual(['Robot pedestal'])
    const scroll = page.locator('[data-scene-graph-scroll]')
    expect(await scroll.evaluate(el => el.scrollWidth - el.clientWidth), 'nothing has to be dragged sideways').toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
})
