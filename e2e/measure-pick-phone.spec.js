import { test, expect } from '@playwright/test'
import { boot, cube, label, toScreen, legNumbers } from './measuring.js'

/** The three measurements with a finger: tap to pick, drag to turn the view, hold for the magnifier (ADR-213 D5, ADR-216). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const bar = (page) => page.getByTestId('mobile-toolbar')
const button = (page, name) => bar(page).getByRole('button', { name, exact: true })
const line = (page) => page.getByTestId('info-bar-status')

async function measure(page) {
  await button(page, 'Add').tap()
  await page.getByText('Measure Line').tap()
  await expect(button(page, 'Vertex')).toBeVisible()
}

const points = (page) => page.getByTestId('measure-point').filter({ visible: true })
const glass = (page) => page.getByTestId('magnifier')

/** Real touches: each entry is where the fingers are at one moment. `rest` = the finger stays put until the magnifier opens. */
async function fingers(page, path, { rest = false, beforeUp = async () => {} } = {}) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(({ x, y }, id) => ({ x, y, id })) })
  await send('touchStart', path[0])
  if (rest) await expect(glass(page)).toBeVisible()
  for (const points of path.slice(1)) await send('touchMove', points)
  await beforeUp()
  await send('touchEnd', [])
}

/** What Android sends for a finger that stays where it is; Chromium's emulation does not. */
const askMenu = (page, at) => page.evaluate(({ x, y }) => {
  document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('contextmenu', { clientX: x, clientY: y, bubbles: true, cancelable: true }))
}, at)

const tap = async (page, ...p) => { const at = await toScreen(page, ...p); await page.touchscreen.tap(at.x, at.y) }

/** Whether the middle of the magnifier shows a picture (not one flat colour). */
const glassColours = (page) => glass(page).locator('canvas').evaluate((c) => {
  const { data } = c.getContext('2d').getImageData(c.width / 4, c.height / 4, c.width / 2, c.height / 2)
  const seen = new Set()
  for (let i = 0; i < data.length; i += 4) seen.add(`${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`)
  return seen.size
})

test('three measurements in a row with one finger, and only the kept ones stay', async ({ page }) => {
  await boot(page)
  const { x, y } = await cube(page)
  await measure(page)
  await expect(button(page, 'Keep')).toBeDisabled()

  // A tap on an edge is its length.
  await button(page, 'Edge').tap()
  await tap(page, x + 50, y, 100)
  await expect(label(page, /^100 mm\s*$/)).toBeVisible()
  await button(page, 'Keep').tap()
  await expect(button(page, 'Keep')).toBeDisabled()
  await button(page, 'Edge').tap()

  // Two corners, not kept; a tap where nothing is takes the line away.
  await tap(page, x - 50, y - 50, 100)
  await tap(page, x + 50, y + 50, 100)
  await expect(label(page, /^141\.421 mm\s*Manhattan 200 mm$/)).toBeVisible()
  expect(await legNumbers(page)).toEqual({ x: 'X 100', y: 'Y 100' })
  await button(page, 'Face').tap()
  await page.touchscreen.tap(60, 300)
  await expect(label(page, /^141\.421 mm\s*Manhattan 200 mm$/)).toBeHidden()
  expect(await legNumbers(page)).toEqual({})

  // The gap of two opposite faces: one finger turns the view between them, and picks nothing.
  await tap(page, x + 50, y, 50)
  await expect(line(page)).toContainText('second face')
  await expect(button(page, 'Edge')).toBeDisabled()
  const seen = () => page.evaluate(() => window.__easyExtrude.cameraState().position)
  for (let turns = 0; turns < 8 && (await seen()).x > x - 200; turns++) {
    await fingers(page, [0, 20, 60, 100, 140].map(d => [{ x: 80 + d, y: 200 }]))
  }
  expect((await seen()).x).toBeLessThan(x - 200)
  await expect(line(page)).toContainText('second face')
  await tap(page, x - 50, y, 50)
  await expect(line(page)).toContainText('100 mm')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-ready.png' })
  await button(page, 'Keep').tap()

  await button(page, 'Done').tap()
  await expect(button(page, 'Grab')).toBeVisible()
  await expect(label(page, /^100 mm\s*$/)).toHaveCount(2)
})

test('a finger held on a thing to see it larger opens no menu, and says what is under it', async ({ page }) => {
  await boot(page)
  const { x, y } = await cube(page)
  await measure(page)
  const at = await toScreen(page, x + 50, y, 50), corner = await toScreen(page, x + 50, y - 50, 100)
  await fingers(page, [[at], [corner]], { rest: true, beforeUp: async () => {
    await expect(glass(page)).toContainText('Corner')
    await askMenu(page, at)
    await page.waitForTimeout(400)
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(glass(page)).toBeVisible()
  } })
  await expect(points(page)).toHaveText(['Corner'])
  await expect(page.getByRole('menu')).toHaveCount(0)

  // The same finger opens it again once the tool is closed.
  await button(page, 'Done').tap()
  await askMenu(page, at)
  await expect(page.getByRole('menu')).toBeVisible()
})

test('a hold opens the magnifier, sliding picks on lifting, and an end can be moved', async ({ page }) => {
  await boot(page)
  const { x, y } = await cube(page)
  await measure(page)
  const corner = (dx, dy, z) => toScreen(page, x + dx, y + dy, z)
  const camera = () => page.evaluate(() => window.__easyExtrude.cameraState().position)
  const before = await camera()

  // From the middle of the top onto its corner.
  const top = await toScreen(page, x, y, 100)
  const a = await corner(50, -50, 100)
  await fingers(page, [[top], [a]], { rest: true, beforeUp: async () => {
    await expect.poll(() => glassColours(page)).toBeGreaterThan(3)
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-glass.png' })
  } })
  await expect(glass(page)).toBeHidden()
  await expect(line(page)).toContainText('second point')
  await tap(page, x + 50, y + 50, 100)
  await expect(line(page)).toContainText('X 0 · Y 100 · Z 0')

  // Take hold of the second end and move it down one edge.
  const b = await corner(50, 50, 100), c = await corner(50, 50, 0)
  await fingers(page, [[b], [{ x: b.x, y: b.y + 12 }], [c]], { beforeUp: async () => {
    await expect(glass(page)).toContainText('141.421 mm')
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-end.png' })
  } })
  await expect(line(page)).toContainText('X 0 · Y 100 · Z 100')

  // None of it turned the view; a drag afterwards does.
  const after = await camera()
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1)
  await fingers(page, [0, 20, 60, 100].map(d => [{ x: 80 + d, y: 200 }]))
  const turned = await camera()
  expect(Math.hypot(turned.x - before.x, turned.y - before.y)).toBeGreaterThan(20)
})
