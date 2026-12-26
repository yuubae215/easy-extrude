import { test, expect } from '@playwright/test'
import { boot, exported } from './measuring.js'
import { bar, expectBox, names, pickStep, stepFile } from './stepImport.js'

/** Taking a STEP file in with a finger, on a phone's width (ADR-217, #554). */
test.use({ viewport: { width: 386, height: 684 }, hasTouch: true, isMobile: true })

test('every button is on the screen and large enough, and the shape goes in as it was shown', async ({ page }) => {
  await boot(page)
  await page.getByTestId('mobile-toolbar').getByRole('button', { name: 'Add', exact: true }).tap()
  await pickStep(page, stepFile('bracket-m.step'), 'tap')
  await expect(bar(page, 'checking')).toBeVisible()

  for (const name of ['Z is up', 'Y is up', 'Cancel', 'Import']) {
    const button = bar(page).getByRole('button', { name })
    await expect(button).toBeInViewport({ ratio: 1 })
    expect((await button.boundingBox()).height, name).toBeGreaterThanOrEqual(44)
  }
  // Most of the screen is still the 3D view.
  expect((await bar(page).boundingBox()).y).toBeGreaterThan(684 / 2)

  await bar(page).getByRole('button', { name: 'Import' }).tap()
  await expect(bar(page)).toHaveCount(0)
  expect(await names(page)).toEqual(['Cube', 'bracket-m'])
  await page.getByRole('button', { name: /^More/ }).tap()
  expectBox(await exported(page), 'bracket-m', { min: [0, 0, 0], max: [60, 40, 30] })
})
