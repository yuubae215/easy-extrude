import { test, expect, devices } from '@playwright/test'

/**
 * Tapping the middle of a box selects the box (ADR-198).
 *
 * Every tap is made TWICE: a box's Origin is drawn only once the box is
 * selected, so the first tap on an unselected box always looked right and it was
 * the second that landed on the Origin. The tapped pixel is projected from the
 * box's own centre, so the test does not depend on the boot camera.
 */
test.use({ ...devices['Pixel 5'] })

const selection = (page) => page.evaluate(() => {
  const s = window.__easyExtrude.selectionState()
  return { name: s.activeName, selected: s.objSelected, count: s.count }
})

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('./')
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
  await expect.poll(() => selection(page)).toEqual({ name: 'Cube', selected: true, count: 1 })
  // The camera must be still, or the projected centre is not where the tap lands.
  // Asked as a distance, not as equality: the orbit controls re-derive the position
  // each frame, and its last digits can keep changing on a camera that stands still.
  let last = null
  await expect.poll(async () => {
    const { x, y, z } = await page.evaluate(() => window.__easyExtrude.cameraState().position)
    const moved = last ? Math.hypot(x - last.x, y - last.y, z - last.z) : Infinity
    last = { x, y, z }
    return moved
  }, { intervals: [300] }).toBeLessThan(0.001)   // mm
}

/** Pixel of the starter cube's centre (100 mm, resting on the ground). */
const centre = (page) => page.evaluate(() => window.__easyExtrude.worldToScreen(0, 0, 50))

// Longer than a double-tap, so each tap is a selection of its own.
const pauseBetweenTaps = (page) => page.waitForTimeout(700)

/** One tap on the 3D view. The boot gesture card lies over it for a while and would take the tap. */
async function tapCanvas(page, at) {
  await expect.poll(() => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, at)).toBe('CANVAS')
  await page.touchscreen.tap(at.x, at.y)
  await pauseBetweenTaps(page)
}

test('the middle of a box selects the box, tap after tap, and Grab stays available', async ({ page }) => {
  await boot(page)
  // The Origin has to be drawn, or this would pass with nothing to get past.
  const origin = await page.evaluate(() => window.__easyExtrude.visibilityState().find(o => o.name === 'Origin'))
  expect(origin.drawn).toBe(true)

  const at = await centre(page)
  for (let i = 0; i < 2; i += 1) {
    await tapCanvas(page, at)
    expect(await selection(page)).toEqual({ name: 'Cube', selected: true, count: 1 })
  }
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Grab', exact: true })).toBeEnabled()
})

test('a frame added at the centre, and an axis tip outside the box, are still selected by tapping', async ({ page }) => {
  await boot(page)
  // A thin post: its Origin's axes reach well outside it. `Grip` sits exactly on the Origin.
  await page.evaluate(() => window.__easyExtrude.loadLayout({
    version: 'layout/1.1',
    strategy: 'manual',
    entities: [
      { ref: 'post', type: 'Solid', name: 'Post', dimensions: { x: 20, y: 20, z: 400 }, position: { x: 0, y: 0, z: 200 },
        frames: [{ ref: 'grip', name: 'Grip', translation: { x: 0, y: 0, z: 0 } }] },
      { ref: 'bare', type: 'Solid', name: 'Bare', dimensions: { x: 20, y: 20, z: 400 }, position: { x: 0, y: 300, z: 200 } },
    ],
  }))
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.visibilityState().some(o => o.name === 'Bare'))).toBe(true)
  await page.waitForTimeout(1500)   // the load frames the scene; the camera flight must end

  // `along` px from the box's centre, along its projected +X axis.
  const tapAt = async (y, along) => {
    const at = await page.evaluate(({ y, along }) => {
      const c = window.__easyExtrude.worldToScreen(0, y, 200)
      const x = window.__easyExtrude.worldToScreen(50, y, 200)
      const len = Math.hypot(x.x - c.x, x.y - c.y)
      return { x: c.x + (x.x - c.x) / len * along, y: c.y + (x.y - c.y) / len * along }
    }, { y, along })
    await tapCanvas(page, at)
    return (await selection(page)).name
  }

  // The added frame wins over the box that holds it, though the Origin is in the same place.
  // It is drawn once its box is selected, so the first tap is the box.
  expect(await tapAt(0, 0)).toBe('Post')
  expect(await tapAt(0, 0)).toBe('Grip')

  // The box without one: its middle is the box, the tip beyond its side is the Origin.
  expect(await tapAt(300, 0)).toBe('Bare')
  expect(await tapAt(300, 0)).toBe('Bare')
  expect(await tapAt(300, 25)).toBe('Origin')
})
