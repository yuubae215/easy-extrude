import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/** The list, the checks and the panel say the same thing at the same time — Issues 613 and 619. */
async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}
const add = async (page) => {
  const before = await store(page, "return s.outlinerItems.filter(i => i.type === 'cuboid').length")
  await page.locator('#canvas-container canvas').hover({ position: { x: 640, y: 400 } })
  await page.keyboard.press('Shift+A')
  await page.getByText(/^Box/).first().click()
  await expect.poll(() => store(page, "return s.outlinerItems.filter(i => i.type === 'cuboid').length")).toBe(before + 1)
}

test('two boxes on the ground stand on nothing; one put on the other does', async ({ page }) => {
  await boot(page)
  await add(page)
  const on = () => store(page, 'return JSON.stringify(s.outlinerRelations)')
  await page.waitForTimeout(300)
  expect(await on()).not.toMatch(/"on Cube/)
  await expect(page.getByText(/^on Cube/)).toHaveCount(0)
  if (!await store(page, 'return s.nPanelVisible')) await page.locator('[data-properties-tab]').click()
  const [x, y, z] = await Promise.all([0, 1, 2].map(i => page.locator('[data-section-title^="Location"] input').nth(i)))
  // It was put beside the first one, so it goes over it and up.
  await x.fill('0'); await x.press('Enter')
  await y.fill('0'); await y.press('Enter')
  await z.fill('150'); await z.press('Enter')
  await expect(page.getByText(/^on Cube/).first()).toBeVisible()
  // A slip of the finger is said, and changes nothing.
  await x.fill('1000000000'); await x.press('Enter')
  await expect(page.getByText(/too far to be seen/)).toBeVisible()
  expect(await store(page, 'return Math.abs(s.nPanelData.centroid.x) < 1000')).toBe(true)
})

test('a pass on values nobody approved is not the pass of approved ones, and the gallery knows a file is open', async ({ page }) => {
  await boot(page)
  await store(page, 's.callbacks.onOpenTemplateGallery()')
  await expect(page.locator('[data-unexamined-legend]')).toBeVisible()
  await store(page, "s.callbacks.onSelectTemplate('cell_conflict')")
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('pass-awaiting')
  await expect(page.locator('[data-checks-hud]')).toContainText('awaiting approval')
  await store(page, 's.callbacks.onOpenTemplateGallery()')
  await expect(page.getByText(/Multi-party/).first()).toBeVisible()
  await expect(page.locator('[data-unexamined-legend]')).toHaveCount(0)
})

test('every requirements template that offers to try values opens the bar, without an error', async ({ page }) => {
  test.setTimeout(150_000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await boot(page)
  const ids = await page.evaluate(() => import('/easy-extrude/src/context/TemplateCatalog.js').then(m => m.TEMPLATE_CATALOG.map(t => t.id)))
  let opened = 0
  for (const id of ids) {
    await store(page, `s.actions.setTemplateGalleryOpen?.(false); s.callbacks.onSelectTemplate(${JSON.stringify(id)})`)
    await page.waitForTimeout(1200)
    if (!await store(page, 'return s.context.valuesToTry')) continue
    await store(page, 's.callbacks.onTryTogether()')
    await expect.poll(() => store(page, 'return s.context.valueBar?.kind'), id).toBe('many')
    await store(page, 's.callbacks.onValueBarClose()')
    opened++
  }
  expect(opened).toBeGreaterThan(2)
  expect(errors).toEqual([])
})

test('trying a distance the camera likes says whose range it leaves, before a decision is asked for (#615)', async ({ page }) => {
  await boot(page)
  await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
  await page.locator('[data-checks-hud] [data-try-value]').click()
  await page.getByLabel('The distance to try').fill('441')
  await expect(page.locator('[data-trial-check="pass"]')).toBeVisible()
  await expect(page.locator('[data-wanted-by="r_resolution"]')).toHaveText(/outside vision_engineer: 100–350 mm/)
  await page.getByLabel('The distance to try').fill('300')
  await expect(page.locator('[data-wanted-by="r_resolution"]')).toHaveAttribute('data-inside', 'true')
  await expect(page.locator('[data-wanted-by="r_wd_floor"]')).toHaveAttribute('data-inside', 'false')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-wanted.png' })
})
