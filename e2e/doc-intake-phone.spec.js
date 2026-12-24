import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * Document intake is a bottom sheet on a phone, in the requirements panel's place
 * and with its three heights (ADR-202, #492). It used to cover the 3D view whole.
 *
 * Misses: the phone's own keyboard over the form, and how the drag feels.
 */
const { viewport: _viewport, ...phone } = devices['Pixel 5']
test.use({ ...phone, viewport: { width: 375, height: 667 } })

async function boot(page, template = 'cell_conflict') {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
}

const intake  = page => page.locator('[data-doc-intake]')
const panel   = page => page.locator('[data-floor-contents]')
const smaller = page => page.getByRole('button', { name: 'Make the panel smaller' })
const larger  = page => page.getByRole('button', { name: 'Make the panel larger' })
const topOf   = async page => Math.round((await intake(page).boundingBox()).y)
const open    = (page, tab = 'intake') => store(page, `s.callbacks.onOpenDocIntake('${tab}')`)

test('the form leaves the 3D view in sight at three heights, twice', async ({ page }) => {
  await boot(page)
  await open(page)
  await expect(panel(page)).toBeHidden()
  const half = await topOf(page)
  expect(half - 40).toBeGreaterThan(300)
  for (let round = 0; round < 2; round++) {
    await larger(page).tap()
    expect(await topOf(page)).toBeLessThan(half)
    expect(await topOf(page)).toBeGreaterThan(174)   // below the view gizmo
    await smaller(page).tap()
    await smaller(page).tap()
    expect(await topOf(page) - 40).toBeGreaterThan(667 * 0.66)
    await expect(page.getByTestId('mobile-toolbar')).toBeVisible()
    await larger(page).tap()
    expect(await topOf(page)).toBe(half)
  }
})

test('closing the form gives the requirements panel back at the height it had', async ({ page }) => {
  await boot(page)
  await larger(page).tap()
  const before = (await panel(page).boundingBox()).y
  for (let round = 0; round < 2; round++) {
    await open(page)
    await expect(panel(page)).toBeHidden()
    await intake(page).getByRole('button', { name: 'Close' }).tap()
    await expect(intake(page)).toHaveCount(0)
    expect((await panel(page).boundingBox()).y).toBe(before)
  }
})

test('what was typed survives folding, Properties, and a press that leads to the requirements panel', async ({ page }) => {
  await boot(page)
  await open(page)
  const field = intake(page).getByPlaceholder('a_robot').first()
  await field.fill('a_half_typed')

  await smaller(page).tap()
  await expect(field).toBeHidden()
  await larger(page).tap()
  await expect(field).toHaveValue('a_half_typed')

  // Properties lies over the 3D view: the form folds, and any press on its row clears the way.
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect(field).toBeHidden()
  await larger(page).tap()
  await expect.poll(() => store(page, 'return s.nPanelVisible')).toBe(false)
  await expect(field).toBeVisible()

  // The panel a press leads to is in front; closing it shows the form again.
  await store(page, "s.callbacks.onOpenRequirementsTab('matrix')")
  await expect(panel(page)).toBeVisible()
  await expect(intake(page)).toBeHidden()
  await page.getByRole('button', { name: 'Close', exact: true }).tap()
  await expect(field).toHaveValue('a_half_typed')
  await expect(field).toBeVisible()
})

test('a file with nobody in it opens the guided form in front', async ({ page }) => {
  await boot(page, 'blank')
  await expect(intake(page)).toBeVisible()
  await expect(intake(page).getByRole('button', { name: 'Start guided intake' })).toBeVisible()
  await expect(panel(page)).toBeHidden()
})

for (const width of [320, 375]) {
  test(`at ${width}px the form's text is at least 13px, its controls 44px, and nothing is cut`, async ({ page }) => {
    await page.setViewportSize({ width, height: 667 })
    await boot(page)
    for (const tab of ['wizard', 'intake']) {
      await open(page, tab)
      if (tab === 'intake') {
        for (const title of ['Import from natural language', 'Variables', 'Requirements']) {
          await intake(page).getByText(title, { exact: true }).tap()
        }
      }
      const found = await intake(page).evaluate(sheet => {
        const contents = sheet.querySelector('[data-doc-intake-contents]')
        const seen = [...contents.querySelectorAll('*')].filter(el => el.offsetParent)
        const right = contents.getBoundingClientRect().right
        const name = el => `${el.tagName} ${(el.textContent || el.placeholder || '').slice(0, 30)}`
        return {
          some:  seen.length > 5,
          small: seen.filter(el => parseFloat(getComputedStyle(el).fontSize) < 13).map(name),
          low:   [...sheet.querySelectorAll('button:not([data-term-hint]), select, input:not([type=range], [type=checkbox])')]
            .filter(el => el.offsetParent && Math.round(el.getBoundingClientRect().height) < 44).map(name),
          cut:   seen.filter(el => el.getBoundingClientRect().right > right + 1).map(name),
        }
      })
      expect(found).toEqual({ some: true, small: [], low: [], cut: [] })
    }
  })
}
