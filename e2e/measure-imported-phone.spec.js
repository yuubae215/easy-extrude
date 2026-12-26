import { createRequire } from 'node:module'
import { test, expect } from '@playwright/test'
import { boot, cube, exported, label, opened, toScreen } from './measuring.js'
import { bar, pickStep } from './stepImport.js'

/**
 * An L-shaped bracket with bolts, made by a CAD program: its edges, flat faces and holes are
 * measured with a finger, without the file knowing anything more than triangles (ADR-220).
 */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const FILE = createRequire(import.meta.url).resolve('occt-import-js/test/testfiles/cax-if/dm1-oc-214.stp')
const button = (page, name) => page.getByTestId('mobile-toolbar').getByRole('button', { name, exact: true })
const points = (page) => page.getByTestId('measure-point').filter({ visible: true })
const tap = async (page, ...p) => { const at = await toScreen(page, ...p); await page.touchscreen.tap(at.x, at.y) }

test('the edges, faces and holes of an imported part are measured, and a kept size is there after opening the file again', async ({ page }) => {
  await boot(page)
  // The Cube stands where the part comes in.
  const { x, y } = await cube(page)
  await tap(page, x + 50, y, 50)
  await button(page, 'Delete').tap()
  await button(page, 'Add').tap()
  await pickStep(page, FILE, 'tap')
  await expect(bar(page, 'checking')).toBeVisible()
  await bar(page).getByRole('button', { name: 'Import', exact: true }).tap()
  await expect(bar(page)).toHaveCount(0)
  await button(page, 'Add').tap()
  await page.getByText('Measure Line').tap()

  // A straight edge, whole, and a round one as its diameter.
  await button(page, 'Edge').tap()
  await tap(page, 50, -50, 10)
  await expect(label(page, /^100 mm\s*$/)).toBeVisible()
  await tap(page, 43.8, -70.4, 13)
  await expect(label(page, /^⌀ 15 mm\s*$/)).toBeVisible()
  await button(page, 'Keep').tap()
  await button(page, 'Edge').tap()

  // Two flat faces.
  await button(page, 'Face').tap()
  await tap(page, 10, -80, 45)
  await tap(page, 50, -50, 5)
  await expect(label(page, /^40 mm\s*$/)).toBeVisible()
  await button(page, 'Face').tap()

  // From the middle of one bolt to the middle of another, with no filter: a round edge marks its
  // centre, a tap there measures from it, and the next round edge means its own centre (ADR-220 D8, D9).
  const eye = () => page.evaluate(() => window.__easyExtrude.cameraState().position)
  const before = await eye()
  await tap(page, 43.8, -70.4, 13)
  await expect(label(page, /^⌀ 15 mm\s*$/)).toHaveCount(2)
  await tap(page, 42.5, -63, 13)
  await expect(points(page)).toHaveText(['Center · ⌀ 15 mm'])
  await tap(page, 21.3, -57.4, 13)
  await expect(points(page)).toHaveText(['Center · ⌀ 15 mm', 'Center · ⌀ 15 mm'])
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-centers.png' })
  await expect(label(page, /^25\.98\d* mm/)).toBeVisible()
  await page.waitForTimeout(500)
  expect(await eye(), 'two quick taps are two picks, not a double tap').toEqual(before)
  await button(page, 'Done').tap()

  await page.getByRole('button', { name: /^More/ }).tap()
  const scene = await exported(page)
  const line = scene.objects.find(o => o.type === 'MeasureLine')
  expect(line.measures).toMatchObject({ kind: 'edgeLength', edge: { type: 'edge' } })
  await page.getByRole('button', { name: /^More/ }).tap()
  await opened(page, scene)
  await expect(label(page, /^⌀ 15 mm\s*$/)).toBeVisible()
})
