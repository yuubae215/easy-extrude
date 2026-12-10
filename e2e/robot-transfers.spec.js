import { test, expect } from '@playwright/test'

/**
 * WHAT a robot moves, FROM where TO where — ADR-178 S2.
 *
 * WHY THIS LANE: the declaration reaches the screen through `SceneService`
 * (the one writer, the restore path) and the robot's N panel, neither of which
 * runs under `node --test`. The unit lane proves the resolution
 * (`transfer.test.js`), the formats (`TransferRoundTrip.test.js`) and the
 * controller (`GraspController.test.js`); this proves the panel writes through
 * them and reads back what was written.
 *
 * Each act is done TWICE where a one-frame-stale read would hide (the second
 * add must see the first row; the second task change must see the first) —
 * an input that changes every time cannot tell a stale read from a fresh one.
 *
 * What this cannot see: the estimate itself on screen (S3), nor whether a
 * person tells the transfer from the Grasp Search apart (the panel's first line
 * says it; reading it is a person's act).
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

const rows = (page) => page.getByTestId('robot-transfer-row')

async function openRobotPanel(page) {
  const section = page.getByTestId('robot-transfers')
  if (!(await section.isVisible())) await page.keyboard.press('n')
  await expect(section).toBeVisible()
}

/** A layout with one UR20, a conveyor, two pallets, and the robot's hand camera. */
const LAYOUT = {
  version: 'layout/1.1', strategy: 'manual',
  entities: [
    { ref: 'rb', type: 'CoordinateFrame', name: 'robot_base', robotRole: 'base', robotModel: 'ur20', position: { x: 0, y: 0, z: 0 } },
    { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', parentRef: 'rb', mountedOn: 'flange', position: { x: 0, y: 0, z: 150 } },
    { ref: 'conv', type: 'Solid', name: 'conveyor', dimensions: { x: 400, y: 400, z: 400 }, position: { x: 1000, y: 0, z: 200 } },
    { ref: 'p1', type: 'Solid', name: 'pallet 1', dimensions: { x: 400, y: 400, z: 400 }, position: { x: 0, y: 1000, z: 200 } },
    { ref: 'p2', type: 'Solid', name: 'pallet 2', dimensions: { x: 400, y: 400, z: 400 }, position: { x: -1000, y: 0, z: 200 } },
  ],
}

async function selectRobot(page) {
  await page.locator('[draggable="true"]').filter({ has: page.getByText('robot_base', { exact: true }) }).first().click()
  await openRobotPanel(page)
}

/** Pick an end by its visible label, then add. */
async function addTransfer(page, from, to) {
  await page.getByTestId('robot-transfer-from').selectOption({ label: from })
  await page.getByTestId('robot-transfer-to').selectOption({ label: to })
  await page.getByTestId('robot-transfer-add').click()
}

test('the robot panel declares transfers from → to, sets each task, and undo takes the last act back (ADR-178 S2)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), LAYOUT)).toBe(true)
  await selectRobot(page)

  await expect(page.getByTestId('robot-transfers')).toContainText('Grasp Search')
  await expect(page.getByTestId('robot-transfers-none')).toBeVisible()
  // The robot's own frames are not offered as an end.
  const offered = await page.getByTestId('robot-transfer-from').locator('option').allTextContents()
  expect(offered).toEqual(expect.arrayContaining(['conveyor', 'pallet 1', 'pallet 2']))
  expect(offered).not.toContain('robot_base')
  expect(offered).not.toContain('tcp')

  // Twice: the second add must see the first row.
  await addTransfer(page, 'conveyor', 'pallet 1')
  await expect(rows(page)).toHaveCount(1)
  await addTransfer(page, 'conveyor', 'pallet 2')
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).nth(0)).toContainText('conveyor')
  await expect(rows(page).nth(1)).toContainText('pallet 2')

  // The same pair again is not offered as an add.
  await page.getByTestId('robot-transfer-from').selectOption({ label: 'conveyor' })
  await page.getByTestId('robot-transfer-to').selectOption({ label: 'pallet 1' })
  await expect(page.getByTestId('robot-transfer-add')).toBeDisabled()

  // Twice: each task change must keep the other row's task.
  await rows(page).nth(0).getByTestId('robot-transfer-task').selectOption('palletize')
  await expect(rows(page).nth(0).getByTestId('robot-transfer-task')).toHaveValue('palletize')
  await rows(page).nth(1).getByTestId('robot-transfer-task').selectOption('depalletize')
  await expect(rows(page).nth(1).getByTestId('robot-transfer-task')).toHaveValue('depalletize')
  await expect(rows(page).nth(0).getByTestId('robot-transfer-task')).toHaveValue('palletize')

  // Undo takes back the last task change only.
  const canvas = page.locator('#canvas-container canvas')
  const box = await canvas.boundingBox()
  await canvas.click({ position: { x: box.width / 2, y: box.height - 40 } })
  await page.keyboard.press('Control+z')
  await selectRobot(page)
  await expect(rows(page).nth(1).getByTestId('robot-transfer-task')).toHaveValue('')
  await expect(rows(page).nth(0).getByTestId('robot-transfer-task')).toHaveValue('palletize')

  // Remove: the row goes; the other stays.
  await rows(page).nth(0).getByTestId('robot-transfer-remove').click()
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).nth(0)).toContainText('pallet 2')
  expect(errors).toEqual([])
})

test('a document\'s transfers are read back on the panel; an end nobody names stays as a broken row (ADR-178 S2)', async ({ page }) => {
  const errors = await boot(page)
  const dsl = JSON.parse(JSON.stringify(LAYOUT))
  dsl.entities[0].transfers = [
    { from: 'conv', to: 'p1', task: 'palletize' },
    { from: 'conv', to: 'gone' },
  ]
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), dsl)).toBe(true)
  await selectRobot(page)
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).nth(0)).toHaveAttribute('data-transfer-state', 'ok')
  await expect(rows(page).nth(0).getByTestId('robot-transfer-task')).toHaveValue('palletize')
  await expect(rows(page).nth(1)).toHaveAttribute('data-transfer-state', 'broken')
  await expect(rows(page).nth(1)).toContainText('its to end is not in the scene')
  expect(errors).toEqual([])
})
