import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/** On a wide screen the values tried together stand side by side, and leave no empty half on either side. */
test.use({ viewport: { width: 1760, height: 769 } })

test('the bar uses the width of a wide screen, and an answer moves none of it', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-wide.png` })

  const knobs = () => page.locator('[data-knob]').evaluateAll(all => all.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top)] }))
  const stood = await knobs()
  expect(Math.max(...stood.map(k => k[1])) - Math.min(...stood.map(k => k[0])), 'most of the width').toBeGreaterThan(1760 * 0.75)
  expect(new Set(stood.map(k => k[0])).size, 'in columns').toBeGreaterThan(1)

  await page.locator('[data-take-proposal]').click()
  await expect(page.locator('[data-many-count]')).toHaveText('All 11 say yes', { timeout: 30_000 })
  expect(await knobs()).toEqual(stood)
})
