import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'
import { openPropertiesGroups } from './propertiesGroups.js'

/**
 * A side pulled in Edit Mode is the size of the body, in the document too (ADR-240): what is
 * brought in stands where it stood, and a body the document holds keeps its new size.
 */
const shape = page => store(page, 'const p = s.nPanelData; return { size: [p.bodySize.x, p.bodySize.y, p.bodySize.z], at: [p.centroid.x, p.centroid.y, p.centroid.z] }')
async function pull(page, at) {
  await page.keyboard.press('3')
  await page.mouse.move(...at)
  await page.mouse.click(...at)
  await page.keyboard.press('e')
  for (const k of '100') await page.keyboard.press(k)
  await page.keyboard.press('Enter')
}
async function tie(page, what, axis, from, to) {
  await page.locator(`[data-decide="${what}"]`).click()
  const form = page.locator('[data-decide-form]')
  await form.getByRole('button', { name: axis, exact: true }).click()
  await form.getByLabel(/^From/).fill(String(from))
  await form.getByLabel(/^To/).fill(String(to))
  await form.locator('[data-decide-add]').click()
}

test('a pulled side is the size, in the document as on the screen, unless a value decides it', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await page.getByRole('button', { name: /^Empty project/ }).click()
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Cube').id)")
  if (!await store(page, 'return s.nPanelVisible')) await page.keyboard.press('n')
  const mode = () => store(page, 'return s.mode')

  // On the screen only, then brought in: it does not sink by half of what it grew.
  await page.keyboard.press('Tab')
  await pull(page, [640, 320])
  await page.keyboard.press('Tab')
  const grown = { size: [100, 100, 200], at: [0, 0, 100] }
  await expect.poll(() => shape(page)).toEqual(grown)
  await tie(page, 'position', 'X', -100, 100)
  await expect(page.locator('[data-decided="position:x"]')).toContainText('decided by v_cube_x')
  await expect.poll(() => shape(page)).toEqual(grown)

  // In the document: written, the place that a value decides counted from the new middle; one undo.
  await page.keyboard.press('Tab')
  await pull(page, [640, 262])
  const wider = { size: [200, 100, 200], at: [50, 0, 100] }
  await expect.poll(() => shape(page)).toEqual(wider)
  await expect.poll(mode).toBe('edit')
  await page.keyboard.press('Tab')
  await expect(page.locator('[data-decided="position:x"]')).toContainText('decided by v_cube_x + 50')
  const y = page.locator('[data-section-title^="Location"] input:not([readonly])').first()
  await y.fill('30')
  await y.press('Enter')
  await expect.poll(() => shape(page)).toEqual({ ...wider, at: [50, 30, 100] })
  await page.evaluate(() => { document.activeElement?.blur?.(); }).then(() => page.keyboard.press('Control+z'))
  await expect.poll(() => shape(page)).toEqual(wider)
  await page.evaluate(() => { document.activeElement?.blur?.(); }).then(() => page.keyboard.press('Control+z'))
  await expect.poll(() => shape(page)).toEqual(grown)

  // A size that a value decides is not pulled.
  await tie(page, 'size', 'H', 50, 400)
  await expect(page.locator('[data-decided="size:z"]')).toBeVisible()
  await page.keyboard.press('Tab')
  await pull(page, [640, 250])
  await expect(page.getByText(/v_cube_height decides that size of "Cube"/)).toBeVisible()
  await expect.poll(() => shape(page)).toEqual(grown)
  expect(errors).toEqual([])
})
