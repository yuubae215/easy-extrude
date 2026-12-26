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
  expectBox(await exported(page), 'bracket-m', { min: [0, 0, 0], max: [60, 40, 30] })
})

/** One finger, down at `from`, slowly to `to`, and up. */
async function drag(page, from, to) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  await send('touchStart', [from])
  for (let i = 1; i <= 8; i++) await send('touchMove', [{ x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 }])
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
