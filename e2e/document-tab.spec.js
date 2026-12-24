import { test, expect } from '@playwright/test'

/** The left panel's Document tab — what each number is, and adding one (Issue #495). */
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
const documentTab = (page) => page.getByRole('button', { name: 'Document', exact: true })

test('a row says what the number is, then its ref; the tooltip has both whole', async ({ page }) => {
  await boot(page)
  await load(page, 'cell_conflict')
  await documentTab(page).click()
  const row = page.locator('[data-variable-row="v_robot_base_x"]')
  await expect(row.locator('[data-variable-name]')).toHaveText('Robot base position along the cell depth')
  await expect(row).toContainText('v_robot_base_x')
  await expect(row).toHaveAttribute('title', 'Robot base position along the cell depth\nv_robot_base_x [mm]')
  const heights = await page.locator('[data-variable-name]').evaluateAll(els => els.map(e => e.offsetHeight))
  expect(heights).toEqual([17, 17])
  // The ref is what the other panels say; at the first width it is whole beside the button.
  expect(await page.locator('[data-variable-ref]').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent))).toEqual([])
})

test('the button adds a variable, not a box, and lands on the new variable\'s first field', async ({ page }) => {
  await boot(page)
  await documentTab(page).click()
  // No requirements file: nothing to add to, so only the way to get one is offered.
  await expect(page.getByRole('button', { name: 'Start from a template' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^\+ Add/ })).toHaveCount(0)

  await load(page, 'cell_conflict')
  const objects = await store(page, 'return s.outlinerItems.length')
  const add = page.getByRole('button', { name: '+ Add a variable' })
  await add.click()
  const ref = page.getByPlaceholder('v_reach')
  await expect(ref).toBeFocused()
  await expect(ref).toBeInViewport()
  await page.keyboard.type('v_reach')

  // Pressed again after moving away, it lands again and keeps what was typed.
  await page.getByPlaceholder('mm', { exact: true }).focus()
  await add.click()
  await expect(ref).toBeFocused()
  await expect(ref).toHaveValue('v_reach')
  await page.getByPlaceholder('0', { exact: true }).fill('0')
  await page.getByPlaceholder('1000', { exact: true }).fill('900')
  await page.getByRole('button', { name: '+ Add Variable', exact: true }).click()

  const row = page.locator('[data-variable-row="v_reach"]')
  await expect(row.locator('[data-variable-name]')).toHaveText('v_reach')
  await expect(row).toContainText('no description')
  expect(await store(page, 'return s.outlinerItems.length')).toBe(objects)
})
