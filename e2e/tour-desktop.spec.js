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

/** In a scene with a robot the tour is the question of this app: no, then yes, by the person's own hand (Issue 617). */
test('with a robot the tour ends with the arm at the box: far is no, near is yes', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Palletizing cell', { exact: true }).first().click()
  const card = page.locator('[data-tour-card]')
  await expect(card).toHaveAttribute('data-tour-card', 'add')
  await page.getByRole('button', { name: /\+ Add/ }).click()
  await page.getByText('Box', { exact: true }).click()
  await expect(card).toHaveAttribute('data-tour-card', 'far')
  await expect(card).toContainText('The arm reaches 1,750 mm')
  const { width, height } = page.viewportSize()
  const move = async (keys) => {
    await page.mouse.move(width / 2, height / 2)
    for (const k of ['g', 'x', ...keys, 'Enter']) await page.keyboard.press(k)
  }
  await move('3000')
  await expect(card).toHaveAttribute('data-tour-card', 'ask')
  await page.keyboard.press('n')
  await page.getByRole('button', { name: /Can “UR20” reach it\?/ }).click()
  await expect(card).toHaveAttribute('data-tour-card', 'near')
  await expect(card).toContainText('The answer is “no”')
  await move('-2900')
  await expect(card).toHaveAttribute('data-tour-card', 'pose')
  await page.getByRole('button', { name: 'Show this pose' }).click()
  await expect(card).toHaveAttribute('data-tour-card', 'done')
})
