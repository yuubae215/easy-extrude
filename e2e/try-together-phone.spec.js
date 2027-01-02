import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { closeAnswers, statusOf, tapAnswer } from './manyBar.js'

/** Try several values together with a finger: every answer, the ranges, and what to change (ADR-215). */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

test('the template opens on its values; a proposal turns every answer to yes, and the document stays as it was', async ({ page }) => {
  test.setTimeout(300_000)   // 96 s on a fast CI machine, 174 s on a slow one
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")

  const bar = page.locator('[data-many-bar]'), count = page.locator('[data-many-count]'), proposal = page.locator('[data-many-proposal]')
  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await expect(proposal).toContainText('Change 2 values and every answer is yes', { timeout: 30_000 })
  const decided = await store(page, 'return JSON.stringify(s.context.checks.map(c => [c.ref, c.status]))')
  await shot(page, 'start')

  // Where things are is told once, and holds for every answer after it.
  const places = () => page.evaluate(() => ['[data-many-words]', '[data-many-answers]', '[data-knob]', '[data-knob="v_grip_force"]'].map(q => Math.round(document.querySelector(q).getBoundingClientRect().top))
    .concat([...document.querySelectorAll('[data-answer-group]')].map(e => `${e.dataset.answerGroup} ${e.offsetLeft}`)))
  const stood = await places()

  // Why it is a no, with the arm where it is stopped.
  const group = name => page.locator(`[data-answer-group="${name}"]`)
  await expect(group('Arm')).toHaveText(/Arm . 0\/5/)
  await group('Arm').tap()
  await expect(page.locator('[data-answers-of="Arm"] [data-many-answer]')).toHaveCount(5)
  // All of them are on the screen: nothing slides sideways.
  expect(await page.locator('[data-answers-of="Arm"]').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true)
  expect(await page.locator('[data-many-answers]').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true)
  // A name is read whole.
  expect(await page.locator('[data-many-answer] > span:first-child').evaluateAll(all => all.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent))).toEqual([])
  expect(await places()).toEqual(stood)
  await shot(page, 'group')
  await bar.getByRole('button', { name: /can pick up/ }).tap()
  await expect(page.locator('[data-many-why]')).toContainText('touches')
  expect(await places()).toEqual(stood)
  await shot(page, 'why')

  // The arm on the button says which answer has the arm now; back from the reasons are the answers they belong to.
  await page.locator('[data-why-close]').tap()
  await expect(page.locator('[data-arm-mark="shown"]')).toHaveCount(1)
  await expect(page.locator('[data-many-answer="a_can_grip"] [data-arm-mark="shown"]')).toBeVisible()
  await closeAnswers(page)
  await expect(proposal).toBeVisible()

  // What a value is and what it moves, without a pointer to hover with; a name shows its thing.
  await page.locator('[data-knob-name="v_hand_length"]').tap()
  const meaning = page.locator('[data-many-meaning="v_hand_length"]')
  await expect(meaning).toContainText('From the flange to the fingertips')
  await expect(meaning).toContainText('finger length = v_hand_length - 90 = 60')
  // The camera is beside the hand on the flange, so the hand's length does not move it (ADR-275).
  await expect(meaning.getByRole('button', { name: 'Hand camera' })).toHaveCount(0)
  await meaning.getByRole('button', { name: 'TCP' }).tap()
  await expect(page.getByText('TCP', { exact: true }).last()).toBeVisible()
  await expect(bar).toBeVisible()
  expect(await places()).toEqual(stood)
  await shot(page, 'meaning')
  await page.locator('[data-why-close]').tap()
  await page.locator('[data-take-proposal]').tap()
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  await expect(proposal).toContainText('Nothing has to change')
  expect(await places()).toEqual(stood)
  // It is said which pose the arm is in, and the camera on the hand is drawn there with it, not where the arm rests.
  await expect(page.locator('[data-arm-shows="a_camera_sees"]')).toHaveText('The arm shows a pose that takes the picture')
  await expect.poll(async () => {
    const [camera, hand] = await Promise.all([/^⌖ Hand camera/, /^TCP$/].map(name => page.getByText(name).last().boundingBox()))
    // A name steps aside for another, to either side of its point: what is asked is the gap between the two.
    return camera && hand && Math.max(camera.x - (hand.x + hand.width), hand.x - (camera.x + camera.width)) < 48 && camera.y < hand.y
  }).toBe(true)
  await expect(page.locator('[data-knob="v_picture_distance"] [data-trial-yes]')).not.toHaveCount(0)
  await shot(page, 'yes')

  // One value moved: what the others may be changes with it, without any being touched.
  const others = () => store(page, "return JSON.stringify(s.context.valueBar.ranges.v_opening)")
  await expect.poll(others, { timeout: 30_000 }).toContain('"current":true')
  const before = await others()
  await page.getByLabel('The v_picture_distance to try').fill('420')
  await expect.poll(async () => { const now = await others(); return now.includes('"current":true') && now !== before }, { timeout: 30_000 }).toBe(true)

  // The part stands elsewhere: drawn there, with the arm at it.
  await page.getByLabel('The v_robot_distance to try').fill('670')
  await expect(page.locator('[data-knob="v_robot_distance"] [data-trial-yes]').first()).toBeAttached()
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  await shot(page, 'moved')

  // What follows by a formula shows its number under the value, and follows at once (ADR-227).
  const finger = page.locator('[data-following="v_hand_length"]'), hand = page.getByLabel('The v_hand_length to try')
  await expect(finger).toContainText('TCP finger length 60')
  await hand.fill('160')
  await expect(finger).toContainText('TCP finger length 70')
  await hand.fill('150')
  // Moved to where something says no: the others are proposed, and none is moved before it is pressed.
  await page.getByLabel('The v_robot_distance to try').fill('420')
  await expect(proposal).toContainText('Leave v_robot_distance at 420, change', { timeout: 30_000 })
  const tried = ref => store(page, `return s.context.valueBar.values.${ref}`)
  expect(await tried('v_picture_distance')).toBe(420)
  await shot(page, 'leave')
  await page.locator('[data-take-proposal]').tap()
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  expect(await tried('v_robot_distance')).toBe(420)

  // A number of the real machine is put in: it is no longer provisional, and what stands on it is asked again.
  const mass = page.locator('[data-machine-number^="f_part_mass"]'), held = page.locator('[data-many-answer="a_stays_held"]')
  await tapAnswer(page, 'a_stays_held')
  await expect(page.locator('[data-many-why]')).toContainText('each finger presses with')
  await expect(page.locator('[data-many-provisional]')).toContainText('mass of the part (0.8 kg)')
  await shot(page, 'held')
  await page.locator('[data-why-close]').tap()
  await expect(held.locator('[data-provisional]')).toBeVisible()
  await closeAnswers(page)
  await mass.scrollIntoViewIfNeeded()
  await shot(page, 'machine')
  await mass.getByRole('textbox').fill('2.5')
  await mass.getByRole('textbox').press('Enter')
  await expect.poll(() => store(page, statusOf('a_stays_held')), { timeout: 30_000 }).toBe('fail')
  await expect(proposal).toContainText('v_grip_force', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Undo' }).first().tap()
  // Air or a motor: what was measured on the one is provisional again on the other.
  const constant = page.locator('[data-machine-number^="f_grip_time_constant"]')
  await constant.getByRole('button').tap()
  await expect(constant.getByRole('button')).toHaveText('Measured')
  await page.locator('[data-drive]').getByRole('button', { name: 'Motor' }).tap()
  await expect(page.locator('[data-drive]').getByRole('button', { name: 'Motor' })).toHaveAttribute('aria-pressed', 'true')
  await expect(constant.getByRole('button')).toHaveText('Provisional')
  await shot(page, 'motor')
  await page.locator('[data-drive]').getByRole('button', { name: 'Air' }).tap()
  await expect(page.locator('[data-drive]').getByRole('button', { name: 'Air' })).toHaveAttribute('aria-pressed', 'true')
  await expect(mass.getByRole('textbox')).toHaveValue('0.8')
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })

  // Two sets side by side: kept, looked at in turn, one removed and brought back. Nothing on the bar moves with them.
  const values = () => store(page, 'return JSON.stringify(s.context.valueBar.values)')
  const keep = page.locator('[data-keep-values]'), a = page.locator('[data-value-set="A"]'), b = page.locator('[data-value-set="B"]')
  const first = await values()
  await page.locator('[data-knob="v_hand_length"]').scrollIntoViewIfNeeded()   // the list was scrolled to type
  await keep.tap()
  await expect(a).toContainText('11 / 11')
  await expect(keep).toHaveText('Kept')
  await page.locator('[data-start-again]').tap()
  await keep.tap()
  await expect(b).toContainText('5 / 11')
  expect(await places()).toEqual(stood)
  await a.tap()
  expect(await values()).toBe(first)
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  await page.getByLabel('A note on A').fill('longer fingers')
  await page.getByLabel('A note on A').press('Enter')
  expect(await places()).toEqual(stood)
  await shot(page, 'sets')
  await page.locator('[data-remove-set]').tap()
  await expect(a).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).first().tap()
  await expect(a).toContainText('11 / 11')
  await expect(count).toHaveText('All 11 say yes')

  // Out and in again: no check was touched, it begins with the decided values, and the sets are there.
  await bar.getByRole('button', { name: 'Close' }).tap()
  await expect(bar).toHaveCount(0)
  expect(await store(page, 'return JSON.stringify(s.context.checks.map(c => [c.ref, c.status]))')).toBe(decided)
  await page.locator('[data-try-together]').tap()
  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await expect(a).toContainText('11 / 11')
  await a.tap()
  await expect(page.getByLabel('A note on A')).toHaveValue('longer fingers')
  expect(errors).toEqual([])
})

test('a value fixed stays where it is: what is proposed leaves it alone, and the slider does not move it', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  const count = page.locator('[data-many-count]'), proposal = page.locator('[data-many-proposal]'), tried = ref => store(page, `return s.context.valueBar.values.${ref}`)
  await expect(proposal).toContainText('v_lift 100 → 136 mm', { timeout: 30_000 })
  const row = page.locator('[data-knob="v_lift"]'), lock = page.locator('[data-fix="v_lift"]'), top = () => row.evaluate(e => e.offsetTop)
  const stood = await top()
  await store(page, "s.callbacks.onMoveTried('v_lift', 140)")
  await expect(proposal).toContainText('Leave v_lift at 140', { timeout: 30_000 })
  await lock.scrollIntoViewIfNeeded()
  await lock.tap()
  await expect(lock).toHaveAttribute('aria-pressed', 'true')
  await expect(row).toContainText('fixed')
  await expect(row.getByRole('slider')).toBeDisabled()
  await expect(row.getByRole('textbox')).toBeDisabled()
  expect(await top()).toBe(stood)
  expect(await page.locator('[data-many-knobs]').evaluate(e => e.parentElement.scrollWidth - e.parentElement.clientWidth), 'the list slides up and down only').toBe(0)
  // Another value moved since: without the lock only that one would be left alone.
  await store(page, "s.callbacks.onMoveTried('v_opening', 100)")
  await expect(proposal).toContainText('With v_lift fixed, change', { timeout: 30_000 })
  await shot(page, 'fixed')
  await page.locator('[data-take-proposal]').tap()
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  expect(await tried('v_lift')).toBe(140)
  await lock.tap()
  await expect(row.getByRole('slider')).toBeEnabled()
})
