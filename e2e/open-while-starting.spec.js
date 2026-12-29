import { test, expect } from '@playwright/test'
import { openLayout } from './layoutScene.js'

/** A project opened before the geometry worker has loaded waits for it; it used to fail with a toast. */
test('a project opened while the app is still starting is loaded', async ({ page, context }) => {
  let held = 0
  await context.route(/geometry\.worker/, async route => { held++; await new Promise(r => setTimeout(r, 3000)); await route.continue() })
  await openLayout(page, {
    name: 'early',
    entities: [{ ref: 't', type: 'Solid', name: 'Table', position: { x: 0, y: 0, z: 200 }, dimensions: { x: 400, y: 400, z: 400 } }],
  })
  expect(held, 'the worker was slow').toBeGreaterThan(0)
  expect(await page.evaluate(() => window.__easyExtrude.placementState().map(o => o.name))).toContain('Table')
  await expect(page.getByText(/Layout load failed/)).toHaveCount(0)
})
