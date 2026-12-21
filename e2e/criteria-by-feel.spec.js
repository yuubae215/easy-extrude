import { test, expect } from '@playwright/test'

/**
 * Criteria set by feel — ADR-196 (Issue #518, the rest).
 *
 * The QCD + S ratio is a polygon you pull; each element's expectation and
 * weight have sliders beside their boxes. Both fill the step's draft — nothing
 * is an answer until Save — and what is saved says it is provisional until
 * every end user agrees.
 */

async function openHearing(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Start ▾' }).click()
  await page.getByText('From a requirements template (New Project)', { exact: true }).click()
  await page.getByRole('button', { name: /^Empty Project/ }).click()
  const replace = page.locator('button:text-is("Replace")')
  if (await replace.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false)) await replace.click()
  await page.getByRole('button', { name: 'Start ▾' }).click()
  await page.getByText('Collect the criteria (end users)', { exact: true }).click()
  await page.getByLabel('end user name').fill('Sato')
  await page.getByRole('button', { name: 'add end user' }).click()
  await page.getByRole('button', { name: 'Next →' }).click()
}

/** Press near the centre of the radar and drag `frac` of the radius along an axis. */
async function pullAxis(page, dir, frac) {
  const box = await page.getByTestId('mix-radar').boundingBox()
  const s = box.width / 180                      // the SVG's viewBox is 180 wide
  const cx = box.x + 90 * s, cy = box.y + 90 * s, r = 62 * s
  const [dx, dy] = { D: [0, -1], Q: [1, 0], C: [0, 1], S: [-1, 0] }[dir]
  await page.mouse.move(cx + dx * r * 0.3, cy + dy * r * 0.3)
  await page.mouse.down()
  await page.mouse.move(cx + dx * r * frac, cy + dy * r * frac, { steps: 5 })
  await page.mouse.up()
}

test('pulling an axis fills only that axis, the others stay; Save makes it a provisional answer', async ({ page }) => {
  await openHearing(page)
  await expect(page.locator('[data-stance="provisional"]')).toContainText('Provisional')

  await page.getByTestId('mix-archetypes').getByRole('button', { name: 'Never stop the line' }).click()
  await expect(page.getByLabel('ratio Q')).toHaveValue('25')
  await pullAxis(page, 'S', 0.8)
  await expect(page.getByLabel('ratio S')).toHaveValue('80')
  // Only the pulled axis moved (the person's choice — the ratio is relative).
  await expect(page.getByLabel('ratio D')).toHaveValue('40')
  await expect(page.getByLabel('ratio Q')).toHaveValue('25')
  await expect(page.getByLabel('ratio C')).toHaveValue('15')
  // Each axis says its share of the whole: 80 / 160.
  await expect(page.locator('[data-radar-axis="S"]')).toContainText('S 80 · 50%')
  // A draft is not an answer until Save.
  await expect(page.getByText(/still blank: D, Q, C, S/)).toBeVisible()
  await page.getByRole('button', { name: 'Save ratio' }).click()
  await expect(page.getByText(/still blank: D, Q, C, S/)).toHaveCount(0)
})

test('a tap off the axes, at the centre or with the right button changes nothing; a tap on an axis sets it (PR #521 review)', async ({ page }) => {
  await openHearing(page)
  await page.getByTestId('mix-archetypes').getByRole('button', { name: 'Never stop the line' }).click()
  const before = { D: '40', Q: '25', C: '15', S: '20' }
  const box = await page.getByTestId('mix-radar').boundingBox()
  const s = box.width / 180
  const at = (x, y) => [box.x + x * s, box.y + y * s]
  const unchanged = async () => { for (const [c, v] of Object.entries(before)) await expect(page.getByLabel(`ratio ${c}`)).toHaveValue(v) }

  await page.mouse.click(...at(90, 90))                         // the centre
  await page.mouse.click(...at(130, 50))                        // the empty corner between D and Q
  await page.mouse.click(...at(90 - 62 * 0.9, 90), { button: 'right' })   // on S, but the right button
  await unchanged()

  await page.mouse.click(...at(90, 90 - 62 * 0.5))              // on the D line, half way
  await expect(page.getByLabel('ratio D')).toHaveValue('50')
  await expect(page.getByLabel('ratio Q')).toHaveValue('25')
})

test('an expectation and a weight are set on their sliders, and the box and the picture follow', async ({ page }) => {
  await openHearing(page)
  await page.getByTestId('mix-archetypes').getByRole('button', { name: 'Never stop the line' }).click()
  await page.getByRole('button', { name: 'Save ratio' }).click()
  await page.getByRole('button', { name: 'Next →' }).click()
  await expect(page.getByText(/14 answers still blank/)).toBeVisible()

  await page.getByLabel('humanClearance — set the expectation by feel').fill('600')
  await expect(page.getByLabel('humanClearance expectation')).toHaveValue('600')
  await expect(page.getByText('kept 600 mm away from a person')).toBeVisible()   // the picture follows
  await page.getByLabel('humanClearance — set the weight by feel').fill('7')
  await expect(page.getByLabel('humanClearance weight')).toHaveValue('7')

  // A typed weight past the slider rests it at the end and says so.
  await page.getByLabel('takt weight').fill('14')
  await expect(page.getByLabel('takt — set the weight by feel')).toHaveValue('10')
  await expect(page.getByTestId('criteria-row-takt')).toContainText('past →')

  await page.getByRole('button', { name: 'Save expectations' }).click()
  await expect(page.getByText(/11 answers still blank/)).toBeVisible()   // 3 of 14 answered
  await expect(page.locator('[data-stance="provisional"]')).toBeVisible()
})
