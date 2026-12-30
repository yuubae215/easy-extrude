import { test, expect } from '@playwright/test'

/** The quest "Enter Edit Mode" is finished by entering it: the box being edited is the one selected. */
test('entering Edit Mode on the box finishes its quest', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  const card = page.locator('[data-tour-card]')
  await expect(card).toHaveAttribute('data-tour-card', 'add')
  await page.getByRole('button', { name: /\+ Add/ }).click()
  await page.getByText('Box', { exact: true }).click()
  await expect(card).toHaveAttribute('data-tour-card', 'grab')
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 2, height / 2)
  await page.keyboard.press('g')
  await page.mouse.move(width / 2 + 60, height / 2, { steps: 5 })
  await page.mouse.down(); await page.mouse.up()
  await expect(card).toHaveAttribute('data-tour-card', 'edit')
  await page.keyboard.press('Tab')
  await expect(card).toHaveAttribute('data-tour-card', 'extrude')
})
