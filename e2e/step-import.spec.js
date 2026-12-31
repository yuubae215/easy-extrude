import { test, expect } from '@playwright/test'
import { stepFile as writtenStep } from '../src/step/stepFile.js'
import { boot, exported, opened, pressRow } from './measuring.js'
import { bar, expectBox, names, pickStep, stepFile } from './stepImport.js'

/**
 * A STEP file goes into the scene on the person's own device (ADR-217, #554). No server
 * runs in this lane, which is also how GitHub Pages is.
 */

const button = (page, name) => bar(page).getByRole('button', { name })

async function openAddMenu(page) {
  await page.mouse.move(700, 300)
  await page.keyboard.press('Shift+A')
}

test('a bracket is looked at, turned, taken in, undone, and still there after the file is opened again', async ({ page }) => {
  const reader = []
  // `?worker` alone is the dev server's few lines that would start it; a build has them inside the app.
  page.on('request', r => { if (/occt|step\.worker\.js\?.*worker_file/.test(r.url())) reader.push(r.url()) })
  await boot(page)
  expect(reader, 'nothing of the reader is fetched before it is needed').toEqual([])

  await openAddMenu(page)
  await pickStep(page, stepFile('bracket-mm.step'))
  await expect(bar(page, 'checking')).toContainText('30 mm high, 60 × 40 mm across')
  await expect(button(page, 'Z is up')).toHaveAttribute('aria-pressed', 'true')
  expect(await names(page), 'not in the scene yet').toEqual(['Cube'])

  await button(page, 'Y is up').click()
  await expect(bar(page)).toContainText('40 mm high, 60 × 30 mm across')
  expect(reader.some(url => /\.wasm/.test(url)), 'and this test would have seen it').toBe(true)
  await button(page, 'Import').click()
  await expect(bar(page)).toHaveCount(0)
  expect(await names(page)).toEqual(['Cube', 'bracket-mm'])

  // Selected, it is lit like a box; the light goes with the selection.
  const lit = name => page.evaluate(n => window.__easyExtrude.placementState().find(o => o.name === n).lit, name)
  await expect.poll(() => lit('bracket-mm')).toBe(true)
  await pressRow(page, 'Cube')
  await page.mouse.move(700, 100)
  await expect.poll(() => lit('bracket-mm')).toBe(false)
  await expect.poll(() => lit('Cube')).toBe(true)
  await pressRow(page, 'bracket-mm')

  // The file's Y is the scene's up, and its Z comes towards the viewer: turned, not mirrored.
  const scene = await exported(page)
  // The file puts it inside the Cube: it stands beside it instead, at its own height (Issue 620).
  expectBox(scene, 'bracket-mm', { min: [70, -30, 0], max: [130, 0, 40] })

  await page.keyboard.press('Control+z')
  await expect.poll(() => names(page)).toEqual(['Cube'])
  await page.keyboard.press('Control+Shift+z')
  await expect.poll(() => names(page)).toEqual(['Cube', 'bracket-mm'])

  await opened(page, scene)
  expectBox(await exported(page), 'bracket-mm', { min: [70, -30, 0], max: [130, 0, 40] })
})

test('a file that is not STEP says so and adds nothing; another can be chosen', async ({ page }) => {
  await boot(page)
  await openAddMenu(page)
  await pickStep(page, { name: 'notes.stp', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(bar(page, 'failed')).toContainText('could not be read as STEP')
  await expect(bar(page)).toContainText('Nothing was added')
  expect(await names(page)).toEqual(['Cube'])

  const chooser = page.waitForEvent('filechooser')
  await button(page, 'Choose another file').click()
  await (await chooser).setFiles(stepFile('bracket-inch.step'))
  await expect(bar(page, 'checking')).toContainText('30 mm high, 60 × 40 mm across')
  await button(page, 'Cancel').click()
  await expect(bar(page)).toHaveCount(0)
  expect(await names(page)).toEqual(['Cube'])
})

test('the view still turns while a file is read, and Cancel stops the reading', async ({ page }) => {
  // The reader never arrives, so the reading lasts as long as this test needs.
  await page.context().route(/occt-import-js.*\.wasm/, () => {})
  await boot(page)
  await openAddMenu(page)
  await pickStep(page, stepFile('bracket-mm.step'))
  await expect(bar(page, 'reading')).toContainText(/Reading… [1-9]\d* s/)

  // Pressing Import STEP again keeps the one that is running.
  await openAddMenu(page)
  await page.getByText('Import STEP', { exact: true }).click()
  await expect(bar(page, 'reading')).toBeVisible()

  await button(page, 'Cancel').click()
  await expect(bar(page)).toHaveCount(0)
  expect(await names(page)).toEqual(['Cube'])
  expect(page.workers().filter(w => /step\.worker/.test(w.url()))).toEqual([])
})

test('without the reader the reason is the connection, not the file', async ({ page }) => {
  await page.context().route(/occt-import-js.*\.wasm/, route => route.abort())
  await boot(page)
  await openAddMenu(page)
  await pickStep(page, stepFile('bracket-mm.step'))
  await expect(bar(page, 'failed')).toContainText('STEP reader could not be loaded')
})

test('the licence of the reader opens from the bar', async ({ page }) => {
  await boot(page)
  await openAddMenu(page)
  await pickStep(page, stepFile('bracket-mm.step'))
  const href = await bar(page, 'checking').getByRole('link', { name: /LGPL-2\.1/ }).getAttribute('href')
  const text = await (await page.request.get(href)).text()
  expect(text).toContain('GNU LESSER GENERAL PUBLIC LICENSE')
  expect(text).toContain('https://github.com/Open-Cascade-SAS/OCCT')
})

test('a file whose solids did not all come out says so before it goes in (#623), and the shape shows through a box around it (#620)', async ({ page }) => {
  await boot(page)
  await openAddMenu(page)
  const id = { x: 0, y: 0, z: 0, w: 1 }
  const bodies = ['good', 'broken'].map((name, i) => ({ name, center: [i * 20, 0, 50], axis: [0, 0, 1], across: [1, 0, 0], radius: 10, length: 20 }))
  const text = writtenStep('two', [{ name: 'two', position: [0, 0, 0], rotation: id, bodies }]).text
    .replace(/MANIFOLD_SOLID_BREP\('broken',#\d+\)/, "MANIFOLD_SOLID_BREP('broken',#999999)")
  const chooser = page.waitForEvent('filechooser')
  await page.getByText('Import STEP', { exact: true }).click()
  await (await chooser).setFiles({ name: 'two.step', mimeType: 'application/step', buffer: Buffer.from(text) })
  await expect(page.locator('[data-step-missing]')).toContainText('1 of the 2 solids in this file could not be read')
  await expect(button(page, 'Import without them')).toBeVisible()
  if (process.env.SHOT) { await page.waitForTimeout(1200); await page.screenshot({ path: `${process.env.SHOT}-step.png` }) }
  await button(page, 'Cancel').click()
  expect(await names(page)).toEqual(['Cube'])
})
