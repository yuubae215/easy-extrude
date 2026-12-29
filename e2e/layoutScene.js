import { expect } from '@playwright/test'

/**
 * Opens the app without its first screens and loads a layout into it. `loadLayout` is there
 * before the geometry engine is ready and then answers false, so the starter cube is waited for.
 */
export async function openLayout(page, { name, entities, constraints = [] }) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude?.placementState().some(o => o.name === 'Cube'))).toBe(true)
  expect(await page.evaluate(dsl => window.__easyExtrude.loadLayout(dsl),
    { version: 'layout/1.1', meta: { name }, entities, constraints })).toBe(true)
}
