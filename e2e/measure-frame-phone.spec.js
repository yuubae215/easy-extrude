import { test, expect } from '@playwright/test'
import { exported, label, opened, toScreen, viewStill } from './measuring.js'

/** From the robot's base to its hand: the origins of the coordinate frames are measured with a finger (ADR-220 D11). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const button = (page, name) => page.getByTestId('mobile-toolbar').getByRole('button', { name, exact: true })
const points = (page) => page.getByTestId('measure-point').filter({ visible: true })

test('the origin of the robot and of its hand are measured, and a kept line still names them after opening the file again', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).tap()
  const robots = () => page.evaluate(() => window.__easyExtrude?.robotState?.() ?? [])
  await expect.poll(async () => (await robots()).length).toBe(1)
  await viewStill(page)

  await button(page, 'Add').tap()
  await page.getByText('Measure Line').tap()
  const [base, tcp] = await page.evaluate(() => {
    const [robot] = window.__easyExtrude.tcpState().robots
    const { footprint, bottomZ } = window.__easyExtrude.placementState().find(o => o.id === robot.id)
    return [[footprint.x, footprint.y, bottomZ], [robot.sceneTcp.x, robot.sceneTcp.y, robot.sceneTcp.z]]
  })
  const tap = async (p) => { const at = await toScreen(page, ...p); await page.touchscreen.tap(at.x, at.y) }
  await tap(base)
  await expect(points(page)).toHaveText([/^Frame origin · /])
  await tap(tcp)
  await expect(points(page)).toHaveText([/^Frame origin · /, /^Frame origin · /])
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-frames.png' })
  const mm = Math.hypot(...base.map((c, i) => c - tcp[i]))
  await expect(label(page, new RegExp(`^${Math.floor(mm)}[. ]`))).toBeVisible()

  await button(page, 'Keep').tap()
  await button(page, 'Done').tap()
  await page.getByRole('button', { name: /^More/ }).tap()
  const scene = await exported(page)
  const { measures } = scene.objects.find(o => o.type === 'MeasureLine')
  const frames = scene.objects.filter(o => o.type === 'CoordinateFrame').map(o => o.id)
  expect(frames).toEqual(expect.arrayContaining([measures.from.objectId, measures.to.objectId]))

  // Opened again, the line still stands between them.
  await page.getByRole('button', { name: /^More/ }).tap()
  await opened(page, scene)
  await expect(label(page, new RegExp(`^${Math.floor(mm)}[. ]`))).toBeVisible()
})
