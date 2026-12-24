import { test, expect, devices } from '@playwright/test'

/**
 * Guidance on a phone — Issue #490.
 *
 * The bar at the bottom was empty on a phone, so neither the possible gestures nor
 * the state of a running Grab / Rotate was readable anywhere, and the sentences
 * that were drawn named keys. Unit tests hold the words; this asks the rendered bar.
 */
test.use({ ...devices['Pixel 5'] })

const bar     = page => page.getByTestId('info-bar')
const toolbar = page => page.getByTestId('mobile-toolbar')

async function boot(page, { home = 'skip' } = {}) {
  if (home === 'skip') await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null)).toBe(true)
}
const gestures = page => page.getByText('Two fingers', { exact: false })

/** The bar's text ends inside the screen (it is one line with no scroll). */
async function expectFits(page) {
  const { right, width } = await bar(page).evaluate(el => ({
    right: Math.max(...[...el.querySelectorAll('span')].map(s => s.getBoundingClientRect().right)), width: innerWidth,
  }))
  expect(right).toBeLessThanOrEqual(width)
}

test('the bar names the gestures, then what a running operation is doing', async ({ page }) => {
  await boot(page)
  await gestures(page).tap()
  await expect(gestures(page)).toHaveCount(0)

  await expect(bar(page)).toContainText('Hold it')      // the first cube starts selected
  await expect(bar(page)).not.toContainText(/Shift|Tab|Esc/)
  await expectFits(page)

  await toolbar(page).getByRole('button', { name: 'Grab' }).tap()
  await expect(bar(page)).toContainText('Drag, then Confirm')
  await expect(bar(page)).not.toContainText('Hold it')
  await toolbar(page).getByRole('button', { name: 'Cancel' }).tap()

  await toolbar(page).getByRole('button', { name: 'Rotate' }).tap()
  await expect(bar(page)).toContainText('0.0°')
  await expect(bar(page)).toContainText('Drag, then Confirm')
  await expectFits(page)
  await toolbar(page).getByRole('button', { name: 'Cancel' }).tap()

  await toolbar(page).getByRole('button', { name: 'Edit' }).tap()
  await expect(bar(page)).toContainText('Drag a face to pull it out')
  await expectFits(page)
})

test('picking a link target can be cancelled from the toolbar', async ({ page }) => {
  await boot(page)
  await gestures(page).tap()
  await page.keyboard.press('l')
  await expect(bar(page)).toContainText('Tap what to link it to')
  await toolbar(page).getByRole('button', { name: 'Cancel' }).tap()
  await expect(bar(page)).toContainText('Hold it')
  await expect(toolbar(page).getByRole('button', { name: 'Grab' })).toBeVisible()
})

test('the first-run gestures wait for the 3D view behind Home', async ({ page }) => {
  await boot(page, { home: 'show' })
  const close = page.getByTitle('Close (keep the current scene)')
  await expect(close).toBeVisible()
  await expect(gestures(page)).toHaveCount(0)
  await close.tap()
  await expect(gestures(page)).toBeVisible()
  await expect(page.getByText('Hold a selected object', { exact: false })).toBeVisible()
})

test('the quest tour says in plain words why it is not here, and what is', async ({ page }) => {
  await boot(page)
  await gestures(page).tap()
  await page.getByRole('button', { name: 'More actions' }).tap()
  await page.getByText('Start', { exact: true }).last().tap()
  // The row is aria-disabled but answers a tap with its reason, so skip the enabled check.
  await page.getByText('Quest tour (5 quests)').first().tap({ force: true })
  await expect(page.getByText(/needs a mouse and a keyboard/).first()).toBeVisible()
})

/** Opens the panel's menu, adds the first robot arm, and reads the scene for it. */
async function addRobotFromPanel(page) {
  await page.getByRole('button', { name: '+ Add', exact: true }).tap()
  const arm = page.locator('[data-robot-model]').first()
  await arm.scrollIntoViewIfNeeded()
  await arm.tap()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.visibilityState().some(o => /robot_base/.test(o.name)))).toBe(true)
}

test('on a phone the panel + Add reaches a robot', async ({ page }) => {
  await boot(page)
  await gestures(page).tap()
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await addRobotFromPanel(page)
})

test.describe('a tablet: touch, wide layout, no toolbar while idle', () => {
  test.use({ viewport: { width: 1024, height: 768 } })

  test('the panel + Add reaches a robot, as the "no robot" sentence says', async ({ page }) => {
    await boot(page)
    await gestures(page).tap()
    await expect(toolbar(page)).toHaveCount(0)
    await addRobotFromPanel(page)
  })
})
