import { test, expect } from '@playwright/test'
import { boot, cube, exported, label, moveCube, opened, toScreen, withStep, legNumbers } from './measuring.js'

/** An edge, two faces and two points are measured by picking them (ADR-213 D5, #555). */

const press = async (page, ...p) => {
  const at = await toScreen(page, ...p)
  await page.mouse.move(at.x + 1, at.y)
  await page.mouse.click(at.x, at.y)
}
const status = (page) => page.locator('header')

test('one click on an edge is its length; two faces are their gap, and it stays the gap while things move', async ({ page }) => {
  await boot(page)
  await opened(page, await withStep(page))
  const { x, y } = await cube(page)

  await page.keyboard.press('m')
  const edge = await toScreen(page, x + 50, y, 100)
  await page.mouse.move(edge.x, edge.y)
  await expect(status(page)).toContainText('100 mm')   // seen before it is picked
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-edge.png' })
  await page.mouse.click(edge.x, edge.y)
  await expect(label(page, /^100 mm\s*$/)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByText(/^Kept as Measure/)).toBeVisible()

  await page.keyboard.press('3')   // seen this small, the middle of a face is within reach of its corners
  await press(page, x, y, 100)
  const second = await toScreen(page, x, y + 150, 135)
  await page.mouse.move(second.x, second.y)
  await expect(status(page)).toContainText('35 mm')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-face.png' })
  await page.mouse.click(second.x, second.y)
  await expect(label(page, /^35 mm\s*$/)).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await moveCube(page, 20)   // sideways, twice: the gap does not change, and the edge goes along
  await moveCube(page, 20)
  await expect(label(page, /^35 mm\s*$/)).toBeVisible()
  await expect(label(page, /^100 mm\s*$/)).toBeVisible()
})

test('the keys 1 2 3 narrow what is picked, the same key lifts it, and what cannot be picked says so', async ({ page }) => {
  await boot(page)
  const { x, y } = await cube(page)
  await page.keyboard.press('m')
  const middle = await toScreen(page, x, y, 100)
  await page.mouse.move(middle.x, middle.y)

  await page.keyboard.press('2')
  await expect(status(page)).toContainText('Edge only')
  await expect(status(page)).toContainText('No edge here')
  await page.mouse.click(middle.x, middle.y)
  await expect(page.getByText('No edge here', { exact: true }).last()).toBeVisible()
  await page.keyboard.press('2')
  await expect(status(page)).not.toContainText('only')

  // Middle of the top to a corner: the middle is a point under Vertex only.
  await page.keyboard.press('1')
  await page.mouse.click(middle.x, middle.y)
  await page.keyboard.press('3')
  await expect(page.getByText('A point is measured to another point')).toBeVisible()
  await press(page, x + 50, y + 50, 100)
  await expect(label(page, /^70\.711 mm\s*(X 50|Y 50|X 50 · Y 50)?\s*Manhattan 100 mm$/)).toBeVisible()
  await expect(status(page)).toContainText('X 50 · Y 50 · Z 0')
  await page.keyboard.press('Escape')

  // The next one starts free again.
  await page.keyboard.press('m')
  await expect(status(page)).not.toContainText('only')
  await page.keyboard.press('Escape')
})

test('the right button turns the view between two picks, and a right click closes the tool', async ({ page }) => {
  await boot(page)
  const { x, y } = await cube(page)
  await page.keyboard.press('m')
  await press(page, x + 50, y, 50)          // the +X face
  await expect(status(page)).toContainText('second face')
  const seen = () => page.evaluate(() => window.__easyExtrude.cameraState().position)
  const before = await seen()
  await page.mouse.move(700, 150)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(1000, 150, { steps: 6 })
  await page.mouse.up({ button: 'right' })
  const after = await seen()
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(50)
  await expect(status(page)).toContainText('second face')

  await page.mouse.click(700, 150, { button: 'right' })
  await expect(status(page)).not.toContainText('Measure')
})

test('the tool stays open: the next click starts the next one, an end can be dragged, and only what is kept is saved (ADR-216)', async ({ page }) => {
  await boot(page)
  const { x, y } = await cube(page)
  const lines = async () => (await exported(page)).objects.filter(o => o.type === 'MeasureLine').length
  await page.keyboard.press('m')

  // Two corners, 100 mm apart along Y; then the second end is dragged to the corner below it.
  await press(page, x + 50, y - 50, 100)
  await press(page, x + 50, y + 50, 100)
  await expect(label(page, /^100 mm\s*Y 100$/)).toBeVisible()
  const end = await toScreen(page, x + 50, y + 50, 100)
  const below = await toScreen(page, x + 50, y + 50, 0)
  await page.mouse.move(end.x, end.y)
  await page.mouse.down()
  await page.mouse.move(below.x, below.y, { steps: 6 })
  await expect(label(page, /^141\.421 mm\s*Manhattan 200 mm$/)).toBeVisible()
  expect(await legNumbers(page)).toEqual({ y: 'Y 100', z: 'Z 100' })   // each on its own leg
  await page.mouse.up()
  await expect(status(page)).toContainText('X 0 · Y 100 · Z 100')

  // An edge right after, with nothing pressed between: the line before it is gone.
  await press(page, x + 50, y, 100)
  await expect(label(page, /^100 mm\s*$/)).toBeVisible()
  await expect(label(page, /^141\.421 mm/)).toHaveCount(0)
  await page.keyboard.press('Enter')

  // Measured, not kept.
  await press(page, x - 50, y - 50, 100)
  await press(page, x + 50, y + 50, 100)
  await expect(label(page, /^141\.421 mm\s*Manhattan 200 mm$/)).toBeVisible()
  expect(await legNumbers(page)).toEqual({ x: 'X 100', y: 'Y 100' })
  await page.keyboard.press('Escape')
  await expect(label(page, /^141\.421 mm/)).toHaveCount(0)
  expect(await lines()).toBe(1)
})
