import { test, expect } from '@playwright/test'

/**
 * Properties does not stop at a dead end — #496 (fourth part).
 *
 * A variable in conflict offers the way to where a conflict is decided; a file
 * with no checks says where checks are written, and its button does that move
 * (it used to name the guided intake, which cannot add a check).
 */

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
}

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

async function openProperties(page) {
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
}

test('a variable in conflict opens the requirements panel on itself', async ({ page }) => {
  await boot(page)
  await store(page, `return s.callbacks.onSelectTemplate('cell_conflict')`)
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
  await store(page, `s.callbacks.onSelectVariable('v_camera_standoff')`)
  await openProperties(page)

  const resolve = page.locator('[data-resolve-conflict="v_camera_standoff"]')
  await expect(resolve).toHaveText('Resolve conflicts ▸')
  await resolve.click()
  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
  // Still the variable: the panel opens on its row, not on nothing.
  expect(await store(page, 'return s.selection')).toEqual({ kind: 'variables', members: ['v_camera_standoff'] })
})

test('a file with no checks says where checks are written, and the button saves the file', async ({ page }) => {
  await boot(page)
  await store(page, `return s.callbacks.onSelectTemplate('cell_conflict')`)   // declares no acceptance checks
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
  await store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems[0].id)`)
  await openProperties(page)

  await expect(page.getByText('No checks yet').first()).toBeVisible()
  await expect(page.getByText(/acceptance list; the app has no form for them yet/).first()).toBeVisible()
  await expect(page.getByText(/Guided intake \(wizard\)/)).toHaveCount(0)

  const saved = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save the requirements file' }).first().click()
  expect((await saved).suggestedFilename()).toMatch(/\.json$/)
})
