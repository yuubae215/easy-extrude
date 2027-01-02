import { test, expect } from '@playwright/test'
import { expandAll } from './outlinerRows.js'
import { store } from './uiStore.js'

/**
 * The left panel's rows (Issue #495): a deletion says what it removed and offers
 * the way back, the Undo never takes back something else, and the marks tell the
 * kinds apart. Rows start closed; a triangle, a selection or a link pick opens them.
 */
async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null)).toBe(true)
}

const names = (page) => store(page, 'return s.outlinerItems.map(i => i.name)')
const call = (page, cb, name, ...args) => store(page,
  `s.callbacks.${cb}(s.outlinerItems.find(i => i.name === ${JSON.stringify(name)}).id, ...${JSON.stringify(args)})`)
const addBox = async (page) => {
  await page.keyboard.press('Shift+A')
  await page.getByText('Box', { exact: true }).click()
}
const panelEdge = (page) => page.getByRole('separator', { name: 'Panel width' })
const dragPanelEdge = async (page, dx) => {
  const box = await panelEdge(page).boundingBox()
  await page.mouse.move(box.x + 4, 300)
  await page.mouse.down()
  await page.mouse.move(box.x + 4 + dx, 310, { steps: 6 })
  await page.mouse.up()
}
const menuItem = (page, label) => page.getByRole('menu').getByRole('menuitem').filter({ hasText: new RegExp(`^${label}`) })
const rowNamed = (page, name) => page.locator('[draggable]').filter({ has: page.locator('[data-row-name]').getByText(name, { exact: true }) })
const openCell = async (page) => {
  await store(page, 's.callbacks.onOpenHome()')
  await page.getByText(/Single-arm/).first().click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.robotState().length)).toBe(1)
}
const parentOf = (page, name) => store(page, `
  const items = s.outlinerItems
  return items.find(i => i.id === items.find(i => i.name === ${JSON.stringify(name)}).parentId)?.name ?? null`)
const undoButton = (page) => page.getByRole('button', { name: 'Undo', exact: true }).filter({ hasText: 'Undo' })

test('Delete in a row\'s menu deletes, the toast names it, and its Undo brings it back', async ({ page }) => {
  await boot(page)
  const row = page.locator('[data-row-mark="cuboid"]').first().locator('..')
  // Not hovered: the button exists but takes no press.
  await expect(row.locator('[data-row-menu]')).toHaveCSS('pointer-events', 'none')
  await row.hover()
  await row.locator('[data-row-menu]').click()
  await menuItem(page, 'Delete').click()
  await expect(page.getByText('Deleted "Cube"')).toBeVisible()
  expect(await names(page)).not.toContain('Cube')

  await undoButton(page).click()
  await expect.poll(() => names(page)).toContain('Cube')
  await expect(page.getByText('Deleted "Cube"')).toHaveCount(0)
})

test('the offer goes away once the deletion is no longer the last step', async ({ page }) => {
  await boot(page)
  await addBox(page)
  await call(page, 'outlinerOnDelete', 'Cube')
  await expect(undoButton(page)).toHaveCount(1)
  // Counted, not named: the freed name goes to the new box.
  const boxes = page.locator('[data-row-mark="cuboid"]')
  await expect(boxes).toHaveCount(1)
  await addBox(page)
  await expect(undoButton(page)).toHaveCount(0)
  await expect(boxes).toHaveCount(2)
})

test('a toast that arrives while another fades does not keep the faded one', async ({ page }) => {
  await boot(page)
  await store(page, "globalThis.__first = s.actions.pushToast('First')")
  await expect(page.getByText('First', { exact: true })).toHaveCount(1)
  // Two renders, the second inside the fade of the first toast.
  await store(page, "s.actions.dismissToast(globalThis.__first); setTimeout(() => s.actions.pushToast('Second'), 40)")
  await expect(page.getByText('Second', { exact: true })).toHaveCount(1)
  await expect(page.getByText('First', { exact: true })).toHaveCount(0, { timeout: 2000 })
})

test('two deletions leave one offer, for the second', async ({ page }) => {
  await boot(page)
  await addBox(page)
  const second = (await names(page)).find(n => /^Cube.+/.test(n))
  await call(page, 'outlinerOnDelete', 'Cube')
  await call(page, 'outlinerOnDelete', second)
  await expect(undoButton(page)).toHaveCount(1)
  await undoButton(page).click()
  await expect.poll(() => names(page)).toContain(second)
  expect(await names(page)).not.toContain('Cube')
})

test('a hidden object comes back hidden, as its eye says', async ({ page }) => {
  await boot(page)
  await call(page, 'outlinerOnVisible', 'Cube', false)
  const state = () => page.evaluate(() => window.__easyExtrude.visibilityState().find(o => o.name === 'Cube'))
  const before = await state()
  await call(page, 'outlinerOnDelete', 'Cube')
  await undoButton(page).click()
  await expect.poll(() => names(page)).toContain('Cube')
  expect(await state()).toEqual(before)
})

test('no row shows an arrow that does not open anything', async ({ page }) => {
  await boot(page)
  await expect(page.locator('[data-row-mark="cuboid"]').first()).toHaveAttribute('title', 'Box')
  const panel = page.getByText('Scene Collection', { exact: true }).locator('../..')
  await expect(panel).not.toContainText('▶')
})

test('a deleted end of a link comes back with its link mark', async ({ page }) => {
  await boot(page)
  await store(page, 's.callbacks.onOpenHome()')
  await page.getByText(/Single-arm/).first().click()
  const linked = () => store(page, "return s.outlinerItems.find(i => i.name.startsWith('Power inlet'))?.linked ?? null")
  await expect.poll(linked).toMatchObject({ asSource: true, asTarget: false })
  await store(page, "s.callbacks.outlinerOnDelete(s.outlinerItems.find(i => i.name.startsWith('Power inlet')).id)")
  await expect.poll(linked).toBe(null)
  await undoButton(page).click()
  await expect.poll(linked).toMatchObject({ asSource: true, asTarget: false })
})

test('no name is shortened for a badge, and hovering moves nothing', async ({ page }) => {
  await boot(page)
  await store(page, 's.callbacks.onOpenHome()')
  await page.getByText(/Single-arm/).first().click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.robotState().length)).toBe(1)
  await expandAll(page)
  const names = page.locator('[data-row-name]')
  await expect(names.filter({ hasText: 'Supply bin inner floor center' })).toHaveCount(1)
  // One line each. A name may run out of panel (…), never out of room a badge took,
  // and the row's tooltip has all of it. A wider panel shows them all.
  const cut = () => names.evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent))
  expect(await cut()).toEqual(['Robot mounting surface', 'Supply bin inner floor center'])
  expect(new Set(await names.evaluateAll(els => els.map(e => e.getBoundingClientRect().height))).size).toBe(1)
  await expect(page.locator('[draggable]').filter({ hasText: 'Supply bin inner floor center' })).toHaveAttribute('title', /^Supply bin inner floor center/)
  await dragPanelEdge(page, 60)
  await expect.poll(cut).toEqual([])

  const row = page.locator('[draggable]').filter({ has: page.locator('[data-row-name]').getByText('Power inlet (100V)', { exact: true }) })
  // The meaning of the badges is readable from anywhere on the row.
  await expect(row).toHaveAttribute('title', /^Power inlet \(100V\)\n[^]*connects → Workbench/)
  const box = () => row.evaluate(el => [el, el.querySelector('[data-row-name]')].map(e => { const b = e.getBoundingClientRect(); return [b.width, b.height] }))
  const rest = await box()
  await expect(row.locator('[data-row-controls]')).toHaveCSS('pointer-events', 'none')
  await row.hover()
  await expect(row.locator('[data-row-controls]')).toHaveCSS('opacity', '1')
  expect(await box()).toEqual(rest)
})

test('a linked frame wears one chain, and Properties says which way each link runs', async ({ page }) => {
  await boot(page)
  await store(page, 's.callbacks.onOpenHome()')
  await page.getByText(/Single-arm/).first().click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.robotState().length)).toBe(1)

  await expandAll(page)
  const row = page.locator('[draggable]').filter({ hasText: 'Supply bin inner floor center' })
  await expect(row.locator('[data-row-linked]')).toHaveCount(1)
  await row.click()
  if (!await page.locator('[data-properties-heading]').isVisible()) await page.keyboard.press('n')
  const relations = page.locator('[data-properties-group="relations"]')
  await relations.locator('> button').click()
  await expect(relations.getByText('Linked from', { exact: true })).toBeVisible()
  await expect(relations.getByText('Links to', { exact: true })).toHaveCount(0)
})

test('a robot is one row with its hand under it: naming, hiding and deleting it act on the whole robot', async ({ page }) => {
  await boot(page)
  await page.keyboard.press('Shift+A')
  await page.locator('[data-robot-model="ur5e"]').click()
  const mark = page.locator('[data-row-mark="robot"]')
  await expect(mark).toHaveCount(1)
  const row = mark.locator('..')
  await expect(row.locator('[data-row-name]')).toHaveText('UR5e')
  await expect(page.locator('[data-row-name]').filter({ hasText: /^(robot_base|Flange|tcp)$/ })).toHaveCount(0)
  await expandAll(page)
  const order = await page.locator('[data-row-name]').allTextContents()
  expect(order.slice(order.indexOf('UR5e'))).toEqual(['UR5e', 'Flange', 'tcp'])
  await expect(row.locator('[data-row-device]')).toHaveText('robot_base')

  const drawn = () => page.evaluate(() => window.__easyExtrude.robotState().map(r => r.skeletonVisible))
  await row.hover()
  await row.getByLabel('Hide').click()
  await expect.poll(drawn).toEqual([false])
  await row.getByLabel('Show').click()
  await expect.poll(drawn).toEqual([true])

  await row.click()
  await expect(page.locator('[data-properties-heading]').or(page.locator('[data-properties-tab]')).first()).toBeVisible()
  await row.locator('[data-row-menu]').click()
  // A name given to it is its base frame's; the model is then said beside it.
  await menuItem(page, 'Rename').click()
  await row.locator('input').fill('Arm A')
  await row.locator('input').press('Enter')
  await expect(row.locator('[data-row-name]')).toHaveText('Arm A')
  await expect(row.locator('[data-row-device]')).toHaveText('UR5e')
  await row.hover()
  await row.locator('[data-row-menu]').click()
  await menuItem(page, 'Delete').click()
  await page.getByRole('button', { name: 'Delete', exact: true }).filter({ hasText: 'Delete' }).click()
  await expect(mark).toHaveCount(0)
  await expect.poll(drawn).toEqual([])
  await undoButton(page).click()
  await expect(mark).toHaveCount(1)
})

test('a row starts closed; its triangle, a selection elsewhere and a link pick open it', async ({ page }) => {
  await boot(page)
  await addBox(page)
  const names = page.locator('[data-row-name]')
  const origins = names.filter({ hasText: /^Origin$/ })
  await expect(names).toHaveCount(2)
  await expect(origins).toHaveCount(0)

  // The triangle opens and closes, and does not select.
  const selected = () => page.evaluate(() => window.__easyExtrude.selectionState().activeName)
  const before = await selected()
  const first = page.locator('[data-row-mark="cuboid"]').first().locator('..')
  await first.getByRole('button', { name: 'Expand' }).click()
  await expect(origins).toHaveCount(1)
  expect(await selected()).toBe(before)
  await first.getByRole('button', { name: 'Collapse' }).click()
  await expect(origins).toHaveCount(0)

  // Picking a link target shows every candidate, then the rows fold back.
  await page.locator('#canvas-container canvas').hover()
  await names.first().click()
  await page.keyboard.press('l')
  await expect(origins).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(origins).toHaveCount(0)

  // Selected from outside the panel: the way to its row opens.
  await call(page, 'outlinerOnSelect', 'Origin')
  await expect(origins).toHaveCount(1)
  await expect(origins).toBeInViewport()
})

test('what is fixed to another sits under it; picking the robot in 3D opens the way to its row', async ({ page }) => {
  await boot(page)
  await store(page, 's.callbacks.onOpenHome()')
  await page.getByText(/Single-arm/).first().click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.robotState().length)).toBe(1)
  const names = page.locator('[data-row-name]')
  await expect(names).toHaveText(['Cell footprint', 'Power inlet (100V)', 'Workbench', 'Robot pedestal', 'Supply bin (bulk workpieces)', 'Output tray'])

  await call(page, 'outlinerOnSelect', 'robot_base')
  await expect(names.filter({ hasText: /^UR5e$/ })).toBeInViewport()
  const all = await names.allTextContents()
  expect(all.slice(all.indexOf('Robot pedestal'), all.indexOf('UR5e') + 1))
    .toEqual(['Robot pedestal', 'Origin', 'Robot mounting surface', 'UR5e'])

  await expandAll(page)
  const open = await names.allTextContents()
  expect(open.slice(open.indexOf('Supply bin inner floor center'), open.indexOf('Output tray')).filter(n => n !== 'Origin'))
    .toEqual(['Supply bin inner floor center', 'Workpiece 1', 'Workpiece 2', 'Workpiece 3'])
})

test('a part hidden inside a closed row is told by that row, until it is shown again', async ({ page }) => {
  await boot(page)
  await store(page, 's.callbacks.onOpenHome()')
  await page.getByText(/Single-arm/).first().click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.robotState().length)).toBe(1)
  const told = page.locator('[data-row-hidden-inside]')
  await expect(told).toHaveCount(0)
  await call(page, 'outlinerOnVisible', 'Workpiece 1', false)
  await expect(told).toHaveCount(1)
  const bin = told.locator('..')
  await expect(bin.locator('[data-row-name]')).toHaveText('Supply bin (bulk workpieces)')
  await expect(bin).toHaveAttribute('title', /Something inside is hidden/)
  await page.mouse.move(700, 500)
  await call(page, 'outlinerOnVisible', 'Workpiece 1', true)
  await expect(told).toHaveCount(0)
})

test('the panel edge changes the width: neighbours move with it, it is kept, a narrow window takes less', async ({ page }) => {
  await boot(page)
  const width = async () => Number(await panelEdge(page).getAttribute('aria-valuenow'))
  const left = () => page.getByText('GETTING STARTED').locator('xpath=ancestor::div[contains(@style,"fixed")][1]').evaluate(e => e.getBoundingClientRect().left)
  expect(await width()).toBe(240)
  expect(await left()).toBe(248)
  await dragPanelEdge(page, 80)
  expect(await width()).toBe(320)
  await expect.poll(left).toBe(328)

  await page.reload()
  await expect(panelEdge(page)).toHaveAttribute('aria-valuenow', '320')
  await page.setViewportSize({ width: 800, height: 720 })
  await dragPanelEdge(page, 300)
  expect(await width()).toBe(400)
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect.poll(width).toBe(480)

  await panelEdge(page).press('ArrowLeft')
  expect(await width()).toBe(470)
  await panelEdge(page).dblclick()
  expect(await width()).toBe(240)
})

test('a row\'s menu opens by right-click, says what its marks mean, and renames in the row', async ({ page }) => {
  await boot(page)
  await openCell(page)
  const row = rowNamed(page, 'Workbench')
  await row.click({ button: 'right' })
  const menu = page.getByRole('menu', { name: 'Workbench' })
  await expect(menu.locator('[data-menu-fact]').first()).toHaveText('Box')
  expect(await page.evaluate(() => window.__easyExtrude.selectionState().activeName)).toBe('Workbench')

  // Escape closes the menu, and only that.
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  expect(await page.evaluate(() => window.__easyExtrude.selectionState().activeName)).toBe('Workbench')

  await row.click({ button: 'right' })
  await menuItem(page, 'Rename').click()
  await page.keyboard.type('Bench A')
  await page.keyboard.press('Enter')
  await expect(rowNamed(page, 'Bench A')).toHaveCount(1)

  await page.keyboard.press('F2')
  await expect(page.locator('input:focus')).toHaveValue('Bench A')
})

test('Origin says it goes with its object, whatever is tried on it', async ({ page }) => {
  await boot(page)
  await expandAll(page)
  const row = rowNamed(page, 'Origin')
  await row.click({ button: 'right' })
  await expect(page.locator('[data-menu-note]')).toContainText('Moves with "Cube"')
  for (const gone of ['Grab', 'Rename', 'Change parent', 'Delete']) await expect(menuItem(page, gone)).toHaveCount(0)
  await expect(menuItem(page, 'Show')).toHaveCount(1)
  await page.keyboard.press('Escape')

  await row.locator('[data-row-name]').dblclick()
  await expect(page.locator('input:focus')).toHaveCount(0)
  await expect(page.getByText(/Moves with "Cube"/)).toBeVisible()
})

test('a frame changes parent from its menu, undoably; dragging a box says why it does not', async ({ page }) => {
  await boot(page)
  await openCell(page)
  await expandAll(page)
  const frame = 'Workbench top center'
  const before = await parentOf(page, frame)
  await rowNamed(page, frame).click({ button: 'right' })
  await menuItem(page, 'Change parent').click()
  // Every object has an Origin, so each is named with its object.
  await expect(menuItem(page, 'Origin \\(Output tray\\)')).toHaveCount(1)
  await expect(page.getByRole('menuitem', { name: /now$/ })).toBeDisabled()
  await menuItem(page, 'Output tray').click()
  await expect.poll(() => parentOf(page, frame)).toBe('Output tray')
  await expect(rowNamed(page, frame)).toBeInViewport()
  await page.keyboard.press('Control+z')
  await expect.poll(() => parentOf(page, frame)).toBe(before)

  // Fixed to the pedestal, it takes its position from there: a new parent is refused, by drag too.
  await rowNamed(page, 'UR5e').click({ button: 'right' })
  await expect(menuItem(page, 'Unfasten from')).toHaveCount(1)
  await expect(menuItem(page, 'Change parent')).toHaveCount(0)
  await expect(page.locator('[data-menu-note]')).toHaveText(/^Fixed to "Robot mounting surface"/)
  await page.keyboard.press('Escape')
  const base = await parentOf(page, 'robot_base')
  await rowNamed(page, 'UR5e').dragTo(rowNamed(page, 'Workbench'))
  await expect(page.getByText(/Fixed to "Robot mounting surface"\. Unfasten/)).toBeVisible()
  expect(await parentOf(page, 'robot_base')).toBe(base)

  // Both ends in sight: a list that scrolls under the held mouse hands the drag to another row.
  await page.setViewportSize({ width: 1280, height: 1100 })
  await rowNamed(page, 'Output tray').dragTo(rowNamed(page, 'Workbench'))
  await expect(page.getByText(/Only coordinate frames change parent\..*Link to…/)).toBeVisible()
  // … also from the name of what it stands on, which is a button in the row (ADR-225).
  await expect(page.getByText(/Only coordinate frames change parent\..*Link to…/)).toHaveCount(0)
  await rowNamed(page, 'Output tray').getByRole('button', { name: 'Workbench' }).dragTo(rowNamed(page, 'Workbench'))
  await expect(page.getByText(/Only coordinate frames change parent\..*Link to…/)).toBeVisible()
  await rowNamed(page, 'Power inlet (100V)').dragTo(rowNamed(page, 'Workbench'))
  await expect(page.getByText(/Only coordinate frames change parent\..*Mount on frame/)).toBeVisible()
})

test('a menu at the bottom of the panel lies whole inside the window; a pick in progress has none', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 420 })
  await boot(page)
  await openCell(page)
  await expandAll(page)
  const last = page.locator('[data-row-name]').last().locator('xpath=ancestor::*[@draggable][1]')
  await last.click({ button: 'right' })
  const box = await page.getByRole('menu').boundingBox()
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(420)
  await menuItem(page, 'Link to').click()
  await expect(page.locator('[data-row-menu]')).toHaveCount(0)
  await rowNamed(page, 'Workbench').click({ button: 'right' })
  await expect(page.getByRole('menu')).toHaveCount(0)
})
