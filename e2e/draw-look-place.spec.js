import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'
import { places } from './lookPlaces.js'

/** One place on the part instead of the whole of it, drawn with a finger from the try bar (ADR-210). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const targets = (page) => store(page, 'return s.context.checks.map(c => c.predicate.target)')
const answers = (page) => store(page, 'return (s.context.trial?.checks ?? []).map(c => [c.question, c.status])')
const sizes = (page) => store(page, 'return s.context.valueBar.looks.map(l => [l.isPlace, !!l.placeRef])')
const choice = (page, what) => page.locator(`[data-look-choice="${what}"]`)
const touches = (page) => page.evaluate(() => window.__easyExtrude.touchGestures())

/** Real touches, so that OrbitControls sees the fingers too. `path` = one list of points per moment. */
async function fingers(page, path, beforeUp = async () => {}) {
  const cdp = await page.context().newCDPSession(page)
  const at = (pts) => pts.map(([x, y], id) => ({ x, y, id }))
  let down = 0
  for (const pts of path) {
    if (pts.length > down) for (let n = down + 1; n <= pts.length; n++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(pts.slice(0, n)) })
    else await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(pts) })
    down = pts.length
  }
  await beforeUp()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

const seenFrom = (page) => page.evaluate(() => { const { x, y, z } = window.__easyExtrude.cameraState().position; return [x, y, z].map(Math.round) })

/** The middle of the face, once the view has come to rest on it: the middle of what no panel covers. */
async function middle(page) {
  let last = null
  await expect.poll(async () => {
    const at = JSON.stringify(await seenFrom(page))
    const still = at === last
    last = at
    return still
  }, { intervals: [250] }).toBe(true)
  return [184, 300]
}

test('One place, one stroke, and the answer is about that place — then whole, again, anew, and undone', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
  await expect.poll(() => store(page, 'return s.outlinerItems.some(i => i.name === "Workpiece")')).toBe(true)
  await page.locator('[data-checks-hud] [data-try-value]').tap()
  await page.waitForTimeout(900)   // the view comes to rest on what is tried
  await expect(choice(page, 'whole')).toHaveAttribute('aria-pressed', 'true')
  if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOT + '-whole.png' }) }

  const home = await seenFrom(page)
  await choice(page, 'place').tap()
  await expect(page.locator('[data-trial-answers]')).toHaveCount(0)   // the bar leaves the part the screen
  const [x, y] = await middle(page)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-ask.png' })

  // A tap says no size, and beside the part is no place: it keeps asking.
  await page.touchscreen.tap(x, y)
  await expect(page.getByText('Drag from one corner of the place to the other.')).toBeVisible()
  await page.touchscreen.tap(20, 120)
  await expect(page.getByText('That was beside the part.')).toBeVisible()
  // Two fingers turn the view and draw nothing.
  const before = await touches(page)
  const from = await seenFrom(page)
  expect([before.one, before.two]).toEqual(['null', 'DOLLY_ROTATE'])
  await fingers(page, [[[x, y], [x + 60, y]], [[x + 6, y], [x + 66, y]], [[x - 10, y], [x + 50, y]], [[x - 30, y], [x + 30, y]]])
  expect(await seenFrom(page)).not.toEqual(from)
  expect(await places(page)).toEqual([])

  const shot = async () => { if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-mid.png' }) }
  const stroke = async () => { const [cx, cy] = await middle(page); await fingers(page, [[[cx - 25, cy - 15]], [[cx, cy]], [[cx + 25, cy + 15]]], shot) }
  await stroke()
  await expect.poll(() => places(page)).toEqual(['Place 1'])
  const asked = () => store(page, 'return s.context.checks.map(c => c.predicate.minPixels ?? null)')
  expect(await asked()).toEqual([null])   // 400 across the part are not 400 across a mark on it
  const [place] = await targets(page)
  expect(place).toMatch(/^workpiece_place/)
  await expect.poll(async () => (await answers(page))[0]?.[0]).toMatch(/“Place 1”/)
  await expect(page.locator('[data-trial-yes-range]')).toBeInViewport()
  await expect(page.getByText(/this answer leaves out: how many pixels/)).toBeInViewport()
  await expect(page.locator('[data-ask-for-decision]')).toBeInViewport()
  await expect.poll(() => seenFrom(page)).toEqual(home)   // back beside the camera that has to see it
  const after = await touches(page)
  expect([after.one, after.two]).toEqual(['ROTATE', 'DOLLY_PAN'])
  if (process.env.SHOT) { await page.waitForTimeout(6000); await page.screenshot({ path: process.env.SHOT + '-drawn.png' }) }

  // Back to the whole part and again to the place: the place is still there, no second stroke.
  await choice(page, 'whole').tap()
  await expect.poll(() => targets(page)).toEqual(['workpiece'])
  expect(await asked()).toEqual([400])
  await choice(page, 'place').tap()
  await expect.poll(() => targets(page)).toEqual([place])
  expect(await sizes(page)).toEqual([[true, true]])

  // Drawn again it is the same place, elsewhere; one Undo takes one step back.
  await choice(page, 'redraw').tap()
  await stroke()
  await expect.poll(() => store(page, 'return s.context.lookDrawing')).toBe(false)
  expect(await places(page)).toEqual(['Place 1'])
  for (let i = 0; i < 4; i++) await store(page, 's.callbacks.onUndoClick()')
  await expect.poll(() => targets(page)).toEqual(['workpiece'])
  expect(await asked()).toEqual([400])
  expect(await places(page)).toEqual([])
  expect(await store(page, 'return s.undoEnabled')).toBe(false)

  // Closing while it asks ends the drawing and gives the fingers back.
  await choice(page, 'place').tap()
  await page.locator('[data-trial-bar]').getByRole('button', { name: 'Close' }).tap()
  expect(await store(page, 'return [s.context.lookDrawing, s.context.valueBar]')).toEqual([false, null])
  expect((await touches(page)).one).toBe('ROTATE')
})

test('another file while it asks keeps its own view and gives the fingers back', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
  await page.locator('[data-checks-hud] [data-try-value]').tap()
  await middle(page)
  const home = await seenFrom(page)
  await choice(page, 'place').tap()
  await expect.poll(() => store(page, 'return s.context.lookDrawing')).toBe(true)
  await page.waitForTimeout(900)
  await store(page, "s.callbacks.onSelectTemplate('cell_robotics')")
  await expect.poll(() => store(page, 'return [s.context.lookDrawing, s.context.valueBar]')).toEqual([false, null])
  expect((await touches(page)).one).toBe('ROTATE')
  await expect.poll(() => store(page, 'return s.outlinerItems.length')).toBeGreaterThan(3)
  await middle(page)
  expect(await seenFrom(page)).not.toEqual(home)
})

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false })
  test('from Properties a stroke gives place and size at once; Esc leaves nothing; the bar stays whole while drawing', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
    await page.goto('./')
    await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
    await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
    await expect.poll(() => store(page, 'return s.outlinerItems.some(i => i.name === "Workpiece")')).toBe(true)
    await store(page, 's.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === "Workpiece").id)')
    const ask = () => store(page, 's.callbacks.onAddLookPlace(s.outlinerItems.find(i => i.name === "Workpiece").id)')
    await ask()
    await page.keyboard.press('Escape')
    expect(await store(page, 'return s.context.lookDrawing')).toBe(false)

    await ask()
    await middle(page)
    const box = await page.locator('.ee-entity-label', { hasText: /^Workpiece$/ }).boundingBox()
    const [x, y] = [box.x + box.width / 2, box.y + box.height + 25]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 40, y + 2, { steps: 4 })
    await page.mouse.up()
    await expect.poll(() => places(page)).toEqual(['Place 1'])
    await expect(page.getByLabel('size along X')).not.toHaveValue('')

    // In the bar on a wide layout the answers stay beside the drawing, and Whole part calls it off.
    await page.locator('[data-checks-hud] [data-try-value]').click()
    await choice(page, 'place').click()
    await expect.poll(() => targets(page)).toEqual([expect.stringMatching(/^workpiece_place/)])   // the one just drawn
    await choice(page, 'redraw').click()
    await expect(page.locator('[data-trial-answers]')).toBeVisible()
    if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOT + '-wide.png' }) }
    await choice(page, 'whole').click()
    await expect.poll(() => targets(page)).toEqual(['workpiece'])
    expect(await store(page, 'return s.context.lookDrawing')).toBe(false)
  })
})
