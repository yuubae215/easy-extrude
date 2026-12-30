import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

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
  expect(Math.abs((await place(page, 'Robot pedestal')).y - (await place(page, 'Output tray')).y)).toBeLessThan(5)
  expect(await page.locator('[data-scene-graph-scroll]').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await expect(page.locator('[data-graph-link]')).toHaveCount(1)
  // The bench is in the cell's area (ADR-170 S5), and hangs from it by a line of its own colour.
  expect(bench.y).toBeGreaterThan((await place(page, 'Cell footprint')).y + 20)
  expect(await page.locator('line[data-graph-belongs]').count()).toBeGreaterThan(0)
  // What is part of a thing hangs from it, so everything here has its place in the tree.
  await expect(node(page, 'Workbench top center')).toHaveCount(1)
  await expect(node(page, 'tcp')).toHaveCount(1)
  await expect(page.locator('[data-scene-graph-loose]')).toHaveCount(0)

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

/** What a frame is part of, and the graph hangs it below that. */
const holderOf = async (page, name) => {
  const holder = await store(page, `
    const items = s.outlinerItems, at = id => items.find(i => i.id === id)
    const up = at(items.find(i => i.name === ${JSON.stringify(name)}).parentId)
    return (up.name === 'Origin' ? at(up.parentId) : up).name`)
  return (await place(page, name)).y > (await place(page, holder)).y ? holder : `drawn above ${holder}`
}
const strip = (page) => page.locator('[data-graph-strip]')
const kind = (page, label) => page.locator(`[data-link-option="${label}"]`)
const relation = (page, text) => page.locator('[data-graph-relation]').filter({ hasText: text })
const undo = (page) => page.locator('button:not([aria-label])').getByText('Undo', { exact: true })

test('two things are joined and parted from the graph by presses, more than once', async ({ page }) => {
  await openCell(page)
  await show(page, 'Graph').click()
  // What has no partner at all stands under the tree by name.
  await node(page, 'Workbench').click()
  await relation(page, 'contains ← Cell footprint').getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.locator('[data-scene-graph-loose]').getByRole('button')).toHaveText(['Cell footprint'])

  for (let round = 0; round < 2; round++) {
    await node(page, 'Output tray').click()
    await strip(page).getByRole('button', { name: 'Connect to…' }).click()
    await expect(strip(page)).toContainText('Press what to connect “Output tray” to')
    // The thing nobody linked is a target too, without leaving the graph.
    await node(page, 'Cell footprint').click()
    await kind(page, 'References').click()
    await expect(relation(page, 'references → Cell footprint')).toHaveCount(1)
    await expect(page.locator('[data-graph-link]')).toHaveCount(2)
    const loose = page.locator('[data-scene-graph-loose]').getByRole('button', { name: 'Cell footprint' })
    await expect(loose).toHaveCount(0)
    await relation(page, 'references → Cell footprint').getByRole('button', { name: 'Disconnect' }).click()
    await expect(page.locator('[data-graph-link]')).toHaveCount(1)
    await expect(loose).toHaveCount(1)
  }
})

test('one name dragged onto another joins them, and a press on the line parts them, more than once', async ({ page }) => {
  test.setTimeout(120_000)   // 50 s on a slow development machine
  await openCell(page)
  await show(page, 'Graph').click()
  await node(page, 'Output tray').click()

  for (let round = 0; round < 2; round++) {
    await node(page, 'Robot pedestal').dragTo(node(page, 'Output tray'))
    await kind(page, 'Fixed · Fastened').click()
    // Fixed, it hangs from what it moves with; the drag itself selected nothing else.
    expect(await selected(page)).toEqual(['Output tray'])
    await expect(relation(page, 'fastened ← Robot pedestal')).toHaveCount(1)
    expect((await place(page, 'Robot pedestal')).y).toBeGreaterThan((await place(page, 'Output tray')).y + 10)
    // Its line in the tree is the link: pressing it says so, and takes it away.
    const line = page.locator('line[data-graph-line]')
    const box = await line.evaluateAll(els => {
      const nth = e => Number(e.dataset.graphLine.split('_')[1])   // the document's order: the newest is last
      const el = els.reduce((a, b) => (nth(b) > nth(a) ? b : a))
      const m = el.getScreenCTM(), [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(k => Number(el.getAttribute(k)))
      return { x: m.e + (x1 + x2) / 2, y: m.f + (y1 + y2) / 2 }
    })
    await page.mouse.click(box.x, box.y)
    await expect(strip(page)).toContainText('Robot pedestal: fastened → Output tray')
    await strip(page).getByRole('button', { name: 'Disconnect' }).click()
    await expect(relation(page, 'fastened')).toHaveCount(0)
    await undo(page).click()
    // Back, with the line still the one that is looked at.
    await expect(strip(page)).toContainText('Robot pedestal: fastened → Output tray')
    await expect(undo(page)).toHaveCount(0)
    await node(page, 'Output tray').click()
    await relation(page, 'fastened ← Robot pedestal').getByRole('button', { name: 'Disconnect' }).click()
    await expect(relation(page, 'fastened')).toHaveCount(0)
  }

  // A drag let go over nothing joins nothing.
  await expect(undo(page)).toHaveCount(0)
  await expect.poll(async () => Math.abs((await place(page, 'Output tray')).y - (await place(page, 'Robot pedestal')).y)).toBeLessThan(5)
  const from = await place(page, 'Output tray')
  await page.mouse.move(from.x + 4, from.y + 4)
  await page.mouse.down()
  await page.mouse.move(from.x + 700, from.y + 60, { steps: 5 })
  await expect(page.locator('[data-graph-drag]')).toHaveCount(1)
  await page.mouse.up()
  await expect(page.locator('[data-graph-drag]')).toHaveCount(0)
  await expect(page.locator('[data-link-option]')).toHaveCount(0)
})

test('a frame changes parent from the graph, and what cannot be joined says why', async ({ page }) => {
  await openCell(page)
  await show(page, 'Graph').click()
  // What it stands on is read from where it is: no button to take it away, a name to press.
  await node(page, 'Output tray').click()
  await expect(relation(page, 'on Workbench').getByRole('button')).toHaveText(['Workbench'])
  await expect(strip(page).getByRole('button', { name: 'Change parent…' })).toHaveCount(0)

  for (let round = 0; round < 2; round++) {
    await node(page, 'Workbench top center').click()
    await strip(page).getByRole('button', { name: 'Change parent…' }).click()
    await page.getByRole('menuitem', { name: 'Output tray', exact: true }).click()
    await expect.poll(() => holderOf(page, 'Workbench top center')).toBe('Output tray')
    await page.keyboard.press('Control+z')
    await expect.poll(() => holderOf(page, 'Workbench top center')).toBe('Workbench')
  }

  // What already moves with something is not offered a second holder.
  await node(page, 'Workpiece 1').click()
  await strip(page).getByRole('button', { name: 'Connect to…' }).click()
  await node(page, 'Output tray').click()
  await expect(page.locator('[data-link-note]')).toContainText('already moves with')
  await expect(kind(page, 'Fixed · Fastened')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(strip(page).getByRole('button', { name: 'Connect to…' })).toHaveCount(1)
})

/** Moves a thing with the keyboard: the document re-creates the scene from what it holds. */
async function moveY(page, name, mm) {
  await node(page, name).click()
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  await page.keyboard.type(String(mm))
  await page.keyboard.press('Enter')
  await expect(strip(page).getByRole('button', { name: 'Connect to…' })).toHaveCount(1)
}

test('what is joined, parted and put under another stays so when things are moved', async ({ page }) => {
  await openCell(page)
  await show(page, 'Graph').click()
  await node(page, 'Output tray').dragTo(node(page, 'Robot pedestal'))
  await kind(page, 'References').click()
  await expect(page.locator('[data-graph-link]')).toHaveCount(2)
  await node(page, 'Power inlet (100V)').click()
  await relation(page, 'connects → Workbench').getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.locator('[data-graph-link]')).toHaveCount(1)
  await node(page, 'Workbench top center').click()
  await strip(page).getByRole('button', { name: 'Change parent…' }).click()
  await page.getByRole('menuitem', { name: 'Output tray', exact: true }).click()
  await expect.poll(() => holderOf(page, 'Workbench top center')).toBe('Output tray')

  // A thing only on the screen, joined to one the document holds.
  await page.keyboard.press('Shift+A')
  await page.getByText('Box', { exact: true }).first().click()
  const box = page.locator('[data-scene-graph-loose]').getByRole('button').filter({ hasText: /^Cube|^Box/ }).first()
  const name = await box.textContent()
  await box.dragTo(node(page, 'Output tray'))
  await kind(page, 'Fixed · Fastened').click()

  for (const mm of [120, -60]) {
    await moveY(page, 'Output tray', mm)
    await expect(relation(page, 'references → Robot pedestal')).toHaveCount(1)
    await expect(relation(page, `fastened ← ${name}`)).toHaveCount(1)
    await expect.poll(() => holderOf(page, 'Workbench top center')).toBe('Output tray')
    await node(page, 'Power inlet (100V)').click()
    await expect(relation(page, 'connects')).toHaveCount(0)
  }
})

test('the link mode of the 3D view stays in the graph, and leaves by its Cancel or by Escape', async ({ page }) => {
  await openCell(page)
  await show(page, 'Graph').click()
  for (const leave of ['key', 'button', 'key']) {
    await node(page, 'Output tray').click()
    await page.keyboard.press('l')
    await expect(strip(page)).toContainText('Press what to connect “Output tray” to')
    await expect(show(page, 'Graph')).toHaveAttribute('aria-pressed', 'true')
    // The way it starts from is no target; the list is still a press away.
    await node(page, 'Output tray').click()
    await expect(page.locator('[data-link-option]')).toHaveCount(0)
    await show(page, 'List').click()
    await expect(page.locator('[data-row-name]').getByText('Cell footprint', { exact: true })).toBeVisible()
    await show(page, 'Graph').click()
    if (leave === 'key') await page.keyboard.press('Escape')
    else await strip(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(strip(page).getByRole('button', { name: 'Connect to…' })).toHaveCount(1)
  }
})

test('a scene with no relations says why the graph is empty, and the list still has everything', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ee_home', 'skip'))
  await page.goto('./')
  await show(page, 'Graph').click()
  await expect(page.locator('[data-scene-graph-empty]')).toContainText('Nothing is linked yet')
  expect(await page.locator('[data-scene-graph-loose] button').count()).toBeGreaterThan(0)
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

  test('a finger joins and parts two things, with every button large enough to press', async ({ page }) => {
    await openCell(page)
    await page.getByRole('button', { name: 'Toggle outliner' }).tap()
    await show(page, 'Graph').tap()
    for (let round = 0; round < 2; round++) {
      await node(page, 'Output tray').tap()
      await strip(page).getByRole('button', { name: 'Connect to…' }).tap()
      expect((await strip(page).getByRole('button', { name: 'Cancel' }).boundingBox()).height).toBeGreaterThanOrEqual(44)
      await node(page, 'Robot pedestal').tap()
      await kind(page, 'Fixed · Fastened').tap()
      const part = relation(page, 'fastened → Robot pedestal').getByRole('button', { name: 'Disconnect' })
      expect((await part.boundingBox()).height).toBeGreaterThanOrEqual(44)
      await part.tap()
      await expect(relation(page, 'fastened')).toHaveCount(0)
    }
  })
})
