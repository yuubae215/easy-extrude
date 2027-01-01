import { test, expect, devices } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { store } from './uiStore.js'
import { tapAnswer } from './manyBar.js'

/** Play one whole cycle with the values in the bar, on a phone (ADR-221). */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) }
const shown = (page) => store(page, 'return s.context.cycle')
const eye = (page) => page.evaluate(() => { const { x, y, z } = window.__easyExtrude.cameraState().position; return [x, y, z].map(Math.round) })
const open = async (page) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
}
/** The cell opened with these values decided and these things in it, and its values together in the bar. */
const openCell = async (page, nominals, things = []) => {
  await open(page)
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_together_context.json', import.meta.url), 'utf8'))
  Object.assign(doc.decisions[0].nominals, nominals)
  doc.specification.layout.entities.push(...things.map(({ name, ...at }) => ({ ref: name, type: 'Solid', name, ...at })))
  const { trace } = doc.specification
  if (trace) trace.push(...things.map(({ name }) => ({ ...trace.find(t => t.to === 'bench'), to: name })))
  const chooser = page.waitForEvent('filechooser')
  await store(page, 's.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'cell.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => store(page, 'return s.context.valuesToTry'), { timeout: 15_000 }).toBeGreaterThan(1)
  await store(page, 's.callbacks.onTryTogether()')
}
const arm = (page) => page.evaluate(() => { const { robots } = window.__easyExtrude.tcpState(); return JSON.stringify(robots[0]) })

test('the cycle plays with the values in the bar, can be held at any moment, and the view turns meanwhile', async ({ page }) => {
  test.setTimeout(120_000)   // just under 60 s on a slow CI runner before the search for a proposal took longer
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await open(page)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  const count = page.locator('[data-many-count]'), button = page.locator('[data-cycle-press]'), says = page.locator('[data-cycle-says]')
  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await expect(page.locator('[data-take-proposal]')).toBeVisible({ timeout: 30_000 })
  await shot(page, 'before')

  // Values whose poses say no have no cycle, and it is said which answer stands in the way.
  await button.tap()
  await expect(says).toContainText('“can put down” has to say yes first')
  await shot(page, 'none')
  await page.locator('[data-cycle-stop]').tap()

  await page.locator('[data-take-proposal]').tap()
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  const rested = await arm(page), top = () => page.evaluate(() => document.querySelector('[data-many-words]').getBoundingClientRect().top)
  const stood = await top()
  await button.tap()
  await expect(page.locator('[data-cycle="playing"]')).toBeVisible({ timeout: 15_000 })
  // Looked at in every frame: a locator looks once a second, and on a slow machine that misses the leg cycle after cycle.
  await page.waitForFunction(() => document.querySelector('[data-cycle-says]')?.textContent === 'Carrying the part', null, { timeout: 30_000 })
  await shot(page, 'carry')
  expect(await arm(page)).not.toBe(rested)
  await expect(page.locator('[data-cycle-pace]')).toContainText('at the robot\'s set speed')
  expect(await top()).toBe(stood)

  // The view is the person's while it plays.
  const before = await eye(page)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y]) => ({ x, y })) })
  await touch('touchStart', [30, 110])
  for (const x of [50, 80, 110]) await touch('touchMove', [x, 120])
  await touch('touchEnd')
  await expect.poll(() => eye(page)).not.toEqual(before)
  expect((await shown(page)).kind).toBe('playing')

  // Held: it stands still, and a finger on the line takes it to another moment.
  await button.tap()
  await expect(page.locator('[data-cycle="held"]')).toBeVisible()
  const held = await shown(page)
  await page.waitForTimeout(300)
  expect(await shown(page)).toEqual(held)
  for (const at of [0, 0.15, 0.3, 0.5, 0.75, 0.9]) {
    await page.getByLabel('The moment of the cycle').fill(String(Number((held.end * at).toFixed(2))))
    await page.waitForTimeout(150)
    await shot(page, `at-${at}`)
  }
  expect(errors).toEqual([])
})

test('a value moved while it plays is played on with, up to what is touched, and an answer pressed has the arm back', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openCell(page, { v_opening: 128, v_lift: 140 })
  const count = page.locator('[data-many-count]'), says = page.locator('[data-cycle-says]')
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  await page.locator('[data-cycle-press]').tap()
  await expect(page.locator('[data-cycle="playing"]')).toBeVisible({ timeout: 15_000 })

  // A value moved while it plays: the way is worked out anew and it goes on.
  await page.getByLabel('The v_robot_distance to try').fill('640')
  await expect(page.locator('[data-cycle="playing"]')).toBeVisible({ timeout: 15_000 })

  // Lifted too little the part meets its tray: the answer says so, and the cycle goes as far as that.
  await page.getByLabel('The v_robot_distance to try').fill('650')
  await page.getByLabel('The v_lift to try').fill('100')
  await expect(says).toContainText('The part in the hand touches “tray” here. Carrying the part is not clear.', { timeout: 20_000 })
  await expect(count).toHaveText('10 of 11 say yes')
  await shot(page, 'low')
  await tapAnswer(page, 'a_can_carry')
  await expect(page.locator('[data-many-why]')).toContainText('the part in the hand touches “tray”')
  await shot(page, 'low-why')

  // An answer pressed has the arm back.
  await tapAnswer(page, 'a_camera_sees')
  await expect(page.locator('[data-arm-shows="a_camera_sees"]')).toBeVisible()
  expect(await shown(page)).toBeNull()
  expect(errors).toEqual([])
})

test('where the way is shut the cycle stops at what it touches and names it', async ({ page }) => {
  await openCell(page, { v_hand_length: 195, v_opening: 128, v_lift: 140 }, [
    { name: 'Fence', position: { x: 900, y: 330, z: 900 }, dimensions: { x: 700, y: 20, z: 1800 } },
    { name: 'Back wall', position: { x: -210, y: 0, z: 1000 }, dimensions: { x: 100, y: 1600, z: 2000 } },
  ])
  await expect(page.locator('[data-many-count]')).toHaveText('10 of 11 say yes', { timeout: 30_000 })
  await page.locator('[data-cycle-press]').tap()
  await expect(page.locator('[data-cycle-says]')).toContainText(/touches “(Fence|Back wall)” here/, { timeout: 20_000 })
  await expect(page.locator('[data-cycle="held"]')).toBeVisible()
  await shot(page, 'touch')
})

test('with less and less friction the part drops on the way, and then is not lifted at all', async ({ page }) => {
  test.setTimeout(120_000)   // just under 60 s on a slow CI runner before the search for a proposal took longer
  await open(page)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await page.locator('[data-take-proposal]').tap({ timeout: 30_000 })
  await expect(page.locator('[data-many-count]')).toHaveText('All 11 say yes', { timeout: 30_000 })
  const row = page.locator('[data-machine-number^="f_friction."]'), friction = row.getByRole('textbox'), says = page.locator('[data-cycle-says]')
  await page.locator('[data-cycle-press]').tap()
  // The cycle stays on while the number is changed, and what is only tried is not called measured.
  for (const [mu, words] of [['0.09', 'The part drops here.'], ['0.05', 'The part is not lifted: its weight alone']]) {
    await friction.fill(mu)
    await friction.press('Enter')
    await expect(says).toContainText(words, { timeout: 30_000 })
    await expect(page.locator('[data-cycle="held"]')).toBeVisible({ timeout: 15_000 })
    await shot(page, `friction-${mu}`)
  }
  await expect(row.getByRole('button')).toHaveText('Provisional')
  await tapAnswer(page, 'a_stays_held')
  await expect(page.locator('[data-many-why]')).toContainText('its weight alone is too much')
  await friction.fill('0.3')
  await friction.press('Enter')
  await expect(page.locator('[data-many-count]')).toHaveText('All 11 say yes', { timeout: 30_000 })
  await expect(page.locator('[data-many-why]')).toContainText('friction is 0.3 now')
})
