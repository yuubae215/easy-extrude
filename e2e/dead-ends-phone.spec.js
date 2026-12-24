import { test, expect, devices } from '@playwright/test'

/**
 * The panels lead to each other on a phone — #514's touch half (ADR-193).
 * One tap from Properties to the variable's Matrix row, a way to close
 * Properties after landing, and a dot on the header button when a variable is
 * chosen in the Matrix while Properties is closed (the phone has no edge tab).
 */
test.use({ ...devices['Pixel 5'] })

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
}

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

async function load(page, template) {
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
}

test('one tap from Properties to the Matrix row, and Properties steps aside and can be reopened', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_simple')
  await store(page, `s.callbacks.onSelectVariable('v_working_distance')`)
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.locator('[data-resolve-conflict="v_working_distance"]').tap()

  await expect.poll(() => store(page, 'return s.context.mode')).toBe('negotiate')
  await expect(page.locator('[data-variable-header="v_working_distance"]')).toBeAttached()
  expect(await store(page, 'return s.selection')).toEqual({ kind: 'variables', members: ['v_working_distance'] })
  // Properties lies over the 3D view on a phone and the panel stands folded under it,
  // so landing closes it (ADR-200 D3) — and it can be opened and closed again.
  await expect(page.locator('[data-variable-header="v_working_distance"]')).toBeInViewport()
  await expect(page.locator('[data-properties-close]')).not.toBeInViewport()
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect(page.locator('[data-properties-close]')).toBeInViewport()
  await page.locator('[data-properties-close]').tap()
  await expect(page.locator('[data-variable-header="v_working_distance"]')).toBeInViewport()
})

test('choosing a variable in the Matrix puts a dot on the closed Properties button', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_conflict')
  await expect(page.locator('[data-properties-waiting]')).toHaveCount(0)
  await store(page, `return s.callbacks.onContextNegotiate()`)
  await store(page, `s.actions.contextSetTab('matrix')`)   // this file opens on Questions
  await page.locator('[data-variable-header="v_camera_standoff"]').tap()
  await expect(page.locator('[data-properties-waiting]')).toHaveAttribute('data-properties-waiting', 'v_camera_standoff')
  // Opening Properties shows it, and the dot goes.
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await expect(page.locator('[data-npanel-standing]')).toBeVisible()
  await expect(page.locator('[data-properties-waiting]')).toHaveCount(0)
})
