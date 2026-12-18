import { test, expect } from '@playwright/test'

/**
 * 3D unavailable at boot — Issue #482 (first half).
 *
 * With WebGL disabled, `new SceneView()` throws inside three's WebGLRenderer.
 * Before the fix the boot stopped there in silence: a black viewport, menus that
 * did nothing, and the reason only in the console. The boot gate in
 * `src/main.js` now catches it and shows a notice (PHILOSOPHY #1 / #11).
 *
 * The assertions read what a user reads (role + visible text), and also that
 * the dead editor chrome is NOT left on screen pretending to work.
 */

test.use({
  launchOptions: {
    executablePath: process.env.PW_CHROMIUM || undefined,
    args: ['--disable-webgl'],
  },
})

test('with WebGL disabled, the page says 3D cannot start and what to try', async ({ page }) => {
  await page.goto('./')

  const notice = page.getByRole('alert')
  await expect(notice).toBeVisible()
  await expect(notice.getByRole('heading', { name: /can.t show 3D/i })).toBeVisible()
  // What the user can do — not just what went wrong.
  await expect(notice.getByText(/hardware acceleration/i)).toBeVisible()
  await expect(notice.getByText(/another browser/i)).toBeVisible()
  await expect(notice.getByRole('button', { name: 'Reload' })).toBeVisible()

  // The exception text is for the console, not for the screen (#481).
  await expect(page.getByText('Error creating WebGL context')).toHaveCount(0)

  // No editor chrome left behind that looks usable but is not wired.
  await expect(page.getByText('Scene Collection', { exact: true })).toHaveCount(0)
})
