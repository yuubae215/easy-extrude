import { test, expect } from '@playwright/test'

/**
 * WHICH ARM a robot is, per robot — ADR-179 S2.
 *
 * WHY THIS LANE: the model reaches the screen through `SceneService` (the flange
 * the tcp is composed through) and `RobotStage` (the URDF the arm is drawn from),
 * neither of which constructs under `node --test`. The unit lane proves the
 * resolution (`robotModel.test.js`) and the request (`GraspController.test.js`);
 * this proves the two drawn facts follow the declaration, per robot.
 *
 * Two independent paths are compared, as in tcp-mount.spec.js: `sceneTcp` (the
 * scene's composition through the model's flange) and `marker` (the marker on the
 * arm URDFLoader built from the model's URDF). They agree only if both read the
 * same model — and with two robots of different models in one scene, a global
 * "the arm" would make one of the two disagree (原則 #31 — one robot cannot tell).
 *
 * What this cannot see: whether the UR20 LOOKS like a UR20 (only where its hand
 * stands), and the realistic look (UR20 has none until S4 — D6).
 */

const tcpState = (page) => page.evaluate(() => window.__easyExtrude.tcpState())
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const TOL_MM = 0.5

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

async function addRobot(page, count) {
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.getByText('Robot', { exact: true }).click()
  await expect.poll(async () => (await tcpState(page)).robots.filter(r => r.marker).length).toBe(count)
}

/** The N panel of the selected robot, with its model select. */
async function openRobotPanel(page) {
  const select = page.locator('[data-declaration="robotModel"] select')
  if (!(await select.isVisible())) await page.keyboard.press('n')
  await expect(select).toBeVisible()
}

/** Each robot's drawn hand stands where the scene composes its tcp. */
async function expectDrawnAgreesWithScene(page) {
  const { robots } = await tcpState(page)
  for (const r of robots) {
    expect(r.marker, `${r.id} (${r.model}) drew no marker`).not.toBeNull()
    expect(dist(r.marker, r.sceneTcp), `${r.id} (${r.model}): drawn arm and scene disagree`).toBeLessThan(TOL_MM)
  }
  return robots
}

test('Add ▸ Robot writes the UR5e; choosing UR20 redraws that arm and moves its tcp with it; undo puts it back', async ({ page }) => {
  const errors = await boot(page)
  await addRobot(page, 1)
  const [r5] = await expectDrawnAgreesWithScene(page)
  expect(r5.model).toBe('ur5e')        // written, not a read-time default (S2 Q3)

  await openRobotPanel(page)
  await page.locator('[data-declaration="robotModel"] select').selectOption('ur20')
  await expect.poll(async () => (await tcpState(page)).robots[0].model).toBe('ur20')
  await expect.poll(async () => (await tcpState(page)).robots[0].marker !== null).toBe(true)
  const [r20] = await expectDrawnAgreesWithScene(page)
  // The UR20's flange stands further from its base than the UR5e's: the tcp moved
  // because the ARM changed, with nothing else touched.
  expect(dist(r20.sceneTcp, r5.sceneTcp)).toBeGreaterThan(100)

  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await tcpState(page)).robots[0].model).toBe('ur5e')
  await expect.poll(async () => dist((await tcpState(page)).robots[0].sceneTcp, r5.sceneTcp)).toBeLessThan(TOL_MM)
  expect(errors).toEqual([])
})

test('two robots of different models stand in one scene, each drawn as its own arm (ADR-179 D4)', async ({ page }) => {
  const errors = await boot(page)
  await addRobot(page, 1)
  await openRobotPanel(page)
  await page.locator('[data-declaration="robotModel"] select').selectOption('ur20')
  await expect.poll(async () => (await tcpState(page)).robots[0].model).toBe('ur20')
  await addRobot(page, 2)
  const robots = await expectDrawnAgreesWithScene(page)
  expect(robots.map(r => r.model).sort()).toEqual(['ur20', 'ur5e'])
  expect(errors).toEqual([])
})

test('a document whose robot declares no model draws no arm and says why — never a UR5e (ADR-179 D2)', async ({ page }) => {
  const errors = await boot(page)
  const dsl = {
    version: 'layout/1.0', strategy: 'manual',
    entities: [
      { ref: 'rb', type: 'CoordinateFrame', name: 'robot_base', robotRole: 'base', position: { x: -1500, y: 1500, z: 0 } },
      { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', parentRef: 'rb', mountedOn: 'flange',
        position: { x: 0, y: 0, z: 150 } },
    ],
  }
  expect(await page.evaluate((d) => window.__easyExtrude.loadLayout(d), dsl)).toBe(true)
  await expect.poll(async () => (await tcpState(page)).robots.length).toBe(1)
  const [r] = (await tcpState(page)).robots
  expect(r.model).toBeNull()
  expect(r.marker, 'an arm was drawn for a robot whose model nobody declared').toBeNull()

  // The robot's own panel says why, and is where the choice is made.
  await page.locator('[draggable="true"]').filter({ has: page.getByText('robot_base', { exact: true }) }).first().click()
  await openRobotPanel(page)
  await expect(page.getByTestId('robot-model-undeclared')).toContainText('not declared')
  await page.locator('[data-declaration="robotModel"] select').selectOption('ur5e')
  await expect.poll(async () => (await tcpState(page)).robots[0].marker !== null).toBe(true)
  await expectDrawnAgreesWithScene(page)
  expect(errors).toEqual([])
})
