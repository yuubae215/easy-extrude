import { readFileSync } from 'node:fs'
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

/** A scene file holding a box named `Imported`, as Export ▾ would write it. */
async function sceneFile(page) {
  await page.getByRole('button', { name: /^Export/ }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText(/^Scene (as|to) JSON/).first().click()])
  const chunks = []
  for await (const c of await download.createReadStream()) chunks.push(c)
  const scene = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  scene.objects.find(o => o.name === 'Cube').name = 'Imported'
  return { name: 'mine.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)) }
}

async function importFile(page, entry, file) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Import/ }).click()
  await page.getByText(entry, { exact: true }).click()
  await (await chooser).setFiles(file)
}

for (const how of ['Clear and import', 'Merge into scene']) {
  test(`an imported scene is yours too (${how}): picking a template asks, Cancel keeps it`, async ({ page }) => {
    await boot(page)
    const file = await sceneFile(page)
    await page.getByRole('button', { name: /^\+ Add/ }).click()
    await importFile(page, 'Scene from JSON', file)
    await page.getByRole('button', { name: how, exact: true }).click()
    await expect.poll(() => itemNames(page)).toContain('Imported')

    if (how === 'Clear and import') {
      // The step that added the old box went with the old scene: nothing to undo.
      expect(await page.evaluate(async () => (await import('/easy-extrude/src/store/uiStore.js')).useUIStore.getState().undoEnabled)).toBe(false)
    } else {
      await page.keyboard.press('Control+z')   // the Add; the import has no step
      await expect.poll(() => itemNames(page)).not.toContain('Cube.001')
    }

    await openGallery(page, PICKS[0].entry)
    await PICKS[0].button(page).click()
    await expect(page.getByText(/^Replace the current scene with /)).toBeVisible()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect(await itemNames(page)).toContain('Imported')
  })
}

test('importing a requirements file asks when you placed a box, and replaces on Replace', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: /^\+ Add/ }).click()
  await expect.poll(() => itemNames(page)).toContain('Cube.001')
  const doc = { name: 'cell.ctx.json', mimeType: 'application/json', buffer: readFileSync(new URL('../examples/cell_conflict_context.json', import.meta.url)) }

  await importFile(page, 'Requirements file (.ctx.json)', doc)
  await expect(page.getByText(/^Replace the current scene with "cell\.ctx\.json"/)).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(await itemNames(page)).toContain('Cube.001')

  await importFile(page, 'Requirements file (.ctx.json)', doc)
  await page.getByRole('button', { name: 'Replace', exact: true }).click()
  await expect.poll(() => itemNames(page)).not.toContain('Cube.001')
})
