import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/** Deciding a conflict that has no Decision yet, by touch on a phone's width (ADR-199). Desktop half: `decide-conflict.spec.js`. */
// The size at which the raise button was found below the fold on a real phone (2026-12-24).
test.use({ ...devices['Pixel 5'], viewport: { width: 386, height: 684 } })

async function negotiate(page, template) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, `return s.callbacks.onContextNegotiate()`)
  await expect(page.locator('[data-floor-tabs]')).toBeVisible()
}

const tab = (page, name) => page.locator('[data-floor-tabs]').getByRole('button', { name: new RegExp(`^${name}`) })

async function raise(page, conflict, by) {
  await tab(page, 'Floor').tap()
  await page.getByTitle(`Approve as ${by}`).tap()
  await tab(page, 'Matrix').tap()
  await page.locator(`[data-raise-conflict="${conflict}"]`).tap()
  await page.locator(`[data-raised-conflict="${conflict}"]`).tap()
}

test('value, reason and Decide are in reach of a finger', async ({ page }) => {
  const CONFLICT = 'conflict_v_working_distance'
  await negotiate(page, 'cell_simple')
  const [a, b] = ['vision_engineer', 'robot_engineer']
  // The way to raise it is in view as the tab opens, without scrolling (#483).
  await tab(page, 'Matrix').tap()
  await expect(page.locator(`[data-raise-conflict="${CONFLICT}"]`)).toBeInViewport({ ratio: 1 })
  await expect(page.locator('[data-variable-description]')).toContainText('Distance from the hand-eye camera')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-m.png' })
  await raise(page, CONFLICT, a)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-o.png' })
  await page.getByLabel('Owner of r_resolution').selectOption('vision_engineer')
  await page.getByLabel('Owner of r_wd_floor').selectOption('robot_engineer')
  await page.getByTitle(`Approve as ${b}`).tap()

  const value = page.getByLabel('Value to decide')
  await value.tap()
  // Both ranges are on the scale before anything is typed, and neither is judged.
  await expect(page.locator('[data-range-of]')).toHaveCount(3)
  await expect(page.locator('[data-inside]')).toHaveCount(0)
  // Before a value, the row says that typing one shows something in 3D (ADR-206).
  await expect(page.locator('[data-trial-answers]')).toContainText('Enter a value to see in 3D where it puts: Camera')
  await expect(page.locator('[data-trial-label]')).toHaveCount(0)
  if (process.env.SHOT) { await page.locator('[data-range-pictures]').scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT + '-r0.png' }) }
  // Typed twice: the mark follows the last value, not the one before (#483).
  await value.fill('4000')
  await expect(page.locator('[data-range-mark]')).toHaveText('4000 mm ▸')
  await value.fill('400')
  await expect(page.locator('[data-range-mark]')).toHaveText('400 mm')
  await expect(page.locator('[data-range-of="r_wd_floor"]')).toContainText('✓ inside')
  await expect(page.locator('[data-range-of="r_resolution"]')).toContainText('resolution would be 8.75 px/mm — needs at least 10')
  // The 3D view names the value beside the line, above the panel and inside the screen.
  const label = page.locator('[data-trial-label]')
  await expect(label).toHaveText('v_working_distance = 400 mm')
  const floorTop = async () => (await page.locator('[data-floor-handle]').boundingBox()).y
  await expect.poll(async () => { const b = await label.boundingBox(); return b.x >= 0 && b.x + b.width <= 386 && b.y > 40 && b.y + b.height < await floorTop() }).toBe(true)
  await expect(page.locator('[data-trial-check="pass"]')).toContainText('If 400 mm: Can “imaging_camera” see “workpiece”? ✓ yes')
  if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: process.env.SHOT + '-r1.png' }) }
  // Too near to see the whole part (yuki's phone, 2026-12-25): "no" is on screen with the
  // field in use, and the range that says why is outside.
  await value.fill('100')
  await expect(page.locator('[data-trial-check="fail"]')).toContainText('see “workpiece”? ✕ no')
  await expect(page.locator('[data-trial-check="fail"]')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('[data-range-of="r_whole_part_in_view"]')).toContainText('✕ outside')
  await expect(page.locator('[data-range-of="r_whole_part_in_view"]')).toContainText('view width would be 69.943 mm — needs at least 120')
  if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: process.env.SHOT + '-100.png' }) }
  await value.fill('500')
  await page.getByLabel('Reason for the decision').fill('A longer lens keeps the resolution')
  const decide = page.locator(`[data-decide="${CONFLICT}"]`)
  await decide.scrollIntoViewIfNeeded()
  expect((await decide.boundingBox()).height).toBeGreaterThanOrEqual(44)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '.png' })
  await decide.tap()
  await expect(page.locator(`[data-decided-value="${CONFLICT}"]`)).toContainText('v_working_distance = 500 mm')
})
