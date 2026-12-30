/**
 * A box brought beside another lies flat on its side and stays on the ground, also after a
 * face was pulled in Edit Mode: the pulled side leaves the body's origin off its middle
 * (ADR-040), and the snap used to read the origin as the middle — off by half the pull.
 */
import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { pick } from './lookPlaces.js'

test.use({ ...devices['Pixel 5'] })

const button = (page, name) => page.getByRole('button', { name, exact: true })
const at = (page, name) => page.evaluate(n => window.__easyExtrude.placementState().find(o => o.name === n), name)
const toScreen = (page, x) => page.evaluate(x => window.__easyExtrude.worldToScreen(x, 0, 50), x)
const typeAt = (page, axis, v) => store(page, `s.callbacks.onNPanelLocationChange('${axis}', ${v})`)

/**
 * One finger from `from` by the screen vector of world X `x0` → `x1`. With `until` the finger goes to
 * `near` (0..1 of the way) at once and on in small steps, until `until` holds: a frame costs up to a second in CI.
 */
async function dragX(page, from, x0, x1, { until = null, near = 0 } = {}) {
  const a = await toScreen(page, x0), b = await toScreen(page, x1), n = until ? 60 : 6
  const cdp = await page.context().newCDPSession(page)
  const finger = i => [{ x: from.x + (b.x - a.x) * i / n, y: from.y + (b.y - a.y) * i / n }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger(0) })
  let met = false
  for (let i = Math.max(1, Math.floor(n * near)); i <= n && !met; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: finger(i) })
    await page.evaluate(() => new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(r)) }).then(() => null))
    met = until ? await until() : false
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  return met
}

/** The bundled cube at the origin and a second one beside it at world X `x`, in no document. */
async function twoCubes(page, x) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await button(page, 'Add').tap()
  await page.getByText('Box', { exact: true }).tap()
  await expect.poll(async () => !!(await at(page, 'Cube.001'))).toBe(true)
  await pick(page, 'Cube.001')
  for (const [axis, v] of [['x', x], ['y', 0], ['z', 50]]) await typeAt(page, axis, v)
  await expect.poll(async () => (await at(page, 'Cube.001')).footprint.x).toBeCloseTo(x, 3)
}

/** Pull the +X side of `name` (its middle at world X `x`) and return how far it came. */
async function pullSide(page, name, x) {
  await pick(page, name)
  await button(page, 'Edit').tap()
  await button(page, 'Face').tap()
  await dragX(page, await toScreen(page, x + 50), x + 50, x + 130)
  await button(page, 'Back').tap()
  const grew = 2 * ((await at(page, name)).footprint.x - x)
  expect(grew).toBeGreaterThan(40)
  return grew
}

for (const [what, pulled, x] of [
  ['an untouched cube', null, 300], ['an untouched cube, the other way', null, -300],
  ['a cube pulled toward the other', 'Cube', 300], ['a cube pulled away from the other', 'Cube', -300],
  ['a cube brought to a pulled one', 'Cube.001', -300],
]) {
  test(`${what} lies flat beside the other, on the ground`, async ({ page }) => {
    await twoCubes(page, x)
    const grew = pulled ? await pullSide(page, pulled, pulled === 'Cube' ? 0 : x) : 0
    const mine = pulled === 'Cube' ? grew : 0, theirs = pulled === 'Cube.001' ? grew : 0
    // The middle of Cube when the two sides meet.
    const beside = x > 0 ? x - 50 - 50 - mine / 2 : x + 50 + theirs + 50 + mine / 2
    await pick(page, 'Cube')
    await button(page, 'Grab').tap()
    await button(page, 'Along X').tap()
    const met = await dragX(page, { x: 200, y: 450 }, 0, x, {
      near: 0.6 * (beside - mine / 2) / x,
      until: async () => Math.abs((await at(page, 'Cube')).footprint.x - beside) < 0.01,
    })
    expect(met, 'the snap holds the two sides together').toBe(true)
    await expect(page.getByTestId('info-bar')).toContainText('side of Cube.001')
    expect((await at(page, 'Cube')).bottomZ).toBeCloseTo(0, 3)
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${pulled}-${x}.png` })
    await button(page, 'Confirm').tap()
    await expect.poll(async () => (await at(page, 'Cube')).footprint.x).toBeCloseTo(beside, 1)
    expect((await at(page, 'Cube')).bottomZ).toBeCloseTo(0, 3)
  })
}

test('a typed place is where the middle of a pulled cube goes', async ({ page }) => {
  await twoCubes(page, 600)
  await pullSide(page, 'Cube', 0)
  await pick(page, 'Cube')
  await typeAt(page, 'x', 300)
  await expect.poll(async () => (await at(page, 'Cube')).footprint.x).toBeCloseTo(300, 3)
})
