import { expect } from '@playwright/test'

/** Opens the app without its first screens and loads a layout into it. */
export async function openLayout(page, { name, entities, constraints = [] }) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude?.loadLayout === 'function')).toBe(true)
  expect(await page.evaluate(dsl => window.__easyExtrude.loadLayout(dsl),
    { version: 'layout/1.1', meta: { name }, entities, constraints })).toBe(true)
}
