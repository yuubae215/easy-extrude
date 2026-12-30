import { test, expect } from '@playwright/test'
import { boot, exported } from './measuring.js'
import { names, pickStep, stepFile } from './stepImport.js'
import { store } from './uiStore.js'

/**
 * One file opens as the whole project (ADR-243): the requirements file keeps the
 * measurements and STEP shapes that no layout can say.
 *
 * What this does not see: whether a check reads a STEP shape. None does; it says so (ADR-197 D9).
 */

async function savedRequirements(page) {
  await page.getByRole('button', { name: /^Save/ }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText('Save project', { exact: true }).click()])
  const chunks = []
  for await (const c of await download.createReadStream()) chunks.push(c)
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function openRequirements(page, file) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Open/ }).click()
  await page.getByText('Open project', { exact: true }).click()
  await (await chooser).setFiles({ name: 'mine.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
}

async function addStep(page) {
  await page.mouse.move(700, 300)
  await page.keyboard.press('Shift+A')
  await pickStep(page, stepFile('bracket-mm.step'))
  await page.locator('[data-step-import]').getByRole('button', { name: 'Import' }).click()
  await expect.poll(() => names(page)).toContain('bracket-mm')
}

const start = (page) => page.locator('[data-checks-hud]').getByRole('button', { name: 'Write requirements for this scene' }).click()
/** What the model says, whenever it was written and in whatever order. */
const byId = ({ exportedAt: _when, ...file }) => ({ ...file, objects: [...file.objects].sort((a, b) => a.id.localeCompare(b.id)) })

test('a box, a STEP shape and a measurement of the box come back from the requirements file alone', async ({ page }) => {
  await boot(page)
  await addStep(page)
  // A measurement from a corner of the box, put on the screen through a scene file.
  const scene = await exported(page)
  const cube = scene.objects.find(o => o.name === 'Cube')
  scene.objects.push({ type: 'MeasureLine', id: 'reach', name: 'Reach', p1: { x: 0, y: 0, z: 0 }, p2: { x: 500, y: 0, z: 0 },
    measures: { kind: 'edgeLength', edge: { objectId: cube.id, type: 'edge', index: 0 } } })
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Open/ }).click()
  await page.getByText(/^Import a model/).first().click()
  await (await chooser).setFiles({ name: 'mine.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)) })
  await page.getByRole('button', { name: 'Clear and import', exact: true }).click()
  await expect(page.getByText(/^Imported \d+ objects/)).toBeVisible()

  await start(page)
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('none-declared')
  const before = await exported(page)
  expect(before.objects.find(o => o.name === 'Reach').distance, 'the box has a new id; the measurement follows it').toBe(100)
  const file = await savedRequirements(page)
  expect(file.onScreen.objects.map(o => o.name).sort()).toEqual(['Reach', 'bracket-mm'])

  await page.reload()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
  await openRequirements(page, file)
  await expect.poll(() => names(page)).toEqual(expect.arrayContaining(['Cube', 'bracket-mm']))
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('none-declared')
  expect(byId(await exported(page))).toEqual(byId(before))
})

test('a scene of only a STEP shape can start a project, be saved and opened', async ({ page }) => {
  await boot(page)
  await addStep(page)
  await page.locator('[data-row-name]').filter({ hasText: /^Cube$/ }).click()
  await page.mouse.move(700, 100)
  await page.keyboard.press('Delete')
  await expect.poll(() => names(page)).toEqual(['bracket-mm'])
  await start(page)
  await expect(page.getByText(/^Started empty requirements\. "bracket-mm" is not in the requirements; the saved file keeps it beside\./)).toBeVisible()
  const file = await savedRequirements(page)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
  await openRequirements(page, file)
  await expect.poll(() => names(page)).toEqual(['bracket-mm'])
})

test('a project nobody wrote requirements for is saved with Ctrl+S and opened; the wrong kind of file says where it goes', async ({ page }) => {
  await boot(page)
  await addStep(page)
  await page.mouse.move(700, 300)
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
  expect(download.suggestedFilename()).toMatch(/^project-.*\.ctx\.json$/)
  const chunks = []
  for await (const c of await download.createReadStream()) chunks.push(c)
  const file = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const model = await exported(page)
  const mesh = o => o.type === 'ImportedMesh'
  // The triangles alone: the STEP file beside them (ADR-246 D3) is packed once and the same in both.
  const size = (scene) => { const { original: _file, ...shape } = scene.objects.find(mesh); return JSON.stringify(shape).length }
  expect(size(file.onScreen)).toBeLessThan(size(model) / 2)

  await page.reload()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
  await openRequirements(page, model)
  await expect(page.getByText(/holds only a model — bring it in with Open ▾ → Import a model/)).toBeVisible()
  await openRequirements(page, file)
  await expect.poll(() => names(page)).toEqual(['Cube', 'bracket-mm'])
  await expect(page.locator('[data-checks-hud]').getByRole('button', { name: 'Write requirements for this scene' })).toBeVisible()
  expect(byId(await exported(page))).toEqual(byId(model))
})
