import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'
import { pressRow, viewStill } from './measuring.js'

/** In the cell where values are decided together, what is bolted on goes with what carries it. */
test('the guides go with the conveyor, and come back with one Undo', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  const places = () => page.evaluate(() => Object.fromEntries(window.__easyExtrude.placementState()
    .filter(o => ['Conveyor', 'Guide left', 'Guide right'].includes(o.name)).map(o => [o.name, [o.footprint.x, o.footprint.y].map(Math.round)])))
  /** Where the guides stand from the conveyor. */
  const beside = async () => { const p = await places(); return ['Guide left', 'Guide right'].map(g => p[g].map((v, i) => v - p.Conveyor[i])) }
  const bolted = [[0, 70], [0, -70]]
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  expect(await beside()).toEqual(bolted)

  await page.locator('[data-many-bar]').getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('[data-many-bar]')).toHaveCount(0)
  const stood = await places()

  await pressRow(page, 'Conveyor')
  await viewStill(page)
  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 3 + 20, { steps: 8 })
  await page.mouse.click(box.x + box.width / 2 + 120, box.y + box.height / 3 + 20)
  await expect.poll(async () => Math.abs((await places()).Conveyor[1] - stood.Conveyor[1])).toBeGreaterThan(50)
  await expect.poll(beside).toEqual(bolted)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-conveyor.png' })

  await page.keyboard.press('Control+z')
  await expect.poll(places).toEqual(stood)
})
