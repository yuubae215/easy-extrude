import { test, expect, devices } from '@playwright/test'

/**
 * Explanations by touch — Issue #490. A `title` opens on hover only, so a finger
 * could not read why a button is grey, nor what an icon does.
 */
test.use({ ...devices['Pixel 5'] })

const tip     = page => page.locator('[data-touch-tip]')
const toolbar = page => page.getByTestId('mobile-toolbar')

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null)).toBe(true)
  await page.getByText('Two fingers', { exact: false }).tap()
}

async function hold(page, target, ms = 600) {
  const b = await target.boundingBox()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] })
  await page.waitForTimeout(ms)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test('holding a button says what it does and does not press it; a tap still presses', async ({ page }) => {
  await boot(page)
  const list = page.getByRole('button', { name: 'Toggle outliner' })
  await hold(page, list)
  await expect(tip(page)).toBeVisible()
  await expect(tip(page)).not.toBeEmpty()
  const b = await tip(page).boundingBox()
  expect(b.x).toBeGreaterThanOrEqual(0)
  expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize().width)
  expect(await page.evaluate(async () => (await import('/easy-extrude/src/store/uiStore.js')).useUIStore.getState().outlinerDrawerOpen)).toBe(false)
  await list.tap()
  await expect(tip(page)).toHaveCount(0)
  expect(await page.evaluate(async () => (await import('/easy-extrude/src/store/uiStore.js')).useUIStore.getState().outlinerDrawerOpen)).toBe(true)
})

test('tapping a disabled button, or a text with an explanation, opens it', async ({ page }) => {
  await boot(page)
  // The same two kinds as in the app, put where nothing else stands.
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;top:120px;left:20px;z-index:99999;background:#222">
      <button disabled title="Load a file first." style="width:80px;height:44px">Run</button>
      <span title="Metres, from the floor." style="display:inline-block;padding:12px">Height</span></div>`)
  })
  await page.getByRole('button', { name: 'Run' }).tap({ force: true })
  await expect(tip(page)).toHaveText('Load a file first.')
  await page.getByText('Height', { exact: true }).tap()
  await expect(tip(page)).toHaveText('Metres, from the floor.')
  await toolbar(page).getByRole('button', { name: 'Add' }).tap()
  await expect(tip(page)).toHaveCount(0)
})

test('the ⓘ takes a 44px touch, and leaves its neighbour alone', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  const info = page.getByRole('button', { name: 'What is Properties?' })
  const close = page.getByRole('button', { name: 'Close Properties' })
  await expect(info).toBeInViewport()
  await expect.poll(async () => { const b = await info.boundingBox(); return b.x + b.width <= page.viewportSize().width }).toBe(true)
  const b = await info.boundingBox()
  expect(b.height).toBeGreaterThanOrEqual(43.5)
  expect(b.x + b.width).toBeLessThanOrEqual((await close.boundingBox()).x + 1)
  await info.tap()
  await expect(info).toHaveAttribute('aria-expanded', 'true')
  await close.tap()
  await expect(info).not.toBeInViewport()
})
