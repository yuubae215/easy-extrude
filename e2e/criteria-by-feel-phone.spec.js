import { test, expect, devices } from '@playwright/test'

/** The ratio polygon takes a finger drag on a phone — ADR-196 D1 (Issue #518). */
test.use({ ...devices['Pixel 5'] })

test('a finger drag along an axis sets that axis on a phone', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  const store = (body) => page.evaluate(async (body) => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    return new Function('s', body)(useUIStore.getState())
  }, body)
  await store("return s.callbacks.onSelectTemplate('blank')")
  await expect.poll(() => store('return !!s.context.docMeta')).toBe(true)
  await store('return s.callbacks.onCriteriaHearingStart()')
  // The empty-3D note does not show through the drawer that covers the view (found in the phone shots).
  await expect(page.getByLabel('end user name')).toBeVisible()
  await expect(page.locator('[data-no-layout-note]')).toHaveCount(0)
  await page.getByLabel('end user name').fill('Sato')
  await page.getByRole('button', { name: 'add end user' }).tap()
  await page.getByRole('button', { name: 'Next →' }).tap()

  const radar = page.getByTestId('mix-radar')
  await radar.scrollIntoViewIfNeeded()
  const box = await radar.boundingBox()
  const s = box.width / 180
  const cx = box.x + 90 * s, cy = box.y + 90 * s, r = 62 * s
  // A touch drag upward along D, dispatched as pointer events with a touch pointer.
  await radar.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'touch', clientX: cx, clientY: cy - r * 0.2, isPrimary: true })
  await radar.dispatchEvent('pointermove', { pointerId: 7, pointerType: 'touch', clientX: cx, clientY: cy - r * 0.6, isPrimary: true })
  await radar.dispatchEvent('pointerup', { pointerId: 7, pointerType: 'touch', clientX: cx, clientY: cy - r * 0.6, isPrimary: true })
  await expect(page.getByLabel('ratio D')).toHaveValue('60')
  // The polygon does not scroll the panel while dragged.
  expect(await radar.evaluate(el => getComputedStyle(el).touchAction)).toBe('none')
})
