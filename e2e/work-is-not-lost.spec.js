import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * What the panel says is what holds, and nothing is lost without a question — Issues 608, 609,
 * 610 and 616, found by using the app with a mouse and a keyboard.
 */
async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}
const select = (page, name) => store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === ${JSON.stringify(name)}).id)`)
const openPanel = async (page) => { if (!await store(page, 'return s.nPanelVisible')) await page.locator('[data-properties-tab]').click() }
const at = (page) => store(page, 'return s.nPanelData && s.nPanelData.centroid.x')
const field = (page) => page.locator('[data-section-title^="Location"] input').first()

test('undo and redo are said by the panel, and a field left as it was does nothing', async ({ page }) => {
  await boot(page)
  await select(page, 'Cube')
  await openPanel(page)
  await field(page).fill('235.8')
  await field(page).press('Enter')
  await expect.poll(() => at(page)).toBeCloseTo(235.8, 6)
  await page.keyboard.press('Control+z')
  await expect.poll(() => at(page)).toBeCloseTo(0, 6)
  await expect(field(page)).toHaveValue('0')
  // Pressing a field and leaving it: no move, and the undone step can still be redone.
  await field(page).click()
  await page.locator('[data-properties-heading]').click()
  await page.evaluate(() => document.activeElement?.blur?.())
  await page.keyboard.press('Control+y')
  await expect.poll(() => at(page)).toBeCloseTo(235.8, 6)
  // A number still being typed belongs to what was selected when it was typed.
  await field(page).fill('100')
  await page.locator('#canvas-container canvas').click({ position: { x: 320, y: 120 } })
  await expect(page.locator('[data-properties-empty]')).toBeVisible()
  await select(page, 'Cube')
  await expect.poll(() => at(page)).toBeCloseTo(100, 6)
})

test('a sketch made into a box is the selected thing in the list and the panel', async ({ page }) => {
  await boot(page)
  await select(page, 'Cube')
  await openPanel(page)
  await page.locator('#canvas-container canvas').hover({ position: { x: 640, y: 400 } })
  await page.keyboard.press('Shift+A')
  await page.getByText(/^Sketch/).first().click()
  await expect.poll(() => store(page, 'return s.nPanelData')).toBeNull()
  const c = page.locator('#canvas-container canvas')
  await c.hover({ position: { x: 500, y: 420 } })
  await page.mouse.down(); await page.mouse.move(620, 520, { steps: 5 }); await page.mouse.up()
  await page.keyboard.press('Enter')
  for (const k of '80') await page.keyboard.press(k)
  await page.keyboard.press('Enter')
  const said = () => store(page, 'const row = s.outlinerItems.find(i => i.id === s.outlinerActiveId); return { row: row && row.name, panel: s.nPanelData && s.nPanelData.name, height: s.nPanelData && s.nPanelData.dimensions.z }')
  await expect.poll(async () => (await said()).height).toBeCloseTo(80, 6)
  const now = await said()
  expect(now.row).toBe(now.panel)
  expect(now.row).not.toBe('Cube')
})

test('another scene takes the panel of the one before with it', async ({ page }) => {
  await boot(page)
  await select(page, 'Cube')
  await openPanel(page)
  await store(page, 's.actions.contextSetGrasp({ status: "idle", layout: {} })')
  const old = await store(page, 'return s.nPanelData.currentEntityId')
  // A template has nothing selected; the empty project comes with its own box, and says that one.
  await store(page, "s.callbacks.onSelectLayoutTemplate('pick_place')")
  await expect.poll(() => store(page, `return s.outlinerItems.some(i => i.id === ${JSON.stringify(old)})`)).toBe(false)
  await expect.poll(() => store(page, 'return [s.nPanelData, s.context.grasp]')).toEqual([null, null])
  await expect(page.locator('[data-properties-empty]')).toBeVisible()
})

test('leaving asks only while something is not saved, and letters typed in a field stay there', async ({ page }) => {
  await boot(page)
  const asks = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
  expect(await asks()).toBe(false)
  await select(page, 'Cube')
  await openPanel(page)
  await field(page).fill('50')
  await field(page).press('Enter')
  expect(await asks()).toBe(true)
  const download = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  await download
  await expect.poll(asks).toBe(false)

  // Every field, not only the ones that stop the key themselves.
  const objects = await store(page, 'return s.outlinerItems.length')
  await page.evaluate(() => { const t = document.createElement('textarea'); t.id = 'probe'; t.style.cssText = 'position:fixed;top:0;left:0;z-index:9999'; document.body.append(t); t.focus() })
  await page.keyboard.type('mxgrnf middle of the green range')
  await expect(page.locator('#probe')).toHaveValue('mxgrnf middle of the green range')
  expect(await store(page, 'return [s.outlinerItems.length, s.nPanelVisible]')).toEqual([objects, true])
  expect(await asks()).toBe(false)
})

// The other two ways, and all six sides, are asked of the shape itself in `SketchedBox.test.js`.
for (const [way, from, to] of [['to the lower right', [400, 420], [640, 560]], ['to the upper left', [640, 560], [400, 420]]]) test(`a face pointed at on a box just made from a sketch drawn ${way} is the one that is pulled (Issue 607)`, async ({ page }) => {
  await boot(page)
  await openPanel(page)
  await page.locator('#canvas-container canvas').hover({ position: { x: 640, y: 400 } })
  await page.keyboard.press('Shift+A')
  await page.getByText(/^Sketch/).first().click()
  await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 5 }); await page.mouse.up()
  for (const k of ['Enter', '6', '0', 'Enter']) await page.keyboard.press(k)
  const size = () => store(page, 'const d = s.nPanelData?.dimensions; return d ? [d.x, d.y, d.z] : null')
  await expect.poll(async () => (await size())?.[2]).toBeCloseTo(60, 6)
  const before = await size()
  await page.waitForTimeout(1000)   // whatever still draws the box again in the background has done so
  // The middle of the top: every other face is somewhere else on the screen.
  const { centroid: c } = await store(page, 'return s.nPanelData')
  const { x, y } = await page.evaluate(([x, y]) => window.__easyExtrude.worldToScreen(x, y, 60), [c.x, c.y])
  await page.keyboard.press('3')
  await page.mouse.move(x, y); await page.mouse.click(x, y)
  for (const k of ['e', '4', '0', 'Enter']) await page.keyboard.press(k)
  await expect.poll(size).toEqual([before[0], before[1], 100])
})
