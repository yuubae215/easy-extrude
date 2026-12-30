import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/** The bottom line names the keys that do something now (Issue 612). */
test('the info bar follows the selection and the running operation', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  const bar = page.getByTestId('info-bar')
  await page.keyboard.press('n')

  await store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Cube').id)`)
  await expect(bar).toContainText('Grab')
  await expect(bar).toContainText('Rotate')
  await page.keyboard.press('g')
  await expect(bar).toContainText('Along one axis')
  await expect(bar).not.toContainText('Shift+A')
  await expect(bar).not.toContainText('Type the distance')
  await page.keyboard.press('x')
  await expect(bar).toContainText('Type the distance')
  await page.keyboard.press('Escape')
  await expect(bar).toContainText('Shift+A')
  await page.keyboard.press('r')
  await expect(bar).toContainText('X / Y / Z')
  await expect(bar).toContainText('Type the angle')
  // A typed angle turns a box about the vertical, so it stays on the floor; Z picks the axis it has.
  for (const key of ['z', '4', '5', 'Enter']) await page.keyboard.press(key)
  const turned = () => store(page, 'const t = s.nPanelData.turnedBy; return [t.x, t.y, t.z].map(v => Math.round(v) + 0)')
  await expect.poll(turned).toEqual([0, 0, 45])
  await page.keyboard.press('Control+z')
  await expect.poll(turned).toEqual([0, 0, 0])
  await page.keyboard.press('Tab')
  await expect(bar).toContainText('Extrude face')
})
