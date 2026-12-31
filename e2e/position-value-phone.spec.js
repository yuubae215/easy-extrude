import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { openPropertiesGroups } from './propertiesGroups.js'
import { closeAnswers } from './manyBar.js'

/**
 * From an empty project to values that move the 3D view and its answers, on the screen alone
 * (ADR-238): a number of a position becomes a value to decide, on a phone.
 */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }
const press = (page, name) => page.getByRole('button', { name, exact: true }).last().tap()
const camera = page => store(page, "const p = s.outlinerItems.find(i => i.name === 'camera'); return p?.id ?? null")

async function openEmpty(page) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await page.getByRole('button', { name: /^Empty project/ }).tap()
  return errors
}

test('the height of a camera becomes a value: it stays, is tried, moves the answer, and is decided', async ({ page }) => {
  const errors = await openEmpty(page)
  await press(page, 'Add')
  await page.getByText('Camera', { exact: true }).last().tap()
  await page.locator('[data-checks-hud]').getByRole('button', { name: 'Add a check' }).tap()
  await page.locator('[data-check-part-picker]').getByRole('button', { name: 'Cube' }).tap()
  await page.locator('[data-sensing-row] button').first().tap()
  await expect(page.locator('[data-try-together]')).toHaveCount(0)

  await store(page, `s.callbacks.outlinerOnSelect('${await camera(page)}')`)
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  const height = await store(page, 'return s.nPanelData.pos.z')
  await page.locator('[data-decide="position"]').tap()
  const form = page.locator('[data-decide-form]')
  await form.getByRole('button', { name: 'Z', exact: true }).tap()
  await expect(form.getByLabel('Name')).toHaveValue('v_camera_z')
  await form.getByLabel('From (mm)').fill('100')
  await form.getByLabel('To (mm)').fill('200')
  await expect(form.getByRole('status')).toContainText('outside 100 to 200')
  await form.getByLabel('To (mm)').fill('1500')
  await shot(page, 'form')
  await form.locator('[data-decide-add]').tap()
  const row = page.locator('[data-decided="position:z"]')
  await expect(row).toContainText('decided by v_camera_z')
  expect(await store(page, 'return s.nPanelData.pos.z')).toBeCloseTo(height, 6)
  await shot(page, 'linked')

  await page.locator('[data-try-together]').first().tap()
  const bar = page.locator('[data-many-bar]')
  await expect(bar).toContainText('All 1 say yes')
  await page.getByLabel('The v_camera_z to try').fill('130')
  await page.getByLabel('The v_camera_z to try').press('Enter')
  await expect(bar).toContainText('0 of 1')
  await expect(bar.locator('[data-take-proposal]')).toBeVisible()
  await shot(page, 'no')
  await bar.locator('[data-take-proposal]').tap()
  await expect(bar).toContainText('All 1 say yes')
  await shot(page, 'yes')
  await bar.getByRole('button', { name: /close/i }).tap()

  // Moved aside by hand, it keeps its value; let go, the number is typed again; one undo each.
  const id = await camera(page)
  await store(page, `s.callbacks.outlinerOnSelect('${id}')`)
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  const x = page.locator('[data-section-title^="Location"] input').first()
  await x.fill('20')
  await x.press('Enter')
  await expect.poll(() => store(page, 'return s.nPanelData.pos.x')).toBe(20)
  await expect(row).toBeVisible()
  // Lifted, it says why it does not go.
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  for (const key of ['g', 'z', '9', '0', 'Enter']) await page.keyboard.press(key)
  await expect(page.getByText(/Z of "camera" stays where v_camera_z puts it/)).toBeVisible()
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect.poll(() => store(page, 'return s.nPanelData.pos.z')).toBeCloseTo(height, 6)
  await row.getByRole('button', { name: 'Let go' }).tap()
  await expect(row).toHaveCount(0)
  expect(await store(page, 'return s.nPanelData.pos.z')).toBeCloseTo(height, 6)
  await page.getByRole('button', { name: 'Undo' }).first().tap()
  await expect(row).toBeVisible()
  expect(errors).toEqual([])
})

test('requirements written before anything is in the file can be tried, and then tied to a thing', async ({ page }) => {
  const errors = await openEmpty(page)
  await press(page, 'More actions')
  await press(page, 'Start')
  await press(page, 'Guided intake (wizard)')
  const pick = id => page.locator(`[data-guided-example="${id}"]`).tap()
  await pick('robot_engineer'); await press(page, '+ Add Actor'); await press(page, 'Next →')
  for (const v of ['v_camera_distance', 'v_robot_base_x']) { await pick(v); await press(page, '+ Add Variable') }
  await press(page, 'Next →')
  for (const r of ['r_camera_detail', 'r_cycle_time']) { await pick(r); await press(page, '+ Add Requirement') }
  await press(page, 'Review →')
  await press(page, '✓ Finish')

  const bar = page.locator('[data-many-bar]')
  await page.locator('[data-try-together]').tap()
  await expect(bar.locator('[data-take-proposal]')).toBeVisible()
  await bar.getByRole('button', { name: /close/i }).tap()

  await press(page, 'Add')
  await page.getByText('Camera', { exact: true }).last().tap()
  await store(page, `s.callbacks.outlinerOnSelect('${await camera(page)}')`)
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  // It is put 1200 mm up, and the example's range ends at 1000.
  const typed = page.locator('[data-section-title^="Location"] input').nth(2)
  await typed.fill('700')
  await typed.press('Enter')
  await expect.poll(() => store(page, 'return s.nPanelData.pos.z')).toBe(700)
  await page.locator('[data-decide="position"]').tap()
  const form = page.locator('[data-decide-form]')
  await form.getByRole('button', { name: 'Z', exact: true }).tap()
  await form.getByTestId('decide-value').selectOption('v_camera_distance')
  await form.getByLabel(/^The value is 0 where Z is/).fill('100')
  await form.locator('[data-decide-add]').tap()
  await expect(page.locator('[data-decided="position:z"]')).toContainText('decided by v_camera_distance + 100')

  await page.locator('[data-try-together]').first().tap()
  await bar.locator('[data-take-proposal]').tap()
  await expect(bar).toContainText('All 2 say yes')
  await shot(page, 'tied')
  expect(errors).toEqual([])
})

test('where a robot stands becomes a value: too far away it cannot reach the part, and a nearer place is proposed', async ({ page }) => {
  const errors = await openEmpty(page)
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Cube').id)")
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  const x = page.locator('[data-section-title^="Location"] input').first()
  await x.fill('450')
  await x.press('Enter')
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await press(page, 'Add')
  await page.getByText('UR5e (6-axis)', { exact: true }).last().tap()
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Cube').id)")
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.getByRole('button', { name: /reach it\?$/ }).tap()
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'robot_base').id)")
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  // It is put down 2 m aside and 2 m away.
  const y = page.locator('[data-section-title^="Location"] input').nth(1)
  await y.fill('0')
  await y.press('Enter')
  await expect.poll(() => store(page, 'return s.nPanelData.pos.y')).toBe(0)
  await page.locator('[data-decide="position"]').tap()
  const form = page.locator('[data-decide-form]')
  await form.getByRole('button', { name: 'X', exact: true }).tap()
  await form.getByLabel('From (mm)').fill('-2500')
  await form.getByLabel('To (mm)').fill('200')
  await form.locator('[data-decide-add]').tap()
  await page.locator('[data-try-together]').first().tap()
  const bar = page.locator('[data-many-bar]')
  await expect(bar).toContainText('0 of 1')
  await expect(bar.locator('[data-take-proposal]')).toBeVisible()
  await bar.locator('[data-answer-group="Arm"]').tap()
  await bar.getByRole('button', { name: /arm reaches/ }).tap()
  await expect(bar.locator('[data-many-words]')).toContainText(/Can.*UR\d+e?.*reach.*Cube.*too far: it is \d+ mm from the base and the arm gets there once it is \d+ mm nearer/)
  await shot(page, 'robot-far')
  await closeAnswers(page)
  await bar.locator('[data-take-proposal]').tap()
  await expect(bar).toContainText('All 1 say yes')
  await shot(page, 'robot-taken')
  expect(errors).toEqual([])
})
