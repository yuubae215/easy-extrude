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

/**
 * The row does not move under the finger: six equal slots in every state, so
 * Confirm is where Edit was and Cancel is where Add was (ADR-204).
 */
for (const width of [320, 375]) {
  test(`the slots keep their number, place and width across states at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 667 })
    await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
    await page.goto('./')
    const bar = page.getByTestId('mobile-toolbar')
    const button = name => bar.getByRole('button', { name, exact: true })
    const slots = () => bar.evaluate(el => [...el.children].map(c => {
      const r = c.getBoundingClientRect()
      return [Math.round(r.left), Math.round(r.width)]
    }))

    await expect(button('Grab')).toBeVisible()
    const home = await slots()
    expect(home).toHaveLength(6)
    expect(Math.max(...home.map(s => s[1])) - Math.min(...home.map(s => s[1]))).toBeLessThanOrEqual(1)

    for (const [enter, leave] of [['Grab', 'Cancel'], ['Rotate', 'Cancel'], ['Edit', 'Back'], ['Grab', 'Confirm']]) {
      await button(enter).tap()
      await expect(button(leave)).toBeVisible()
      await expect.poll(slots, enter).toEqual(home)
      expect(await bar.getByRole('button').evaluateAll(bs => bs.filter(b => b.lastElementChild.scrollWidth > b.lastElementChild.clientWidth).map(b => b.textContent))).toEqual([])
      await button(leave).tap()
      await expect(button('Add')).toBeVisible()
    }
  })
}
