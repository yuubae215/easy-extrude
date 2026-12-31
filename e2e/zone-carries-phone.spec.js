import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/** Moving the area moves what belongs to it, and only that (ADR-170 S5), at the size of a phone. */
test.use({ ...devices['Pixel 5'] })

const IN_CELL = ['Cell footprint', 'Workbench', 'Robot pedestal', 'Supply bin (bulk workpieces)', 'Workpiece 1', 'Workpiece 3', 'Output tray', 'robot_base']

async function openCell(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).tap()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude?.robotState?.().length)).toBe(1)
}
const places = (page) => page.evaluate(() => Object.fromEntries(window.__easyExtrude.placementState()
  .filter(o => o.footprint).map(o => [o.name, [Math.round(o.footprint.x), Math.round(o.footprint.y), Math.round(o.bottomZ)]])))
const select = (page, name) => store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === ${JSON.stringify(name)}).id)`)
const type = (page, axis, value) => store(page, `s.callbacks.onNPanelLocationChange('${axis}', ${value})`)

/** How far each thing is from where `was` had it, [x, y, z]. */
const shift = async (page, was) => {
  const now = await places(page)
  return Object.fromEntries(Object.keys(was).map(n => [n, now[n].map((v, i) => v - was[n][i])]))
}
const allBy = (d) => Object.fromEntries(IN_CELL.map(n => [n, d]))
const cellShift = async (page, was) => {
  const all = await shift(page, was)
  return Object.fromEntries(IN_CELL.map(n => [n, all[n]]))
}
const undo = (page) => page.keyboard.press('Control+z')

test('the whole cell goes with its area, twice, and comes back; the socket in the floor stays', async ({ page }) => {
  await openCell(page)
  const was = await places(page)
  await select(page, 'Cell footprint')
  await type(page, 'x', was['Cell footprint'][0] + 500)
  await expect.poll(() => cellShift(page, was)).toEqual(allBy([500, 0, 0]))
  await select(page, 'Cell footprint')
  await type(page, 'y', -300)
  await expect.poll(() => cellShift(page, was)).toEqual(allBy([500, -300, 0]))
  expect((await shift(page, was))['Power inlet (100V)']).toEqual([0, 0, 0])

  await undo(page)
  await expect.poll(() => cellShift(page, was)).toEqual(allBy([500, 0, 0]))
  await undo(page)
  await expect.poll(() => cellShift(page, was)).toEqual(allBy([0, 0, 0]))
})

test('a finger that drags the area drags the cell; letting go of the drag puts all of it back', async ({ page }) => {
  await openCell(page)
  const was = await places(page)
  await select(page, 'Cell footprint')
  await store(page, 's.outlinerDrawerOpen && s.callbacks.onOutlinerToggle?.()')
  const cdp = await page.context().newCDPSession(page)
  const slide = async () => {
    await page.getByRole('button', { name: 'Grab', exact: true }).tap()
    await page.getByRole('button', { name: 'Along X', exact: true }).tap()
    // The finger comes down twice in one grab: each time what is carried is read anew.
    for (let n = 0; n < 2; n++) {
      const at = i => [{ x: 150 + 10 * i, y: 330 }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
      for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
  }
  await slide()
  await page.getByRole('button', { name: 'Cancel', exact: true }).tap()
  await expect.poll(() => cellShift(page, was)).toEqual(allBy([0, 0, 0]))

  await slide()
  await page.getByRole('button', { name: 'Confirm', exact: true }).tap()
  await expect.poll(async () => Math.abs((await cellShift(page, was)).Workbench[0])).toBeGreaterThan(20)
  const moved = await cellShift(page, was)
  for (const n of IN_CELL) expect(Math.abs(moved[n][0] - moved.Workbench[0]), n).toBeLessThanOrEqual(1)
})

test('one thing moved by itself leaves the area and the rest', async ({ page }) => {
  await openCell(page)
  const was = await places(page)
  await select(page, 'Workbench')
  await type(page, 'x', 200)
  await expect.poll(async () => (await cellShift(page, was)).Workbench).toEqual([200, 0, 0])
  const after = await cellShift(page, was)
  expect(after['Cell footprint']).toEqual([0, 0, 0])
  expect(after['Output tray']).toEqual([0, 0, 0])
  // A stand moved by itself keeps the robot bolted to it, in the file too.
  await select(page, 'Robot pedestal')
  await type(page, 'x', was['Robot pedestal'][0] + 100)
  await expect.poll(async () => { const s = await cellShift(page, was); return [s['Robot pedestal'], s.robot_base] }).toEqual([[100, 0, 0], [100, 0, 0]])
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.robotState().length)).toBe(1)
})

test('a bench moved by itself says what it left in the air and brings it along, or takes it from the start (Issue 614)', async ({ page }) => {
  await openCell(page)
  const was = await places(page)
  const others = IN_CELL.filter(n => n !== 'Cell footprint')
  const went = async () => { const s = await cellShift(page, was); return others.map(n => s[n]) }
  const all = d => others.map(() => d)

  await select(page, 'Workbench')
  await type(page, 'x', 400)
  await expect(page.getByText(/things that stood on “Workbench” stayed where they were/)).toBeVisible()
  await page.getByRole('button', { name: 'Take them along', exact: true }).tap()
  await expect.poll(went).toEqual(all([400, 0, 0]))
  await expect(page.getByRole('button', { name: 'Take them along', exact: true })).toHaveCount(0)
  await undo(page)
  await expect.poll(async () => (await cellShift(page, was))['Output tray']).toEqual([0, 0, 0])
  await undo(page)
  await expect.poll(went).toEqual(all([0, 0, 0]))

  // Said once in Properties, it holds for every move that follows.
  if (!await store(page, 'return s.nPanelVisible')) await store(page, 's.callbacks.onNPanelToggle()')
  await select(page, 'Workbench')
  await page.locator('[data-take-standing] input').tap()
  await expect.poll(() => store(page, 'return s.nPanelData?.standing ?? null')).toMatchObject({ on: true })
  await type(page, 'y', 200)
  await expect.poll(went).toEqual(all([0, 200, 0]))
  await expect(page.getByText(/stayed where/)).toHaveCount(0)
  await undo(page)
  await expect.poll(went).toEqual(all([0, 0, 0]))
})
