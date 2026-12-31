import { readFileSync } from 'node:fs'
import { test, expect, devices } from '@playwright/test'
import { openPropertiesGroups } from './propertiesGroups.js'
import { store } from './uiStore.js'
import { pick } from './lookPlaces.js'

/** Say where a part is put down, and ask whether one hold does both, with a finger (ADR-214). */
test.use({ ...devices['Pixel 5'] })

/** The bundled robot cell with a hand on the arm and a plain frame on the conveyor. */
function cell() {
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_robotics_context.json', import.meta.url), 'utf8'))
  doc.meta.name = 'put place'
  const { layout, trace } = doc.specification
  layout.entities.find(e => e.ref === 'tcp').hand = { kind: 'parallelJaw', maxOpening: 80, fingerClearance: 5,
    body: { kind: 'cylinder', radius: 35, length: 80 }, fingers: { length: 70, thickness: 8, width: 20 } }
  layout.entities.push({ ref: 'spot', type: 'CoordinateFrame', name: 'Belt spot', parentRef: 'place_conveyor', position: { x: 0, y: 0, z: 150 } })
  trace.push({ ...trace.find(t => t.to === 'tcp'), to: 'spot' })
  doc.acceptance = []
  return doc
}

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

/** Open the cell on a phone with every Properties group open. @returns what the page throws, as it comes */
async function open(page, doc) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  const chooser = page.waitForEvent('filechooser')
  await store(page, 's.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'put.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => store(page, 'return s.context.docMeta?.name ?? null')).toBe('put place')
  return errors
}

test('a frame becomes a place to put down, the part is asked about it, and both answers can be shown', async ({ page }) => {
  const errors = await open(page, cell())

  // The frame says what it is.
  await pick(page, 'Belt spot')
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.getByLabel('a part is put down here').tap()
  await expect(page.getByLabel('a part is put down here')).toBeChecked()
  await page.getByLabel('180°').tap()
  await expect(page.getByLabel('180°')).toBeChecked()
  await page.getByLabel('180°').scrollIntoViewIfNeeded()
  await shot(page, 'place')

  // The part is asked; the depth nobody said is asked for, not filled in.
  await pick(page, 'Workpiece')
  const row = page.locator('[data-sensing-row^="can_place:"]')
  await row.getByRole('button', { name: /put it down at “Belt spot”/ }).tap()
  await expect(row).toContainText('cannot tell yet')
  await expect(row).toContainText('grip depth')
  await row.getByLabel(/how deep the fingers hold/).fill('25')
  await row.getByLabel(/how deep the fingers hold/).press('Enter')
  await expect(row).toContainText(/ways that pick it up also put it down/)
  await expect(row).toContainText('this answer leaves out: the way in and out, the way there')
  await row.getByRole('button', { name: 'Show this pose' }).tap()
  await expect(row).toContainText('a pose that puts the part down')
  await row.scrollIntoViewIfNeeded()
  await shot(page, 'yes')

  // Deeper than its fingers are long: no, with the reason.
  await row.getByLabel(/how deep the fingers hold/).fill('90')
  await row.getByLabel(/how deep the fingers hold/).press('Enter')
  await expect(row).toContainText('the fingers cannot hold 90 mm deep')

  // A plain frame again: the check about it goes with it, and undo brings both back.
  await pick(page, 'Belt spot')
  await page.getByLabel('a part is put down here').tap()
  await expect.poll(() => store(page, 'return s.context.checks.length')).toBe(0)
  await page.getByRole('button', { name: 'Undo' }).first().tap()
  await expect.poll(() => store(page, 'return s.context.checks.map(c => c.status)')).toEqual(['fail'])
  await expect(page.getByLabel('a part is put down here')).toBeChecked()
  expect(errors).toEqual([])
})

test('a camera on the arm is asked from how far, and shows the pose that takes the picture', async ({ page }) => {
  const doc = cell()
  const { layout, trace } = doc.specification
  layout.entities.push({ ref: 'wrist', type: 'CoordinateFrame', name: 'Wrist camera', parentRef: 'tcp', position: { x: 0, y: 80, z: -120 },
    camera: { fovHalfAngles: { horizontal: 0.4, vertical: 0.3 }, resolution: { width: 1280, height: 960 } } })
  trace.push({ ...trace.find(t => t.to === 'tcp'), to: 'wrist' })
  const errors = await open(page, doc)
  await pick(page, 'Workpiece')
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  const row = page.locator('[data-sensing-row^="camera_sees:"]')
  await row.getByRole('button', { name: /see it\?$/ }).tap()
  await expect(row).toContainText('from how far "wrist" takes the picture')
  const distance = row.getByLabel(/picture taken from/)
  await distance.fill('60'); await distance.press('Enter')
  await expect(row).toContainText(/corners (are|can fall) outside the view/)
  await distance.fill('300'); await distance.press('Enter')
  await expect(row).toContainText('the housing of “Wrist camera”')
  await row.getByRole('button', { name: 'Show this pose' }).tap()
  await expect(row).toContainText('a pose that takes the picture')
  await row.scrollIntoViewIfNeeded()
  await shot(page, 'wrist')
  expect(errors).toEqual([])
})
