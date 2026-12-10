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
 * stands and how long its drawn links are). The realistic look of the UR20 is
 * a primitive build (S4 — D6): this file asks that it is drawn, on the same
 * joints, without falling back; whether it looks UR-like is a screenshot.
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

/** Add ▸ Robot ▸ <model> — the menu lists one row per catalog arm (ADR-179 S3). */
async function addRobot(page, count, model = 'ur5e') {
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.locator(`[data-robot-model="${model}"]`).click()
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

test('Add ▸ Robot ▸ UR5e writes the UR5e; choosing UR20 redraws that arm and moves its tcp with it; undo puts it back', async ({ page }) => {
  const errors = await boot(page)
  await addRobot(page, 1)
  const [r5] = await expectDrawnAgreesWithScene(page)
  expect(r5.model).toBe('ur5e')        // written, not a read-time default (S2 Q3 / S3)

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

/**
 * The drawn link lengths, measured between the drawn joint origins (mm).
 *   upper arm = shoulder_lift → elbow       = |a2|
 *   forearm   = elbow → wrist_1             = hypot(a3, d4)  (d4 is the offset along the joint axis)
 */
function drawnLinks(joints) {
  return {
    upper:   dist(joints.shoulder_lift_joint, joints.elbow_joint),
    forearm: dist(joints.elbow_joint, joints.wrist_1_joint),
  }
}

/**
 * Published DH (mm), written here from the VENDOR's figures (Universal Robots'
 * ROS 2 description, `default_kinematics.yaml` — ADR-179 D3), not read from the
 * bundled URDF: an arm drawn from the wrong model's URDF must disagree with
 * something that URDF did not write.
 */
const PUBLISHED_DH_MM = {
  ur5e: { a2: 425,  a3: 392.2,  d4: 133.3 },
  ur20: { a2: 862,  a3: 728.7,  d4: 201 },
}

test('Add ▸ Robot lists both arms; picking UR20 draws a UR20 — upper arm 862 mm, forearm 729 mm (ADR-179 S3)', async ({ page }) => {
  const errors = await boot(page)
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  // One row per catalog arm, and no model-less "Robot" row (D7 — no hidden default).
  await expect(page.locator('[data-robot-model]')).toHaveCount(2)
  await expect(page.locator('[data-robot-model="ur5e"]')).toHaveText('UR5e (6-axis)')
  await expect(page.locator('[data-robot-model="ur20"]')).toHaveText('UR20 (6-axis)')
  await page.locator('[data-robot-model="ur20"]').click()
  await expect.poll(async () => (await tcpState(page)).robots.filter(r => r.joints).length).toBe(1)

  // The second arm, from the same menu: N=2 of different models (原則 #31).
  await addRobot(page, 2, 'ur5e')
  const robots = await expectDrawnAgreesWithScene(page)
  expect(robots.map(r => r.model).sort()).toEqual(['ur20', 'ur5e'])
  for (const r of robots) {
    const dh = PUBLISHED_DH_MM[r.model]
    const { upper, forearm } = drawnLinks(r.joints)
    expect(Math.abs(upper - dh.a2), `${r.model} upper arm ${upper.toFixed(1)} mm`).toBeLessThan(TOL_MM)
    expect(Math.abs(forearm - Math.hypot(dh.a3, dh.d4)), `${r.model} forearm ${forearm.toFixed(1)} mm`).toBeLessThan(TOL_MM)
  }
  // The toast says which arm was added — the menu row was the only other place it was said.
  await expect(page.getByText(/\(UR5e \(6-axis\)\) added/)).toBeVisible()
  expect(errors).toEqual([])
})

test('in the realistic look, a UR20 is drawn from its primitive build on the same joints — no fallback, and the panel says it is an approximation (ADR-179 S4)', async ({ page }) => {
  const errors = await boot(page)
  // The boot declares the realistic look (ADR-149), so each added arm adopts it.
  const appearance = () => page.evaluate(() => window.__easyExtrude.robotAppearance())
  expect((await appearance()).declared).toBe('realistic')
  await addRobot(page, 1, 'ur20')
  await addRobot(page, 2, 'ur5e')
  await expect.poll(async () => Object.values((await appearance()).drawn).sort().join(), { timeout: 30_000 })
    .toBe('realistic,realistic')

  // Same joints as the skeleton: the drawn links are the vendor's DH, and each
  // drawn hand still stands where the scene composes its tcp.
  const robots = await expectDrawnAgreesWithScene(page)
  for (const r of robots) {
    const dh = PUBLISHED_DH_MM[r.model]
    const { upper, forearm } = drawnLinks(r.joints)
    expect(Math.abs(upper - dh.a2), `${r.model} upper arm ${upper.toFixed(1)} mm`).toBeLessThan(TOL_MM)
    expect(Math.abs(forearm - Math.hypot(dh.a3, dh.d4)), `${r.model} forearm ${forearm.toFixed(1)} mm`).toBeLessThan(TOL_MM)
  }
  // Nothing fell back: no failure toast, and the UR20's own panel says what it shows (Q6 — the panel, not a toast).
  await expect(page.getByText(/Could not load the realistic robot mesh/)).toHaveCount(0)
  await page.locator('[draggable="true"]').filter({ has: page.getByText('robot_base', { exact: true }) }).first().click()
  await openRobotPanel(page)
  await expect(page.getByTestId('robot-appearance-status')).toHaveText(/realistic — UR20 \(6-axis\) built from primitive shapes/)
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
