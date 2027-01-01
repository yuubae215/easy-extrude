import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/** The things of a cell wear a finer shape over the box that is judged (ADR-264). */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }
const looks = (page) => page.evaluate(() => Object.fromEntries(window.__easyExtrude.placementState().filter(o => o.look).map(o => [o.name, o.look])))
const ALL = { Pedestal: 'pedestal', Bench: 'bench', Tray: 'tray', Conveyor: 'conveyor', 'Guide left': 'guide', 'Guide right': 'guide' }

async function open(page) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  return errors
}

test('every thing of the cell wears its look, lights up when it is pressed, and still does after a save and an open', async ({ page }) => {
  const errors = await open(page)
  await expect.poll(() => looks(page)).toEqual(ALL)
  await shot(page, 'bar')
  await page.locator('[data-many-bar]').getByRole('button', { name: 'Close' }).tap()
  await shot(page, 'cell')

  // Pressed between the legs of the bench: the box is what is pressed.
  await page.touchscreen.tap(165, 470)
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.selectionState().names)).toEqual(['Bench'])
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.placementState().find(o => o.name === 'Bench').lit)).toBe(true)
  await shot(page, 'pressed')

  const download = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const file = await (await download).path()
  await page.reload()
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  const chooser = page.waitForEvent('filechooser')
  await store(page, 's.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'cell.ctx.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(file) })
  await expect.poll(() => looks(page)).toEqual(ALL)
  expect(errors).toEqual([])
})

test('without the shapes the boxes are drawn, and the answers are the same', async ({ page }) => {
  await page.route('**/looks/*.glb', route => route.abort())
  const errors = await open(page)
  expect(await looks(page)).toEqual({})
  expect(errors).toEqual([])
})
