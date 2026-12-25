import { test, expect, devices } from '@playwright/test'
import { expandAll } from './outlinerRows.js'

/**
 * On a phone the row's ✕ was transparent but still took a tap (Issue #495): a tap
 * near a row's right end deleted the object unseen. Now the row has no ✕ and the eye
 * can be seen. Holding a row, or the ⋮ of the selected one, opens its menu.
 */
test.use({ ...devices['Pixel 5'] })

test('a tap at a row\'s end deletes nothing; the toolbar deletes, and Undo restores', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  const row = page.locator('[data-row-mark="cuboid"]').first().locator('..')
  await expect(row).toBeInViewport()
  await expect(row.getByLabel('Delete')).toHaveCount(0)
  await expect(row.getByLabel('Hide')).toHaveCSS('opacity', '1')
  // A finger's size, and it works.
  const eye = await row.getByLabel('Hide').boundingBox()
  expect(Math.min(eye.width, eye.height)).toBeGreaterThanOrEqual(44)
  await page.touchscreen.tap(eye.x + 4, eye.y + eye.height - 4)
  await expect(row.getByLabel('Show')).toHaveCount(1)
  await row.getByLabel('Show').tap()
  await expect(row.getByLabel('Hide')).toHaveCount(1)

  // Where the ✕ used to be: the last few pixels of the row (the eye's square now).
  const box = await row.boundingBox()
  await page.touchscreen.tap(box.x + box.width - 3, box.y + box.height / 2)
  await expect(page.locator('[data-row-mark="cuboid"]')).toHaveCount(1)

  await page.touchscreen.tap(380, 300)   // the backdrop closes the drawer
  const del = page.getByRole('button', { name: 'Delete' })
  await del.tap()
  await expect(page.locator('[data-row-mark="cuboid"]')).toHaveCount(0)
  // The message's own Undo. The header has one too, with the word under its icon (ADR-203 D5).
  const undo = page.locator('button:not([aria-label])').getByText('Undo', { exact: true })
  await expect(undo).toBeInViewport()
  expect((await undo.boundingBox()).height).toBeGreaterThanOrEqual(44)
  await undo.tap()
  await expect(page.locator('[data-row-mark="cuboid"]')).toHaveCount(1)
})

test('on a phone a long name wraps, whole, and the panel has no edge to drag', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).tap()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude?.robotState?.().length)).toBe(1)
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await expandAll(page)
  const names = page.locator('[data-row-name]')
  await expect(names.filter({ hasText: 'Supply bin inner floor center' })).toHaveCount(1)
  expect(await names.evaluateAll(els => els
    .filter(e => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight).map(e => e.textContent))).toEqual([])
  await expect(page.getByRole('separator', { name: 'Panel width' })).toHaveCount(0)
})

test('holding a row opens its menu and selects it; ⋮ is on the selected row only; Rename edits the row', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Single-arm pick & place cell', { exact: true }).tap()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude?.robotState?.().length)).toBe(1)
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  const row = page.locator('[data-row-mark="cuboid"]').locator('..').filter({ has: page.locator('[data-row-name]').getByText('Workbench', { exact: true }) })
  await expect(row).toBeInViewport({ ratio: 1 })
  await expect(page.locator('[data-row-menu]')).toHaveCount(0)

  const hold = async (move = 0) => {
    const b = await row.boundingBox()
    const at = (dy = 0) => [{ x: b.x + 120, y: b.y + 20 + dy }]
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at() })
    if (move) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(move) })
    await page.waitForTimeout(600)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const menu = page.getByRole('menu', { name: 'Workbench' })
  await hold(30)   // a finger that moves is scrolling
  await expect(menu).toHaveCount(0)
  await hold()
  await expect(menu).toBeInViewport({ ratio: 1 })
  // What the marks mean: a finger has no tooltip.
  await expect(menu.locator('[data-menu-fact]').first()).toHaveText('Box')
  expect(Math.min(...await menu.getByRole('menuitem').evaluateAll(els => els.map(e => e.offsetHeight)))).toBeGreaterThanOrEqual(44)
  await page.touchscreen.tap(380, 100)
  await expect(menu).toHaveCount(0)

  if (!await page.evaluate(async () => (await import('/easy-extrude/src/store/uiStore.js')).useUIStore.getState().outlinerDrawerOpen)) {
    await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  }
  const dots = page.locator('[data-row-menu]')
  await expect(dots).toHaveCount(1)
  const size = await dots.boundingBox()
  expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44)
  await dots.tap()
  await menu.getByRole('menuitem', { name: 'Rename' }).tap()
  await page.keyboard.type('Bench A')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-row-name]').filter({ hasText: 'Bench A' })).toHaveCount(1)

  // Picking a target goes on in the 3D view, so the drawer gets out of the way.
  await dots.tap()
  await page.getByRole('menuitem', { name: 'Link to…' }).tap()
  await expect(page.locator('[data-row-name]').filter({ hasText: 'Bench A' })).not.toBeInViewport()
})
