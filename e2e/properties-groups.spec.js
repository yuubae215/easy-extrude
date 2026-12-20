import { test, expect } from '@playwright/test'

/**
 * Properties is four foldable groups — #496 (third part: "order and amount").
 *
 * Shape & position → Checks → Relations → Declarations. Shape and Checks start
 * open; a closed header still lists what is inside; what someone folds stays
 * folded across selections and a reload.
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

const group = (page, id) => page.locator(`[data-properties-group="${id}"]`)

async function selectAndOpen(page, name) {
  await store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === ${JSON.stringify(name)}).id)`)
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
}

test('an object reads as four groups, Checks second; Shape and Checks open, the others say what they hold', async ({ page }) => {
  await boot(page)
  await selectAndOpen(page, 'Cube')

  const order = await page.locator('[data-properties-group]').evaluateAll(els => els.map(e => e.dataset.propertiesGroup))
  expect(order).toEqual(['shape', 'checks', 'relations', 'declarations'])
  await expect(group(page, 'shape')).toHaveAttribute('data-open', 'true')
  await expect(group(page, 'checks')).toHaveAttribute('data-open', 'true')
  await expect(group(page, 'declarations')).toHaveAttribute('data-open', 'false')
  await expect(group(page, 'declarations').getByRole('button')).toContainText('IFC class · place type · mass')
  await expect(page.getByText('IFC Class', { exact: true })).toHaveCount(0)

  // Checks sits above the long declarations now, not under them.
  const checksTop = (await group(page, 'checks').boundingBox()).y
  const declTop   = (await group(page, 'declarations').boundingBox()).y
  expect(checksTop).toBeLessThan(declTop)
})

test('what is unfolded stays unfolded on the next selection and after a reload', async ({ page }) => {
  await boot(page)
  await selectAndOpen(page, 'Cube')
  await group(page, 'declarations').getByRole('button').first().click()
  await expect(group(page, 'declarations')).toHaveAttribute('data-open', 'true')
  await expect(group(page, 'declarations').getByRole('button').first()).toHaveAttribute('aria-expanded', 'true')
  await group(page, 'checks').getByRole('button').first().click()
  await expect(group(page, 'checks')).toHaveAttribute('data-open', 'false')

  await store(page, `s.callbacks.onAddCube?.() ?? s.callbacks.outlinerOnAdd?.()`)
  await expect(group(page, 'declarations')).toHaveAttribute('data-open', 'true')
  await expect(group(page, 'checks')).toHaveAttribute('data-open', 'false')

  await page.reload()
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  await selectAndOpen(page, 'Cube')
  await expect(group(page, 'declarations')).toHaveAttribute('data-open', 'true')
  await expect(group(page, 'checks')).toHaveAttribute('data-open', 'false')
})

test('a body other than an object keeps itself on top, then the permanent Checks and Relations groups', async ({ page }) => {
  await boot(page)
  await store(page, `return s.callbacks.onSelectTemplate('cell_conflict')`)
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
  await store(page, `s.callbacks.onSelectVariable('v_camera_standoff')`)
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
  await expect(page.getByText('Shared variable', { exact: true })).toBeVisible()
  const order = await page.locator('[data-properties-group]').evaluateAll(els => els.map(e => e.dataset.propertiesGroup))
  expect(order).toEqual(['checks', 'relations'])
})
