import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * Between the 3D view and the requirements by touch, on a phone's width — #499 /
 * ADR-201. Desktop half: `scene-to-requirements.spec.js`.
 */
test.use({ ...devices['Pixel 5'] })

/** The single-arm cell: a robot and several boxes in a file with no checks, nothing selected. */
async function openCell(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await store(page, "s.callbacks.onSelectLayoutTemplate('pick_place')")
  await expect.poll(() => store(page, "return s.outlinerItems.some(i => i.name === 'Workpiece 1')")).toBe(true)
}

test('choose a part, add a check — every step in reach of a finger', async ({ page }) => {
  await openCell(page)

  await page.locator('[data-checks-hud]').getByRole('button', { name: 'Add a check' }).tap()
  await page.locator('[data-check-part-picker]').getByRole('button', { name: 'Workpiece 1' }).tap()
  const offer = page.locator('[data-sensing-row] button').first()
  await expect(offer).toBeInViewport()
  await offer.tap()
  await expect(page.locator('[data-sensing-verdict]').first()).toBeInViewport()
})

test('asked from the open Properties, the question is not left under the drawer', async ({ page }) => {
  await openCell(page)
  await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await page.locator('[data-properties-group="checks"]').getByRole('button', { name: 'Add a check' }).tap()
  await expect.poll(() => store(page, 'return s.nPanelVisible')).toBe(false)
  await expect(page.locator('[data-check-part-picker] button').first()).toBeInViewport()
})

test('starting requirements from the scene keeps the box', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  const boxes = () => store(page, "return s.outlinerItems.filter(i => i.type === 'cuboid').map(i => i.name)")
  await expect.poll(async () => (await boxes()).length).toBeGreaterThan(0)
  const before = await boxes()
  await page.locator('[data-checks-hud]').getByRole('button', { name: 'Write requirements for this scene' }).tap()
  await expect.poll(() => store(page, 'return s.context.checksSummary.kind')).toBe('none-declared')
  expect(await boxes()).toEqual(before)
})

test('a thing pressed on a resolution step is seen above the panel, not under it', async ({ page }) => {
  await openCell(page)
  await store(page, "s.callbacks.onSelectTemplate('cell_region')")
  await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
  await store(page, "s.callbacks.onOpenRequirementsTab('cluster')")
  const name = page.locator('[data-placed="2"]').getByRole('button', { name: 'Robot pedestal' })
  await name.scrollIntoViewIfNeeded()
  await name.tap()
  await expect(name).toBeInViewport()

  // The selected thing's own label rides on its top; it stands clear of the panel.
  const label = page.locator('.ee-entity-label', { hasText: 'Robot pedestal' })
  const panelTop = async () => (await page.locator('[data-floor-tabs]').boundingBox()).y
  await expect.poll(async () => (await label.boundingBox()).y + 60 < await panelTop()).toBe(true)
})
