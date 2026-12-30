import { test, expect } from '@playwright/test'
import { boot, exported, opened } from './measuring.js'
import { openLayout } from './layoutScene.js'
import { expectBox, names, pickStep, stepFile } from './stepImport.js'
import { store } from './uiStore.js'

/**
 * The scene file is a copy of the screen (ADR-242): opened again it is the same scene,
 * and what it takes the place of does not come back.
 *
 * What this does not see: a file written before ADR-242. What that one left out is gone.
 */

const half = Math.PI / 12
const SHOP = {
  name: 'shop',
  entities: [
    { ref: 'tray', type: 'Solid', name: 'Tray', description: 'holds the parts', ifcClass: 'IfcFurniture',
      position: { x: 300, y: 0, z: 50 }, dimensions: { x: 200, y: 100, z: 100 }, innerDimensions: { x: 190, y: 90, z: 95 },
      rotation: { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) }, flowNode: { kind: 'container', moving: false },
      frames: [{ ref: 'grip', name: 'Grip', translation: { x: 100, y: 0, z: 0 } }] },
    { ref: 'fence', type: 'AnnotatedLine', name: 'Fence', placeType: 'Boundary', vertices: [{ x: -500, y: 500, z: 0 }, { x: 500, y: 500, z: 0 }] },
    { ref: 'aisle', type: 'AnnotatedLine', name: 'Aisle', placeType: 'Route', traffic: { kind: 'people', width: 800 }, vertices: [{ x: -500, y: 900, z: 0 }, { x: 500, y: 900, z: 0 }] },
    { ref: 'store', type: 'AnnotatedRegion', name: 'Store', placeType: 'Zone', vertices: [{ x: 600, y: 0, z: 0 }, { x: 900, y: 0, z: 0 }, { x: 900, y: 300, z: 0 }] },
    { ref: 'post', type: 'AnnotatedPoint', name: 'Post', placeType: 'Hub', position: { x: -300, y: 0, z: 0 } },
  ],
  constraints: [{ source: 'fence', target: 'tray', jointType: null, semanticType: 'bounded_by', properties: { clearance: 300 } }],
}

const layout = (page) => page.evaluate(() => window.__easyExtrude.layoutSnapshot())
const undated = ({ exportedAt: _when, ...file }) => file

test('a scene opened from its file is the same scene: places, turns, tags and distances', async ({ page }) => {
  await openLayout(page, SHOP)
  const before = await layout(page)
  const file = await exported(page)
  expect(file.objects.map(o => o.name)).toEqual(expect.arrayContaining(['Tray', 'Grip', 'Fence', 'Aisle', 'Store', 'Post']))
  await opened(page, file)
  expect(await layout(page)).toEqual(before)
  expect(undated(await exported(page))).toEqual(undated(file))
})

test('clearing says that the open requirements close too, and nothing of them comes back', async ({ page }) => {
  await openLayout(page, SHOP)
  const file = { ...await exported(page), links: [] }
  file.objects = file.objects.filter(o => o.name === 'Tray').map(o => ({ ...o, id: 'other', name: 'From the file' }))
  await store(page, "s.callbacks.onSelectTemplate('cell_conflict')")
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)

  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Import/ }).click()
  await page.getByText(/^Scene from JSON/).first().click()
  await (await chooser).setFiles({ name: 'mine.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
  await expect(page.getByText(/also closes the open requirements/)).toBeVisible()
  await page.getByRole('button', { name: 'Clear and import', exact: true }).click()
  await expect.poll(() => names(page)).toEqual(['From the file'])
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('unexamined')

  // Requirements written from here are about this scene, and drawing it anew brings no old box.
  await page.locator('[data-checks-hud]').getByRole('button', { name: 'Write requirements for this scene' }).click()
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('none-declared')
  expect(await names(page)).toEqual(['From the file'])
})

test('a file without open requirements asks nothing about them', async ({ page }) => {
  await boot(page)
  const file = await exported(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Import/ }).click()
  await page.getByText(/^Scene from JSON/).first().click()
  await (await chooser).setFiles({ name: 'mine.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
  await expect(page.getByRole('button', { name: 'Clear and import', exact: true })).toBeVisible()
  await expect(page.getByText(/also closes the open requirements/)).toHaveCount(0)
})

test('undoing "Write requirements for this scene" keeps an imported STEP shape', async ({ page }) => {
  await boot(page)
  await page.mouse.move(700, 300)
  await page.keyboard.press('Shift+A')
  await pickStep(page, stepFile('bracket-mm.step'))
  await page.locator('[data-step-import]').getByRole('button', { name: 'Import' }).click()
  await expect.poll(() => names(page)).toEqual(['Cube', 'bracket-mm'])
  const { min, max } = (await exported(page)).objects.find(o => o.name === 'bracket-mm').boundingBox

  await page.locator('[data-checks-hud]').getByRole('button', { name: 'Write requirements for this scene' }).click()
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('none-declared')
  await page.keyboard.press('Control+z')
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('unexamined')
  expect(await names(page)).toEqual(['Cube', 'bracket-mm'])
  expectBox(await exported(page), 'bracket-mm', { min: [min.x, min.y, min.z], max: [max.x, max.y, max.z] })
})
