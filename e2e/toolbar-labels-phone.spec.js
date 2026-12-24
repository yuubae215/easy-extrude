import { test, expect, devices } from '@playwright/test'

/**
 * A Grab puts six slots in the phone's toolbar, and every word in them is
 * readable — "CONFIRM", the only way to finish on a phone, was cut to "CONFI…"
 * (#492). Asked down to the narrowest supported width.
 *
 * Misses: a phone whose user enlarged the system font.
 */
const { viewport: _viewport, ...phone } = devices['Pixel 5']
test.use(phone)

for (const width of [320, 360, 375]) {
  test(`no toolbar word is cut during a Grab at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 667 })
    await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
    await page.goto('./')
    const bar = page.getByTestId('mobile-toolbar')
    await bar.getByRole('button', { name: /grab/i }).tap()
    await expect(bar.getByRole('button', { name: /confirm/i })).toBeVisible()

    const words = await bar.getByRole('button').evaluateAll(buttons => buttons.map(b => {
      const word = b.lastElementChild
      return { text: word.textContent, cut: word.scrollWidth > word.clientWidth }
    }))
    expect(words).toHaveLength(6)
    expect(words.filter(w => w.cut)).toEqual([])
  })
}
