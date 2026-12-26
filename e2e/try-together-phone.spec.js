import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/** Try several values together with a finger: every answer, the ranges, and what to change (ADR-215). */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

test('the template opens on its values; a proposal turns every answer to yes, and the document stays as it was', async ({ page }) => {
  test.setTimeout(120_000)   // 36 s on a usual CI machine, and past the default 60 s on one 1.6 times slower
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")

  const bar = page.locator('[data-many-bar]'), count = page.locator('[data-many-count]'), proposal = page.locator('[data-many-proposal]')
  await expect(count).toHaveText('6 of 9 say yes', { timeout: 30_000 })
  await expect(proposal).toContainText('Change 2 values and every answer is yes', { timeout: 30_000 })
  const decided = await store(page, 'return JSON.stringify(s.context.checks.map(c => [c.ref, c.status]))')
  await shot(page, 'start')

  // Where things are is told once, and holds for every answer after it.
  const places = () => page.evaluate(() => ['[data-many-words]', '[data-many-answers]', '[data-knob]', '[data-knob]:last-child'].map(q => Math.round(document.querySelector(q).getBoundingClientRect().top))
    .concat([...document.querySelectorAll('[data-many-answer]')].map(e => `${e.dataset.manyAnswer} ${e.offsetLeft}`)))
  const stood = await places()

  // Why it is a no, with the arm where it is stopped.
  await bar.getByRole('button', { name: /can pick up/ }).tap()
  await expect(page.locator('[data-many-why]')).toContainText('touches')
  expect(await places()).toEqual(stood)
  await shot(page, 'why')

  // The arm on the button says which answer has the arm now.
  await expect(page.locator('[data-arm-mark="shown"]')).toHaveCount(1)
  await expect(page.locator('[data-many-answer="a_can_grip"] [data-arm-mark="shown"]')).toBeVisible()
  await page.locator('[data-why-close]').tap()

  // What a value is and what it moves, without a pointer to hover with; a name shows its thing.
  await page.locator('[data-knob-name="v_hand_length"]').tap()
  const meaning = page.locator('[data-many-meaning="v_hand_length"]')
  await expect(meaning).toContainText('From the flange to the fingertips')
  await meaning.getByRole('button', { name: 'Hand camera' }).tap()
  await expect(page.getByText('Hand camera').last()).toBeVisible()
  await expect(bar).toBeVisible()
  expect(await places()).toEqual(stood)
  await shot(page, 'meaning')
  await page.locator('[data-why-close]').tap()
  await page.locator('[data-take-proposal]').tap()
  await expect(count).toHaveText('All 9 say yes', { timeout: 30_000 })
  await expect(proposal).toContainText('Nothing has to change')
  expect(await places()).toEqual(stood)
  // It is said which pose the arm is in, and the camera on the hand is drawn there with it, not where the arm rests.
  await expect(page.locator('[data-arm-shows="a_camera_sees"]')).toHaveText('The arm shows a pose that takes the picture')
  await expect.poll(async () => {
    const [camera, hand] = await Promise.all([/^⌖ Hand camera/, /^Hand$/].map(name => page.getByText(name).last().boundingBox()))
    return camera && hand && Math.abs(camera.x - hand.x) < 80 && camera.y < hand.y
  }).toBe(true)
  await expect(page.locator('[data-knob="v_picture_distance"] [data-trial-yes]')).not.toHaveCount(0)
  await shot(page, 'yes')

  // One value moved: what the others may be changes with it, without any being touched.
  const others = () => store(page, "return JSON.stringify(s.context.valueBar.ranges.v_hand_length)")
  await expect.poll(others, { timeout: 30_000 }).toContain('"current":true')
  const before = await others()
  await page.getByLabel('The v_picture_distance to try').fill('420')
  await expect.poll(async () => { const now = await others(); return now.includes('"current":true') && now !== before }, { timeout: 30_000 }).toBe(true)

  // The part stands elsewhere: drawn there, with the arm at it.
  await page.getByLabel('The v_robot_distance to try').fill('690')
  await expect(page.locator('[data-knob="v_robot_distance"] [data-trial-yes]').first()).toBeAttached()
  await expect(count).toHaveText('All 9 say yes', { timeout: 30_000 })
  await shot(page, 'moved')

  // Two sets side by side: kept, looked at in turn, one removed and brought back. Nothing on the bar moves with them.
  const values = () => store(page, 'return JSON.stringify(s.context.valueBar.values)')
  const keep = page.locator('[data-keep-values]'), a = page.locator('[data-value-set="A"]'), b = page.locator('[data-value-set="B"]')
  const first = await values()
  await page.locator('[data-knob="v_hand_length"]').scrollIntoViewIfNeeded()   // the list was scrolled to type
  await keep.tap()
  await expect(a).toContainText('9 / 9')
  await expect(keep).toHaveText('Kept')
  await page.locator('[data-start-again]').tap()
  await keep.tap()
  await expect(b).toContainText('6 / 9')
  expect(await places()).toEqual(stood)
  await a.tap()
  expect(await values()).toBe(first)
  await expect(count).toHaveText('All 9 say yes', { timeout: 30_000 })
  await page.getByLabel('A note on A').fill('longer fingers')
  await page.getByLabel('A note on A').press('Enter')
  expect(await places()).toEqual(stood)
  await shot(page, 'sets')
  await page.locator('[data-remove-set]').tap()
  await expect(a).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).first().tap()
  await expect(a).toContainText('9 / 9')
  await expect(count).toHaveText('All 9 say yes')

  // Out and in again: no check was touched, it begins with the decided values, and the sets are there.
  await bar.getByRole('button', { name: 'Close' }).tap()
  await expect(bar).toHaveCount(0)
  expect(await store(page, 'return JSON.stringify(s.context.checks.map(c => [c.ref, c.status]))')).toBe(decided)
  await page.locator('[data-try-together]').tap()
  await expect(count).toHaveText('6 of 9 say yes', { timeout: 30_000 })
  await expect(a).toContainText('9 / 9')
  await a.tap()
  await expect(page.getByLabel('A note on A')).toHaveValue('longer fingers')
  expect(errors).toEqual([])
})
