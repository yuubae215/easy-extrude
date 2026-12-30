import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { boot } from './measuring.js'
import { docFromLayout } from '../src/context/DocBuilder.js'
import { store } from './uiStore.js'

/**
 * The flow is read and joined in the left panel of a phone (ADR-248): a robot to a place, a
 * person from that place to the next. Where the shapes stand: `flowGraph.test.js`.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const more = async (page, menu, row) => {
  await page.getByRole('button', { name: /^More/ }).tap()
  await page.getByRole('button', { name: menu }).first().tap()
  await page.getByText(row, { exact: true }).tap()
}
const openFile = async (page, name, buffer) => {
  const chooser = page.waitForEvent('filechooser')
  await more(page, /^Open/, 'Open project')
  await (await chooser).setFiles({ name, mimeType: 'application/json', buffer })
}
const shot = (page, name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/${name}.png` })
const showFlow = async (page) => {
  if (!await store(page, 'return s.outlinerDrawerOpen')) await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await page.getByRole('group', { name: 'Show the scene as' }).getByRole('button', { name: 'Flow' }).tap()
}
const moves = (page) => store(page, 'return s.outlinerFlow.moves.map(m => [s.outlinerFlow.lanes[m.lane].name, ...[m.from, m.to].map(id => s.outlinerFlow.places.find(p => p.id === id).name), m.steps])')
const pick = async (page, testId, label) => {
  const field = page.getByTestId(testId)
  if (await field.evaluate(el => el.tagName) === 'SELECT') return field.selectOption({ label })
  await field.tap()
  await page.getByRole('dialog').getByText(label, { exact: true }).tap()
}

test('a place is joined to a person, the person to the next place, and it is still so when the project is opened again', async ({ page }) => {
  await boot(page)
  const layout = JSON.parse(readFileSync(new URL('../examples/layout_palletizing.json', import.meta.url), 'utf8'))
  await openFile(page, 'p.ctx.json', Buffer.from(JSON.stringify(docFromLayout(layout, 'Palletizing'))))
  await expect.poll(() => moves(page)).toHaveLength(1)
  const [, conveyor, pallet] = (await moves(page))[0]
  await showFlow(page)
  await expect(page.locator('[data-flow-lane]')).toHaveCount(1)
  await shot(page, 'flow-1')

  await page.locator(`[data-flow-place="${pallet}"]`).tap()
  await expect(page.locator('[data-flow-strip]')).toContainText(`Who takes from ${pallet} next?`)
  await pick(page, 'flow-who', '+ a new person')
  const boxes = await store(page, 'return s.outlinerFlow.endpoints.map(e => e.label)')
  const box = boxes.find(b => b !== conveyor && b !== pallet && /box|carton|case/i.test(b)) ?? boxes.at(-1)
  await pick(page, 'flow-to', box)
  await shot(page, 'flow-2')
  await page.getByTestId('flow-add').tap()
  await expect.poll(() => moves(page)).toEqual([['robot_base', conveyor, pallet, []], ['person', pallet, box, null]])
  // The chain goes on from where it was put.
  await expect(page.locator('[data-flow-strip]')).toContainText(`Who takes from ${box} next?`)

  await page.locator('[data-flow-move]').nth(1).tap()
  await page.getByRole('button', { name: '+ inspect' }).tap()
  await expect.poll(async () => (await moves(page))[1][3]).toEqual(['inspect'])
  await shot(page, 'flow-3')

  const [download] = await Promise.all([page.waitForEvent('download'), (async () => {
    await page.touchscreen.tap(380, 400)
    await more(page, /^Save/, 'Save project')
  })()])
  const saved = readFileSync(await download.path())
  await page.reload()
  await boot(page)
  await openFile(page, 'again.ctx.json', saved)
  await expect.poll(() => moves(page)).toEqual([['robot_base', conveyor, pallet, []], ['person', pallet, box, ['inspect']]])

  await showFlow(page)
  await page.locator('[data-flow-move]').nth(1).tap()
  await page.locator('[data-flow-strip]').getByRole('button', { name: 'Remove', exact: true }).tap()
  await expect.poll(() => moves(page)).toHaveLength(1)
  await page.evaluate(() => window.__easyExtrude.undo?.())
})

test('an empty screen says what a move needs', async ({ page }) => {
  await boot(page)
  await showFlow(page)
  await expect(page.locator('[data-flow-strip]')).toContainText('A place is where things change hands')
  await shot(page, 'flow-0')
})

test('a robot of the requirements puts to a new hub, a person takes from it, and undo takes the hub away', async ({ page }) => {
  await boot(page)
  const layout = JSON.parse(readFileSync(new URL('../examples/layout_palletizing.json', import.meta.url), 'utf8'))
  await openFile(page, 'p.ctx.json', Buffer.from(JSON.stringify(docFromLayout(layout, 'Palletizing'))))
  await expect.poll(() => moves(page)).toHaveLength(1)
  const [robot, conveyor, pallet] = (await moves(page))[0]
  await showFlow(page)

  // A person first: what they name follows when it enters the requirements later.
  await pick(page, 'flow-who', '+ a new person')
  await pick(page, 'flow-from', '+ a new hub')
  await pick(page, 'flow-to', 'Stacked box 1')
  await page.getByTestId('flow-add').tap()
  await expect.poll(() => moves(page)).toHaveLength(2)

  await page.locator(`[data-flow-place="${conveyor}"]`).tap()
  await pick(page, 'flow-who', robot)
  await pick(page, 'flow-to', 'Hub')
  await page.getByTestId('flow-add').tap()
  await expect.poll(async () => (await moves(page)).map(m => m.slice(0, 3)).sort()).toEqual([['person', 'Hub', 'Stacked box 1'], [robot, conveyor, 'Hub'], [robot, conveyor, pallet]].sort())
  await expect(page.locator('[data-flow-strip]')).toContainText('Who takes from Hub next?')
  await expect(page.locator('[data-flow-place="Hub"]')).toHaveCount(1)
  await expect(page.locator('[data-flow-place="Hub"]')).toContainText('hub')
  if (process.env.SHOT) { await page.waitForTimeout(500); await shot(page, 'hub-1') }

  await page.getByRole('button', { name: 'Undo', exact: true }).first().tap()
  await expect.poll(() => moves(page)).toHaveLength(2)
  expect((await moves(page)).some(m => m.includes('Hub'))).toBe(true)
})
