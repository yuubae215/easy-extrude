import { test, expect } from '@playwright/test'
import { openPropertiesGroups } from './propertiesGroups.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { store } from './uiStore.js'

/**
 * "Can it be seen" and "can it be gripped" as checks — ADR-197 D3 / D4.
 *
 * A requirements file names its camera, hand and part; the checks drawer shows
 * the verdict judged from the layout, and a check that lacks a declaration says
 * what to declare — without the Questions-tab button, which answers something else.
 */

async function boot(page) {
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}


/** The bundled robot cell with a camera above the workpiece, a hand, and its checks. */
function cellWithSensingChecks() {
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_robotics_context.json', import.meta.url), 'utf8'))
  doc.meta.name = 'sensing checks'
  const entities = doc.specification.layout.entities
  const part = entities.find(e => e.ref === 'workpiece')
  entities.push({
    ref: 'overhead_camera', type: 'CoordinateFrame', name: 'overhead_camera',
    position: { x: part.position.x, y: part.position.y, z: part.position.z + 1000 },
    rotation: { x: 1, y: 0, z: 0, w: 0 },   // looking straight down
    camera: { fovHalfAngles: { horizontal: 0.5, vertical: 0.4 }, depthRange: { near: 300, far: 3000 } },
  })
  // Every placed thing is asked for by something (ADR-046) — the camera by what the tcp is.
  const trace = doc.specification.trace
  trace.push({ ...trace.find(t => t.to === 'tcp'), to: 'overhead_camera' })
  entities.find(e => e.ref === 'tcp').hand = { kind: 'parallelJaw', maxOpening: 30, fingerClearance: 5 }
  doc.acceptance = [
    { ref: 'a_seen',   mode: 'static', predicate: { kind: 'camera_sees', camera: 'overhead_camera', target: 'workpiece' }, requires: [] },
    { ref: 'a_pixels', mode: 'static', predicate: { kind: 'camera_sees', camera: 'overhead_camera', target: 'workpiece', minPixels: 40 }, requires: [] },
    { ref: 'a_grip',   mode: 'static', predicate: { kind: 'hand_fits', hand: 'tcp', target: 'workpiece' }, requires: [] },
    { ref: 'a_reach',  mode: 'static', predicate: { kind: 'robot_reach', robot: 'robot_base', target: 'workpiece' }, requires: [] },
  ]
  return doc
}

test('the drawer shows seen / not grippable / needs a declaration, from the layout', async ({ page }) => {
  await boot(page)
  const chooser = page.waitForEvent('filechooser')
  await store(page, `s.callbacks.onImportCtxJson()`)
  await (await chooser).setFiles({ name: 'sensing.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(cellWithSensingChecks())) })
  await expect.poll(() => store(page, 'return s.context.docMeta?.name ?? null')).toBe('sensing checks')

  const verdicts = await store(page, 'return s.context.checks.map(c => [c.ref, c.status])')
  expect(Object.fromEntries(verdicts)).toEqual({ a_seen: 'pass', a_pixels: 'blocked', a_grip: 'fail', a_reach: 'pass' })

  await page.getByRole('button', { name: 'Show what did not pass' }).first().click()
  await expect(page.locator('[data-check-needs="a_pixels"]')).toContainText('declares no resolution')
  await expect(page.locator('[data-answer-blocking="a_pixels"]')).toHaveCount(0)
  // The panel names both reasons a check can be blocked, and where this one is set.
  await expect(page.getByText(/or for a value\s+on the camera, hand, part or check itself/)).toBeVisible()
  await expect(page.locator('[data-check-needs="a_pixels"]')).toContainText('set it in Properties')
  // The arm's check is judged here from the layout, and says from how many directions.
  await expect(page.getByText(/works from \d+ of 100 directions/)).toBeVisible()
  await expect(page.getByText(/no side of it fits between the fingers/)).toBeVisible()
})

async function openProperties(page) {
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
}
const pick = (page, name) => store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === ${JSON.stringify(name)}).id)`)
const names = (page) => store(page, 'return s.outlinerItems.map(i => i.name)')

/**
 * The same questions with no file at all — a box and a camera placed on the
 * screen, the check added from the box, the device picked from the list
 * (ADR-197 S1b).
 */
test('a check is added from the selected part, and a device from the list makes it answerable', async ({ page }) => {
  await boot(page)
  const partName = (await names(page))[0]
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.getByText('Camera', { exact: true }).click()
  await expect.poll(() => names(page)).toContain('camera')

  await pick(page, partName)
  await openProperties(page)
  const row = page.locator('[data-sensing-row="camera_sees:camera"]')
  await row.getByRole('button', { name: 'Can “camera” see it?' }).click()
  await expect.poll(() => store(page, 'return s.context.checks.map(c => [c.kind, c.status])')).toHaveLength(1)
  // Still the same part, now asked: nothing was filled in, so it says what it did not look at (ADR-209 D3).
  await expect(row).toContainText('this answer leaves out: how many pixels are on it')

  const pixels = row.getByLabel(/pixels needed/)
  await pixels.fill('40')
  await pixels.press('Enter')
  await expect(row).toContainText('declares no resolution')

  await pick(page, 'camera')
  // The box brought a project with it, so the device comes from the equipment list (ADR-258).
  await page.getByRole('button', { name: 'Equipment list…' }).click()
  await page.locator('[data-equipment-in-project]').getByRole('button', { name: 'Choose from the list…' }).click()
  await page.locator('[data-equipment="RealSense D435"]').getByRole('button').first().click()
  await expect(page.locator('[data-equipment="RealSense D435"]')).toContainText('ideal range')
  await page.getByRole('button', { name: 'Compare version 1' }).click()
  await page.getByRole('button', { name: 'Take these numbers' }).click()
  await page.getByRole('button', { name: 'Close Equipment' }).click()
  await expect(page.locator('[data-equipment-of]')).toContainText('RealSense D435, version 1')
  await expect(page.getByLabel('image width (px)')).toHaveValue('1280')

  await pick(page, partName)
  await expect(row.locator('[data-sensing-verdict]')).toHaveText('yes')

  await row.getByRole('button', { name: 'remove this check' }).click()
  await expect(row.getByRole('button', { name: 'Can “camera” see it?' })).toBeVisible()
})

test('one of two pixel numbers is not written, and editing the field of view keeps the others', async ({ page }) => {
  await boot(page)
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.getByText('Camera', { exact: true }).click()
  await expect.poll(() => names(page)).toContain('camera')
  await pick(page, 'camera')
  await openProperties(page)
  const stored = () => store(page, 'return s.nPanelData.camera?.stored')

  await page.getByLabel('image width (px)').fill('1920')
  await page.getByLabel('image width (px)').press('Enter')
  await expect(page.getByText('Type both — one alone is not written.')).toBeVisible()
  expect((await stored()).resolution).toBeUndefined()
  await page.getByLabel('image height (px)').fill('1200')
  await page.getByLabel('image height (px)').press('Enter')
  await expect.poll(async () => (await stored()).resolution).toEqual({ width: 1920, height: 1200 })

  await page.getByLabel('half angle across (rad)').fill('0.5')
  await page.getByLabel('half angle across (rad)').press('Enter')
  await expect.poll(async () => (await stored()).fovHalfAngles.horizontal).toBe(0.5)
  expect((await stored()).resolution).toEqual({ width: 1920, height: 1200 })
})

test('a hand is asked too, with a robot only on the screen', async ({ page }) => {
  await boot(page)
  const partName = (await names(page))[0]
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.locator('[data-robot-model="ur5e"]').click()
  await expect.poll(() => names(page)).toContain('robot_base')
  await pick(page, partName)
  await openProperties(page)
  const row = page.locator('[data-sensing-row^="hand_fits:"]')
  await row.getByRole('button', { name: /grip it/ }).click()
  await expect(row.locator('[data-sensing-verdict]')).toBeVisible()
  expect(await store(page, 'return s.context.robots.list.length')).toBe(1)
  // One undo takes back the check and gives the screen its own objects back.
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Control+z')
  await expect.poll(() => store(page, 'return [s.context.checks.length, s.context.robots.list.length]')).toEqual([0, 1])
})

/**
 * The arm, from the screen alone (ADR-197 S2b): both questions are added from the
 * part, moving equipment changes the answer and moving it back restores it — TWICE,
 * so a verdict left from one move earlier would show — and the command line gives
 * the same answer on the same document.
 */
test('the arm is asked from the screen, follows what moves, and agrees with the command', async ({ page }, info) => {
  await boot(page)
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_robotics_context.json', import.meta.url), 'utf8'))
  doc.meta.name = 'arm checks'
  const partName = doc.specification.layout.entities.find(e => e.ref === 'workpiece').name
  doc.acceptance = []
  const chooser = page.waitForEvent('filechooser')
  await store(page, `s.callbacks.onImportCtxJson()`)
  await (await chooser).setFiles({ name: 'arm.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => store(page, 'return s.context.docMeta?.name ?? null')).toBe('arm checks')

  await pick(page, partName)
  await openProperties(page)
  const reach = page.locator('[data-sensing-row^="robot_reach:"]')
  const clear = page.locator('[data-sensing-row^="collision_free:"]')
  await reach.getByRole('button', { name: /reach it/ }).click()
  await expect(reach.locator('[data-sensing-verdict]')).toHaveText('yes')
  await clear.getByRole('button', { name: /without touching anything/ }).click()
  await expect(clear.locator('[data-sensing-verdict]')).toHaveText('yes')
  await expect(clear).toContainText(/works from \d+ of 100 directions/)

  const answers = () => store(page, 'return s.context.checks.map(c => [c.kind, c.status, c.detail?.reached ?? null, c.detail?.ok ?? null])')
  const home = await answers()
  const x = page.locator('[data-section-title="Location (World)"] input[type="number"]').first()
  const x0 = Number(await x.inputValue())
  const setX = async (v) => { await x.fill(String(v)); await x.press('Enter') }
  for (let round = 0; round < 2; round++) {
    await setX(x0 + 3000)
    await expect(reach.locator('[data-sensing-verdict]')).toHaveText('no')
    await expect(clear.locator('[data-sensing-verdict]')).toHaveText('cannot tell yet')
    await setX(x0)
    await expect(reach.locator('[data-sensing-verdict]')).toHaveText('yes')
    expect(await answers()).toEqual(home)
  }

  const file = info.outputPath('arm.ctx.json')
  writeFileSync(file, JSON.stringify(doc))
  const cli = spawnSync(process.execPath, ['cli/index.js', 'check', file, '--target', 'workpiece', '--json'], { encoding: 'utf8' })
  expect(JSON.parse(cli.stdout).results.map(r => [r.kind, r.status, r.detail.reached, r.detail.ok])).toEqual(home)

  // Something put down later has not been looked at: no "yes" until it is taken in.
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.getByText('Box', { exact: true }).click()
  await expect.poll(() => store(page, 'return s.context.checks.find(c => c.kind === "collision_free").status')).toBe('blocked')
  await pick(page, partName)
  await expect(clear).toContainText('is only on the screen')
  await expect(reach.locator('[data-sensing-verdict]')).toHaveText('yes')
  await clear.getByRole('button', { name: 'Add what is on the screen to the requirements' }).click()
  await expect(clear).not.toContainText('is only on the screen')
  await expect(clear.locator('[data-sensing-verdict]')).toHaveText(/^(yes|no)$/)
})

/**
 * An imported shape cannot enter the document, so "touches nothing" looks at the box
 * around it (ADR-197 D9). Moving it writes no document, so nothing else re-reads the
 * check — moved in and out TWICE, an answer left from the last place would show.
 */
test('an imported shape far away does not stop the answer, and moving it changes it', async ({ page }) => {
  await boot(page)
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_robotics_context.json', import.meta.url), 'utf8'))
  doc.meta.name = 'imported shape'
  doc.acceptance = [{ ref: 'a_clear', mode: 'static', predicate: { kind: 'collision_free', robot: 'robot_base', target: 'workpiece' }, requires: [] }]
  const part = doc.specification.layout.entities.find(e => e.ref === 'workpiece').position
  const docChooser = page.waitForEvent('filechooser')
  await store(page, `s.callbacks.onImportCtxJson()`)
  await (await docChooser).setFiles({ name: 'cell.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  const verdict = () => store(page, 'return s.context.checks[0]?.status ?? null')
  await expect.poll(verdict).toBe('pass')

  // A 400 mm tetrahedron, nine metres off.
  const b64 = (a) => Buffer.from(a.buffer).toString('base64')
  const far = part.x + 9000
  const scene = { version: '1.3', links: [], objects: [{
    id: 'press', type: 'ImportedMesh', name: 'press', offset: { x: far, y: part.y, z: part.z },
    geometry: { positions: b64(new Float32Array([-200, -200, -200, 200, -200, -200, -200, 200, -200, -200, -200, 200])), indices: b64(new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3])) },
  }] }
  const sceneChooser = page.waitForEvent('filechooser')
  await store(page, `s.callbacks.onImportJson()`)
  await (await sceneChooser).setFiles({ name: 'press.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)) })
  await page.getByRole('button', { name: /merge/i }).click()
  const asBox = () => store(page, 'return s.context.checks[0]?.detail?.asBox ?? null')
  await expect.poll(asBox).toEqual(['press'])
  expect(await verdict()).toBe('pass')

  await pick(page, 'press')
  await openProperties(page)
  const x = page.locator('[data-section-title="Location (World)"] input[type="number"]').first()
  for (let round = 0; round < 2; round++) {
    await x.fill(String(part.x)); await x.press('Enter')
    await expect.poll(verdict).toBe('blocked')
    expect(await store(page, 'return s.context.checks[0].needs.join()')).toMatch(/"press" is in the way/)
    await x.fill(String(far)); await x.press('Enter')
    await expect.poll(verdict).toBe('pass')
  }
  await page.keyboard.press('Control+z')
  await expect.poll(verdict).toBe('blocked')
})
