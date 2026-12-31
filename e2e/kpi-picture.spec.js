import { test, expect } from '@playwright/test'
import { store } from './uiStore.js'

/** What a KPI counts, shown in the 3D view from the requirements panel (ADR-226). Phone half: `kpi-picture-phone.spec.js`. */
const tab = (page, name) => page.locator('[data-floor-tabs]').getByRole('button', { name: new RegExp(`^${name}`) })

async function negotiate(page, template) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, 'return s.callbacks.onContextNegotiate()')
  await expect(page.locator('[data-floor-tabs]')).toBeVisible()
}

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }) } }

test('Overview: a KPI is shown, another takes its place, and it leaves with its tab and with the panel', async ({ page }) => {
  await negotiate(page, 'cell_conflict')
  await tab(page, 'Overview').click()
  const picture = page.locator('[data-kpi-picture]'), name = ref => page.locator(`[data-kpi-name="${ref}"]`)
  await name('r_cam_resolution').click()
  await expect(name('r_cam_resolution')).toHaveAttribute('aria-pressed', 'true')
  await expect(picture).toContainText('13.7 px')
  await name('r_cycle_time').click()
  await expect(picture).toHaveCount(1)
  await expect(picture).toHaveAttribute('data-kpi-picture', 'things')
  await expect(page.locator('[data-kpi-says]')).toHaveCount(1)
  await expect(page.locator('[data-requirement-note]').first()).toContainText('From the 3D sketch')
  // A thing named by it is selected, and what is read stays on the screen.
  await page.locator('[data-kpi-says] [data-show-tried]').first().click()
  await expect(name('r_cycle_time')).toBeVisible()
  await expect(picture).toHaveCount(1)
  await tab(page, 'Matrix').click()
  await expect(picture).toHaveCount(0)
  await tab(page, 'Overview').click()
  await expect(picture).toHaveCount(0)
  await name('r_cam_resolution').click()
  await expect(picture).toHaveCount(1)
  await store(page, 's.callbacks.onContextExit()')
  await expect(picture).toHaveCount(0)
})

test('Overview: the arm goes to the pose that takes the picture, and back', async ({ page }) => {
  await negotiate(page, 'cell_together')
  await tab(page, 'Overview').click()
  await page.locator('[data-kpi-name="r_part_off_its_spot"]').click()
  await expect(page.locator('[data-kpi-picture="view_width"]')).toContainText('needs at least 160')
  expect(await store(page, 'return s.context.kpiShown.pose.joints.length')).toBe(6)
  if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOT}-desk.png` }) }
  await page.locator('[data-kpi-name="r_part_off_its_spot"]').click()
  await expect(page.locator('[data-kpi-picture]')).toHaveCount(0)
})

test('Floor: before a value there is no picture and it says why; the typed value draws it', async ({ page }) => {
  await negotiate(page, 'cell_simple')
  await tab(page, 'Floor').click()
  await page.getByTitle('Approve as vision_engineer').click()
  await tab(page, 'Matrix').click()
  await page.locator('[data-raise-conflict="conflict_v_working_distance"]').click()
  await page.locator('[data-raised-conflict="conflict_v_working_distance"]').click()
  const picture = page.locator('[data-kpi-picture]'), name = page.locator('[data-kpi-name="r_whole_part_in_view"]')
  await name.click()
  await expect(page.locator('[data-kpi-says]')).toContainText('No picture yet')
  await page.getByLabel('Value to decide').fill('400')
  await expect(picture).toHaveAttribute('data-kpi-picture', 'view_width')
  await expect(picture).toContainText('sees 280 mm')
  await page.getByLabel('Value to decide').fill('200')
  await expect(picture).toContainText('sees 140 mm')
  if (process.env.SHOT) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOT}-floor.png` }) }
  await page.getByLabel('Value to decide').fill('')
  await expect(page.locator('[data-kpi-says]')).toContainText('No picture yet')
  await tab(page, 'Overview').click()
  await expect(picture).toHaveCount(0)
})

test('cycle time in the bar on a wide screen: the way stands beside its list', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onSelectTemplate')).toBe(true)
  await store(page, "s.callbacks.onSelectTemplate('cell_together')")
  await expect(page.locator('[data-many-count]')).toHaveText('5 of 11 say yes', { timeout: 30_000 })
  await store(page, "s.callbacks.onMoveTried('v_opening', 128)")
  await store(page, "s.callbacks.onMoveTried('v_lift', 136)")
  await expect(page.locator('[data-many-count]')).toHaveText('All 11 say yes', { timeout: 30_000 })
  await page.locator('[data-many-answer="r_cycle_time"]').click()
  const picture = page.locator('[data-kpi-picture="cycle_path"]')
  await expect(picture).toContainText('one cycle 5.69 s')
  await shot(page, 'cycle-desk')
  await expect.poll(async () => {
    const list = await picture.locator('rect').first().boundingBox()
    const marks = await picture.locator(':scope > g > circle').evaluateAll(all => all.filter(c => c.parentNode.childElementCount === 2).map(c => c.getBoundingClientRect().toJSON()))
    return marks.length === 6 && marks.every(m => m.x > list.x + list.width && m.right < page.viewportSize().width)
  }).toBe(true)
})
