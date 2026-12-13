import { test, expect } from '@playwright/test'

/**
 * A transfer's task NAME, derived from its two nodes — ADR-181 S3.
 *
 * WHY THIS LANE: the name is derived in the domain (`transferTask.test.js`) and
 * worded in the view (`TransferTaskMath.test.js`) under `node --test`; this
 * proves the ROBOT's panel re-derives it after the NODES — other objects,
 * edited from their own panels — change.
 *
 * The pallet's kind is changed TWICE (pallet → container → cage cart): a name
 * that never followed the node would pass a single check. Each change lands a
 * different line (named → unnamed with a caution → another name).
 *
 * What this cannot see: whether the suggestion reads well to a person.
 */

async function boot(page) {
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
      transfers: [{ from: 'conv', to: 'p1', task: 'palletize' }] },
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

test('the task name follows the nodes; a task that disagrees is said; only the task → a suggestion (ADR-181 S3)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), LAYOUT)).toBe(true)

  // Nodes undeclared, task declared: no name, and the reverse lookup is offered.
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'underivable')
  await expect(nameLine(page)).toContainText('undeclared: from node, to node')
  await expect(page.getByTestId('robot-transfer-task-name-suggestion'))
    .toContainText('palletize would be: from conveyor or fixture (arranged) → to pallet (stacked)')
  // nothing was written into the nodes by the suggestion
  expect(await page.evaluate(() => window.__easyExtrude.flowNodes().filter(o => o.flowNode).length)).toBe(0)
  await expect(page.getByTestId('robot-transfer-estimate')).toHaveAttribute('data-estimate-tone', 'estimate')

  // Declare both nodes on their own panels: the name comes from them, and agrees.
  await declareNode(page, 'conveyor', { kind: 'conveyor', arrangement: 'arranged' })
  await declareNode(page, 'pallet 1', { kind: 'pallet', arrangement: 'stacked' })
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'named')
  await expect(nameLine(page)).toContainText('palletize — from the nodes')
  await expect(page.getByTestId('robot-transfer-task-name-caution')).toHaveCount(0)
  await expect(page.getByTestId('robot-transfer-task-name-suggestion')).toHaveCount(0)
  await expect(page.getByTestId('robot-transfer-estimate')).toHaveAttribute('data-estimate-tone', 'estimate')

  // Change 1: the pallet becomes a container — an unnamed pair, disagreeing with the task.
  await declareNode(page, 'pallet 1', { kind: 'container' })
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'unnamed')
  await expect(nameLine(page)).toContainText('no name for conveyor (arranged) → container (stacked)')
  await expect(page.getByTestId('robot-transfer-task-name-caution'))
    .toContainText('the task says palletize — the estimate reads the nodes')
  await expect(page.getByTestId('robot-transfer-estimate')).toHaveAttribute('data-estimate-tone', 'gap')

  // Change 2: a cage cart — another name, still disagreeing.
  await declareNode(page, 'pallet 1', { kind: 'cageCart' })
  await selectRobot(page)
  await expect(nameLine(page)).toHaveAttribute('data-task-name-state', 'named')
  await expect(nameLine(page)).toContainText('cage-cart loading — from the nodes')
  await expect(page.getByTestId('robot-transfer-task-name-caution'))
    .toContainText('the nodes say cage-cart loading, the task says palletize')
  expect(errors).toEqual([])
})
