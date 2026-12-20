import { test, expect } from '@playwright/test'

/**
 * Properties speaks in units and words — #496 (second part: "numbers").
 *
 * Positions and sizes carry their unit in the heading and drop trailing zeros;
 * the size boxes say how the size is changed; a variable's ranges, firmness and
 * conflict gap read as words instead of `[200, 350)`, `(must)` and `gap [...]`.
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  const s = useUIStore.getState()
  return new Function('s', body)(s)
}, body)


test('a box reads its position and size in mm, without trailing zeros, and says how to change the size', async ({ page }) => {
  await boot(page)
  await store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === 'Cube').id)`)
  await page.locator('[data-properties-tab]').click()

  await expect(page.locator('[data-section-unit="mm"]').first()).toBeVisible()
  // The unit is not uppercased with its heading ("MM" would read as megametres).
  await expect(page.locator('[data-section-unit="mm"]').first()).toHaveCSS('text-transform', 'none')
  await expect(page.locator('input[type="number"]').nth(2)).toHaveValue('50')
  await expect(page.locator('[data-size-readonly-note]')).toContainText('Edit mode (Tab)')
  await expect(page.getByText('100.000')).toHaveCount(0)
})

test('a variable in conflict reads its ranges, firmness and gap as words', async ({ page }) => {
  await boot(page)
  await store(page, `return s.callbacks.onSelectTemplate('cell_conflict')`)
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
  await store(page, `s.callbacks.onSelectVariable('v_camera_standoff')`)
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()

  const ranges = page.locator('[data-claim-range]')
  // Two claims state a range; the two multi-variable ones say they state none.
  await expect(ranges).toHaveCount(4)
  await expect(ranges.nth(0)).toHaveText('200–350 mm (350 excluded)')
  await expect(ranges.nth(1)).toHaveText('380–600 mm (600 excluded)')
  await expect(ranges.filter({ hasText: 'no range stated' })).toHaveCount(2)
  await expect(page.locator('[data-claim-firmness]').filter({ hasText: 'firm' }).first()).toBeVisible()
  await expect(page.locator('[data-claim-firmness]').filter({ hasText: 'flexible' }).first()).toBeVisible()
  await expect(page.getByText('No overlap: 30 mm apart (350–380 mm)')).toBeVisible()

  for (const raw of ['(must)', '(should)', '[200, 350)', 'gap [']) {
    await expect(page.getByText(raw, { exact: false })).toHaveCount(0)
  }
})
