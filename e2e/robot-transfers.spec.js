import { test, expect } from '@playwright/test'
import { openPropertiesGroups } from './propertiesGroups.js'
import { selectRobotRow } from './outlinerRows.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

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
 * add must see the first row; the second steps change must see the first) —
 * an input that changes every time cannot tell a stale read from a fresh one.
 *
 * S3a adds the estimate under each transfer: the shipped palletizing template
 * is opened and its pallet moved by typed numbers TWICE (90° → 135° → 180°), the
 * line read after each — a value that never changed would pass a single check.
 *
 * What this cannot see: whether a person tells the transfer from the Grasp
 * Search apart (the panel's first line says it; reading it is a person's act),
 * nor a dragged move (it lands on the same refresh; the unit lane drives it).
 */

async function boot(page) {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openPropertiesGroups(page)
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
  await selectRobotRow(page)
  await openRobotPanel(page)
}

/** Pick an end by its visible label, then add. */
async function addTransfer(page, from, to) {
  await page.getByTestId('robot-transfer-from').selectOption({ label: from })
  await page.getByTestId('robot-transfer-to').selectOption({ label: to })
  // Chosen but not added: the form says so (owner 2026-12-13 — read as an edit of the row above).
  await expect(page.getByTestId('robot-transfer-pending')).toContainText('not added yet')
  await page.getByTestId('robot-transfer-add').click()
  await expect(page.getByTestId('robot-transfer-pending')).toHaveCount(0)
}

test('the robot panel declares transfers from → to, sets each one\'s steps, and undo takes the last act back (ADR-178 S2 / ADR-181 S4)', async ({ page }) => {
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

  // ADR-181 S4: there is no task to choose — the name comes from the nodes.
  await expect(page.getByTestId('robot-transfer-task')).toHaveCount(0)
  const stepsOf = (i) => rows(page).nth(i).getByTestId('robot-transfer-steps')

  // Twice: each steps change must keep the other row's steps.
  await rows(page).nth(0).getByTestId('robot-transfer-steps-none').click()
  await expect(stepsOf(0)).toHaveAttribute('data-steps', 'none')
  await rows(page).nth(1).getByTestId('robot-transfer-step-add-inspect').click()
  await expect(stepsOf(1)).toHaveAttribute('data-steps', 'inspect')
  await expect(stepsOf(0)).toHaveAttribute('data-steps', 'none')

  // Undo takes back the last steps change only.
  const canvas = page.locator('#canvas-container canvas')
  const box = await canvas.boundingBox()
  await canvas.click({ position: { x: box.width / 2, y: box.height - 40 } })
  await page.keyboard.press('Control+z')
  await selectRobot(page)
  await expect(stepsOf(1)).toHaveAttribute('data-steps', 'undeclared')
  await expect(stepsOf(0)).toHaveAttribute('data-steps', 'none')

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
    { from: 'conv', to: 'p1', steps: [] },
    { from: 'conv', to: 'gone' },
  ]
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), dsl)).toBe(true)
  await selectRobot(page)
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).nth(0)).toHaveAttribute('data-transfer-state', 'ok')
  await expect(rows(page).nth(0).getByTestId('robot-transfer-steps')).toHaveAttribute('data-steps', 'none')
  await expect(rows(page).nth(1)).toHaveAttribute('data-transfer-state', 'broken')
  await expect(rows(page).nth(1)).toContainText('its to end is not in the scene')
  expect(errors).toEqual([])
})

const PALLETIZING = JSON.parse(readFileSync(fileURLToPath(new URL('../examples/layout_palletizing.json', import.meta.url)), 'utf8'))

/** Select an entity by its outliner row. */
async function selectByName(page, name) {
  await page.getByText('Scene Collection', { exact: true }).locator('../..').locator('[data-row-name]').getByText(name, { exact: true }).click()
}

/** Type the selected Solid's world X and Y into its N panel. */
async function typeLocation(page, x, y) {
  // The heading's text now carries its unit (ADR-191), so the section is found by its title attribute.
  const inputs = page.locator('[data-section-title="Location (World)"] input[type="number"]')
  if (!(await inputs.first().isVisible())) await page.keyboard.press('n')
  for (const [i, v] of [[0, x], [1, y]]) {
    await inputs.nth(i).fill(String(v))
    await inputs.nth(i).press('Enter')
  }
}

test('the palletizing template shows its transfer\'s estimate, and moving the pallet moves it (ADR-178 S3a)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), PALLETIZING)).toBe(true)
  const estimate = () => page.getByTestId('robot-transfer-estimate')

  await selectRobot(page)
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).nth(0)).toContainText('Infeed conveyor')
  await expect(estimate()).toHaveAttribute('data-estimate-tone', 'estimate')
  await expect(estimate()).toContainText('≈ 200 cases/h (estimated)')
  await expect(estimate()).toContainText('swing 90°')
  await expect(page.getByTestId('robot-transfer-estimate-basis')).toContainText('measured at 90°')

  // Twice: 135° (between the rows) and then 180° (the far row).
  await selectByName(page, 'Pallet')
  await typeLocation(page, -636.4, 636.4)
  await selectRobot(page)
  await expect(estimate()).toContainText('≈ 178–184 cases/h (estimated)')
  await expect(estimate()).toContainText('swing 135°')
  await expect(page.getByTestId('robot-transfer-estimate-basis')).toContainText('interpolated between the rows measured at 90° and 180°')

  await selectByName(page, 'Pallet')
  await typeLocation(page, -900, 0)
  await selectRobot(page)
  await expect(estimate()).toContainText('≈ 160–170 cases/h (estimated)')
  await expect(estimate()).toContainText('swing 180°')
  expect(errors).toEqual([])
})

test('a typed position is one undo step, and undo moves the estimate back (ADR-178 S3a leftover)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), PALLETIZING)).toBe(true)
  const estimate = () => page.getByTestId('robot-transfer-estimate')

  await selectByName(page, 'Pallet')
  await typeLocation(page, -900, 0)            // two fields → two committed edits
  await selectRobot(page)
  await expect(estimate()).toContainText('swing 180°')

  // Before: typed numbers landed on no command, so Ctrl+Z skipped them.
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await selectRobot(page)
  await expect(estimate()).toContainText('≈ 200 cases/h (estimated)')
  await expect(estimate()).toContainText('swing 90°')
  expect(errors).toEqual([])
})

test('a robot base with no parent says so — not the first object in the list (N panel Parent)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), PALLETIZING)).toBe(true)
  await selectRobot(page)
  await expect(page.getByRole('button', { name: 'Parent: — none (world) —' })).toBeVisible()
  expect(errors).toEqual([])
})

test('the swing arc shows while the robot is selected, and the arc and the estimate follow a drag of the base before it lands (ADR-178 S3b)', async ({ page }) => {
  const errors = await boot(page)
  // The template bolts the base to its pedestal (a fastened link), which
  // refuses a grab of the base. Unbolted here, so the base itself can be dragged.
  const unbolted = { ...PALLETIZING, constraints: PALLETIZING.constraints.filter(c => c.source !== 'robot_base') }
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), unbolted)).toBe(true)
  const estimate = () => page.getByTestId('robot-transfer-estimate')
  const arcs = () => page.evaluate(() => window.__easyExtrude.swingArcState())

  // Nothing selected that owns a transfer → no arc.
  expect((await arcs()).arcs).toEqual([])

  await selectRobot(page)
  await expect.poll(async () => (await arcs()).level).toBe(1)
  await expect.poll(async () => (await arcs()).arcs.map(a => a.caption)).toEqual(['swing 90°'])
  await expect(estimate()).toContainText('swing 90°')

  // Grab the base and move it — no click yet: the drag has not landed.
  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 60, { steps: 10 })
  await expect.poll(async () => (await arcs()).arcs.map(a => a.caption)[0], { message: 'the arc did not follow the drag' })
    .not.toBe('swing 90°')
  const during = (await arcs()).arcs[0].caption
  // The panel's number reads the same angle as the arc, before any landing.
  await expect(estimate()).toContainText(during)

  // Cancel: the base goes back — and so do the arc and the number, with no command.
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await arcs()).arcs.map(a => a.caption)).toEqual(['swing 90°'])
  await expect(estimate()).toContainText('≈ 200 cases/h (estimated)')

  // Select something no transfer names → the arc fades and is freed.
  await selectByName(page, 'Stacked box 1')
  await expect.poll(async () => (await arcs()).arcs).toEqual([])
  expect(errors).toEqual([])
})

test('an end selected shows the swing of the transfers it belongs to; far apart radii add a J1 caution (ADR-178 D3 / S3b, owner 2026-12-11)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), PALLETIZING)).toBe(true)
  const arcs = () => page.evaluate(() => window.__easyExtrude.swingArcState())

  // The pallet is the transfer's `to` end: selecting it shows that transfer's arc.
  await selectByName(page, 'Pallet')
  await expect.poll(async () => (await arcs()).arcs.map(a => a.caption)).toEqual(['swing 90°'])
  // A stacked box belongs to no transfer → no arc.
  await selectByName(page, 'Stacked box 1')
  await expect.poll(async () => (await arcs()).arcs).toEqual([])

  // As shipped (conveyor 1.0 m, pallet 0.9 m from the axis) the azimuth is within 5° of J1: no caution.
  await selectRobot(page)
  await expect(page.getByTestId('robot-transfer-estimate')).toContainText('≈ 200 cases/h (estimated)')
  await expect(page.getByTestId('robot-transfer-estimate-caution')).toHaveCount(0)

  // Same 90° swing, pallet pushed out to 2.2 m: J1 now turns ≈ 6° differently → the caution, number kept.
  await selectByName(page, 'Pallet')
  await typeLocation(page, 0, 2200)
  await selectRobot(page)
  await expect(page.getByTestId('robot-transfer-estimate')).toContainText('≈ 200 cases/h (estimated)')
  await expect(page.getByTestId('robot-transfer-estimate-caution')).toContainText(/J1 turns about 6° more or less here/)
  expect(errors).toEqual([])
})

test('the steps between pick and put: added in order, removed one at a time, "nothing between" ≠ undeclared; a step or undeclared steps turn the estimate into a named gap, undo and save keep them (ADR-181 S2/S4)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), PALLETIZING)).toBe(true)
  const estimate = () => page.getByTestId('robot-transfer-estimate')
  const steps = () => rows(page).nth(0).getByTestId('robot-transfer-steps')

  // The shipped example declares "nothing between" (ADR-181 S4) — the plain move's number.
  await selectRobot(page)
  await expect(steps()).toHaveAttribute('data-steps', 'none')
  await expect(estimate()).toContainText('≈ 200 cases/h (estimated)')

  // Undeclared is not "nothing between": no number, and the line says so (ADR-181 S4 — DEF-090).
  await rows(page).nth(0).getByTestId('robot-transfer-steps-clear').click()
  await expect(steps()).toHaveAttribute('data-steps', 'undeclared')
  await expect(steps()).toContainText('not declared')
  await expect(estimate()).toHaveAttribute('data-estimate-tone', 'gap')
  await expect(estimate()).toContainText('steps between not declared')

  // Twice, so the second append must see the first: inspect → process.
  await rows(page).nth(0).getByTestId('robot-transfer-step-add-inspect').click()
  await expect(steps()).toHaveAttribute('data-steps', 'inspect')
  await rows(page).nth(0).getByTestId('robot-transfer-step-add-process').click()
  await expect(steps()).toHaveAttribute('data-steps', 'inspect,process')
  await expect(estimate()).toHaveAttribute('data-estimate-tone', 'gap')
  await expect(estimate()).toContainText('steps between inspect → process')

  // Remove the first: the order of what is left is kept.
  await rows(page).nth(0).getByTestId('robot-transfer-step-remove').nth(0).click()
  await expect(steps()).toHaveAttribute('data-steps', 'process')

  // "nothing between" is a declaration, and the plain move's number comes back.
  await rows(page).nth(0).getByTestId('robot-transfer-steps-none').click()
  await expect(steps()).toHaveAttribute('data-steps', 'none')
  await expect(steps()).toContainText('nothing (a plain move)')
  await expect(estimate()).toContainText('≈ 200 cases/h (estimated)')

  // Undo takes back the last act only.
  const canvas = page.locator('#canvas-container canvas')
  const box = await canvas.boundingBox()
  await canvas.click({ position: { x: box.width / 2, y: box.height - 40 } })
  await page.keyboard.press('Control+z')
  await selectRobot(page)
  await expect(steps()).toHaveAttribute('data-steps', 'process')

  // Saved and read back: the steps ride the layout.
  const saved = await page.evaluate(() => window.__easyExtrude.layoutSnapshot())
  const base = saved.entities.find(e => e.robotRole === 'base')
  expect(base.transfers[0].steps).toEqual([{ kind: 'process' }])
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), saved)).toBe(true)
  await selectRobot(page)
  await expect(steps()).toHaveAttribute('data-steps', 'process')

  // Undeclare: back to saying nothing.
  await rows(page).nth(0).getByTestId('robot-transfer-steps-clear').click()
  await expect(steps()).toHaveAttribute('data-steps', 'undeclared')
  expect(errors).toEqual([])
})

test('choosing the ends of a new transfer changes no row until "add transfer" — the form says so (owner 2026-12-13)', async ({ page }) => {
  const errors = await boot(page)
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), PALLETIZING)).toBe(true)
  await selectRobot(page)
  await expect(page.getByTestId('robot-transfer-new')).toContainText('New transfer')
  for (const [end, label] of [['from', 'Stacked box 1'], ['to', 'Stacked box 2']]) {
    await page.getByTestId(`robot-transfer-${end}`).click()
    await page.getByRole('option', { name: label, exact: true }).click()
  }
  await expect(page.getByTestId('robot-transfer-pending')).toContainText('Stacked box 1 → Stacked box 2 is not added yet')
  await expect(rows(page)).toHaveCount(1)
  await expect(page.getByTestId('robot-transfer-estimate')).toContainText('swing 90°')   // the template's own row, unchanged

  await page.getByTestId('robot-transfer-add').click()
  await expect(rows(page)).toHaveCount(2)
  await expect(page.getByTestId('robot-transfer-pending')).toHaveCount(0)
  // the new row's ends are not declared nodes: no number, and it says why (ADR-181 S4)
  await expect(rows(page).nth(1).getByTestId('robot-transfer-estimate')).toContainText('node pair not declared')
  await expect(rows(page).nth(0).getByTestId('robot-transfer-estimate')).toContainText('swing 90°')
  expect(errors).toEqual([])
})
