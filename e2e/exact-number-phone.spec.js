import { test, expect, devices } from '@playwright/test'
import { openLayout } from './layoutScene.js'
import { store } from './uiStore.js'

/** Every number a keyboard types into an operation, a finger can too (Issue 621). */
test.use({ ...devices['Pixel 5'] })

const button = (page, name) => page.getByTestId('mobile-toolbar').getByRole('button', { name, exact: true })
const field = page => page.locator('[data-operation-number] input')
/** Size and place, read in Properties, which is a drawer over the view here: opened and closed again. */
const shape = async page => {
  await store(page, 's.callbacks.onNPanelToggle()')
  await expect.poll(() => store(page, 'return s.nPanelVisible && !!s.nPanelData?.bodySize')).toBe(true)
  const read = await store(page, 'const p = s.nPanelData; return { size: [p.bodySize.x, p.bodySize.y, p.bodySize.z].map(Math.round), at: [p.centroid.x, p.centroid.y, p.centroid.z].map(v => Math.round(v) + 0) }')
  await store(page, 's.callbacks.onNPanelToggle()')
  await expect.poll(() => store(page, 'return s.nPanelVisible')).toBe(false)
  return read
}

test.beforeEach(async ({ page }) => {
  await openLayout(page, { name: 'bare', entities: [
    { ref: 'b', type: 'Solid', name: 'Cube', position: { x: 0, y: 0, z: 50 }, dimensions: { x: 100, y: 100, z: 100 } },
  ] })
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Cube').id)")
  await expect.poll(() => shape(page)).toEqual({ size: [100, 100, 100], at: [0, 0, 50] })
})

test('a place, an angle and a side are set to the number typed', async ({ page }) => {
  await button(page, 'Grab').tap()
  await expect(field(page), 'which way first').toHaveCount(0)
  await button(page, 'Along X').tap()
  await field(page).fill('30')
  await page.getByRole('button', { name: 'Turn the sign round' }).tap()
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-number.png` })
  await button(page, 'Confirm').tap()
  await expect.poll(() => shape(page)).toEqual({ size: [100, 100, 100], at: [-30, 0, 50] })
  await expect(field(page)).toHaveCount(0)

  await button(page, 'Rotate').tap()
  await button(page, 'Turn Z').tap()
  await field(page).fill('90')
  await button(page, 'Confirm').tap()
  await page.getByRole('banner').getByLabel('Undo').tap()
  await page.getByRole('banner').getByLabel('Undo').tap()
  await expect.poll(() => shape(page)).toEqual({ size: [100, 100, 100], at: [0, 0, 50] })

  await button(page, 'Edit').tap()
  await button(page, 'Face').tap()
  const canvas = await page.locator('#canvas-container canvas').boundingBox()
  await page.touchscreen.tap(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
  await field(page).fill('25')
  await button(page, 'Confirm').tap()
  await button(page, 'Back').tap()
  await expect.poll(async () => (await shape(page)).size.toSorted((a, b) => a - b)).toEqual([100, 100, 125])
})

test('the number and the offer of the same Grab stand one above the other, and both leave the 3D view above the panel free', async ({ page }) => {
  await openLayout(page, { name: 'bench', entities: [
    { ref: 'a', type: 'Solid', name: 'Bench', position: { x: 0, y: 0, z: 50 }, dimensions: { x: 600, y: 600, z: 100 } },
    { ref: 'b', type: 'Solid', name: 'Cube', position: { x: 0, y: 0, z: 150 }, dimensions: { x: 100, y: 100, z: 100 } },
  ] })
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Cube').id)")
  await button(page, 'Grab').tap()
  await button(page, 'Along X').tap()
  const number = await page.locator('[data-operation-number]').boundingBox()
  const offer = await page.locator('[data-drag-offer]').boundingBox()
  expect(offer.y + offer.height).toBeLessThanOrEqual(number.y)
  const row = await page.getByTestId('mobile-toolbar').boundingBox()
  expect(row.y - (number.y + number.height)).toBeGreaterThanOrEqual(0)
  expect(row.y - (number.y + number.height)).toBeLessThan(20)
})

test('the height of a sketch', async ({ page }) => {
  await page.getByRole('button', { name: 'Add', exact: true }).last().tap()
  await page.getByText('Sketch', { exact: true }).and(page.locator(':not(.ee-entity-label)')).first().tap()
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await touch('touchStart', { x: 150, y: 430 })
  for (let i = 1; i <= 5; i++) await touch('touchMove', { x: 150 + 20 * i, y: 430 + 14 * i })
  await touch('touchEnd')
  await button(page, 'Extrude').tap()
  await field(page).fill('72,5')
  await expect(page.getByText(/^H 72\.5/)).toBeVisible()
  await button(page, 'Confirm').tap()
  await expect(field(page)).toHaveCount(0)
})
