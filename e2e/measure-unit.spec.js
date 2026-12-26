import { test, expect } from '@playwright/test'

/**
 * A measurement reads in the scene's unit, millimetres (ADR-136, #555). The
 * boot Cube's 100 mm edge used to read `100.000 m`.
 */
test('the edge of the 100 mm Cube measures 100 mm, in the status bar and on the line', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)

  // The two ends of one top edge, snapped to as a person would, once the camera is still.
  const ends = () => page.evaluate(() => {
    const { footprint: { x, y }, bottomZ } = window.__easyExtrude.placementState().find(o => o.name === 'Cube')
    return [[x + 50, y - 50, bottomZ + 100], [x + 50, y + 50, bottomZ + 100]].map(p => window.__easyExtrude.worldToScreen(...p))
  })
  let last = await ends()
  await expect.poll(async () => {
    const before = last
    last = await ends()
    return Math.max(...last.map((p, i) => Math.hypot(p.x - before[i].x, p.y - before[i].y)))
  }).toBeLessThan(0.1)
  const [from, to] = last
  await page.mouse.move(from.x, from.y)
  await page.keyboard.press('m')
  await page.mouse.move(from.x + 1, from.y)
  await page.mouse.click(from.x, from.y)
  await page.mouse.move(to.x + 1, to.y)
  await page.mouse.move(to.x, to.y)
  await page.mouse.click(to.x, to.y)
  await expect(page.locator('header')).toContainText('100 mm')
  await expect(page.locator('header')).toContainText('X 0 · Y 100 · Z 0')
  await expect(page.locator('body > div').filter({ hasText: /^100 mm\s*X 0 · Y 100 · Z 0\s*Manhattan 100 mm$/ })).toBeVisible()   // on the line
})
