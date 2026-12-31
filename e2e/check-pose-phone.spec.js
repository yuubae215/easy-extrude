import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { tapAnswer } from './manyBar.js'

/** The pose of an answer looked at by another tool, asked with a finger (ADR-259). */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

/** The template with its bar open, on an answer of the arm. */
async function openCell(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-take-proposal]')).toBeVisible({ timeout: 60_000 })
}
const count = page => page.locator('[data-many-count]')
const press = page => page.locator('[data-check-pose]')
const told = page => page.locator('[data-pose-checked]')

test('a press has another tool look at the pose; it is told with the nearest gap, changes nothing, and goes when a value moves', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = [], loaded = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => { if (/rapier/i.test(r.url())) loaded.push(r.url()) })
  await openCell(page)

  // A no: the pose where it is stopped is the one that is looked at.
  await tapAnswer(page, 'a_can_grip')
  await expect(told(page)).toHaveCount(0)
  await shot(page, 'before')
  expect(loaded, 'the tool is not loaded before it is asked').toEqual([])
  const place = () => page.evaluate(() => ['[data-many-words]', '[data-why-close]', '[data-check-pose]', '[data-many-answers]', '[data-knob]'].map(q => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round).join() }))
  const stood = await place(), said = await count(page).textContent()
  await press(page).tap()
  await expect(told(page)).toHaveAttribute('data-pose-checked', 'agrees', { timeout: 60_000 })
  await expect(told(page)).toContainText('Rapier agrees, for this pose only.')
  expect(await place()).toEqual(stood)
  await expect(count(page)).toHaveText(said)
  await shot(page, 'no')

  // A yes, with the nearest gap: the fingers go 30 mm into a part 60 high.
  await page.locator('[data-why-close]').tap()
  await page.locator('[data-answer-group][aria-expanded="true"]').tap()
  await page.locator('[data-take-proposal]').tap()
  await expect(count(page)).toHaveText('All 11 say yes', { timeout: 30_000 })
  await tapAnswer(page, 'a_can_grip')
  await press(page).tap()
  await expect(told(page)).toContainText('Gap 30 mm: finger to “tray”', { timeout: 60_000 })
  // What was asked for is read without scrolling.
  // So is that something was not looked at: the first line of what it leaves out (yuki, 2027-01-01).
  expect(await told(page).evaluate(e => {
    const w = e.closest('[data-many-why]').getBoundingClientRect(), left = [...e.children].find(c => c.textContent.startsWith('Not looked at')), words = document.createRange()
    words.selectNodeContents(left)
    const said = e.firstElementChild.getBoundingClientRect(), first = words.getClientRects()[0]
    return said.top >= w.top - 1 && first.bottom <= w.bottom + 1
  })).toBe(true)
  await shot(page, 'yes')

  // It is about these values and this answer alone.
  await page.getByLabel('The v_robot_distance to try').fill('670')
  await expect(told(page)).toHaveCount(0)
  await expect(count(page)).toHaveText(/say yes/, { timeout: 30_000 })
  // The way of the joints says nothing about touching: there is nothing to look at.
  await page.locator('[data-why-close]').tap()
  await tapAnswer(page, 'a_joints_keep_up')
  await expect(page.locator('[data-many-why]')).toBeVisible()
  await expect(press(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a tool that does not come leaves the answers as they are, and can be asked again', async ({ page }) => {
  test.setTimeout(120_000)
  await page.route(/proof\.worker/, route => route.abort())
  await openCell(page)
  await tapAnswer(page, 'a_can_grip')
  const said = await count(page).textContent()
  await press(page).tap()
  await expect(told(page)).toHaveAttribute('data-pose-checked', 'cannot_tell', { timeout: 60_000 })
  await expect(told(page)).toContainText('could not be loaded')
  await expect(count(page)).toHaveText(said)
  await shot(page, 'not-loaded')
  await page.unroute(/proof\.worker/)
  await press(page).tap()
  await expect(told(page)).toHaveAttribute('data-pose-checked', 'agrees', { timeout: 60_000 })
})
