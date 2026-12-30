import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/** A sketch that is left before anything is drawn leaves nothing behind (Issue 612). */
for (const key of ['Escape', 'Tab']) {
  test(`${key} leaves the sketch, and an empty one goes with it`, async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
    await page.goto('./')
    const names = () => store(page, "return s.outlinerItems.filter(i => /Cube$|Sketch/.test(i.name)).map(i => i.name)")
    await expect.poll(names).toEqual(['Cube'])
    const sketch = async () => {
      await page.getByRole('button', { name: /\+ Add/ }).click()
      await page.getByText('Sketch', { exact: true }).first().click()
      await expect.poll(() => store(page, 'return s.mode')).toBe('edit')
    }
    await sketch()
    await expect.poll(names).toEqual(['Cube', 'Sketch'])
    await page.keyboard.press(key)
    await expect.poll(() => store(page, 'return s.mode')).toBe('object')
    await expect.poll(names).toEqual(['Cube'])
    await expect(page.locator('.ee-entity-label', { hasText: 'Sketch' }), 'no name in the 3D view either').toBeHidden()

    await sketch()
    await page.mouse.move(640, 480); await page.mouse.down()
    await page.mouse.move(800, 540, { steps: 5 }); await page.mouse.up()
    await page.keyboard.press(key)
    await expect.poll(names, 'a drawn one stays').toEqual(['Cube', 'Sketch'])
  })
}
