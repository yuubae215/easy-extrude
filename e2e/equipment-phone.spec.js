import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { viewStill } from './measuring.js'
import { store } from './uiStore.js'

/**
 * The equipment list on a phone (ADR-258): one hand in two projects, a number put right in the
 * list, and the project that took it before unchanged until somebody takes the new version.
 * What a row writes and leaves alone: `src/context/Equipment.test.js`.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }) } }
const dialog = (page, name) => page.getByRole('dialog', { name })
const press = (page, name) => page.getByRole('button', { name, exact: true }).tap()
const example = () => JSON.parse(readFileSync(new URL('../examples/cell_together_context.json', import.meta.url), 'utf8'))
const inProject = (page, ref) => page.locator(`[data-equipment-in-project="${ref}"]`)
const hidesNothing = async (page, name) => expect(await dialog(page, name).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)

async function open(page, doc) {
  const chooser = page.waitForEvent('filechooser')
  await store(page, 's.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'cell.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  const replace = page.getByRole('button', { name: /replace/i })
  await expect.poll(async () => { if (await replace.isVisible()) await replace.tap(); return store(page, 'return s.context.mode === "negotiate" && s.context.docMeta?.name') }, { timeout: 30_000 }).toBe(doc.meta.name)
}
async function saved(page) {
  const file = page.waitForEvent('download')
  await store(page, 's.callbacks.onExportCtxJson()')
  return JSON.parse(readFileSync(await (await file).path(), 'utf8'))
}
const tcpOf = doc => doc.specification.layout.entities.find(e => e.ref === 'tcp')

test('a hand goes into the list, is put right there, and changes a project only when it is taken', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  await open(page, example())

  // From the panel of the hand itself.
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'TCP').id)")
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.locator('[data-properties-group="declarations"] > button').tap()
  await expect(page.locator('[data-equipment-of="tcp"]')).toContainText('Nobody has said which one it is')
  await shot(page, 'panel')
  await page.locator('[data-equipment-of="tcp"]').getByRole('button', { name: 'Equipment list…' }).tap()
  await hidesNothing(page, 'Equipment')
  await shot(page, 'list')

  // What the project says of its hand is the first version.
  await inProject(page, 'tcp').getByRole('button', { name: 'Put its numbers in the list…' }).tap()
  const save = dialog(page, 'Add to the list').getByRole('button', { name: /^Save version/ })
  await expect(save).toBeDisabled()
  await page.getByLabel('Model name').fill('Jaw A')
  await press(page, 'Measured')
  await page.getByLabel(/^Where from/).fill('Calipers')
  await hidesNothing(page, 'Add to the list')
  await shot(page, 'form')
  await save.tap()
  await expect(inProject(page, 'tcp')).toContainText('Jaw A, version 1')
  await expect(inProject(page, 'tcp')).toContainText('Its numbers are those of the list')
  const first = await saved(page)
  expect(tcpOf(first).equipment).toEqual({ model: 'Jaw A', rev: 1 })

  // The number was wrong: it is put right once, in the list.
  await page.locator('[data-equipment="Jaw A"]').getByRole('button').first().tap()
  await press(page, 'New version…')
  await page.getByLabel('Finger width, mm').fill('wide')
  await expect(dialog(page, 'Add to the list')).toContainText('is not a number')
  await page.getByLabel('Finger width, mm').fill('24')
  await expect(save).toBeDisabled()
  await page.getByLabel(/^What this version changes/).fill('Width with the rubber on')
  await save.tap()
  await expect(dialog(page, 'Equipment')).toContainText('No project was changed')
  await expect(inProject(page, 'tcp')).toContainText('Version 2 is out: Width with the rubber on')
  await shot(page, 'newer')
  const still = await saved(page)
  expect(still.specification).toEqual(first.specification)
  expect(still.given).toEqual(first.given)

  // A project opened again says so, and changes nothing by itself.
  await press(page, 'Close Equipment')
  await open(page, { ...first, meta: { ...first.meta, name: 'Another cell' } })
  await expect(page.getByText(/Newer in the equipment list: TCP \(Jaw A, version 1 → 2\)/)).toBeVisible()
  await store(page, 's.callbacks.onShowEquipment()')
  await press(page, 'See what differs')
  await expect(page.locator('[data-equipment-line="hand.fingers.width"]')).toContainText('20 mm')
  await expect(page.locator('[data-equipment-line="hand.fingers.width"]')).toContainText('24 mm')
  await expect(page.locator('[data-equipment-line]')).toHaveCount(1)   // what is the same is only counted
  await hidesNothing(page, 'Change the hand')
  await shot(page, 'compare')
  await press(page, 'Use this hand')
  await expect(inProject(page, 'tcp')).toContainText('Jaw A, version 2')
  const taken = await saved(page)
  expect([tcpOf(taken).equipment.rev, tcpOf(taken).hand.fingers.width]).toEqual([2, 24])
  expect(taken.decisions).toEqual(first.decisions)
  await store(page, 's.callbacks.onUndoClick()')
  await expect(inProject(page, 'tcp')).toContainText('Version 2 is out')
  expect(tcpOf(await saved(page))).toEqual(tcpOf(first))

  // The list goes to another browser as a file; a project there that comes first still has its numbers.
  const file = page.waitForEvent('download')
  await press(page, 'Save the list')
  const download = await file, list = readFileSync(await download.path(), 'utf8')
  expect(download.suggestedFilename()).toMatch(/^equipment-.*\.equipment\.json$/)
  await page.locator('[data-equipment="Jaw A"]').getByRole('button').first().tap()
  await press(page, 'Remove…')
  await press(page, 'Remove')
  await expect(inProject(page, 'tcp')).toContainText('not in the list here')
  const chooser = page.waitForEvent('filechooser')
  await press(page, 'Open a list…')
  await (await chooser).setFiles({ name: 'a.equipment.json', mimeType: 'application/json', buffer: Buffer.from(list) })
  await expect(dialog(page, 'Equipment')).toContainText('2 versions came in')
  await expect(inProject(page, 'tcp')).toContainText('Version 2 is out')
})

test('a camera is chosen from the list, and the list is found from the start screen', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  await open(page, example())
  await store(page, 's.callbacks.onOpenHome()')
  await shot(page, 'home')
  await press(page, 'Equipment')
  await inProject(page, 'hand_camera').getByRole('button', { name: 'Choose from the list…' }).tap()
  await expect(page.locator('[data-equipment-offer="OnRobot RG2"]')).toHaveCount(0)
  await shot(page, 'choose')
  await page.locator('[data-equipment-offer="RealSense D405"]').tap()
  await expect(page.locator('[data-equipment-line="camera.fovHalfAngles.horizontal"]')).toContainText('87 °')
  await press(page, 'Take these numbers')
  await expect(inProject(page, 'hand_camera')).toContainText('RealSense D405, version 1')
  await press(page, 'Close Equipment')
  await expect(page.getByText('Start from a process layout')).toBeVisible()
})

test('the list opens from the help over the open project, and closing it leaves the project there', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  await open(page, example())
  await page.getByRole('button', { name: /^More/ }).tap()
  await press(page, 'Help')
  await page.getByLabel('Search the help').fill('台帳')
  await page.locator('[data-help-topic="equipment"]').getByRole('button').first().tap()
  await shot(page, 'help')
  await page.locator('[data-help-topic="equipment"]').getByRole('button', { name: 'Open the equipment list' }).tap()
  await expect(dialog(page, 'Help')).toHaveCount(0)
  await expect(inProject(page, 'tcp')).toBeVisible()
  await press(page, 'Close Equipment')
  await expect(dialog(page, 'Equipment')).toHaveCount(0)
  await expect(page.getByText('Start from a process layout')).toHaveCount(0)
})

test('a maker\'s hand from the list stands on the arm in its own size, and the cell is asked with it (ADR-265)', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  const doc = example()
  doc.decisions[0].nominals.v_lift = 136
  await open(page, doc)
  await store(page, 's.callbacks.onShowEquipment()')
  await inProject(page, 'tcp').getByRole('button', { name: 'Choose from the list…' }).tap()
  await expect(page.getByRole('region', { name: 'Can hold the part', exact: true }).locator('[data-equipment-offer]')).toHaveCount(3)
  await hidesNothing(page, 'Equipment')
  await shot(page, 'maker')
  await page.locator('[data-equipment-offer="Robotiq 2F-140"]').tap()
  await expect(page.locator('[data-equipment-line="position.z"]')).toContainText('goes with the hand')
  await expect(page.locator('[data-equipment-line="hand.body.size.0"]')).toContainText('207 mm')
  await hidesNothing(page, 'Change the hand')
  await shot(page, 'maker-compare')
  await press(page, 'Use this hand')
  await expect(inProject(page, 'tcp')).toContainText('Robotiq 2F-140, version 3')
  const file = await saved(page), { hand } = tcpOf(file)
  expect([file.decisions[0].nominals.v_hand_length, file.decisions[0].nominals.v_opening]).toEqual([220.9, 140])
  expect([hand.look, hand.body.size, hand.fingers.length]).toEqual(['links', [207, 75, 155.4], 65.5])
  await press(page, 'Close Equipment')
  await shot(page, 'maker-cell')
})

test('the hand is found in 3D and in the tree, and one that cannot hold the part says so before it is used (ADR-274)', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  await open(page, example())
  await store(page, 's.callbacks.onShowEquipment()')
  await inProject(page, 'tcp').getByRole('button', { name: 'Choose from the list…' }).tap()
  await page.locator('[data-equipment-offer="CKD LSH-A16D1-HP1"]').tap()
  await expect(page.locator('[data-holds="fail"]')).toContainText('the hand opens to 20.9 mm')
  await expect(dialog(page, 'Change the hand')).toContainText('2 values of this project go with the hand, and 2 ranges are widened')
  await expect(page.locator('[data-formula-of-before]')).toBeVisible()
  await shot(page, 'small')
  await press(page, 'Back to the list')
  await page.locator('[data-equipment-offer="Robotiq 2F-140"]').tap()
  await press(page, 'Use this hand')
  await press(page, 'Close Equipment')
  await viewStill(page)

  // A finger on the housing of the hand means the hand, and one on the arm still the arm.
  const [hand, arm] = await page.evaluate(() => {
    const [{ sceneTcp, flange, joints, id }] = window.__easyExtrude.tcpState().robots, { footprint, bottomZ } = window.__easyExtrude.placementState().find(o => o.id === id), on = (a, b, t) => ['x', 'y', 'z'].map(k => a[k] + (b[k] - a[k]) * t), all = Object.values(joints)
    return [on(flange, sceneTcp, 0.35), on({ ...footprint, z: bottomZ }, all[1], 0.7)].map(p => window.__easyExtrude.worldToScreen(...p))
  })
  const active = () => store(page, 'return s.outlinerItems.find(i => i.id === s.outlinerActiveId)?.name')
  await page.touchscreen.tap(arm.x, arm.y)
  await expect.poll(active).toBe('Robot')
  await page.touchscreen.tap(hand.x, hand.y)
  await expect.poll(active).toBe('TCP')
  await shot(page, 'tapped')
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await expect(page.locator('[data-row-hand]')).toHaveText('Hand · Robotiq 2F-140')
  await expect(page.locator('[data-row-name]').filter({ hasText: /^TCP$/ })).toBeVisible()
  // One row for the robot, and what it carries under it, each by its own mark (D7).
  await expect(page.locator('[data-row-name]').filter({ hasText: /^Robot$/ })).toHaveCount(1)
  // The hand and the hand camera are side by side on the flange (ADR-275).
  await expect(page.getByTitle('Flange', { exact: true })).toBeVisible()
  const camera = page.locator('[draggable]').filter({ has: page.locator('[data-row-name]').getByText('Hand camera', { exact: true }) })
  await expect(camera.getByTitle('Camera', { exact: true })).toBeVisible()
  await shot(page, 'tree')
})
