import { test, expect } from '@playwright/test'
import { openPropertiesGroups } from './propertiesGroups.js'
import { store } from './uiStore.js'
import { pick } from './lookPlaces.js'

/** From a check that waits for a value to its answer, and on to the decision (ADR-209), with a finger. */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

const statuses = (page) => store(page, 'return (s.context.trial?.checks ?? []).map(c => c.status)')
/** What must stay as it was while a value is only tried. */
const recorded = (page) => store(page, 'return JSON.stringify([s.context.checks, s.context.discovery, s.undoEnabled])')

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_simple')")
  await expect.poll(() => store(page, 'return s.outlinerItems.some(i => i.name === "Workpiece")')).toBe(true)
}

test('one press answers, the green range is where the answer changes, and closing leaves nothing', async ({ page }) => {
  await boot(page)
  const before = await recorded(page)
  const start = page.locator('[data-checks-hud] [data-try-value]')
  for (let round = 0; round < 2; round++) {
    await expect(start).toBeInViewport()
    await start.tap()
    await expect.poll(() => statuses(page)).toEqual(['pass'])
    await expect(page.locator('[data-trial-check="pass"]')).toBeInViewport()
    await expect(page.locator('[data-ask-for-decision]')).toBeInViewport()

    // A name in the answer shows its thing in 3D, and the bar stays (yuki, 2026-12-26).
    await page.locator('[data-show-tried="workpiece"]').tap()
    await expect.poll(() => page.evaluate(() => window.__easyExtrude.selectionState().activeName)).toBe('Workpiece')
    await expect(page.locator('[data-trial-check="pass"]')).toBeInViewport()

    const [from, to] = (await page.locator('[data-trial-yes]').getAttribute('data-trial-yes')).split('-').map(Number)
    await expect(page.locator('[data-trial-yes-range]')).toContainText(`${from}–${to} mm`)
    const slider = page.getByLabel('Slide the distance')
    for (const [value, status] of [[from - 1, 'fail'], [from, 'pass'], [to, 'pass'], [to + 1, 'fail']]) {
      await slider.fill(String(value))
      await expect.poll(() => statuses(page)).toEqual([status])
    }
    await expect(page.locator('[data-trial-check="fail"]')).toContainText('pixels across it')
    await page.getByLabel('The distance to try').fill('300')
    await expect(slider).toHaveValue('300')
    if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOT + '-bar.png' }) }

    await page.locator('[data-trial-bar]').getByRole('button', { name: 'Close' }).tap()
    await expect(page.locator('[data-trial-bar]')).toHaveCount(0)
    expect(await store(page, 'return s.context.trial')).toBe(null)
    expect(await recorded(page)).toBe(before)
  }
})

test('Ask for a decision asks who, once, and lands on the value on the Floor tab', async ({ page }) => {
  await boot(page)
  await page.locator('[data-checks-hud] [data-try-value]').tap()
  await page.getByLabel('Slide the distance').fill('450')
  await page.locator('[data-ask-for-decision]').tap()
  await page.locator('[data-trial-who]').getByRole('button', { name: 'vision_engineer' }).tap()
  const value = page.locator('[data-floor-contents] input').first()
  await expect(value).toHaveValue('450')
  await expect(value).toBeInViewport()
  await expect(page.locator('[data-trial-bar]')).toHaveCount(0)
  await expect.poll(() => store(page, 'return s.context.trial?.nominal ?? null')).toBe(450)
  if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOT + '-floor.png' }) }

  // Raised already: the second time nobody is asked who.
  await store(page, 's.callbacks.onContextExit()')
  await page.locator('[data-checks-hud] [data-try-value]').tap()
  await page.getByLabel('Slide the distance').fill('500')
  await page.locator('[data-ask-for-decision]').tap()
  await expect(value).toHaveValue('500')
  expect(await store(page, 'return s.context.agendaRows.length')).toBe(1)
})

test('Properties offers it beside "cannot tell yet"; the drawer clears, and a drawer over the bar folds it', async ({ page }) => {
  await openPropertiesGroups(page)
  await boot(page)
  await pick(page, 'Workpiece')
  if (!await store(page, 'return s.nPanelVisible')) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.locator('[data-sensing-row^="camera_sees:"] [data-try-value]').tap()
  await expect(page.getByLabel('Slide the distance')).toBeInViewport()
  expect(await store(page, 'return s.nPanelVisible')).toBe(false)
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect(page.getByLabel('Slide the distance')).toHaveCount(0)
  await expect(page.locator('[data-trial-bar]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect(page.getByLabel('Slide the distance')).toBeInViewport()
})
