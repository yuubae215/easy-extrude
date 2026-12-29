import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'
import { pick } from './lookPlaces.js'

/** A part placed from the floor of its tray (ADR-231): what happens to the tray happens to it. */

const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) }
const FIELDS = "const { centroid: c, placedOn: p } = s.nPanelData; const r = v => v && [v.x, v.y, v.z].map(n => Math.round(n * 10) / 10 + 0); return { world: r(c), from: r(p?.position) }"
/** Where a body stands and where it is from its frame, as its panel says. */
async function where(page, name) {
  await pick(page, name)
  await expect.poll(() => store(page, 'return s.nPanelData?.name')).toBe(name)
  return store(page, FIELDS)
}

/** The sample with the bench where it is said to be. */
async function cellOpen(page) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_together_context.json', import.meta.url), 'utf8'))
  doc.meta.name = 'placed from'
  for (const e of doc.specification.layout.entities) if (e.position?.x?.$variable === 'v_robot_distance') e.position.x = 600
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  const chooser = page.waitForEvent('filechooser')
  await store(page, 's.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'cell.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => store(page, "return s.outlinerItems.some(i => i.name === 'Part')")).toBe(true)
  await page.locator('[data-properties-tab]').click()
  return errors
}

test('the part goes with its tray when the tray is moved and turned, and back when that is undone', async ({ page }) => {
  const errors = await cellOpen(page)
  expect(await where(page, 'Part')).toEqual({ world: [690, 75, 380], from: [90, 75, 30] })
  await expect(page.getByTestId('placed-from')).toHaveText(/Tray floor/)
  // In the list it stands under the frame, and that under the tray.
  const under = await page.locator('[data-row-name]').allTextContents()
  expect(under.join(' ')).toMatch(/Bench.*Bench top.*Tray.*Tray floor.*Part/s)
  await shot(page, 'placed')

  await where(page, 'Tray')
  await store(page, "s.callbacks.onNPanelLocationChange('x', 660)")
  await expect.poll(() => where(page, 'Part')).toEqual({ world: [750, 75, 380], from: [90, 75, 30] })

  await where(page, 'Tray')
  await page.locator('canvas').first().hover()
  for (const key of ['r', 'z', '9', '0', 'Enter']) await page.keyboard.press(key)
  await expect.poll(() => where(page, 'Part')).toEqual({ world: [585, 90, 380], from: [90, 75, 30] })
  await shot(page, 'turned')

  await page.keyboard.press('Control+z')
  await expect.poll(() => where(page, 'Part')).toEqual({ world: [750, 75, 380], from: [90, 75, 30] })

  // Tilted at the bench's top, the tray and the part in it lean together: the frame is what is turned.
  await pick(page, 'Bench top')
  await expect.poll(() => store(page, 'return s.nPanelData?.name')).toBe('Bench top')
  await store(page, "s.callbacks.onNPanelFrameRotationChange('y', 15)")
  await expect.poll(() => where(page, 'Part')).toEqual({ world: [755.2, 75, 339.8], from: [90, 75, 30] })
  await shot(page, 'tilted')
  expect(errors).toEqual([])
})

test('moved by hand it stays placed from the tray; it can be placed from the world, and the tray then leaves without it', async ({ page }) => {
  const errors = await cellOpen(page)
  await where(page, 'Part')
  await store(page, "s.callbacks.onNPanelLocationChange('y', 40)")
  await expect.poll(() => where(page, 'Part')).toEqual({ world: [690, 40, 380], from: [90, 40, 30] })

  await page.getByTestId('placed-from').click()
  await page.getByRole('dialog').getByText('The world', { exact: true }).click()
  await expect.poll(() => where(page, 'Part')).toEqual({ world: [690, 40, 380], from: null })
  await where(page, 'Tray')
  await store(page, "s.callbacks.onNPanelLocationChange('x', 660)")
  await expect.poll(async () => (await where(page, 'Tray')).world).toEqual([660, 0, 410])
  expect((await where(page, 'Part')).world).toEqual([690, 40, 380])
  expect(errors).toEqual([])
})
