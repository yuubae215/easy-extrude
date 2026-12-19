import { test, expect } from '@playwright/test'

/**
 * The boot throws while 3D works — Issue #482 (PR #506 review).
 *
 * The boot gate in `src/main.js` must not leave a blank page for its own errors
 * either (PHILOSOPHY #11), and must not blame the browser for them: it asks the
 * browser whether 3D works and, when it does, shows the "editor couldn't open"
 * notice and re-throws. The WebGL-disabled case is render-unavailable.spec.js.
 */

test.describe('3D works but the boot throws', () => {
  test('the page says the editor could not open, without blaming the browser', async ({ page }) => {
    // Make only the renderer's own context request throw (three passes context
    // attributes; the gate's capability probe does not), so 3D is demonstrably
    // available and the failure is "ours".
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (name, attrs) {
        if (name === 'webgl2' && attrs) throw new Error('simulated boot failure')
        return original.call(this, name, attrs)
      }
    })
    const pageErrors = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    await page.goto('./')

    const notice = page.getByRole('alert')
    await expect(notice.getByRole('heading', { name: /editor couldn.t open/i })).toBeVisible()
    await expect(notice.getByText(/not in your browser/)).toBeVisible()
    await expect(notice.getByRole('link', { name: 'Report a problem' })).toBeVisible()
    await expect(notice.getByText(/hardware acceleration/i)).toHaveCount(0)
    await expect(page.getByText('simulated boot failure')).toHaveCount(0)
    // Still re-thrown: the error reaches the console as before.
    expect(pageErrors.join('\n')).toContain('simulated boot failure')
  })
})
