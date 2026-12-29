import { test, expect, devices } from '@playwright/test'
import { expandAll } from './outlinerRows.js'
import { toScreen } from './measuring.js'

/**
 * The left panel names each thing's partners: what it rests on, and what it is linked to
 * (ADR-205). These are the two facts only the LINK NETWORK panel showed before it was retired.
 *
 * Deleting and bringing back is done twice, and the link is removed after it was written:
 * a line that is only ever written once cannot tell a followed scene from a snapshot.
 */

async function openCell(page) {
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude?.robotState?.().length)).toBe(1)
}

/** The lines under a row's name. */
const lines = (page, name) => page.locator('[draggable]')
  .filter({ has: page.locator('[data-row-name]').getByText(name, { exact: true }) }).locator('[data-row-relation]')

test('a row says what its thing rests on and what it is linked to, and follows the scene', async ({ page }) => {
  await openCell(page)
  // In sight while every row is closed.
  await expect(lines(page, 'Robot pedestal')).toHaveText(['on Workbench'])
  await expect(lines(page, 'Supply bin (bulk workpieces)')).toHaveText(['on Workbench'])
  await expect(lines(page, 'Output tray')).toHaveText(['on Workbench'])
  await expect(lines(page, 'Power inlet (100V)')).toHaveText(['connects → Workbench'])
  await expect(lines(page, 'Workbench')).toHaveText(['connects ← Power inlet (100V)'])
  await expect(page.getByText('Link Network', { exact: true })).toHaveCount(0)

  for (let round = 0; round < 2; round++) {
    await page.locator('[data-row-name]').getByText('Workbench', { exact: true }).click()
    await page.keyboard.press('x')
    await expect(lines(page, 'Output tray')).toHaveCount(0)
    await expect(lines(page, 'Power inlet (100V)')).toHaveCount(0)
    const undo = page.locator('button:not([aria-label])').getByText('Undo', { exact: true })
    await undo.click()
    await expect(undo).toHaveCount(0)   // the used toast leaves before the next round raises its own
    await expect(lines(page, 'Output tray')).toHaveText(['on Workbench'])
    await expect(lines(page, 'Power inlet (100V)')).toHaveText(['connects → Workbench'])
  }

  // Opened, the nesting says what moves together; what holds a thing is another fact (ADR-225).
  await expandAll(page)
  await expect(lines(page, 'Workpiece 1')).toHaveText(['on Supply bin (bulk workpieces)'])
  await expect(lines(page, 'robot_base')).toHaveText(['on Robot pedestal'])
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone SE']
  test.use(phone)

  test('the partner is read whole in the drawer, and nothing stands on the 3D view', async ({ page }) => {
    await openCell(page)
    await expect(page.getByRole('region', { name: 'Link Network panel' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Toggle outliner' }).tap()
    await expect(lines(page, 'Power inlet (100V)')).toHaveText(['connects → Workbench'])
    await expect(lines(page, 'Power inlet (100V)')).toBeInViewport()
    expect(await page.locator('[data-row-relation]').evaluateAll(els => els
      .filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent))).toEqual([])
  })

  /**
   * ADR-225: what a thing stands on is read from where it is, not from what was declared.
   * Moved off and back twice; the name is pressed to show the thing in 3D.
   */
  test('a thing only put on another says so, follows it, and its partner\'s name shows it in 3D', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
    await page.goto('./')
    await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude?.loadLayout === 'function')).toBe(true)
    const box = (ref, name, x, bottom, size) => ({ ref, type: 'Solid', name, position: { x, y: 0, z: bottom + size / 2 }, dimensions: { x: size, y: size, z: size } })
    expect(await page.evaluate(dsl => window.__easyExtrude.loadLayout(dsl),
      { version: 'layout/1.1', meta: { name: 'on' }, entities: [box('t', 'Table', 0, 0, 400), box('p', 'Part', 0, 400, 100)], constraints: [] })).toBe(true)
    const outliner = page.getByRole('button', { name: 'Toggle outliner' })
    const part = page.locator('[data-row-name]').getByText('Part', { exact: true })
    const x = page.locator('input[type=number]:visible').nth(0)

    await outliner.tap()
    await expect(lines(page, 'Part')).toHaveText(['on Table'])
    await expect(lines(page, 'Table')).toHaveCount(0)
    await expect.poll(async () => (await part.boundingBox()).x).toBeGreaterThan(0)   // the drawer has slid in
    const nameLine = await part.boundingBox(), press = await lines(page, 'Part').getByRole('button').boundingBox()
    expect(press.y, 'the partner\'s button leaves the thing\'s own name free').toBeGreaterThanOrEqual(nameLine.y + nameLine.height - 1)
    for (let round = 0; round < 2; round++) {
      await part.tap()
      expect(await page.evaluate(() => window.__easyExtrude.selectionState().names)).toEqual(['Part'])
      await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
      await x.fill('900')
      await x.press('Enter')
      await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
      await outliner.tap()
      await expect(lines(page, 'Part')).toHaveCount(0)
      await part.tap()
      await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
      await x.fill('0')
      await x.press('Enter')
      await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
      await outliner.tap()
      await expect(lines(page, 'Part')).toHaveText(['on Table'])
    }
    // Hidden, the table still holds it.
    const eye = page.locator('[draggable]').filter({ has: page.locator('[data-row-name]').getByText('Table', { exact: true }) })
    await eye.getByLabel('Hide').tap()
    await expect(lines(page, 'Part')).toHaveText(['on Table'])
    await eye.getByLabel('Show').tap()

    const name = lines(page, 'Part').getByRole('button', { name: 'Table' })
    expect((await name.boundingBox()).height).toBeGreaterThanOrEqual(30)
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-list.png` })
    await name.tap()
    expect(await page.evaluate(() => window.__easyExtrude.selectionState().names)).toEqual(['Table'])
    await expect(part).toBeInViewport()   // the panel stays
    // … and the table has come out from under it: some of it is lit beside the drawer.
    await expect.poll(async () => (await toScreen(page, 0, 0, 200)).x).toBeGreaterThan(260)
    if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOT}-shown.png` }) }

    // The graph hangs it by a line of its own kind, and names it the same way.
    await page.getByRole('group', { name: 'Show the scene as' }).getByRole('button', { name: 'Graph' }).tap()
    await expect(page.locator('line[data-graph-rests]')).not.toHaveCount(0)
    await page.locator('[data-graph-node="Part"]').tap()
    await expect(page.locator('[data-graph-relation]')).toHaveText(['on Table'])
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-graph.png` })
    await page.locator('[data-graph-relation]').getByRole('button', { name: 'Table' }).tap()
    expect(await page.evaluate(() => window.__easyExtrude.selectionState().names)).toEqual(['Table'])
  })
})
