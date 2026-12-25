import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * Document intake is a bottom sheet on a phone, in the requirements panel's place
 * and with its three heights (ADR-202, #492). It used to cover the 3D view whole.
 *
 * Misses: a real phone's keyboard (its effect on the visible part of the window is
 * faked here), and how the drag feels.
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

/** A phone's keyboard: the visible part of the window shrinks, `innerHeight` does not. */
async function fakeKeyboard(page) {
  await page.addInitScript(() => {
    const visual = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { value: visual })
    window.__show = (height, offsetTop) => {
      Object.assign(visual, { height, offsetTop })
      visual.dispatchEvent(new Event('resize'))
    }
  })
  return (height, offsetTop = 0) => page.evaluate(([h, top]) => window.__show(h, top), [height, offsetTop])
}

test('the field being typed in stays above the keyboard, with the title row, twice', async ({ page }) => {
  const show = await fakeKeyboard(page)
  await boot(page)
  await open(page)
  await intake(page).getByText('Variables', { exact: true }).tap()
  const field = intake(page).getByPlaceholder('v_reach').first()
  const half  = await topOf(page)
  for (let round = 0; round < 2; round++) {
    await field.tap()
    // [visible height, how far the browser panned]: the keyboard, with its row of
    // suggestions, and panned as far as it goes.
    for (const [height, top] of [[390, 0], [330, 0], [330, 337]]) {
      await show(height, top)
      const visible = async locator => {
        const box = await locator.boundingBox()
        return box.y >= top && box.y + box.height <= top + height
      }
      await expect.poll(() => visible(field)).toBe(true)
      expect(await visible(intake(page).getByRole('button', { name: 'Close' }))).toBe(true)
      if (process.env.SHOT && round === 0) await page.screenshot({ path: `${process.env.SHOT}-${height}-${top}.png` })
    }
    await show(667)
    await expect.poll(() => topOf(page)).toBe(half)
  }
})

for (const sheet of ['requirements', 'intake']) {
  test(`the edge of the ${sheet} sheet goes with the finger, and settles at the nearest height, twice`, async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('ee_onboarded', '1') })
    await boot(page)
    if (sheet === 'intake') await open(page)
    const handle = page.locator('[data-floor-handle]').filter({ visible: true })
    const contents = sheet === 'intake' ? intake(page).locator('[data-doc-intake-contents]') : panel(page)
    const edge = async () => Math.round((await handle.boundingBox()).y)
    const half = await edge()
    await larger(page).tap()
    const large = await edge()
    await smaller(page).tap()
    await smaller(page).tap()
    const folded = await edge()
    await larger(page).tap()
    /** Drags by `dy`, rests, and lets go. */
    const place = async (dy) => {
      const from = await edge()
      await page.mouse.move(60, from + 24)
      await page.mouse.down()
      await page.mouse.move(60, from + 24 + dy, { steps: 6 })
      await expect.poll(async () => Math.abs(await edge() - (from + dy))).toBeLessThanOrEqual(2)
      await expect(contents).toBeVisible()
      await page.waitForTimeout(150)
      await page.mouse.up()
    }
    await place(40)                                    // not far enough: back to half
    await expect.poll(edge).toBe(half)
    for (let round = 0; round < 2; round++) {
      await place(-120)
      await expect.poll(edge).toBe(large)
      await place(folded - large - 10)                 // the whole way in one go
      await expect.poll(edge).toBe(folded)
      await expect(contents).toBeHidden()
      await place(-140)
      await expect.poll(edge).toBe(half)
    }
  })
}
