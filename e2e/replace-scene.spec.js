import { test, expect } from '@playwright/test'

/**
 * Picking a template never destroys your own work without asking — ADR-134, #499.
 *
 * A template load clears the scene and the undo history, so nothing brings the
 * work back. Loading a requirements card asked; "fork & edit" under the same card
 * and every layout card did not.
 *
 * What this does not see: whether the words are read. It checks that the question
 * comes, that Cancel keeps the box, and that Replace replaces.
 */

const itemNames = (page) => page.evaluate(async () => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return useUIStore.getState().outlinerItems.map(i => i.name)
})

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}

async function openGallery(page, entry) {
  await page.getByRole('button', { name: /^Start/ }).click()
  await page.getByText(entry, { exact: true }).click()
}

const PICKS = [
  { name: 'a requirements card', entry: 'From a requirements template (New Project)',
    button: (page) => page.getByRole('button', { name: /^Robot Cell — Multi-party Conflict/ }) },
  { name: 'fork & edit', entry: 'From a requirements template (New Project)',
    button: (page) => page.getByRole('button', { name: /Use as a starting point/ }).first() },
  { name: 'a layout card', entry: 'From a layout template',
    button: (page) => page.getByRole('button', { name: /Single-arm pick & place cell/ }) },
]

for (const pick of PICKS) {
  test(`${pick.name}: asks when you placed a box, Cancel keeps it, Replace replaces`, async ({ page }) => {
    await boot(page)
    await page.getByRole('button', { name: /^\+ Add/ }).click()
    await expect.poll(() => itemNames(page)).toContain('Cube.001')

    await openGallery(page, pick.entry)
    await pick.button(page).click()
    const question = page.getByText(/^Replace the current scene with .*Undo cannot bring it back\.$/)
    await expect(question).toBeVisible()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(question).toHaveCount(0)
    expect(await itemNames(page)).toContain('Cube.001')

    // The gallery is still up: pick again, and mean it.
    await pick.button(page).click()
    await page.getByRole('button', { name: 'Replace', exact: true }).click()
    await expect.poll(() => itemNames(page)).not.toContain('Cube.001')
  })

  test(`${pick.name}: an unedited scene is replaced without a question`, async ({ page }) => {
    await boot(page)
    await openGallery(page, pick.entry)
    await pick.button(page).click()
    await expect.poll(() => itemNames(page)).not.toContain('Cube')
    await expect(page.getByText(/^Replace the current scene/)).toHaveCount(0)
  })
}
