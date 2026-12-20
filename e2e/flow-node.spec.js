import { test, expect } from '@playwright/test'

/**
 * WHAT a Solid is as a node of the material flow — ADR-181 S1.
 *
 * WHY THIS LANE: the declaration reaches the screen through `SceneService` (the
 * one writer, the restore path) and the Solid's N panel, neither of which runs
 * under `node --test`. The unit lane proves the words (`flowNode.test.js`) and
 * the formats (`FlowNodeRoundTrip.test.js`); this proves the panel writes
 * through them, reads back what was written, and that it survives a save.
 *
 * Each field is set and then changed AGAIN (pallet → container) — an input that
 * changes every time cannot tell a stale read from a fresh one, and the second
 * field must keep the first.
 *
 * What this cannot see: whether the words read well to a person (the labels are
 * a person's judgement), nor a document-known Solid (that path is the doc-edit
 * the unit lane covers with the transfers' twin).
 */

async function boot(page) {
  // The sections under test sit in the Declarations group, folded by default
  // (#496): open it as someone who unfolded it before would find it.
  await page.addInitScript(() => { try { localStorage.setItem('ee_properties_groups', JSON.stringify({ declarations: true })) } catch { /* denied */ } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
  return errors
}

const LAYOUT = {
  version: 'layout/1.1', strategy: 'manual',
  entities: [
    { ref: 'conv', type: 'Solid', name: 'conveyor', dimensions: { x: 400, y: 400, z: 400 }, position: { x: 1000, y: 0, z: 200 } },
    { ref: 'pal', type: 'Solid', name: 'pallet', dimensions: { x: 400, y: 400, z: 400 }, position: { x: 0, y: 1000, z: 200 } },
  ],
}

const nodeOf = (page, name) => page.evaluate((n) => window.__easyExtrude.flowNodes().find(o => o.name === n)?.flowNode ?? null, name)

async function selectSolid(page, name) {
  await page.getByText('Scene Collection', { exact: true }).locator('../..').getByText(name, { exact: true }).click()
  const editor = page.getByTestId('flow-node-editor')
  if (!(await editor.isVisible())) await page.keyboard.press('n')
  await expect(editor).toBeVisible()
}

async function clickEmptyCanvas(page) {
  const canvas = page.locator('#canvas-container canvas')
  const box = await canvas.boundingBox()
  await canvas.click({ position: { x: box.width / 2, y: box.height - 40 } })
}

test('a Solid declares itself a node field by field; nothing is filled in; undo takes the last act back (ADR-181 S1)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), LAYOUT)).toBe(true)
  await selectSolid(page, 'pallet')

  // Not a node until declared — and declaring fills in nothing.
  await expect(page.getByTestId('flow-node-editor')).toHaveAttribute('data-node', 'none')
  await page.getByTestId('flow-node-declare').click()
  await expect(page.getByTestId('flow-node-editor')).toHaveAttribute('data-node', 'declared')
  expect(await nodeOf(page, 'pallet')).toEqual({})
  for (const f of ['kind', 'arrangement', 'moving']) await expect(page.getByTestId(`flow-node-${f}`)).toHaveValue('')

  // Twice: the second field must keep the first; the kind fills in no arrangement.
  await page.getByTestId('flow-node-kind').selectOption('pallet')
  await expect(page.getByTestId('flow-node-kind')).toHaveValue('pallet')
  await expect(page.getByTestId('flow-node-arrangement')).toHaveValue('')
  await page.getByTestId('flow-node-arrangement').selectOption('stacked')
  await expect(page.getByTestId('flow-node-arrangement')).toHaveValue('stacked')
  await expect(page.getByTestId('flow-node-kind')).toHaveValue('pallet')
  await page.getByTestId('flow-node-kind').selectOption('container')
  await expect(page.getByTestId('flow-node-kind')).toHaveValue('container')
  await page.getByTestId('flow-node-moving').selectOption('false')
  expect(await nodeOf(page, 'pallet')).toEqual({ kind: 'container', arrangement: 'stacked', moving: false })
  // The other Solid was not touched.
  expect(await nodeOf(page, 'conveyor')).toBeNull()

  // Undo takes back the last act only (moving), then the kind change.
  await clickEmptyCanvas(page)
  await page.keyboard.press('Control+z')
  expect(await nodeOf(page, 'pallet')).toEqual({ kind: 'container', arrangement: 'stacked' })
  await page.keyboard.press('Control+z')
  expect(await nodeOf(page, 'pallet')).toEqual({ kind: 'pallet', arrangement: 'stacked' })
  await selectSolid(page, 'pallet')
  await expect(page.getByTestId('flow-node-kind')).toHaveValue('pallet')
  await expect(page.getByTestId('flow-node-moving')).toHaveValue('')

  // Clearing a field makes it undeclared again; "Not a node" removes the declaration.
  await page.getByTestId('flow-node-arrangement').selectOption('')
  expect(await nodeOf(page, 'pallet')).toEqual({ kind: 'pallet' })
  await page.getByTestId('flow-node-clear').click()
  await expect(page.getByTestId('flow-node-editor')).toHaveAttribute('data-node', 'none')
  expect(await nodeOf(page, 'pallet')).toBeNull()
  expect(errors).toEqual([])
})

test('the declaration survives saving as a layout and opening it again (ADR-181 S1)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), LAYOUT)).toBe(true)
  await selectSolid(page, 'conveyor')
  await page.getByTestId('flow-node-declare').click()
  await page.getByTestId('flow-node-kind').selectOption('conveyor')
  await page.getByTestId('flow-node-moving').selectOption('true')

  const saved = await page.evaluate(() => window.__easyExtrude.layoutSnapshot())
  expect(saved.entities.find(e => e.name === 'conveyor').flowNode).toEqual({ kind: 'conveyor', moving: true })
  expect('flowNode' in saved.entities.find(e => e.name === 'pallet')).toBe(false)

  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), saved)).toBe(true)
  expect(await nodeOf(page, 'conveyor')).toEqual({ kind: 'conveyor', moving: true })
  expect(await nodeOf(page, 'pallet')).toBeNull()
  await selectSolid(page, 'conveyor')
  await expect(page.getByTestId('flow-node-kind')).toHaveValue('conveyor')
  await expect(page.getByTestId('flow-node-moving')).toHaveValue('true')
  await expect(page.getByTestId('flow-node-arrangement')).toHaveValue('')
  expect(errors).toEqual([])
})
