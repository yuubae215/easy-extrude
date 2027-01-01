import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/** The names in the 3D view do not cover each other, nor stand under the PERSP button. */
const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) }

async function openCell(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-take-proposal]')).toBeVisible({ timeout: 60_000 })
}

/** The pairs that overlap by more than a pixel, among the names and the PERSP button. */
const covered = page => page.evaluate(() => {
  const all = [...document.querySelectorAll('.ee-entity-label'), document.querySelector('button[aria-label*="projection"]')]
    .map(e => ({ text: e.textContent, box: e.getBoundingClientRect() })).filter(({ box }) => box.width > 0)
  return all.flatMap((a, i) => all.slice(i + 1)
    .filter(b => a.box.left < b.box.right - 1 && b.box.left < a.box.right - 1 && a.box.top < b.box.bottom - 1 && b.box.top < a.box.bottom - 1)
    .map(b => `${a.text} / ${b.text}`))
})

for (const [width, use] of Object.entries({ phone: devices['Pixel 5'], desktop: { viewport: { width: 1280, height: 720 } } })) {
  test.describe(width, () => {
    const { defaultBrowserType: _, ...device } = use
    test.use(device)

    test('the names of a pedestal and of the robot on it can both be read', async ({ page }) => {
      await openCell(page)
      const id = await store(page, "return s.outlinerItems.find(i => i.name === 'Pedestal').id")
      await store(page, `s.callbacks.outlinerOnSelect(${JSON.stringify(id)})`)
      const name = page.locator('.ee-entity-label', { hasText: /^Pedestal$/ })
      await expect(name).toBeVisible()
      await page.waitForTimeout(1500)   // the camera and the arm come to rest
      await shot(page, `${width}-selected`)
      await expect(page.locator('.ee-entity-label', { hasText: 'Robot' })).toBeVisible()
      expect(await covered(page)).toEqual([])

      await page.locator('[data-take-proposal]').click()
      await page.waitForTimeout(1500)
      await shot(page, `${width}-tried`)
      expect(await covered(page)).toEqual([])
    })
  })
}
