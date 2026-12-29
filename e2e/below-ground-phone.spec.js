/**
 * ADR-170 S4 — a thing below the ground keeps its height when it is moved across
 * with the stack assist on (the phone's default), and lands on what is under it down
 * there. A typed height the floor refuses says why, and the field shows the real one.
 */
import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { pick } from './lookPlaces.js'

test.use({ ...devices['Pixel 5'] })

const zone = (ref, name, z, x0) => ({
  ref, type: 'AnnotatedRegion', name, placeType: 'Zone',
  vertices: [{ x: x0, y: 0, z }, { x: x0 + 1000, y: 0, z }, { x: x0 + 1000, y: 1000, z }, { x: x0, y: 1000, z }],
})
const box = (ref, name, x, bottom, size = 100) => ({
  ref, type: 'Solid', name, position: { x, y: 500, z: bottom + size / 2 }, dimensions: { x: size, y: size, z: size },
})
const contains = (source, target) => ({ source, target, jointType: null, semanticType: 'contains' })
const stateOf = (page, name) => page.evaluate(n => window.__easyExtrude.placementState().find(o => o.name === n), name)

async function open(page, entities, constraints = []) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude?.loadLayout === 'function')).toBe(true)
  expect(await page.evaluate(dsl => window.__easyExtrude.loadLayout(dsl),
    { version: 'layout/1.1', meta: { name: 'below' }, entities, constraints })).toBe(true)
}

/** Grab with the toolbar, drag a finger sideways along X, confirm. */
async function slide(page, dx) {
  await page.getByRole('button', { name: 'Grab', exact: true }).tap()
  await page.getByRole('button', { name: 'Along X', exact: true }).tap()
  await drag(page, dx)
}
async function drag(page, dx) {
  const cdp = await page.context().newCDPSession(page)
  const at = i => [{ x: 150 + dx * i / 6, y: 330 }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.getByRole('button', { name: 'Confirm', exact: true }).tap()
}

for (const [name, why] of [['Pump', 'belongs to the pit'], ['Loose', 'belongs to nothing']]) {
  test(`a thing in a pit that ${why} stays down when moved across, twice`, async ({ page }) => {
    await open(page, [zone('p', 'Pit', -1000, 0), box('m', name, 300, -1000)], name === 'Pump' ? [contains('p', 'm')] : [])
    await pick(page, name)
    for (let i = 0; i < 2; i++) {
      const from = (await stateOf(page, name)).footprint.x
      await slide(page, 60)
      await expect.poll(async () => Math.abs((await stateOf(page, name)).footprint.x - from)).toBeGreaterThan(5)
      expect((await stateOf(page, name)).bottomZ).toBeCloseTo(-1000, 3)
    }
    // Free of an axis too: the plain grab is the one a finger makes first.
    const from = (await stateOf(page, name)).footprint
    await page.getByRole('button', { name: 'Grab', exact: true }).tap()
    await drag(page, 40)
    await expect.poll(async () => {
      const at = (await stateOf(page, name)).footprint
      return Math.hypot(at.x - from.x, at.y - from.y)
    }).toBeGreaterThan(5)
    expect((await stateOf(page, name)).bottomZ).toBeCloseTo(-1000, 3)
    await expect(page.getByText(/Below (ground level|its zone floor)/)).toHaveCount(0)
  })
}

test('down there a body still catches what is moved over it, and is named as its support', async ({ page }) => {
  await open(page, [box('b', 'Bench', 500, -1000, 600), box('t', 'Part', 500, -400)])
  const bench = (await stateOf(page, 'Bench')).id
  expect((await stateOf(page, 'Part')).support).toEqual({ kind: 'entity', id: bench })
  expect((await stateOf(page, 'Bench')).support, 'nothing holds a thing that hangs below the ground').toBeNull()
})

test('a typed height the floor stops says why, and the field goes back to the real height', async ({ page }) => {
  await open(page, [zone('f', 'Cell floor', 0, 0), box('w', 'Work', 500, 0)], [contains('f', 'w')])
  await pick(page, 'Work')
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  const z = page.locator('input[type=number]:visible').nth(2)
  for (let i = 0; i < 2; i++) {
    await z.fill('-400')
    await z.press('Enter')
    await expect(page.getByText(/stops at its zone floor \(Z = 0 mm\).*tap Stack/).first()).toBeVisible()
    await expect(z).toHaveValue('50')
    expect((await stateOf(page, 'Work')).bottomZ).toBeCloseTo(0, 3)
  }
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-refused.png` })
  // Up is still free, and says nothing new.
  await z.fill('250')
  await z.press('Enter')
  await expect(z).toHaveValue('250')
  expect((await stateOf(page, 'Work')).bottomZ).toBeCloseTo(200, 3)
})
