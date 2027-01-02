import { test, expect, devices } from '@playwright/test'
import { openRequirementsOnly } from './requirementsOnly.js'
import { store } from './uiStore.js'

/**
 * The requirements panel has three heights on a phone (ADR-200, #492): the title
 * row only, half, and large. Each is measured by what is left of the 3D view, and
 * the round trips run twice — one that loses the picked size passes the first time.
 *
 * Misses: the browser's own bars on a real phone, and how the drag feels.
 */
const { viewport: _viewport, ...phone } = devices['Pixel 5']
test.use({ ...phone, viewport: { width: 375, height: 667 } })

const template = id => page => store(page, `return s.callbacks.onSelectTemplate('${id}')`)

/** `open` puts a document in the app: a template, or `openRequirementsOnly`. */
async function openPanel(page, open = template('cell_conflict')) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await open(page)
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
}

const smaller = page => page.getByRole('button', { name: 'Make the panel smaller' })
const larger  = page => page.getByRole('button', { name: 'Make the panel larger' })
const handle  = page => page.locator('[data-floor-handle]')
/** The panel's top edge = how far down the 3D view reaches. */
const panelTop = async page => Math.round((await handle(page).boundingBox()).y)

test('▾ and ▴ step through the three heights, twice', async ({ page }) => {
  await openPanel(page)
  const half = await panelTop(page)
  for (let round = 0; round < 2; round++) {
    await smaller(page).tap()
    // Folded: the 3D view has at least two thirds of the screen, and + Add is back.
    expect(await panelTop(page) - 40).toBeGreaterThan(667 * 0.66)
    await expect(page.getByTestId('mobile-toolbar')).toBeVisible()
    await expect(page.locator('[data-floor-tabs]')).toHaveCount(0)

    await larger(page).tap()
    expect(await panelTop(page)).toBe(half)
    await expect(page.getByTestId('mobile-toolbar')).toHaveCount(0)

    await larger(page).tap()
    // Large: the view gizmo stays clear.
    expect(await panelTop(page)).toBeLessThan(half)
    expect(await panelTop(page)).toBeGreaterThan(174)
    await smaller(page).tap()
    expect(await panelTop(page)).toBe(half)
  }
})

test('a tap on the title row folds and opens it; a flick steps it', async ({ page }) => {
  await openPanel(page)
  const half = await panelTop(page)
  await page.locator('[data-floor-doc-name]').tap()
  expect(await panelTop(page)).toBeGreaterThan(half)
  await page.locator('[data-floor-doc-name]').tap()
  expect(await panelTop(page)).toBe(half)

  // Sent at once from inside the page: a mouse driven from the test waits for each
  // frame, and on a slow machine that is too slow to be a flick.
  const drag = dy => handle(page).evaluate((row, dy) => {
    row.setPointerCapture = () => {}   // a made-up pointer cannot be captured
    const y = row.getBoundingClientRect().y + 20
    const send = (type, clientY) => row.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: 60, clientY }))
    send('pointerdown', y)
    send('pointermove', y + dy)
    send('pointerup', y + dy)
  }, dy)
  await drag(-80)
  await expect.poll(() => panelTop(page)).toBeLessThan(half - 80)
  await drag(80)
  await expect.poll(() => panelTop(page)).toBe(half)
  await drag(80)
  await expect.poll(() => panelTop(page)).toBeGreaterThan(half + 80)
})

test('Properties folds the panel, and closing it gives the picked height back, twice', async ({ page }) => {
  await openPanel(page)
  await larger(page).tap()
  const large = await panelTop(page)
  const properties = page.getByRole('button', { name: 'Toggle properties panel' })
  for (let round = 0; round < 2; round++) {
    await properties.tap()
    expect(await panelTop(page)).toBeGreaterThan(450)
    await properties.tap()
    expect(await panelTop(page)).toBe(large)
  }
  // The folded title row is a way back too, not a dead press.
  await properties.tap()
  await page.locator('[data-floor-doc-name]').tap()
  expect(await panelTop(page)).toBe(large)
  expect(await store(page, 'return s.nPanelVisible')).toBe(false)
})

test('a press that leads to the panel lands on its contents, not on a title row', async ({ page }) => {
  await openPanel(page)
  const half = await panelTop(page)
  await smaller(page).tap()
  await page.getByRole('button', { name: /^Unresolved/ }).tap()
  await page.locator('[data-open-items]').getByRole('button', { name: /question/ }).tap()
  expect(await panelTop(page)).toBe(half)

  await smaller(page).tap()
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await store(page, "s.callbacks.onOpenRequirementsTab('questions')")
  expect(await panelTop(page)).toBe(half)
  expect(await store(page, 'return s.nPanelVisible')).toBe(false)
})

test('the failing checks open in view even when the panel is large', async ({ page }) => {
  await openPanel(page, template('cell_robotics'))
  const half = await panelTop(page)
  await larger(page).tap()
  // The first of the two is in the closed Properties drawer, off the screen.
  await page.getByRole('button', { name: 'Show what did not pass' }).last().tap()
  await expect.poll(() => panelTop(page)).toBe(half)
  await expect(page.getByText('waiting on').first()).toBeVisible()
})

test('the empty-3D note never lies over the panel or a drawer, twice', async ({ page }) => {
  await openPanel(page, openRequirementsOnly)
  const note = page.locator('[data-no-layout-note]')
  for (let round = 0; round < 2; round++) {
    await expect(note).toBeVisible()
    const box = await note.boundingBox()
    expect(box.y + box.height).toBeLessThanOrEqual(await panelTop(page))
    await larger(page).tap()
    await expect(note).toHaveCount(0)
    await smaller(page).tap()
  }
  // Properties lies over the note, not under it.
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect.poll(() => page.evaluate(() => {
    const r = document.querySelector('[data-no-layout-note]').getBoundingClientRect()
    const z = el => { for (; el; el = el.parentElement) { const v = getComputedStyle(el).zIndex; if (v !== 'auto') return Number(v) } return 0 }
    return z(document.elementFromPoint(r.right - 20, r.y + 20)) > z(document.querySelector('[data-no-layout-note]'))
  })).toBe(true)
})

test('a half-typed answer survives folding the panel', async ({ page }) => {
  await openPanel(page)
  const select = page.locator('[data-floor-contents] select').first()
  const value = await select.evaluate(el => el.options[el.options.length - 1].value)
  await select.selectOption(value)
  await smaller(page).tap()
  await expect(select).toBeHidden()
  await larger(page).tap()
  await expect(select).toBeVisible()
  await expect(select).toHaveValue(value)
})

for (const width of [320, 360, 375, 393]) {
  test(`at ${width}px every button of the panel is 44px tall and the header is pressed over its whole height`, async ({ page }) => {
    await page.setViewportSize({ width, height: 667 })
    await openPanel(page)
    const short = await handle(page).locator('xpath=..').evaluate(panel =>
      [...panel.querySelectorAll('button:not([data-term-hint]), select')]
        .map(el => ({ text: (el.getAttribute('aria-label') ?? el.textContent).trim(), h: Math.round(el.getBoundingClientRect().height) }))
        .filter(b => b.h < 44))
    expect(short).toEqual([])
    // Every header button answers at the header's top and bottom edge, and is not the neighbour's.
    // Polled: the first-run gesture guide lies over the header for a few seconds.
    await expect.poll(() => page.locator('header').evaluate(header =>
      [...header.querySelectorAll('button')].filter(b => {
        const r = b.getBoundingClientRect()
        return [2, 36].some(y => !b.contains(document.elementFromPoint(r.x + r.width / 2, y)))
      }).map(b => b.getAttribute('aria-label')))).toEqual([])
    // The three size / close buttons stay on the screen.
    const close = await handle(page).getByRole('button', { name: 'Close' }).boundingBox()
    expect(close.x + close.width).toBeLessThanOrEqual(width)
  })
}

for (const width of [320, 375]) {
  test(`at ${width}px the text of every tab is at least 13px and nothing is cut on the right`, async ({ page }) => {
    await page.setViewportSize({ width, height: 667 })
    await openPanel(page)
    const tabs = page.locator('[data-floor-tabs] button')
    const count = await tabs.count()
    expect(count).toBeGreaterThan(3)
    for (let i = 0; i < count; i++) {
      await tabs.nth(i).tap()
      const found = await page.locator('[data-floor-contents]').evaluate(contents => {
        const right = contents.getBoundingClientRect().right
        const seen  = [...contents.querySelectorAll('*')].filter(el => el.offsetParent)
        return {
          text:  contents.textContent.length > 0,
          small: seen.filter(el => parseFloat(getComputedStyle(el).fontSize) < 13).map(el => el.textContent),
          cut:   seen.filter(el => el.getBoundingClientRect().right > right + 1).map(el => el.textContent),
        }
      })
      expect(found).toEqual({ text: true, small: [], cut: [] })
    }
  })
}
