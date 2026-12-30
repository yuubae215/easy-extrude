import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { boot } from './measuring.js'
import { docFromLayout } from '../src/context/DocBuilder.js'
import { store } from './uiStore.js'

/** The flow goes out as BPMN from the Save menu of a phone (ADR-247). What it says: `FlowExporter.test.js`. */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

async function press(page) {
  await page.getByRole('button', { name: /^More/ }).tap()
  await page.getByRole('button', { name: /^Save/ }).first().tap()
  await page.getByText('Export the flow', { exact: true }).tap()
}

test('with nothing declared it says where to declare; with a layout that says what moves, a file comes', async ({ page }) => {
  await boot(page)
  await press(page)
  await expect(page.getByText(/^Nothing says what is moved yet\./)).toBeVisible()

  const layout = JSON.parse(readFileSync(new URL('../examples/layout_palletizing.json', import.meta.url), 'utf8'))
  const doc = docFromLayout(layout, 'パレット積み')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^More/ }).tap()
  await page.getByRole('button', { name: /^Open/ }).first().tap()
  await page.getByText('Open project', { exact: true }).tap()
  await (await chooser).setFiles({ name: 'p.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect(page.getByText(/^Nothing says what is moved yet\./)).toHaveCount(0)
  await expect.poll(() => store(page, 'return s.outlinerItems.map(i => i.name)')).toContain('robot_base')

  const [download] = await Promise.all([page.waitForEvent('download'), press(page)])
  expect(download.suggestedFilename()).toMatch(/^パレット積み-.*\.bpmn$/)
  const text = readFileSync(await download.path(), 'utf8')
  expect(text.match(/<bpmn:task /g)).toHaveLength(2)
  expect(text.match(/<bpmn:dataStoreReference /g)).toHaveLength(2)
  expect(text).not.toContain('not on the screen')
  if (process.env.SHOT) await download.saveAs(`${process.env.SHOT}/app.bpmn`)
})
