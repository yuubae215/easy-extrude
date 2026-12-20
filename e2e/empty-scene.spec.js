import { test, expect } from '@playwright/test'

/**
 * An empty scene says what to do first — Issue #482 (second proposal: "in the
 * empty state, show the first move — place a box, choose a template, start the
 * tour — in the middle of the screen").
 *
 * With every object deleted, the screen used to be a dark space and the small
 * `+ Add` button at the bottom of the Outliner.
 */

const prompt = (page) => page.locator('[data-empty-scene-prompt]')

async function bootAndEmpty(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  // The boot Cube is there: no prompt. Delete it.
  await expect(prompt(page)).toHaveCount(0)
  await deleteOnlyObject(page)
}

async function deleteOnlyObject(page) {
  // Select it the way an Outliner row click does, then delete with the key.
  await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    const s = useUIStore.getState()
    s.callbacks.outlinerOnSelect(s.outlinerItems[0].id)
  })
  await page.locator('#canvas-container canvas').hover()
  await page.keyboard.press('Delete')
}

test('deleting the last object shows the first moves in the middle; adding a box takes them away', async ({ page }) => {
  await bootAndEmpty(page)

  await expect(prompt(page)).toBeVisible()
  await expect(prompt(page).getByRole('heading', { name: 'The scene is empty' })).toBeVisible()
  // The tour is running (its card already says "Add a box"), so it is not offered twice.
  await expect(prompt(page).getByRole('button')).toHaveText(['Add a box', 'Start from a layout template'])

  // In the middle of the screen, not in a corner.
  const vp = page.viewportSize()
  const b = await prompt(page).boundingBox()
  expect(Math.abs(b.x + b.width / 2 - vp.width / 2)).toBeLessThan(4)

  await prompt(page).getByRole('button', { name: 'Add a box' }).click()
  await expect(prompt(page)).toHaveCount(0)
  // The same add the Outliner's + Add makes: the tour counts it (the new box is selected too).
  await expect(page.getByText(/^Getting started · [2-5]\/5$/)).toBeVisible()

  // Empty again → the layout move opens the layout templates, and the prompt steps aside.
  await deleteOnlyObject(page)
  await expect(prompt(page)).toBeVisible()
  await prompt(page).getByRole('button', { name: 'Start from a layout template' }).click()
  await expect(page.getByText('Single-arm pick & place cell', { exact: true })).toBeVisible()
  await expect(prompt(page)).toHaveCount(0)
})

test('with the tour skipped, the empty scene offers it again', async ({ page }) => {
  await bootAndEmpty(page)
  await page.getByRole('button', { name: 'Skip tour' }).click()

  await expect(prompt(page).getByRole('button')).toHaveText(['Add a box', 'Start from a layout template', 'Take the quest tour'])
  await prompt(page).getByRole('button', { name: 'Take the quest tour' }).click()
  await expect(page.getByText('Getting started · 1/5')).toBeVisible()
  await expect(prompt(page).getByRole('button', { name: 'Take the quest tour' })).toHaveCount(0)
})

test('an emptied scene stays sound: no ghost selection, keys do nothing on nothing, undo brings the box back', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await bootAndEmpty(page)
  await expect(prompt(page)).toBeVisible()

  // The deleted box's own Origin frame used to become "the next selection" and
  // leave with it: the header said selected, G started a grab on nothing, and
  // every move threw. Now nothing is selected.
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.selectionState().count)).toBe(0)
  await page.mouse.move(200, 200)   // away from the card in the middle
  for (const k of ['g', 'Escape', 'r', 'Escape', 'Tab', 'n', 'n', 'f']) await page.keyboard.press(k)
  await page.mouse.move(260, 240)
  await page.mouse.click(260, 240)
  expect(errors, errors.join('\n')).toEqual([])

  await page.keyboard.press('Control+z')
  await expect(prompt(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.selectionState().activeName)).toBe('Cube')
  await page.keyboard.press('Control+y')
  await expect(prompt(page)).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
})

