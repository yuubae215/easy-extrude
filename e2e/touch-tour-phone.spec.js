import { test, expect, devices } from '@playwright/test'

/**
 * The quest tour by touch — Issue #490. It starts from the Start menu on a phone,
 * its card stands above the toolbar (never on Confirm — Issue #497), names no key,
 * and every quest can be finished with a finger.
 */
test.use({ ...devices['Pixel 5'] })

const card    = page => page.locator('[data-tour-card]')
const toolbar = page => page.getByTestId('mobile-toolbar')

async function startTour(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null)).toBe(true)
  await page.getByText('Two fingers', { exact: false }).tap()
  await expect(card(page)).toHaveCount(0)
  // The scene boots with one selected cube, which would skip two quests.
  await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    const s = useUIStore.getState()
    s.callbacks.outlinerOnSelect(s.outlinerItems[0].id)
  })
  await page.keyboard.press('Delete')
  await page.locator('[data-empty-scene-move="tour"]').tap()
}

/** One finger down, along and up, on the canvas. */
async function drag(page, from, to) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] })
  await send('touchStart', from)
  for (let i = 1; i <= 8; i++) await send('touchMove', { x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 })
  await send('touchEnd')
}

test('all five quests can be done with a finger', async ({ page }) => {
  await startTour(page)
  await expect(card(page)).toHaveAttribute('data-tour-card', 'add')
  await expect(card(page)).toContainText('Tap “+ Add”')
  await expect(card(page).locator('kbd')).toHaveCount(0)

  await toolbar(page).getByRole('button', { name: 'Add' }).tap()
  await page.getByText('Box', { exact: true }).first().tap()
  const { width, height } = page.viewportSize()
  const centre = { x: width / 2, y: height / 2 }
  await expect(card(page)).not.toHaveAttribute('data-tour-card', 'add')

  if (await card(page).getAttribute('data-tour-card') === 'select') await page.touchscreen.tap(centre.x, centre.y)
  await expect(card(page)).toHaveAttribute('data-tour-card', 'grab')
  const c = await card(page).boundingBox(); const t = await toolbar(page).boundingBox()
  expect(c.y + c.height).toBeLessThanOrEqual(t.y)
  expect(c.x + c.width).toBeLessThanOrEqual(width)

  await toolbar(page).getByRole('button', { name: 'Grab' }).tap()
  await drag(page, centre, { x: centre.x + 40, y: centre.y })
  await toolbar(page).getByRole('button', { name: 'Confirm' }).tap()

  await expect(card(page)).toHaveAttribute('data-tour-card', 'edit')
  await page.getByRole('button', { name: /^Obj/ }).tap()
  await page.getByRole('option', { name: 'Edit Mode' }).tap()
  await expect(card(page)).toHaveAttribute('data-tour-card', 'extrude')
  await drag(page, { x: centre.x + 40, y: centre.y }, { x: centre.x + 40, y: centre.y - 80 })
  await expect(card(page)).toHaveAttribute('data-tour-card', 'done')

  const close = card(page).getByRole('button', { name: 'Close tour' })
  const box = await close.boundingBox()
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  await close.tap()
  await expect(card(page)).toHaveCount(0)
})

test('the card steps aside for a drawer, and the Start menu offers the tour', async ({ page }) => {
  await startTour(page)
  await expect(card(page)).toBeVisible()
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await expect(card(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await card(page).getByRole('button', { name: 'Skip tour' }).tap()
  await page.getByRole('button', { name: 'More actions' }).tap()
  await page.getByText('Start', { exact: true }).last().tap()
  await page.getByText('Quest tour (5 quests)').first().tap()
  await expect(card(page)).toBeVisible()
})
