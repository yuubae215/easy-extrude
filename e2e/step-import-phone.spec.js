import { test, expect } from '@playwright/test'
import { boot, exported, opened } from './measuring.js'
import { bar, expectBox, names, pickStep, stepFile } from './stepImport.js'

/** Taking a STEP file in with a finger, on a phone's width (ADR-217, #554). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

test('every button is on the screen and large enough, and the shape goes in as it was shown', async ({ page }) => {
  await boot(page)
  await page.getByTestId('mobile-toolbar').getByRole('button', { name: 'Add', exact: true }).tap()
  await pickStep(page, stepFile('bracket-m.step'), 'tap')
  await expect(bar(page, 'checking')).toBeVisible()

  for (const name of ['Z is up', 'Y is up', 'Cancel', 'Import']) {
    const button = bar(page).getByRole('button', { name })
    await expect(button).toBeInViewport({ ratio: 1 })
    expect((await button.boundingBox()).height, name).toBeGreaterThanOrEqual(44)
  }
  // Most of the screen is still the 3D view.
  expect((await bar(page).boundingBox()).y).toBeGreaterThan(684 / 2)

  await bar(page).getByRole('button', { name: 'Import' }).tap()
  await expect(bar(page)).toHaveCount(0)
  expect(await names(page)).toEqual(['Cube', 'bracket-m'])
  await page.getByRole('button', { name: /^More/ }).tap()
  expectBox(await exported(page), 'bracket-m', { min: [70, 0, 0], max: [130, 40, 30] })
})

/** One finger, down at `from`, slowly to `to`, still for a moment, and up. Lifted while it
 *  moves, it is a fling, and the browser takes a tap that comes right after one as "stop":
 *  the button gets pointerdown and pointerup but no click. */
async function drag(page, from, to) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  await send('touchStart', [from])
  for (let i = 1; i <= 8; i++) await send('touchMove', [{ x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 }])
  await page.waitForTimeout(200)
  await send('touchMove', [to])
  await send('touchEnd', [])
}

test('the shape is moved with Grab, put back with Undo, and stays where it was put when the file is opened again', async ({ page }) => {
  const tool = name => page.getByTestId('mobile-toolbar').getByRole('button', { name, exact: true })
  const where = () => page.evaluate(() => {
    const { x, y } = window.__easyExtrude.placementState().find(o => o.name === 'bracket-m').footprint
    return [x, y].map(v => Math.round(v * 100) / 100)
  })
  const box = async () => {
    await page.getByRole('button', { name: /^More/ }).tap()
    const scene = await exported(page)
    const { min, max } = scene.objects.find(o => o.name === 'bracket-m').boundingBox
    return { scene, min, size: ['x', 'y', 'z'].map(k => Math.round((max[k] - min[k]) * 100) / 100) }
  }

  await boot(page)
  await tool('Add').tap()
  await pickStep(page, stepFile('bracket-m.step'), 'tap')
  await bar(page).getByRole('button', { name: 'Import' }).tap()
  await expect(bar(page)).toHaveCount(0)
  const start = await where()

  await tool('Grab').tap()
  await drag(page, { x: 190, y: 330 }, { x: 220, y: 480 })
  await expect.poll(where).not.toEqual(start)
  await tool('Confirm').tap()
  const put = await where()
  expect(Math.hypot(put[0] - start[0], put[1] - start[1])).toBeGreaterThan(5)

  await page.getByRole('button', { name: 'Undo' }).tap()
  await expect.poll(where).toEqual(start)
  await page.getByRole('button', { name: 'Redo' }).tap()
  await expect.poll(where).toEqual(put)

  const saved = await box()
  expect(saved.size, 'moved, not changed').toEqual([60, 40, 30])
  expect(saved.min.z, 'not below the floor').toBeGreaterThanOrEqual(0)
  await page.getByRole('button', { name: /^More/ }).tap()
  await opened(page, saved.scene)
  await expect.poll(where).toEqual(put)
})

test('the shape is turned a quarter with Rotate, and is still turned when the file is opened again', async ({ page }) => {
  const tool = name => page.getByTestId('mobile-toolbar').getByRole('button', { name, exact: true })
  const box = async () => {
    await page.getByRole('button', { name: /^More/ }).tap()
    const scene = await exported(page)
    const { min, max } = scene.objects.find(o => o.name === 'bracket-m').boundingBox
    return { scene, min, size: ['x', 'y', 'z'].map(k => Math.round((max[k] - min[k]) * 100) / 100) }
  }
  const turn = async (axis, degrees) => {
    await tool('Rotate').tap()
    await tool(`Turn ${axis}`).tap()
    for (const key of degrees) await page.keyboard.press(key)
    await tool('Confirm').tap()
    await expect(tool('Rotate')).toBeVisible()
  }

  await boot(page)
  await tool('Delete').tap()   // the Cube stands where the shape comes in
  await tool('Add').tap()
  await pickStep(page, stepFile('bracket-m.step'), 'tap')
  await bar(page).getByRole('button', { name: 'Import' }).tap()
  await expect(bar(page)).toHaveCount(0)
  expect((await box()).size).toEqual([60, 40, 30])

  // With a finger: some turn, then back.
  await tool('Rotate').tap()
  await tool('Turn Z').tap()
  await drag(page, { x: 330, y: 400 }, { x: 120, y: 520 })
  await expect(page.getByText(/[1-9]\d*\.\d°/).last()).toBeVisible()
  await tool('Confirm').tap()
  await expect(tool('Rotate')).toBeVisible()
  const byFinger = (await box()).size
  expect(byFinger).not.toEqual([60, 40, 30])
  expect(byFinger[2]).toBe(30)
  await page.keyboard.press('Control+z')
  expect((await box()).size).toEqual([60, 40, 30])

  await turn('Z', '90')
  expect((await box()).size).toEqual([40, 60, 30])
  await turn('X', '90')
  const saved = await box()
  expect(saved.size).toEqual([40, 30, 60])
  expect(Math.abs(saved.min.z), 'stood up, it still stands on the floor').toBeLessThan(0.01)

  await page.getByRole('button', { name: /^More/ }).tap()
  await opened(page, saved.scene)
  const again = await box()
  expect(again.size).toEqual([40, 30, 60])
  expect(again.scene.objects.find(o => o.name === 'bracket-m').rotation).toEqual(saved.scene.objects.find(o => o.name === 'bracket-m').rotation)
})
