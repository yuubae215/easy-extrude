import { test, expect } from '@playwright/test'
import { boot, opened, toScreen } from './measuring.js'
import { store } from './uiStore.js'

/**
 * Measuring a big shape before its edges have been read (Issue 624): 1,300,000 triangles take the worker
 * longer than a person takes to press Measure, and reading them on the spot held the page for 3 seconds.
 */

/** A flat plate of 150 × 150 squares: above what is read aside. */
function plate(side = 150, step = 2) {
  const positions = [], indices = []
  for (let y = 0; y <= side; y++) for (let x = 0; x <= side; x++) positions.push(x * step, y * step, 0)
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) { const a = y * (side + 1) + x, b = a + side + 1; indices.push(a, a + 1, b, b, a + 1, b + 1) }
  const text = (array) => Buffer.from(array.buffer).toString('base64')
  return { type: 'ImportedMesh', id: 'plate', name: 'Plate', positions: text(new Float32Array(positions)), normals: text(new Float32Array(positions.map((_, i) => i % 3 === 2 ? 1 : 0))), indices: text(new Uint32Array(indices)), offset: { x: 0, y: 0, z: 0 } }
}

test('the pointer is told that the edges are being read, and measures once they are', async ({ page }) => {
  // The worker is given its work only when the test says so.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage
    window.__held = []
    Worker.prototype.postMessage = function (message, ...rest) {
      if (message?.positions && message?.indices) window.__held.push(() => send.call(this, message, ...rest))
      else send.call(this, message, ...rest)
    }
  })
  await boot(page)
  await opened(page, { version: '1.1', objects: [plate()], links: [] })
  expect(await page.evaluate(() => window.__held.length)).toBe(1)
  await page.keyboard.press('m')
  const at = await toScreen(page, 150, 150, 0)
  const status = () => store(page, 'return s.statusParts.map(p => p.text).join(" ")')
  await page.mouse.move(at.x, at.y)
  await expect.poll(status).toContain('Still reading the edges and faces of this shape')

  await page.evaluate(() => window.__held.forEach(send => send()))
  await expect.poll(async () => { await page.mouse.move(at.x + 1, at.y); await page.mouse.move(at.x, at.y); return status() }).not.toContain('Still reading')
  const corner = await toScreen(page, 300, 0, 0), other = await toScreen(page, 300, 300, 0)
  await page.mouse.click(corner.x, corner.y)
  await page.mouse.click(other.x, other.y)
  await expect(page.locator('body > div').filter({ hasText: /^300 mm/ }).first()).toBeVisible()
})
