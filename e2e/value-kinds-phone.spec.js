import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { openPropertiesGroups } from './propertiesGroups.js'

/**
 * What a value can say besides where a thing stands, from an empty project on a phone: what is
 * fastened goes along (ADR-239), a size and a number of a check (ADR-240), an angle (ADR-241).
 */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }
const press = (page, name) => page.getByRole('button', { name, exact: true }).last().tap()
const idOf = (page, name) => store(page, `return s.outlinerItems.find(i => i.name === '${name}')?.id ?? null`)
const bar = page => page.locator('[data-many-bar]')

async function openEmpty(page) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await page.getByRole('button', { name: /^Empty project/ }).tap()
  return errors
}
async function add(page, what) {
  if (await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await press(page, 'Add')
  await page.getByText(what, { exact: true }).last().tap()
}
async function look(page, name) {
  await store(page, `s.callbacks.outlinerOnSelect('${await idOf(page, name)}')`)
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
}
async function typeAt(page, axis, value) {
  const field = page.locator('[data-section-title^="Location"] input').nth(axis)
  await field.fill(String(value))
  await field.press('Enter')
}
const range = async (form, from, to) => { await form.getByLabel(/^From/).fill(String(from)); await form.getByLabel(/^To/).fill(String(to)) }
const tryValue = async (page, name, value) => { const f = page.getByLabel(`The ${name} to try`); await f.fill(String(value)); await f.press('Enter') }
const centreZ = page => store(page, 'return s.nPanelData.centroid.z')

test('a stand grows by a value, stands on the floor, and what is fastened to it rises', async ({ page }) => {
  const errors = await openEmpty(page)
  await add(page, 'Box')
  const lid = await store(page, "return s.outlinerItems.filter(i => /^Cube|^Box/.test(i.name)).map(i => i.name)")
  expect(lid).toHaveLength(2)
  const [stand, top] = lid
  await look(page, top)
  for (const [axis, value] of [[0, 0], [1, 0], [2, 150]]) await typeAt(page, axis, value)
  await look(page, stand)
  const was = await centreZ(page)
  // Fasten the lid to the stand, in the graph of the left drawer.
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await page.getByRole('group', { name: 'Show the scene as' }).getByRole('button', { name: 'Graph' }).tap()
  const strip = page.locator('[data-graph-strip]')
  // The lid stands on the stand already, so both are in the picture and not among the loose ones (ADR-225).
  const node = name => page.locator('[data-scene-graph]').getByRole('button', { name, exact: true })
  await node(top).tap()
  await page.getByRole('button', { name: 'Connect to…' }).tap()
  await node(stand).tap()
  await shot(page, 'k-link')
  await page.getByText('Fixed · Fastened').tap()
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()

  await look(page, stand)
  await page.locator('[data-decide="size"]').tap()
  const form = page.locator('[data-decide-form]')
  await form.getByRole('button', { name: 'H', exact: true }).tap()
  await expect(form.locator('[data-stays="low"]')).toHaveAttribute('aria-pressed', 'true')
  await range(form, 50, 400)
  await expect(form).toContainText(`${top} is fastened to it and goes along`)
  await shot(page, 'k-size-form')
  await form.locator('[data-decide-add]').tap()
  await expect(page.locator('[data-decided="size:z"]')).toContainText('decided by v_cube_height')
  await expect(page.locator('[data-decided="position:z"]')).toContainText('follows its size')
  expect(await centreZ(page)).toBeCloseTo(was, 6)
  await shot(page, 'k-size-tied')
  await page.locator('[data-try-together]').first().tap()
  await tryValue(page, 'v_cube_height', 300)
  await shot(page, 'k-size-tried')
  // Decided, both stand where they were shown.
  await bar(page).getByRole('button', { name: 'Decide', exact: true }).tap()
  await bar(page).getByPlaceholder('Why these values?').fill('The robot reaches better.')
  await bar(page).getByRole('button', { name: 'Decide', exact: true }).first().tap()
  await look(page, top)
  await expect.poll(() => centreZ(page)).toBeCloseTo(350, 3)
  await expect(page.locator('[data-decide="size"]')).toBeVisible()
  await shot(page, 'k-size-decided')
  expect(errors).toEqual([])
})

test('how deep the fingers hold becomes a value, and is searched for', async ({ page }) => {
  const errors = await openEmpty(page)
  await add(page, 'UR5e (6-axis)')
  await look(page, 'Cube')
  await page.getByRole('button', { name: /^\+ Can the hand of/ }).tap()
  const row = page.locator('[data-sensing-row^="hand_fits"]')
  await shot(page, 'k-grip')
  await row.getByLabel(/grip depth/).fill('20')
  await row.getByLabel(/grip depth/).press('Enter')
  await row.locator('[data-decide="gripDepth"]').tap()
  await range(row, 5, 60)
  await shot(page, 'k-grip-form')
  await row.locator('[data-decide-add]').tap()
  await expect(row.locator('[data-decided="gripDepth"]')).toContainText('decided by v_cube_grip_depth')
  await shot(page, 'k-grip-tied')
  // Alone it can be tried already: a check asks with it.
  await row.locator('[data-try-together]').tap()
  await expect(bar(page)).toContainText('0 of 1')
  await bar(page).getByRole('button', { name: /close/i }).tap()

  // The hand opens 85 mm and the box is 100 wide: with its depth a value too, the two are searched together.
  await look(page, 'Cube')
  await page.locator('[data-decide="size"]').tap()
  const form = page.locator('[data-decide-form]')
  await form.getByRole('button', { name: 'D', exact: true }).tap()
  await range(form, 40, 120)
  await form.locator('[data-decide-add]').tap()
  await expect(page.locator('[data-decided="size:y"]')).toBeVisible()
  await page.locator('[data-try-together]').first().tap()
  await expect(bar(page).locator('[data-take-proposal]')).toBeVisible()
  await shot(page, 'k-grip-tried')
  await bar(page).locator('[data-take-proposal]').tap()
  await expect(bar(page)).toContainText('All 1 say yes')
  await shot(page, 'k-grip-taken')
  expect(errors).toEqual([])
})

test('the angle of a camera becomes a value: turned away it does not see, and a nearer angle is proposed', async ({ page }) => {
  const errors = await openEmpty(page)
  await add(page, 'Camera')
  await page.locator('[data-checks-hud]').getByRole('button', { name: 'Add a check' }).tap()
  await page.locator('[data-check-part-picker]').getByRole('button', { name: 'Cube' }).tap()
  await page.locator('[data-sensing-row] button').first().tap()
  await look(page, 'camera')
  const faces = await store(page, 'return s.nPanelData.eulerDeg')
  await page.locator('[data-decide="turn"]').tap()
  const form = page.locator('[data-decide-form]')
  await form.getByRole('button', { name: 'X', exact: true }).tap()
  await range(form, -60, 60)
  await shot(page, 'k-turn-form')
  await form.locator('[data-decide-add]').tap()
  await expect(page.locator('[data-decided="turn:0"]')).toContainText('turned about its own X by v_camera_turn_x, 0° now')
  const now = await store(page, 'return s.nPanelData.eulerDeg')
  for (const a of ['x', 'y', 'z']) expect(now[a]).toBeCloseTo(faces[a], 6)
  await shot(page, 'k-turn-tied')
  await page.locator('[data-try-together]').first().tap()
  await expect(bar(page)).toContainText('All 1 say yes')
  await tryValue(page, 'v_camera_turn_x', 45)
  await expect(bar(page)).toContainText('0 of 1')
  await expect(bar(page).locator('[data-take-proposal]')).toBeVisible()
  await shot(page, 'k-turn-tried')
  await bar(page).locator('[data-take-proposal]').tap()
  await expect(bar(page)).toContainText('All 1 say yes')
  await shot(page, 'k-turn-taken')
  expect(errors).toEqual([])
})
