import { test, expect, devices } from '@playwright/test'

/**
 * The requirements panel has room on a phone — ADR-194 D1 / D2 (yuki's phone run
 * of #514, 2026-12-20: "the panel shows about one item").
 *
 * While the panel is open the Add / Grab … row yields its height to the panel and
 * comes back when the panel closes; the tab row scrolls so every tab is reachable;
 * the file's name takes one line.
 */
test.use({ ...devices['Pixel 5'] })

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
}

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

test('the row of Add / Grab yields to the open panel, and comes back when it closes', async ({ page }) => {
  await boot(page)
  await expect(page.getByTestId('mobile-toolbar')).toBeVisible()
  await store(page, "return s.callbacks.onSelectTemplate('cell_conflict')")
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')

  await expect(page.getByTestId('mobile-toolbar')).toHaveCount(0)
  // The panel took the row's 60px: it reaches down to the info bar.
  const name = page.locator('[data-floor-doc-name]')
  const panel = name.locator('xpath=ancestor::div[@data-coach-target][1]')
  const box = await panel.boundingBox()
  expect(Math.round(box.height)).toBe(280)

  await store(page, 's.callbacks.onContextExit()')
  await expect(page.getByTestId('mobile-toolbar')).toBeVisible()
})

test('every tab is reachable, and the file name takes one line', async ({ page }) => {
  await boot(page)
  await store(page, "return s.callbacks.onSelectTemplate('cell_conflict')")
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')

  const row = page.locator('[data-floor-tabs]')
  expect(await row.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)   // wider than the phone
  const overview = row.getByRole('button', { name: /^Overview/ })
  await overview.scrollIntoViewIfNeeded()
  await expect(overview).toBeInViewport({ ratio: 0.9 })
  await overview.tap()
  await expect.poll(() => store(page, 'return s.context.inspectorTab')).toBe('tree')

  const name = page.locator('[data-floor-doc-name]')
  await expect(name).toHaveText('Robot Cell — Multi-party Conflict')
  const nameBox = await name.boundingBox()
  expect(nameBox.height).toBeLessThan(20)   // one line of 10px text
})

test('with the Add row yielded, the empty-3D note says how to get + Add back (PR #519 review)', async ({ page }) => {
  await boot(page)
  await store(page, "return s.callbacks.onSelectTemplate('cell_simple')")
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
  await expect(page.getByTestId('mobile-toolbar')).toHaveCount(0)
  await expect(page.locator('[data-no-layout-note]')).toContainText('Close the requirements panel to get + Add back')
})
