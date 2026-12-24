import { test, expect, devices } from '@playwright/test'

/** The Document tab with a finger: no tooltip, so nothing is cut, and 44px targets (Issue #495). */
test.use({ ...devices['Pixel 5'] })

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
}

async function load(page, template) {
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
}

test('descriptions wrap whole, and what is pressed is at least 44px', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_conflict')
  await store(page, `s.callbacks.onContextExit?.()`)
  await page.getByRole('button', { name: 'Toggle outliner' }).tap()
  await page.getByRole('button', { name: 'Document', exact: true }).tap()
  const names = page.locator('[data-variable-name]')
  await expect(names.first()).toContainText('(working distance)')
  expect(await names.evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight).length)).toBe(0)
  const add = page.getByRole('button', { name: '+ Add a variable' })
  for (const el of [page.locator('[data-open-in-requirements="v_camera_standoff"]'), page.locator('[data-variable-row="v_robot_base_x"]'), add]) {
    expect((await el.boundingBox()).height).toBeGreaterThanOrEqual(44)
  }
  await add.tap()
  await expect(page.getByPlaceholder('v_reach')).toBeFocused()
})
