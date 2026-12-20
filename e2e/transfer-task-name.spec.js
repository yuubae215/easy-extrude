import { test, expect } from '@playwright/test'

/**
 * A transfer's task NAME, derived from its two nodes — ADR-181 S3/S4.
 *
 * WHY THIS LANE: the name is derived in the domain (`transferTask.test.js`) and
 * worded in the view (`TransferTaskMath.test.js`) under `node --test`; this
 * proves the ROBOT's panel re-derives it after the NODES — other objects,
 * edited from their own panels — change.
 *
 * The suggestion (S4 Q2 (a)) is narrowed TWICE before the name appears (nothing
 * declared → the from node declared → both): a suggestion that never followed
 * the nodes would pass a single check. The pallet's kind is then changed twice
 * (pallet → container → cage cart): each lands a different line.
 *
 * What this cannot see: whether the suggestion reads well to a person.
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
    { ref: 'rb', type: 'CoordinateFrame', name: 'robot_base', robotRole: 'base', robotModel: 'ur20', position: { x: 0, y: 0, z: 0 },
      transfers: [{ from: 'conv', to: 'p1', steps: [] }] },
    { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', parentRef: 'rb', mountedOn: 'flange', position: { x: 0, y: 0, z: 150 } },
    { ref: 'cam', type: 'CoordinateFrame', name: 'hand_camera', parentRef: 'tcp', position: { x: 0, y: 80, z: -120 },
      camera: { fovHalfAngles: { horizontal: 0.6, vertical: 0.45 } } },
    { ref: 'conv', type: 'Solid', name: 'conveyor', dimensions: { x: 400, y: 400, z: 400 }, position: { x: 1000, y: 0, z: 200 } },
    { ref: 'p1', type: 'Solid', name: 'pallet 1', dimensions: { x: 400, y: 400, z: 400 }, position: { x: 0, y: 1000, z: 200 } },
  ],
}

async function selectRobot(page) {
  await page.locator('[draggable="true"]').filter({ has: page.getByText('robot_base', { exact: true }) }).first().click()
  const section = page.getByTestId('robot-transfers')
  if (!(await section.isVisible())) await page.keyboard.press('n')
  await expect(section).toBeVisible()
}

async function selectSolid(page, name) {
  await page.getByText('Scene Collection', { exact: true }).locator('../..').getByText(name, { exact: true }).click()
  const editor = page.getByTestId('flow-node-editor')
  if (!(await editor.isVisible())) await page.keyboard.press('n')
  await expect(editor).toBeVisible()
}

async function declareNode(page, name, fields) {
  await selectSolid(page, name)
  if ((await page.getByTestId('flow-node-editor').getAttribute('data-node')) === 'none') {
    await page.getByTestId('flow-node-declare').click()
  }
  for (const [f, v] of Object.entries(fields)) {
    await page.getByTestId(`flow-node-${f}`).selectOption(v)
    await expect(page.getByTestId(`flow-node-${f}`)).toHaveValue(v)
  }
}

const nameLine = (page) => page.getByTestId('robot-transfer-task-name')

test('the suggestion narrows as the nodes are declared, then the name follows them; the estimate needs every field (ADR-181 S3/S4)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), LAYOUT)).toBe(true)
  const suggestion = () => page.getByTestId('robot-transfer-task-name-suggestion')
  const estimate = () => page.getByTestId('robot-transfer-estimate')

  // Nothing declared: no name, no list of names (all would fit), and no number.
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'underivable')
  await expect(nameLine(page)).toContainText('undeclared: from node, to node')
  await expect(suggestion()).toContainText('declare kind and arrangement on both nodes')
  await expect(estimate()).toHaveAttribute('data-estimate-tone', 'gap')
  await expect(estimate()).toContainText('node pair not declared')

  // Narrow 1: the conveyor alone — two names still fit.
  await declareNode(page, 'conveyor', { kind: 'conveyor', arrangement: 'arranged' })
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'underivable')
  await expect(suggestion()).toContainText('could be palletize (from conveyor or fixture (arranged) → to pallet (stacked)), or cage-cart loading')
  // the suggestion wrote nothing into the undeclared node
  expect(await page.evaluate(() => window.__easyExtrude.flowNodes().filter(o => o.flowNode).length)).toBe(1)

  // Narrow 2: the pallet — the name, and no suggestion.
  await declareNode(page, 'pallet 1', { kind: 'pallet', arrangement: 'stacked' })
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'named')
  await expect(nameLine(page)).toContainText('palletize — from the nodes')
  await expect(suggestion()).toHaveCount(0)
  // …but whether the nodes move is not declared: still no number, and it says so (S4 — DEF-090)
  await expect(estimate()).toHaveAttribute('data-estimate-tone', 'gap')
  await expect(estimate()).toContainText('moving nodes not declared')

  await declareNode(page, 'conveyor', { moving: 'false' })
  await declareNode(page, 'pallet 1', { moving: 'false' })
  await selectRobot(page)
  await expect(estimate()).toHaveAttribute('data-estimate-tone', 'estimate')
  await expect(estimate()).toContainText('≈ 200 cases/h')

  // Change 1: the pallet becomes a container — an unnamed pair, said as the combination.
  await declareNode(page, 'pallet 1', { kind: 'container' })
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'unnamed')
  await expect(nameLine(page)).toContainText('no name for conveyor (arranged) → container (stacked)')
  await expect(suggestion()).toHaveCount(0)
  await expect(estimate()).toHaveAttribute('data-estimate-tone', 'gap')

  // Change 2: a cage cart — another name.
  await declareNode(page, 'pallet 1', { kind: 'cageCart' })
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'named')
  await expect(nameLine(page)).toContainText('cage-cart loading — from the nodes')
  expect(errors).toEqual([])
})

test('a layout whose transfer still says "task" is refused on load, with what to declare instead (ADR-181 S4 Q1 (a))', async ({ page }) => {
  const errors = await boot(page)
  const old = structuredClone(LAYOUT)
  old.entities[0].transfers = [{ from: 'conv', to: 'p1', task: 'palletize' }]
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), old)).toBe(false)
  await expect(page.getByText(/"task" is retired — the task name is derived/).first()).toBeVisible()
  expect(errors).toEqual([])
})
