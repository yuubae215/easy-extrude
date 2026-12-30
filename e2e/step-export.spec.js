import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import occtimportjs from 'occt-import-js'
import { boot } from './measuring.js'
import { names, stepFile } from './stepImport.js'

/**
 * The layout goes out as STEP (ADR-246): pressed on a phone, read back with a CAD kernel.
 *
 * What this does not see: whether a given CAD program opens it. The file is read by Open
 * CASCADE alone.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

/** The rows of one verb, behind `⋯` on a phone. */
async function menu(page, verb) {
  await page.getByRole('button', { name: /^More/ }).tap()
  await page.getByRole('button', { name: new RegExp(`^${verb}`) }).first().tap()
  if (process.env.SHOT && verb === 'Save') await page.waitForTimeout(400), await page.screenshot({ path: `${process.env.SHOT}/menu.png` })
}

async function saved(page, row) {
  await menu(page, 'Save')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText(row, { exact: true }).tap()])
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) }
}
async function open(page, row, file) {
  const chooser = page.waitForEvent('filechooser')
  await menu(page, 'Open')
  await page.getByText(row, { exact: true }).tap()
  await (await chooser).setFiles(file)
}
const read = async bytes => (await occtimportjs({ print: () => {}, printErr: () => {} })).ReadStepFile(new Uint8Array(bytes), { linearUnit: 'millimeter' })

test('a box, a robot and an imported shape go out as one STEP file, also after the project was saved and opened', async ({ page }) => {
  await boot(page)
  await open(page, 'Import STEP', stepFile('bracket-inch.step'))
  await page.locator('[data-step-import]').getByRole('button', { name: 'Import' }).tap()
  await expect.poll(() => names(page)).toContain('bracket-inch')

  await page.getByTestId('mobile-toolbar').getByRole('button', { name: 'Add', exact: true }).tap()
  await page.getByText('Robot', { exact: true }).tap()
  await page.getByText('UR5e (6-axis)', { exact: true }).last().tap()

  const first = await saved(page, 'Export as STEP')
  await expect(page.getByText(/^Exported: .*\.step \(\d parts\)/)).toBeVisible()
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/exported.png` })
  const result = await read(first.bytes)
  expect(result.success).toBe(true)
  const parts = result.root.children[0].children.map(c => c.name).sort()
  expect(parts).toEqual(expect.arrayContaining(['Cube', 'bracket-inch']))
  expect(parts.some(p => /approximate/.test(p))).toBe(true)

  const project = await saved(page, 'Save project')
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
  await open(page, 'Open project', { name: project.name, mimeType: 'application/json', buffer: project.bytes })
  await expect.poll(() => names(page)).toContain('bracket-inch')
  const again = await read((await saved(page, 'Export as STEP')).bytes)
  expect(again.meshes.length).toBe(result.meshes.length)
  expect(again.root.children[0].children.map(c => c.name).sort()).toEqual(parts)
})

test('a shape kept without its STEP file is named, and stays on the screen to be read', async ({ page }) => {
  await boot(page)
  await open(page, 'Import STEP', stepFile('bracket-mm.step'))
  await page.locator('[data-step-import]').getByRole('button', { name: 'Import' }).tap()
  await expect.poll(() => names(page)).toContain('bracket-mm')
  const project = JSON.parse((await saved(page, 'Save project')).bytes.toString('utf8'))
  for (const o of project.onScreen.objects) delete o.original   // as a project saved before was
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
  await open(page, 'Open project', { name: 'old.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) })
  await expect.poll(() => names(page)).toContain('bracket-mm')
  await saved(page, 'Export as STEP')
  await expect(page.getByText(/Left out:\n• "bracket-mm": its STEP file was not kept with it/)).toBeVisible()
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/left.png` })
})
