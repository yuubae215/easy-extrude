import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/** The guided story covers nothing, stands still and speaks the real screen's words (Issue 611). */
test.use({ viewport: { width: 1760, height: 769 } })

test('from the first step to the last: Next never moves, the 3D view is free, and closing gives the panels back', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onContextDemoClick')).toBe(true)
  const list = page.getByText('Scene Collection', { exact: true })
  await expect(list).toBeVisible()
  const dockBottom = () => page.evaluate(() => {
    let el = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent === 'Scene Collection')
    while (getComputedStyle(el).position !== 'fixed') el = el.parentElement
    return el.getBoundingClientRect().bottom
  })
  const before = await dockBottom()

  await store(page, 's.callbacks.onContextDemoClick()')
  await expect(page.locator('[data-story-panel]')).toBeVisible()
  const next = page.getByRole('button', { name: 'Next →' })
  const at = await next.boundingBox()
  for (let step = 1; step <= 6; step++) {
    await expect(page.locator('[data-story-panel]')).toContainText(`${step}/6`)
    // Not to the last digit: beside a third item the browser lays it out 1/64 px away, which nobody sees.
    const now = await next.boundingBox()
    for (const side of ['x', 'y', 'width', 'height']) expect(Math.abs(now[side] - at[side]), `Next at step ${step}: ${side}`).toBeLessThan(0.5)
    expect((await page.locator('[data-story-panel]').boundingBox()).y).toBeGreaterThan(769 / 2)
    // The words fit without scrolling, and no name of the code is among them.
    expect(await page.locator('[data-story-words]').evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0)
    await expect(page.locator('[data-story-panel]')).not.toContainText(/footprint_within|OpenQuestion|layout\/1|\[2700/)
    await expect(page.getByText(/No checks yet|Not checked yet/).filter({ visible: true })).toHaveCount(0)
    if (process.env.SHOT) { await page.waitForTimeout(1200); await page.screenshot({ path: `${process.env.SHOT}-story${step}.png` }) }
    if (step === 4) { await expect(next).toBeDisabled(); await page.getByRole('button', { name: /^Approve & settle/ }).click(); await expect(next).toBeEnabled() }
    if (step < 6) await next.click()
  }
  await expect(page.locator('[data-story-tabs] button')).toHaveText([/^Overview/, /^Questions/, /^Floor/, /^Why/, /^Checks/])

  await page.getByRole('button', { name: 'Close the guided story' }).click()
  await expect(page.locator('[data-story-panel]')).toHaveCount(0)
  expect(await dockBottom()).toBe(before)
})

test('the project that was open goes with its scene: no check of it is left during the story or after it (Issue 617)', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1'); localStorage.setItem('ee_tour', 'dismissed') } catch { /* denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onContextDemoClick')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_robotics')")
  await expect.poll(() => store(page, 'return s.context.checks?.length ?? 0')).toBeGreaterThan(0)
  await store(page, 's.callbacks.onContextDemoClick()')
  await expect(page.locator('[data-story-panel]')).toBeVisible()
  expect(await store(page, 'return s.context.checks?.length ?? 0')).toBe(0)
  await page.getByRole('button', { name: 'Close the guided story' }).click()
  await expect(page.locator('[data-checks-hud]')).toContainText('Not checked yet')
  await expect(page.locator('[data-checks-hud]')).not.toContainText(/fail|pass|clear/i)
})
