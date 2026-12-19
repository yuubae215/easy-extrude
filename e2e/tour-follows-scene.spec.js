import { test, expect } from '@playwright/test'

/**
 * Getting Started follows the scene — Issue #482 (second half), #479, #498.
 *
 * The quest card used to read as if the scene were empty and the user in Object
 * Mode: "1/5 Add a box" next to the boot Cube and in Edit Mode, and a loaded
 * layout jumped it to "2/5 Select it" (its boxes counted as "added"), where it
 * sat on top of the LINK NETWORK panel. These read what the user reads.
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

test('a loaded layout does not count as "added", and the card sits above LINK NETWORK', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect(page.getByText('Start from a process layout')).not.toBeVisible()

  // Still the first quest: the layout's boxes were loaded, not added by the user.
  await expect(page.getByText('Getting started · 1/5')).toBeVisible()
  await expect(card(page).getByText('Add another box')).toBeVisible()

  // Both live in the bottom-left corner; the card stacks on the panel.
  const panel = page.getByRole('region', { name: 'Link Network panel' })
  await expect(panel).toBeVisible()
  await expect.poll(async () => {
    const p = await panel.boundingBox()
    const c = await card(page).boundingBox()
    if (!p || !c) return 'missing'
    const overlap = c.x < p.x + p.width && p.x < c.x + c.width && c.y < p.y + p.height && p.y < c.y + c.height
    return overlap ? `overlap card=${JSON.stringify(c)} panel=${JSON.stringify(p)}` : 'clear'
  }).toBe('clear')
})
