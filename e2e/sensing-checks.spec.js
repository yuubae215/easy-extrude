import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * "Can it be seen" and "can it be gripped" as checks — ADR-197 D3 / D4.
 *
 * A requirements file names its camera, hand and part; the checks drawer shows
 * the verdict judged from the layout, and a check that lacks a declaration says
 * what to declare — without the Questions-tab button, which answers something else.
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

/** The bundled robot cell with a camera above the workpiece, a hand, and four checks. */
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
  expect(Object.fromEntries(verdicts)).toEqual({ a_seen: 'pass', a_pixels: 'blocked', a_grip: 'fail' })

  await page.getByRole('button', { name: 'Show what did not pass' }).first().click()
  await expect(page.locator('[data-check-needs="a_pixels"]')).toContainText('declares no resolution')
  await expect(page.locator('[data-answer-blocking="a_pixels"]')).toHaveCount(0)
  // The panel names both reasons a check can be blocked, and where this one is set.
  await expect(page.getByText(/or for a value\s+on the camera, hand, part or check itself/)).toBeVisible()
  await expect(page.locator('[data-check-needs="a_pixels"]')).toContainText('written in the saved file')
  await expect(page.getByText(/no_side_fits_stroke/)).toBeVisible()
})
