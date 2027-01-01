import { test, expect, devices } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { store } from './uiStore.js'

/** Decide on the values found together, in the bar they were found in, with a finger (ADR-219). */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

test('a proposal is taken and decided on with a reason; the values before are kept, and one undo takes it all back', async ({ page }) => {
  test.setTimeout(120_000)   // just under 60 s on a slow CI runner before the search for a proposal took longer
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")

  const bar = page.locator('[data-many-bar]'), count = page.locator('[data-many-count]')
  const open = page.locator('[data-decide-open]'), now = page.locator('[data-decide-now]'), says = page.locator('[data-decide-says]')
  const places = () => page.evaluate(() => ['[data-many-words]', '[data-keep-values]', '[data-decide-open]', '[data-many-answers]', '[data-knob]'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)] }))
  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await expect(bar).toContainText('not decided')
  const stood = await places()

  // What would be given up is named before it is decided.
  await open.tap()
  await page.locator('[data-decide-who]').getByRole('button', { name: 'robot_engineer' }).tap()
  await expect(says).toContainText('Says no: cycle time, can pick up, can put down, can carry, stays in hand, joints keep up · by robot_engineer')
  await expect(says).toBeInViewport()
  await expect(now).toBeDisabled()
  expect(await places()).toEqual(stood)
  await shot(page, 'no')
  await page.locator('[data-why-close]').tap()

  await page.locator('[data-take-proposal]').tap()
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  await open.tap()
  await page.locator('[data-decide-who]').getByRole('button', { name: 'robot_engineer' }).tap()
  await expect(says).toContainText('Every answer is yes')
  await page.getByLabel('Why these values?').fill('The jaw clears the tray and the part its wall')
  await page.locator('[data-approval-condition]').fill('Until the part is measured')
  await shot(page, 'why')
  await now.tap()

  // The bar stays, on what is now decided; the values before are a set beside it.
  await expect(open).toHaveText('Decided', { timeout: 30_000 })
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  await expect(page.locator('[data-value-set="A"]')).toContainText('5 / 11')
  expect(await places()).toEqual(stood)
  await expect.poll(() => store(page, 'return s.context.checks.every(c => c.status === "pass")')).toBe(true)
  // What was decided is on this page only: the file that keeps it is one press away.
  const saved = page.waitForEvent('download')
  await page.locator('[data-save-decided]').tap()
  const file = JSON.parse(readFileSync(await (await saved).path(), 'utf8'))
  expect(file.decisions.find(d => d.nominals?.v_opening === 128)).toMatchObject({ status: 'agreed', rationale: 'The jaw clears the tray and the part its wall', decidedBy: ['robot_engineer'] })
  expect(file.approvals).toMatchObject([{ of: { kind: 'decision' }, by: 'robot_engineer', values: { v_opening: 128 }, condition: 'Until the part is measured' }])
  expect(file.approvals[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/)
  expect(file.valueSets).toHaveLength(1)
  await shot(page, 'decided')
  await page.locator('[data-value-set="A"]').tap()
  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await expect(page.getByLabel('A note on A')).toHaveValue('Before deciding')
  await expect(open).toHaveText('Decide')

  await page.getByRole('button', { name: 'Undo' }).first().tap()
  await expect(page.locator('[data-value-set="A"]')).toHaveCount(0)
  await expect(bar).toContainText('not decided')
  await expect.poll(() => store(page, 'return s.context.checks.filter(c => c.status === "fail").length')).toBe(3)
  expect(errors).toEqual([])
})
