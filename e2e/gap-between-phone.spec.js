import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'
import { openPropertiesGroups } from './propertiesGroups.js'
import { closeAnswers, statusOf, tapAnswer } from './manyBar.js'

/** How much room there is between two things, a check that an added tool answers, asked with a finger (ADR-262). */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }
const count = page => page.locator('[data-many-count]')
const GAP = 'a_gap_bench_robot_pedestal'

async function openCell(page) {
  await openPropertiesGroups(page)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(count(page)).toHaveText(/say yes/, { timeout: 60_000 })
}

/** Choose the other thing for the robot's pedestal, in its Properties. */
async function askForRoom(page) {
  await page.locator('[data-many-bar]').getByRole('button', { name: /close/i }).first().tap()
  await store(page, "s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Pedestal').id)")
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  const choose = page.getByLabel('The other box')
  await choose.scrollIntoViewIfNeeded()
  await shot(page, 'choose')
  await choose.selectOption({ label: 'Bench' })
  return page.locator('[data-sensing-row="gap_between:Bench"]')
}

/** Properties lies over the button on a phone. */
async function tryTogether(page) {
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.locator('[data-try-together]').first().tap()
}

test('a thing, the other thing and a number: one more answer, counted, and what to change gives the room', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = [], loaded = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => { if (/rapier/i.test(r.url())) loaded.push(r.url()) })
  await openCell(page)
  expect(loaded, 'nobody who does not ask loads the tool').toEqual([])

  const row = await askForRoom(page)
  await expect(row).toContainText('cannot tell yet')
  await expect(row).toContainText('how much room there has to be')
  await row.getByLabel('room needed between them (mm)').fill('235')
  await row.getByLabel('room needed between them (mm)').press('Enter')
  await expect(row).toContainText('220 mm between them, 235 mm needed', { timeout: 60_000 })
  await expect(row).toContainText('measured by Rapier')
  await expect(page.getByLabel('The other box').locator('option', { hasText: 'Bench' }), 'it is asked once').toHaveCount(0)
  await row.scrollIntoViewIfNeeded()
  await shot(page, 'asked')

  await tryTogether(page)
  await expect(count(page)).toHaveText(/of 12 say yes/, { timeout: 60_000 })
  await tapAnswer(page, GAP)
  await expect(page.locator(`[data-many-answer="${GAP}"]`).or(page.locator('[data-many-why]')).first()).toBeVisible()
  await expect(page.locator('[data-many-why]')).toContainText('220 mm between them, 235 mm needed')
  await shot(page, 'why')
  await page.locator('[data-why-close]').tap()
  await expect(page.locator(`[data-many-answer="${GAP}"]`)).toContainText('220 mm')
  await shot(page, 'answer')
  await closeAnswers(page)
  await expect(page.locator('[data-take-proposal]')).toBeVisible({ timeout: 90_000 })
  await shot(page, 'proposal')
  await page.locator('[data-take-proposal]').tap()
  await expect(count(page)).toHaveText('All 12 say yes', { timeout: 60_000 })
  await expect(page.getByLabel('The v_robot_distance to try')).toHaveValue('666')
  await shot(page, 'yes')
  expect(errors).toEqual([])
})

test('where the tool does not come, the document opens and only its check cannot tell', async ({ page }) => {
  test.setTimeout(120_000)
  await page.route(/proof-rapier|rapier3d/i, route => route.abort())
  await openCell(page)
  const row = await askForRoom(page)
  await row.getByLabel('room needed between them (mm)').fill('235')
  await row.getByLabel('room needed between them (mm)').press('Enter')
  await expect(row).toContainText('could not be loaded', { timeout: 60_000 })
  await shot(page, 'no-tool')
  await tryTogether(page)
  await expect(count(page)).toHaveText(/of 11 say yes/, { timeout: 60_000 })
  await expect.poll(() => store(page, statusOf(GAP)), { timeout: 60_000 }).toBe('blocked')
})
