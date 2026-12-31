import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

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
 *   It then came for the exit alone, which left no place to begin one (#618).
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
    return el.contains(top) ? null : top?.closest('[data-testid], [data-tour-card]')?.outerHTML.slice(0, 200) ?? top?.outerHTML.slice(0, 200) ?? 'nothing'
  })
  expect(covered, 'no overlay covers the button').toBe(null)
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
  test.describe(`touch beyond a phone held upright — ${name} (#491, #618)`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true })

    test('a grab from the long-press menu can be confirmed by a tap', async ({ page }) => {
      const cube = await boot(page)
      await page.touchscreen.tap(cube.x, cube.y)
      // Waiting: a grab, an edit and an undo all have a place to begin (#618).
      for (const verb of [/^add$/i, /^grab$/i, /^edit$/i]) await expectUncovered(toolbar(page).getByRole('button', { name: verb }))
      await expect(page.getByRole('banner').getByLabel('Undo')).toBeVisible()
      await longPress(page, cube)
      await tapMenuGrab(page, cube)

      await expect(confirmButton(page)).toBeVisible()
      await expect(toolbar(page).getByRole('button', { name: /cancel/i })).toBeVisible()
      // The transient row is lifted past by the bottom-edge surfaces (EdgeOccupancy).
      await expectUncovered(confirmButton(page))

      const r = await confirmButton(page).boundingBox()
      await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2)
      // The exit row is gone with the operation, and the standing one is back.
      await expect(confirmButton(page)).toHaveCount(0)
      await expect(toolbar(page).getByRole('button', { name: /^grab$/i })).toBeVisible()
    })

    test('every operation of an upright phone is on the screen, also after the device is turned (#618)', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      const cube = await boot(page)
      const words = () => toolbar(page).getByRole('button').evaluateAll(bs => bs.map(b => b.textContent.trim()))
      const button = name => toolbar(page).getByRole('button', { name, exact: true })
      const upright = await words()
      await page.setViewportSize(viewport)
      await expect.poll(words, 'turning the device takes nothing away').toEqual(upright)
      await page.touchscreen.tap(viewport.width / 2, (await page.locator('#canvas-container canvas').boundingBox()).height / 2 + 10)
      for (const name of ['Grab', 'Rotate', 'Stack', 'Edit']) await expectUncovered(button(name))
      for (const name of ['Undo', 'Redo']) await expectUncovered(page.getByRole('banner').getByLabel(name))

      // While something moves, what the line at the bottom says stays on one line.
      await button('Grab').tap()
      const line = page.getByTestId('info-bar')
      expect((await line.boundingBox()).height).toBeLessThanOrEqual(32)
      await button('Cancel').tap()
      await button('Edit').tap()
      for (const name of ['Vertex', 'Edge', 'Face']) await expectUncovered(button(name))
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
      await expect(cancel).toHaveCount(0)
    })

    test('the requirements panel and what stands beside it do not lie over each other (#618)', async ({ page }) => {
      await page.addInitScript(() => { try { localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
      await boot(page)
      await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
      await expect.poll(() => store(page, 'return s.outlinerItems.some(i => i.name === "Workpiece")')).toBe(true)
      await store(page, 's.callbacks.onContextNegotiate()')
      const panel = page.locator('[data-floor-contents]').locator('..')
      await expect(panel).toBeVisible()
      await expect(page.getByText('Resolve conflicts').first()).toBeVisible()
      const top = (await panel.boundingBox()).y
      expect(top, 'it leaves the header alone').toBeGreaterThan(40)
      // Its title, its tabs and the place to answer are not under anything.
      await expectUncovered(page.getByText('Resolve conflicts').first())
      await page.getByRole('button', { name: /^Questions/ }).first().tap()
      await expectUncovered(page.getByRole('button', { name: /^Questions/ }).first())
      await expectUncovered(page.locator('[data-floor-contents]').getByRole('button', { name: 'Answer', exact: true }).first())
      const add = page.getByRole('button', { name: '+ Add', exact: true })
      const a = await add.count() ? await add.boundingBox() : null
      if (a && a.x >= 0) {   // a closed drawer waits left of the screen
        expect(a.y + a.height, 'the left list ends above it').toBeLessThanOrEqual(top)
      }
    })
  })
}
