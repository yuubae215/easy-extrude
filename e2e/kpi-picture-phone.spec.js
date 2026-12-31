import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { closeAnswers, statusOf, tapAnswer } from './manyBar.js'

/** What a KPI counts, shown in the 3D view from the bar that tries values together, with a finger (ADR-226). Panel and desktop half: `kpi-picture.spec.js`. */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

test('a KPI pressed in the bar: its picture on the part, the arm that takes it, and why the number is asked', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 11 say yes', { timeout: 30_000 })

  const picture = page.locator('[data-kpi-picture]'), why = page.locator('[data-many-why]')
  const places = () => page.evaluate(() => ['[data-many-words]', '[data-many-answers]', '[data-knob]'].map(q => Math.round(document.querySelector(q).getBoundingClientRect().top))
    .concat([...document.querySelectorAll('[data-answer-group]')].map(e => `${e.dataset.answerGroup} ${e.offsetLeft}`)))
  const stood = await places()
  await expect(picture).toHaveCount(0)

  await tapAnswer(page, 'r_part_off_its_spot')
  await expect(picture).toHaveAttribute('data-kpi-picture', 'view_width')
  await expect(picture).toContainText('sees 186 mm')
  await expect(picture).toContainText('needs at least 160')
  await expect(why).toContainText('The part is 120 mm long and can lie 20 mm off its spot')
  // The arm is where the picture is taken from, not in the pose of another answer.
  await expect(page.locator('[data-arm-shows="a_camera_sees"]')).toBeVisible()
  expect(await places()).toEqual(stood)
  // The labels are on the screen and above the line over the bar.
  const inView = async (words) => {
    const label = await picture.getByText(words).boundingBox(), line = await page.locator('[data-arm-shows]').boundingBox()
    expect(label.x).toBeGreaterThanOrEqual(0)
    expect(label.x + label.width).toBeLessThanOrEqual(page.viewportSize().width)
    expect(label.y + label.height).toBeLessThan(line.y)
  }
  await inView('needs at least 160')
  await shot(page, 'width')

  // From one KPI to the next, and the picture follows a value moved under it.
  await tapAnswer(page, 'r_detail')
  await expect(picture).toHaveCount(1)
  await expect(picture).toHaveAttribute('data-kpi-picture', 'pixels_per_mm')
  await expect(picture).toContainText('13.1 px')
  await expect(picture).toContainText('at least 12')
  await shot(page, 'pixels')
  await store(page, "s.callbacks.onMoveTried('v_picture_distance', 560)")
  await expect(picture).toContainText('10.8 px', { timeout: 30_000 })
  expect(await places()).toEqual(stood)
  await store(page, "s.callbacks.onStartTrialAgain()")
  await expect(picture).toContainText('13.1 px', { timeout: 30_000 })

  // No picture of its own: what its values move is pointed out, by name too.
  await tapAnswer(page, 'r_cycle_time')
  await expect(picture).toHaveAttribute('data-kpi-picture', 'things')
  await expect(why).toContainText('Its values move')
  expect(await why.locator('[data-show-tried]').count()).toBeGreaterThan(0)
  expect(await picture.locator('path').count()).toBeGreaterThan(0)
  // What hangs on the arm is pointed at where the arm shows it.
  await expect.poll(async () => {
    const [ring, name] = await Promise.all([picture.locator('circle').first().boundingBox(), page.getByText(/^TCP$/).last().boundingBox()])
    return ring && name && Math.hypot(ring.x + ring.width / 2 - name.x, ring.y + ring.height / 2 - name.y - name.height / 2)
  }).toBeLessThan(40)
  await shot(page, 'things')

  // The hand is a spot without a size: the cell around them stays in sight, and the view outside the bench.
  await tapAnswer(page, 'r_fingers_stay_stiff')
  await expect(picture).toHaveAttribute('data-kpi-picture', 'finger_bend')
  for (const words of ['60 mm', 'bends 0.005 mm', 'at most 0.1']) await expect(picture).toContainText(words)
  await expect(why).toContainText("Grows with the cube of the finger's length")
  await expect.poll(async () => {
    const [robot, bar] = await Promise.all([page.getByText(/^\S*\s*Robot$/).last().boundingBox(), page.locator('[data-many-count]').boundingBox()])
    return !!robot && robot.x > 0 && robot.x + robot.width < page.viewportSize().width && robot.y > 0 && robot.y < bar.y
  }).toBe(true)
  await shot(page, 'finger')
  await store(page, "s.callbacks.onMoveTried('v_hand_length', 260)")
  await expect(picture).toContainText('170 mm', { timeout: 30_000 })
  await expect(picture).toContainText('bends 0.123 mm')
  await shot(page, 'finger-long')
  await store(page, "s.callbacks.onStartTrialAgain()")

  // Let go, taken again, then gone with the bar: nothing stays in the 3D view.
  await closeAnswers(page)
  await expect(picture).toHaveCount(0)
  await tapAnswer(page, 'r_part_off_its_spot')
  await expect(picture).toHaveCount(1)
  // A cycle played is another thing asked of the arm.
  await page.locator('[data-cycle-press]').tap()
  await expect(picture).toHaveCount(0)
  await page.locator('[data-cycle-stop]').tap()
  await expect(picture).toHaveCount(1)
  await store(page, 's.callbacks.onValueBarClose()')
  await expect(page.locator('[data-many-bar]')).toHaveCount(0)
  await expect(picture).toHaveCount(0)
  expect(await store(page, 'return s.context.kpiShown')).toBe(null)
  expect(errors).toEqual([])
})

test('a KPI in the requirements panel of a phone: its picture stands in the part of the 3D view the panel leaves', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_conflict')")
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, 's.callbacks.onContextNegotiate()')
  await page.locator('[data-floor-tabs]').getByRole('button', { name: /^Overview/ }).tap()
  const name = page.locator('[data-kpi-name="r_cam_resolution"]'), picture = page.locator('[data-kpi-picture]')
  await name.scrollIntoViewIfNeeded()
  expect((await name.boundingBox()).height).toBeGreaterThanOrEqual(44)
  await name.tap()
  await expect(picture).toContainText('13.7 px')
  await expect(page.locator('[data-kpi-says]')).toContainText('The 3D view measures 13.7 px/mm')
  await expect(name).toBeInViewport()   // the panel stays where it was read
  const label = await picture.getByText('13.7 px').boundingBox(), panel = await page.locator('[data-floor-tabs]').boundingBox()
  expect(label.y + label.height).toBeLessThan(panel.y)
  // The checks' card stands in the same corner: neither covers the other.
  const title = await picture.getByText('1 mm of the part').boundingBox(), card = await page.locator('[data-checks-hud]').boundingBox()
  expect(title.y).toBeGreaterThan(card.y + card.height)
  await shot(page, 'panel')
  await name.tap()
  await expect(picture).toHaveCount(0)
})

test('cycle time in the bar: the way the hand goes, with what each part of it takes', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  const picture = page.locator('[data-kpi-picture]'), why = page.locator('[data-many-why]')
  const seconds = async () => Number((await picture.textContent()).match(/one cycle ([\d.]+) s/)[1])

  // While nothing can be carried there is no time: it says so, and points at what the values move.
  await tapAnswer(page, 'r_cycle_time')
  await expect(picture).toHaveAttribute('data-kpi-picture', 'things')
  await shot(page, 'cycle-none')
  await store(page, "s.callbacks.onMoveTried('v_opening', 128)")
  await store(page, "s.callbacks.onMoveTried('v_lift', 136)")
  await expect(picture).toHaveAttribute('data-kpi-picture', 'cycle_path', { timeout: 30_000 })
  for (const words of ['picture', 'to the part', 'take it', 'carry it', 'put down', 'back', 'at most 5.8']) await expect(picture).toContainText(words)
  for (const words of ['straight', 'joints', 'hand', 'v_lift 136 mm × 4']) await expect(picture).toContainText(words)
  await expect(picture).toContainText(/most: straight [\d.]+ s/)
  // Taking and putting down are two straight ways with the hand between.
  await expect(picture.locator('[data-move]')).toHaveCount(10)
  await expect(page.locator('[data-arm-shows="a_can_carry"]')).toBeVisible()
  await expect(why).toContainText(/cycle time would be [\d.]+ s — needs at most 5\.8/)
  await shot(page, 'cycle')
  // The numbers on the way stand clear of the list and over the bar.
  const list = await picture.locator('rect').first().boundingBox(), line = await page.locator('[data-arm-shows]').boundingBox()
  const marks = await picture.locator(':scope > g > circle').evaluateAll(all => all.filter(c => c.parentNode.childElementCount === 2).map(c => c.getBoundingClientRect().toJSON()))
  expect(marks).toHaveLength(6)
  for (const m of marks) {
    expect(m.x).toBeGreaterThanOrEqual(0)
    expect(m.right).toBeLessThanOrEqual(page.viewportSize().width)
    expect(m.y).toBeGreaterThan(list.y + list.height)
    expect(m.bottom).toBeLessThan(line.y)
  }

  // A slower arm: the same way, a longer time.
  const before = await seconds()
  await store(page, "s.callbacks.onMoveTried('v_joint_speed', 60)")
  await expect.poll(seconds, { timeout: 30_000 }).toBeGreaterThan(before + 0.1)
  await shot(page, 'cycle-slow')
  // Played, the cycle has the 3D view for itself.
  await page.locator('[data-cycle-press]').tap()
  await expect(picture).toHaveCount(0)
})

test('the check on the hand\'s opening in the bar: each side of the part between the jaws, and on the part', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  const picture = page.locator('[data-kpi-picture]')
  await tapAnswer(page, 'a_hand_fits')
  await expect(picture).toHaveAttribute('data-kpi-picture', 'hand_opens')
  for (const words of ['hand opens 124 mm', '120 + 8 mm', '80 + 8 mm', '60 + 8 mm', '2 of 3', 'hold 30 mm deep, fingers 60 mm']) await expect(picture).toContainText(words)
  await shot(page, 'hand')
  // 124 for 128: one side stands out a little, at both jaws.
  await expect(picture.locator('[data-too-wide]')).toHaveCount(2)
  const plate = await picture.locator('rect').first().boundingBox(), line = await page.locator('[data-arm-shows]').boundingBox()
  const marks = await picture.locator(':scope > g > circle').evaluateAll(all => all.filter(c => c.parentNode.childElementCount === 2).map(c => c.getBoundingClientRect().toJSON()))
  expect(marks).toHaveLength(3)
  for (const m of marks) {
    expect(m.y).toBeGreaterThan(plate.y + plate.height)
    expect(m.bottom).toBeLessThan(line.y)
    // Near enough that no number covers another.
    for (const o of marks) if (o !== m) expect(Math.hypot(o.x - m.x, o.y - m.y)).toBeGreaterThan(m.width)
  }
  // The jaws move with the value, and the plate keeps its size.
  const jaw = async () => (await picture.locator('[data-jaw]').first().boundingBox()).x, stood = await jaw()
  await store(page, "s.callbacks.onMoveTried('v_opening', 60)")
  await expect(picture).toContainText('one side has to fit: none', { timeout: 30_000 })
  expect(await jaw()).toBeGreaterThan(stood + 10)
  expect((await picture.locator('rect').first().boundingBox()).height).toBe(plate.height)
  await shot(page, 'hand-no')
  // A check without a picture of its own takes it away.
  await tapAnswer(page, 'a_camera_sees')
  await expect(picture).toHaveCount(0)
})

test('the check on the joints in the bar: how much of what it can do each is asked for, and where on the way the most', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  const count = page.locator('[data-many-count]')
  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await store(page, "s.callbacks.onMoveTried('v_opening', 128)")
  await store(page, "s.callbacks.onMoveTried('v_lift', 136)")
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  const picture = page.locator('[data-kpi-picture]'), plateNow = () => picture.locator('g > rect').nth(1).boundingBox()
  await tapAnswer(page, 'a_joints_keep_up')
  await expect(picture).toHaveAttribute('data-kpi-picture', 'joint_load')
  for (const words of ['J1', 'J6', '87 %', 'on a move by joints']) await expect(picture).toContainText(words)
  await expect(picture.locator('[data-over]')).toHaveCount(0)
  await shot(page, 'joints-yes')
  const before = await plateNow()

  // Farther away the arm is nearly stretched out: the hand goes as fast as before, the elbow cannot (and the cycle takes too long).
  await store(page, "s.callbacks.onMoveTried('v_robot_distance', 700)")
  await expect(count).toHaveText('9 of 11 say yes', { timeout: 30_000 })
  expect(await store(page, statusOf('r_cycle_time'))).toBe('fail')
  await expect(picture).toContainText('J3 needs 306 °/s², limit 286')
  await expect(picture).toContainText('most: J3 acceleration')
  await expect(picture).toContainText('elbow 15° from straight')
  await expect(picture.locator('[data-over="J3"]')).toHaveCount(1)
  await expect(page.locator('[data-many-why]')).toContainText(/J3 would have to speed up at 306/)
  await expect(page.locator('[data-arm-shows="a_joints_keep_up"]')).toBeVisible()
  await shot(page, 'joints-no')
  // The plate stands as it stood, and the place is on the screen, clear of it and of the bar.
  const plate = await plateNow(), mark = await picture.locator('[data-tightest]').boundingBox(), line = await page.locator('[data-arm-shows]').boundingBox()
  expect(plate).toEqual(before)
  expect(mark.y).toBeGreaterThan(plate.y + plate.height)
  expect(mark.y + mark.height).toBeLessThan(line.y)
})

test('the check on taking hold in the bar: how the ways end, and how far along the straight way the arm gets', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  const count = page.locator('[data-many-count]')
  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await store(page, "s.callbacks.onMoveTried('v_opening', 128)")
  await store(page, "s.callbacks.onMoveTried('v_lift', 136)")
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  const picture = page.locator('[data-kpi-picture]'), plateNow = () => picture.locator('g > rect').nth(0).boundingBox()
  await tapAnswer(page, 'a_can_grip')
  await expect(picture).toHaveAttribute('data-kpi-picture', 'ways_to_hold')
  await expect(picture.locator('[data-end="works"]')).toHaveCount(1)
  await expect(picture.locator('[data-stuck]')).toHaveCount(0)
  await shot(page, 'holds-yes')
  const before = await plateNow()

  await store(page, "s.callbacks.onMoveTried('v_lift', 200)")
  await store(page, "s.callbacks.onMoveTried('v_robot_distance', 800)")
  await expect(picture.locator('[data-stuck="flips"]')).toHaveCount(1, { timeout: 30_000 })
  await expect(picture).toContainText('singularity 181 mm from the part')
  // Few ways end so, and it is still the one drawn: the list says which line the ring is about, and why that one.
  await expect(picture.locator('[data-shown]')).toHaveAttribute('data-shown', 'singular')
  await expect(picture).toContainText('came nearest, shown in 3D')
  await expect(picture.locator('[data-end="works"]')).toHaveCount(0)
  await expect(page.locator('[data-arm-shows="a_can_grip"]')).toContainText('singularity after 181 mm')
  await shot(page, 'holds-singular')
  // The list stands on the same corner in the same size, and the place is clear of it and of the bar.
  const plate = await picture.locator('g:has(> [data-end]) > rect').first().boundingBox(), mark = await picture.locator('[data-stuck]').boundingBox(), line = await page.locator('[data-arm-shows]').boundingBox()
  expect(plate).toEqual(before)
  expect(mark.y > plate.y + plate.height || mark.x > plate.x + plate.width).toBe(true)
  expect(mark.y + mark.height).toBeLessThan(line.y)

  // Farther still most ways are out of reach, and of those that are not one lacks a little room: that one is shown (D8), the others are counted.
  await store(page, "s.callbacks.onMoveTried('v_robot_distance', 900)")
  await expect(picture.locator('[data-touch]')).toHaveCount(1, { timeout: 30_000 })
  await expect(picture).toContainText('4 mm more room needed')
  await expect(picture.locator('[data-shown]')).toHaveAttribute('data-shown', 'touches')
  await expect(page.locator('[data-many-why]')).toContainText('the arm does not reach')
  await expect(async () => {
    const ring = await picture.locator('[data-touch]').boundingBox(), words = await page.locator('[data-arm-shows]').boundingBox()
    expect(ring.y + ring.height).toBeLessThan(words.y)
  }).toPass({ timeout: 5_000 })
  await shot(page, 'holds-far')

  // Seen in the middle of a phone, neither side of the ring has room for the words: they stand clear of it all the same.
  await store(page, "s.callbacks.onMoveTried('v_picture_distance', 460)")
  await store(page, "s.callbacks.onMoveTried('v_lift', 208)")
  await store(page, "s.callbacks.onMoveTried('v_robot_distance', 806)")
  await expect(picture).toContainText(/singularity \d+ mm from the part/, { timeout: 30_000 })
  // Seen from farther off the ring comes to the middle.
  const ringAt = async () => { const b = await picture.locator('[data-stuck]').boundingBox(); return b.x + b.width / 2 }
  await page.mouse.move(196, 330)
  await expect(async () => { await page.mouse.wheel(0, 240); expect(Math.abs(await ringAt() - 196)).toBeLessThan(18) }).toPass({ timeout: 15_000 })
  await expect(async () => {
    const ring = await picture.locator('[data-stuck]').boundingBox(), words = await picture.locator('g:has(> text)', { hasText: /mm from the part/ }).locator('rect').boundingBox()
    expect(words.x > ring.x + ring.width || words.x + words.width < ring.x || words.y > ring.y + ring.height || words.y + words.height < ring.y).toBe(true)
  }).toPass({ timeout: 5_000 })
  await shot(page, 'holds-middle')
})

test('where the ways only touch something, the arm and the ring stand where the least room is missing', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  const picture = page.locator('[data-kpi-picture]')
  await tapAnswer(page, 'a_can_grip')
  await expect(page.locator('[data-arm-shows="a_can_grip"]')).toHaveText('The arm shows where the tool finger needs 2 mm more room to “tray” holding the part where it is')
  await expect(picture.locator('[data-shown]')).toHaveAttribute('data-shown', 'touches')
  await expect(picture).toContainText('2 mm more room needed')
  await expect(picture).toContainText('came nearest, shown in 3D')
  await expect(picture.locator('[data-stuck]')).toHaveCount(0)
  await shot(page, 'holds-nearly')
  const plate = await picture.locator('g:has(> [data-end]) > rect').first().boundingBox(), ring = await picture.locator('[data-touch]').boundingBox(), line = await page.locator('[data-arm-shows]').boundingBox()
  expect(ring.y > plate.y + plate.height || ring.x > plate.x + plate.width).toBe(true)
  expect(ring.y + ring.height).toBeLessThan(line.y)
})
