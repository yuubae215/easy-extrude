import { test, expect } from '@playwright/test'

/**
 * Operation exit E2E — Issues #491 and #497.
 *
 * Grab and Rotate are confirmed by Enter on a keyboard, and on touch only by the
 * operation toolbar (a finger's release does not confirm — ADR-023 §6). The
 * toolbar's presence used to follow the layout width alone, and the onboarding
 * card's presence the input alone, so two device shapes had no working exit:
 *
 * - narrow window + mouse (#497): the toolbar was drawn, but the desktop quest
 *   card sat on top of it and took the click meant for Confirm.
 * - wide layout + touch (#491): a landscape phone or a tablet — the toolbar was
 *   not drawn at all, so a grab started from the long-press menu could not end.
 *
 * Each test drives the real input of its device (a mouse click, a finger tap)
 * and asks that the grab ends. `toolbarPresence` (unit-tested) owns the
 * rule; this lane asks the rendered result, which is where the card's z-order
 * hid the button from every unit test.
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
  const box = await page.locator('#canvas-container canvas').boundingBox()
  // The default scene's cube sits at the middle of the view.
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 + 10 }
}

const toolbar = page => page.getByTestId('mobile-toolbar')
const confirmButton = page => toolbar(page).getByRole('button', { name: /confirm/i })

async function longPress(page, { x, y }) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await page.waitForTimeout(700) // past the 400 ms long-press threshold
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

/** Tap the long-press menu's Grab — the visible "Grab" label nearest the press point. */
async function tapMenuGrab(page, at) {
  const p = await page.evaluate(({ x, y }) => {
    const hits = [...document.querySelectorAll('*')]
      .filter(e => e.childElementCount === 0 && e.textContent.trim() === 'Grab')
      .map(e => e.getBoundingClientRect())
      .filter(r => r.width > 0)
      .map(r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))
    hits.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))
    return hits[0] ?? null
  }, at)
  expect(p, 'the long-press menu offers Grab').not.toBeNull()
  await page.touchscreen.tap(p.x, p.y)
}

/** Nothing sits on top of the button: the point under its centre is inside it. */
async function expectUncovered(button) {
  const covered = await button.evaluate(el => {
    const r = el.getBoundingClientRect()
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return !el.contains(top)
  })
  expect(covered, 'no overlay covers the exit button').toBe(false)
}

test.describe('narrow window with a mouse (#497)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: false, isMobile: false })

  test('a mouse click on Confirm ends the grab', async ({ page }) => {
    const cube = await boot(page)
    await page.mouse.click(cube.x, cube.y)
    await page.keyboard.press('g')
    await page.mouse.move(cube.x + 40, cube.y + 30)
    await expect(confirmButton(page)).toBeVisible()

    await expectUncovered(confirmButton(page))

    await confirmButton(page).click()
    await expect(confirmButton(page)).toHaveCount(0)
    // Back to the standing row of the narrow layout.
    await expect(toolbar(page).getByRole('button', { name: /^add$/i })).toBeVisible()
  })
})

for (const [name, viewport] of [
  ['landscape phone', { width: 844, height: 390 }],
  ['tablet',          { width: 1024, height: 768 }],
]) {
  test.describe(`wide layout with touch — ${name} (#491)`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true })

    test('a grab from the long-press menu can be confirmed by a tap', async ({ page }) => {
      const cube = await boot(page)
      // Waiting: the standing row belongs to the narrow layout, not here.
      await expect(toolbar(page)).toHaveCount(0)

      await page.touchscreen.tap(cube.x, cube.y)
      await longPress(page, cube)
      await tapMenuGrab(page, cube)

      await expect(confirmButton(page)).toBeVisible()
      await expect(toolbar(page).getByRole('button', { name: /cancel/i })).toBeVisible()
      // The transient row is lifted past by the bottom-edge surfaces (EdgeOccupancy).
      await expectUncovered(confirmButton(page))

      const r = await confirmButton(page).boundingBox()
      await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2)
      // The exit row is gone with the operation, and the wide layout has no standing row.
      await expect(toolbar(page)).toHaveCount(0)
    })

    test('a grab can be cancelled by a tap', async ({ page }) => {
      const cube = await boot(page)
      await page.touchscreen.tap(cube.x, cube.y)
      await longPress(page, cube)
      await tapMenuGrab(page, cube)

      const cancel = toolbar(page).getByRole('button', { name: /cancel/i })
      await expect(cancel).toBeVisible()
      const r = await cancel.boundingBox()
      await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2)
      await expect(toolbar(page)).toHaveCount(0)
    })
  })
}
