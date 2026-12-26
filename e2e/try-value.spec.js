import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/** The try bar on a wide layout, and what closes it (ADR-209). Phone half: `try-value-phone.spec.js`. */
const bar = (page) => page.locator('[data-trial-bar]')

async function openBar(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
  await expect.poll(() => store(page, 'return s.outlinerItems.some(i => i.name === "Workpiece")')).toBe(true)
  await page.locator('[data-checks-hud] [data-try-value]').click()
  await expect(bar(page)).toBeVisible()
}

test('a changed check changes the open bar, and Undo brings its range back', async ({ page }) => {
  await openBar(page)
  const range = page.locator('[data-trial-yes-range]')
  const first = await range.textContent()
  if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOT + '-wide.png' }) }
  await store(page, "s.callbacks.onSetCheckValue(s.context.checks[0].ref, 'minPixels', 1000000)")
  await expect(range).toHaveText('No distance in 100–1000 mm gives “yes”.')
  await expect(page.locator('[data-trial-check="fail"]')).toBeVisible()
  await page.locator('#canvas-container canvas').click({ position: { x: 700, y: 120 } })
  await page.keyboard.press('Control+z')
  await expect(range).toHaveText(first)
})

test('the requirements panel and another file each take the bar away with its drawing', async ({ page }) => {
  await openBar(page)
  await store(page, 's.callbacks.onContextNegotiate()')
  await expect(bar(page)).toHaveCount(0)
  expect(await store(page, 'return [s.context.active, s.context.trial]')).toEqual([true, null])
  await page.locator('[data-checks-hud] [data-try-value]').click()
  await expect(bar(page)).toBeVisible()
  expect(await store(page, 'return s.context.active')).toBe(false)
  await store(page, "s.callbacks.onSelectTemplate('cell_robotics')")
  await expect(bar(page)).toHaveCount(0)
  expect(await store(page, 'return [s.context.valueBar, s.context.trial]')).toEqual([null, null])
})
