import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { store } from './uiStore.js'

/** Shared by the two look-places specs (ADR-208): the bundled cell under a camera too close to see the whole workpiece. */

export const pick = (page, name) => store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === ${JSON.stringify(name)}).id)`)
export const places = (page) => store(page, "return s.outlinerItems.filter(i => /^Place [0-9]/.test(i.name)).map(i => i.name)")
export const verdicts = (page) => store(page, 'return s.context.checks.map(c => [c.ref, c.status])')

/** The robot cell with a camera close above the workpiece, open and seen. @returns the part's name */
export async function seeFromOverhead(page) {
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_robotics_context.json', import.meta.url), 'utf8'))
  doc.meta.name = 'look places'
  const entities = doc.specification.layout.entities
  const part = entities.find(e => e.ref === 'workpiece')
  entities.push({
    ref: 'overhead_camera', type: 'CoordinateFrame', name: 'overhead_camera',
    position: { x: part.position.x, y: part.position.y, z: part.position.z + 400 },
    rotation: { x: 1, y: 0, z: 0, w: 0 },   // looking straight down
    camera: { fovHalfAngles: { horizontal: 0.5, vertical: 0.4 }, depthRange: { near: 50, far: 3000 }, resolution: { width: 1280, height: 720 } },
  })
  const trace = doc.specification.trace
  trace.push({ ...trace.find(t => t.to === 'tcp'), to: 'overhead_camera' })
  doc.acceptance = []
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  const chooser = page.waitForEvent('filechooser')
  await store(page, 's.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'look.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => store(page, 'return s.context.docMeta?.name ?? null')).toBe('look places')
  return part.name
}

/** Press "+ Add a place to look at", then the selected part just under its own label. */
export async function placeOnPart(page, press = (x, y) => page.mouse.click(x, y)) {
  await page.locator('[data-add-look-place]').click()
  await expect.poll(() => store(page, 'return s.statusParts[0]?.text ?? ""')).toMatch(/place to look at/)
  // The view flies to the part; its label stands on the top of it when it has come to rest.
  const label = page.locator('.ee-entity-label', { hasText: /^Workpiece$/ })
  let last = null
  await expect.poll(async () => {
    const at = JSON.stringify(await label.boundingBox())
    const still = at === last
    last = at
    return still
  }, { intervals: [250] }).toBe(true)
  const box = await label.boundingBox()
  await press(box.x + box.width / 2, box.y + box.height + 30)
}
