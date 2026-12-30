import { test, expect } from '@playwright/test'
import { exported, label, opened, toScreen, viewStill } from './measuring.js'

/** From the robot's base to its TCP and its flange: coordinate frames are measured with a finger (ADR-220 D11, D12). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const button = (page, name) => page.getByTestId('mobile-toolbar').getByRole('button', { name, exact: true })
const points = (page) => page.getByTestId('measure-point').filter({ visible: true })

test('the base of the robot, its TCP and its flange are measured, and a kept line still names them after opening the file again', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).tap()
  const robots = () => page.evaluate(() => window.__easyExtrude?.robotState?.() ?? [])
  await expect.poll(async () => (await robots()).length).toBe(1)
  await viewStill(page)
  // The arm reaches out toward the view and its flange stands behind the view's own buttons: look from farther to the side.
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y]) => ({ x, y })) })
  await touch('touchStart', [300, 540])
  for (const x of [260, 220, 180]) await touch('touchMove', [x, 540])
  await page.waitForTimeout(150)   // the finger rests before it lifts, or the browser takes the next tap as the one that stops a fling
  await touch('touchEnd')
  await viewStill(page)

  await button(page, 'Add').tap()
  await page.getByText('Measure Line').tap()
  const [base, tcp, flange] = await page.evaluate(() => {
    const [robot] = window.__easyExtrude.tcpState().robots
    const { footprint, bottomZ } = window.__easyExtrude.placementState().find(o => o.id === robot.id)
    return [[footprint.x, footprint.y, bottomZ], ...[robot.sceneTcp, robot.flange].map(p => [p.x, p.y, p.z])]
  })
  const tap = async (p) => { const at = await toScreen(page, ...p); await page.touchscreen.tap(at.x, at.y) }
  await tap(base)
  await expect(points(page)).toHaveText(['Robot base · robot_base'])
  await tap(tcp)
  await expect(points(page)).toHaveText(['Robot base · robot_base', 'TCP · robot_base'])
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-frames.png' })
  const mm = Math.hypot(...base.map((c, i) => c - tcp[i]))
  await expect(label(page, new RegExp(`^${Math.floor(mm)}[. ]`))).toBeVisible()

  // The hand of this sample is 150 mm long.
  await tap(flange)
  await expect(points(page)).toHaveText(['Flange · robot_base'])
  await tap(tcp)
  await expect(label(page, /^150 mm/)).toBeVisible()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-hand.png' })
  await button(page, 'Keep').tap()
  await button(page, 'Done').tap()
  await page.getByRole('button', { name: /^More/ }).tap()
  const scene = await exported(page)
  // The flange is the second point of the base (vertex 1).
  const { measures } = scene.objects.find(o => o.type === 'MeasureLine')
  const frames = scene.objects.filter(o => o.type === 'CoordinateFrame').map(o => o.id)
  expect(measures.from).toMatchObject({ type: 'vertex', index: 1 })
  expect(frames).toEqual(expect.arrayContaining([measures.from.objectId, measures.to.objectId]))

  // Opened again, the line still stands between them.
  await page.getByRole('button', { name: /^More/ }).tap()
  await opened(page, scene)
  await expect(label(page, /^150 mm\s*$/)).toBeVisible()
})
