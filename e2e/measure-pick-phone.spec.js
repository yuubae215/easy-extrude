import { test, expect } from '@playwright/test'
import { boot, cube, label, toScreen } from './measuring.js'

/** The three measurements with a finger: hold to see, lift to pick (ADR-213 D5, #555). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const bar = (page) => page.getByTestId('mobile-toolbar')
const button = (page, name) => bar(page).getByRole('button', { name, exact: true })
const line = (page) => page.getByTestId('info-bar-status')

async function measure(page) {
  await button(page, 'Add').tap()
  await page.getByText('Measure Line').tap()
  await expect(button(page, 'Vertex')).toBeVisible()
}

/** Real touches: each entry is where the fingers are at one moment. */
async function fingers(page, path, beforeUp = async () => {}) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(({ x, y }, id) => ({ x, y, id })) })
  let down = 0
  for (const points of path) {
    for (; down < points.length; down++) await send('touchStart', points.slice(0, down + 1))
    await send('touchMove', points)
  }
  await beforeUp()
  await send('touchEnd', [])
}

test('an edge, a gap and a distance, by finger', async ({ page }) => {
  await boot(page)
  const { x, y } = await cube(page)
  const top = await toScreen(page, x, y, 100)
  const edge = await toScreen(page, x + 50, y, 100)

  // Slide from the face onto the edge: what lights up is what is measured on lifting.
  await measure(page)
  await button(page, 'Edge').tap()
  await expect(line(page)).toContainText('Edge only')
  await fingers(page, [[top], [edge]], async () => {
    await expect(line(page)).toContainText('100 mm')
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-phone-edge.png' })
  })
  await expect(label(page, /^100 mm\s*$/)).toBeVisible()

  // Two corners, found without any filter.
  await measure(page)
  for (const s of [-50, 50]) {
    const at = await toScreen(page, x + 50, y + s, 100)
    await page.touchscreen.tap(at.x, at.y)
  }
  await expect(label(page, /^100 mm\s*X 0 · Y 100 · Z 0$/)).toBeVisible()

  // The gap of two opposite faces: two fingers turn the view between them, and pick nothing.
  await measure(page)
  await button(page, 'Face').tap()
  const front = await toScreen(page, x + 50, y, 50)
  await page.touchscreen.tap(front.x, front.y)
  await expect(line(page)).toContainText('second face')
  await expect(button(page, 'Edge')).toBeDisabled()
  const seen = () => page.evaluate(() => window.__easyExtrude.cameraState().position)
  // Until the back face (−X) looks at the camera.
  for (let turns = 0; turns < 6 && (await seen()).x > x - 200; turns++) {
    await fingers(page, [0, 40, 80, 120].map(d => [{ x: 80 + d, y: 200 }, { x: 80 + d, y: 300 }]))
  }
  expect((await seen()).x).toBeLessThan(x - 200)
  await expect(line(page)).toContainText('second face')
  const back = await toScreen(page, x - 50, y, 50)
  await fingers(page, [[back]], async () => {
    await expect(line(page)).toContainText('100 mm')
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-phone-face.png' })
  })
  await expect(label(page, /^100 mm\s*$/)).toHaveCount(3)   // the edge, the two corners, the gap
  await expect(button(page, 'Grab')).toBeVisible()
})
