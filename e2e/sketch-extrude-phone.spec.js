/**
 * Drawing a rectangle with a finger and pulling it up. The height starts where the
 * finger lands, not where it left the rectangle, and goes on from there when the
 * finger comes down somewhere else.
 */
import { test, expect, devices } from '@playwright/test'
import { openLayout } from './layoutScene.js'

test.use({ ...devices['Pixel 5'] })

test('the height starts from where the finger lands, every time it lands', async ({ page }) => {
  await openLayout(page, { name: 'bare', entities: [
    { ref: 'b', type: 'Solid', name: 'Cube', position: { x: 0, y: 0, z: 50 }, dimensions: { x: 100, y: 100, z: 100 } },
  ] })
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const height = async () => parseFloat((await page.getByText(/^H [\d.]+$/).textContent()).slice(2))

  await page.getByRole('button', { name: 'Add', exact: true }).last().tap()
  await page.getByText('Sketch', { exact: true }).and(page.locator(':not(.ee-entity-label)')).first().tap()
  await touch('touchStart', { x: 150, y: 430 })
  for (let i = 1; i <= 5; i++) await touch('touchMove', { x: 150 + 20 * i, y: 430 + 14 * i })
  await touch('touchEnd')
  await page.getByRole('button', { name: 'Extrude', exact: true }).tap()
  await expect.poll(height).toBe(1)

  // Far above the rectangle, then far below (over the field for the exact height): the landing changes nothing, 40 px up adds.
  for (const y of [300, 560]) {
    const before = await height()
    await touch('touchStart', { x: 200, y })
    await touch('touchMove', { x: 200, y: y - 1 })
    await expect.poll(async () => Math.abs(await height() - before)).toBeLessThan(3)
    for (const d of [20, 40]) await touch('touchMove', { x: 200, y: y - d })
    await touch('touchEnd')
    await expect.poll(async () => await height() - before).toBeGreaterThan(8)
    expect(await height() - before).toBeLessThan(40)
  }
  await page.getByRole('button', { name: 'Confirm', exact: true }).tap()
  await expect(page.getByText(/^H [\d.]+$/)).toHaveCount(0)
})
