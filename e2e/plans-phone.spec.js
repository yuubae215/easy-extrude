import { test, expect, devices } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { store } from './uiStore.js'

/** Several plans that pass, compared with a finger, and the order they are listed in (ADR-273). */
test.use({ ...devices['Pixel 5'] })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

test('plans are found, listed in three orders, tried and decided on; the order is asked about, kept in the file and taken back by one undo', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")

  const count = page.locator('[data-many-count]'), words = page.locator('[data-many-words]'), plans = page.locator('[data-plan]')
  const order = name => page.locator(`[data-plan-order="${name}"]`), numbers = name => page.locator(`[data-plan-number="${name}"]`).allTextContents()
  const places = () => page.evaluate(() => ['[data-many-words]', '[data-keep-values]', '[data-plans-open]', '[data-decide-open]', '[data-many-answers]'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)] }))
  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await expect(page.locator('[data-take-proposal]')).toBeVisible({ timeout: 60_000 })
  const proposed = await store(page, 'return JSON.stringify(s.context.valueBar.proposal.values)'), stood = await places()
  await shot(page, 'before')

  await page.locator('[data-plans-open]').tap()
  await expect(words).toContainText('Looking for plans')
  await expect(page.locator('[data-knob]')).toHaveCount(0)
  await expect.poll(() => plans.count(), { timeout: 120_000 }).toBeGreaterThanOrEqual(3)
  expect(await places()).toEqual(stood)
  expect(await page.locator('[data-plans]').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true)
  // Three of them are compared without scrolling, and an order is read whole.
  expect(await page.locator('[data-plans]').evaluate(e => { const box = e.parentElement.getBoundingClientRect(); return [...e.querySelectorAll('[data-plan]')].filter(p => p.getBoundingClientRect().bottom <= box.bottom + 1).length })).toBeGreaterThanOrEqual(3)
  expect(await page.locator('[data-plan-order]').evaluateAll(all => all.every(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight))).toBe(true)

  // Fewest changes first, as long as nobody has said another order: the first is what is proposed without the list.
  await expect(order('few')).toHaveAttribute('aria-pressed', 'true')
  await plans.first().tap()
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  expect(await store(page, 'return JSON.stringify(s.context.valueBar.values)')).toBe(proposed)
  await expect(page.locator('[data-plan-says]')).toContainText('v_opening 124 → 128 mm')
  await expect(page.locator('[data-plan-says]')).toContainText('No room')
  await shot(page, 'few')

  // Another order: the same plans, the fastest on top, the values in the bar where they were.
  const before = await store(page, 'return s.context.valueBar.plans.list.length')
  await order('fast').tap()
  await expect(order('fast')).toHaveAttribute('aria-pressed', 'true')
  const seconds = (await numbers('fast')).map(parseFloat)
  expect(seconds).toEqual(seconds.toSorted((a, b) => a - b))
  expect(seconds.length).toBeGreaterThanOrEqual(before)
  expect(await store(page, 'return JSON.stringify(s.context.valueBar.values)')).toBe(proposed)
  await expect(count).toHaveText('All 11 say yes')
  await order('few').tap()
  await expect(order('few')).toHaveAttribute('aria-pressed', 'true')

  // The fastest is decided on while the fewest changes come first: it is asked whether to list them so from now on.
  const fastest = plans.filter({ hasText: `${Math.min(...seconds).toFixed(2)} s` }).first()
  await fastest.tap()
  await expect(fastest).toHaveAttribute('aria-pressed', 'true')
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  await shot(page, 'fast')
  await page.locator('[data-decide-open]').tap()
  await page.locator('[data-decide-who]').getByRole('button', { name: 'robot_engineer' }).tap()
  await page.getByLabel('Why these values?').fill('The line waits for this cell')
  await page.locator('[data-decide-now]').tap()
  await expect(page.locator('[data-asks-order="fast"]')).toContainText('You decided on the fastest one. List plans by “Fastest” from now on?', { timeout: 30_000 })
  expect(await places()).toEqual(stood)
  await shot(page, 'asks')
  expect(await store(page, 'return s.context.valueBar.order')).toBe('few')
  await page.locator('[data-keep-order="yes"]').tap()
  await expect.poll(() => store(page, 'return s.context.valueBar.order')).toBe('fast')

  const saved = page.waitForEvent('download')
  await page.locator('[data-save-decided]').tap()
  expect(JSON.parse(readFileSync(await (await saved).path(), 'utf8')).planOrder).toBe('fast')
  await page.getByRole('button', { name: 'Undo' }).first().tap()
  await expect.poll(() => store(page, 'return s.context.valueBar.order')).toBe('few')
  await expect(page.locator('[data-decide-open]')).toHaveText('Decided')

  // A value moved by hand: the plans were about others.
  await page.locator('[data-plans-open]').tap()
  await expect(words).toContainText('Looking for plans')
  await page.locator('[data-plans-open]').tap()
  await page.getByLabel('The v_robot_distance to try').fill('670')
  expect(await store(page, 'return s.context.valueBar.plans')).toBe(null)
  expect(errors).toEqual([])
})
