import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'
import { openPropertiesGroups } from './propertiesGroups.js'

/** A box takes the size and the angle that are typed in Properties, with a finger too (Issues 621, 612). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const shape = page => store(page, 'const p = s.nPanelData; return { size: [p.bodySize.x, p.bodySize.y, p.bodySize.z].map(v => Math.round(v) + 0), at: [p.centroid.x, p.centroid.y, p.centroid.z].map(v => Math.round(v) + 0), turned: [p.turnedBy.x, p.turnedBy.y, p.turnedBy.z].map(v => Math.round(v) + 0) }')

test('width, height and angle are typed; the bottom stays, and each comes back with one Undo', async ({ page }) => {
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Cube').id)")
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  const start = await shape(page)
  const type = async (section, row, value) => {
    const field = page.locator(`[data-section-title^="${section}"] input[type="number"]`).nth(row)
    const { height } = await field.boundingBox()
    expect(height).toBeGreaterThanOrEqual(44)
    await field.fill(String(value))
    await field.press('Enter')
  }
  await type('Size', 0, 160)
  await expect.poll(() => shape(page)).toEqual({ ...start, size: [160, 100, 100] })
  await type('Size', 2, 40)
  await expect.poll(() => shape(page)).toEqual({ ...start, size: [160, 100, 40], at: [0, 0, 20] })
  await type('Size', 2, -5)
  await expect(page.getByText('A size is more than 0')).toBeVisible()
  await type('Rotation', 2, 30)
  await expect.poll(async () => (await shape(page)).turned).toEqual([0, 0, 30])
  await type('Size', 1, 50)
  await expect.poll(async () => (await shape(page)).size).toEqual([160, 50, 40])
  for (let i = 0; i < 4; i++) await store(page, 's.callbacks.onUndoClick()')
  await expect.poll(() => shape(page)).toEqual(start)
})
