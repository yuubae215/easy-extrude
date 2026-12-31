import { test, expect } from '@playwright/test'

/**
 * Getting Started follows the scene — Issue #482 (second half), #479, #498.
 *
 * The quest card used to read as if the scene were empty and the user in Object
 * Mode: "1/5 Add a box" next to the boot Cube and in Edit Mode, and a loaded
 * layout jumped it to "2/5 Select it" (its boxes counted as "added"). These read what the user reads.
 */

const card = (page) => page.getByText(/^Getting started · /).locator('../..')

test('the card speaks about the scene that is there, and shows the way back from Edit Mode', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()

  await expect(page.getByText('Getting started · 1/5')).toBeVisible()
  await expect(card(page).getByText('Add another box')).toBeVisible()

  // The boot Cube is selected: Tab enters Edit Mode. "Click + Add" cannot be
  // followed there, so the card says how to get back instead — same step.
  await page.locator('#canvas-container canvas').hover()
  await page.keyboard.press('Tab')
  await expect(card(page).getByText(/Go back to Object Mode/)).toBeVisible()
  await expect(page.getByText('Getting started · 1/5')).toBeVisible()

  await page.keyboard.press('Tab')
  await expect(card(page).getByText(/Click “\+ Add”/)).toBeVisible()
})

test('a loaded layout does not count as "added"', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect(page.getByText('Start from a process layout')).not.toBeVisible()

  // Still the first quest: the layout's boxes were loaded, not added by the user.
  // It has a robot, so the trail is the six steps that ask whether it reaches (#617).
  await expect(page.getByText('Getting started · 1/6')).toBeVisible()
  await expect(card(page).getByText('Add another box')).toBeVisible()
})
