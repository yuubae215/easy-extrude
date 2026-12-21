import { test, expect } from '@playwright/test'

/**
 * Issue #498 — the IFC class picker on a phone.
 *
 * The N panel is a 200px drawer that moves with `transform`; a fixed child of
 * it was placed against the drawer and clipped by its scroll box, so the 220px
 * picker lost its left edge ("TRUCTURAL", "earch IFC class…"), long class names
 * were ellipsised, and the rows were ~22px tall. The picker now opens on a
 * surface portalled to <body> (`pickerPlacement`): a bottom sheet when narrow.
 * This lane asks the rendered result — clipping by an ancestor is invisible to
 * a unit test.
 */

async function boot(page) {
  // The sections under test sit in the Declarations group, folded by default
  // (#496): open it as someone who unfolded it before would find it.
  await page.addInitScript(() => { try { localStorage.setItem('ee_properties_groups', JSON.stringify({ declarations: true })) } catch { /* denied */ } })
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
  const box = await page.locator('#canvas-container canvas').boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 + 10 }
}

const picker = page => page.getByTestId('npanel-picker')

/** Every part of the picker is inside the window, and no text is cut. */
async function expectWhole(page) {
  const r = await picker(page).evaluate(el => {
    const b = el.getBoundingClientRect()
    const cut = [...el.querySelectorAll('*')]
      .filter(n => n.childElementCount === 0 && n.textContent.trim() && n.scrollWidth > n.clientWidth + 1)
      .map(n => n.textContent.trim())
    // The search field's left edge — what was hidden under the drawer before.
    const input = el.querySelector('input').getBoundingClientRect()
    const top = document.elementFromPoint(input.x + 4, input.y + input.height / 2)
    return { left: b.left, right: b.right, vw: innerWidth, cut, inputOnTop: el.contains(top) }
  })
  expect(r.left).toBeGreaterThanOrEqual(0)
  expect(r.right).toBeLessThanOrEqual(r.vw)
  expect(r.cut, 'no label or class name is cut').toEqual([])
  expect(r.inputOnTop, 'the search field is not covered').toBe(true)
}

test.describe('phone (#498)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the IFC picker opens whole, with finger-sized rows, and a tap sets the class', async ({ page }) => {
    const cube = await boot(page)
    await page.touchscreen.tap(cube.x, cube.y)
    await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
    const set = page.getByRole('button', { name: /^Set$/ }).first()
    await set.scrollIntoViewIfNeeded()
    await set.tap()

    await expect(picker(page)).toBeVisible()
    await expectWhole(page)
    const b = await picker(page).boundingBox()
    expect(b.width, 'a bottom sheet takes the window width').toBe(390)

    const heights = await picker(page).getByRole('option').evaluateAll(os => os.map(o => o.getBoundingClientRect().height))
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44)

    const zone = picker(page).getByRole('option').filter({ hasText: 'IfcSpatialZone' })
    await zone.scrollIntoViewIfNeeded()
    await zone.tap()
    await expect(picker(page)).toHaveCount(0)
    await expect(page.getByText('Spatial Zone', { exact: true }).first()).toBeVisible()
  })
})

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('the IFC picker floats left of the panel and is whole', async ({ page }) => {
    const cube = await boot(page)
    await page.mouse.click(cube.x, cube.y)
    await page.keyboard.press('n')
    const set = page.getByRole('button', { name: /^Set$/ }).first()
    await set.scrollIntoViewIfNeeded()
    await set.click()
    await expect(picker(page)).toBeVisible()
    await expectWhole(page)
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
  })
})

test.describe('IFC quick picks (ADR-186)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the everyday classes are one tap away, and the name suggests one', async ({ page }) => {
    const cube = await boot(page)
    await page.touchscreen.tap(cube.x, cube.y)
    await page.getByRole('button', { name: 'Toggle properties panel' }).tap()

    const chips = page.getByTestId('ifc-quick-picks')
    await chips.scrollIntoViewIfNeeded()
    await expect(chips.getByRole('button')).toHaveText([/Fence \/ Guard/, /Sensor/, /Control Panel/])

    // A name that says what it is puts that class first, marked as a suggestion.
    const nameField = page.locator('input[value="Cube"]').first()
    await nameField.fill('制御盤 A')
    await nameField.press('Enter')
    await expect(chips.getByRole('button').first()).toHaveText(/From name: Control Panel/)

    await chips.getByRole('button').first().tap()
    await expect(page.getByText('Control Panel', { exact: true }).first()).toBeVisible()
    // The class now set is not offered again.
    await expect(chips.getByRole('button', { name: /Control Panel/ })).toHaveCount(0)
  })

  test('a class used here is still a chip after a reload (ADR-186 D5, DEF-096)', async ({ page }) => {
    const cube = await boot(page)
    await page.touchscreen.tap(cube.x, cube.y)
    await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
    const set = page.getByRole('button', { name: /^Set$/ }).first()
    await set.scrollIntoViewIfNeeded()
    await set.tap()
    const zone = picker(page).getByRole('option').filter({ hasText: 'IfcSpatialZone' })
    await zone.scrollIntoViewIfNeeded()
    await zone.tap()
    await expect(picker(page)).toHaveCount(0)

    await page.reload()
    await expect(page.locator('#canvas-container canvas')).toBeVisible()
    await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null)).toBe(true)
    await page.touchscreen.tap(cube.x, cube.y)
    await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
    const chips = page.getByTestId('ifc-quick-picks')
    await chips.scrollIntoViewIfNeeded()
    // The reloaded scene is the default one, so the cube has no class: the used one leads the chips.
    await expect(chips.getByRole('button').first()).toHaveText(/Spatial Zone/)
  })

  test('the picker opens on the line equipment; building elements are folded', async ({ page }) => {
    const cube = await boot(page)
    await page.touchscreen.tap(cube.x, cube.y)
    await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
    const set = page.getByRole('button', { name: /^Set$/ }).first()
    await set.scrollIntoViewIfNeeded()
    await set.tap()

    const options = picker(page).getByRole('option')
    await expect(options.first()).toContainText('IfcRailing')
    await expect(options.filter({ hasText: 'IfcColumn' })).toHaveCount(0)
    await picker(page).getByRole('button', { name: /Structural/ }).tap()
    await expect(options.filter({ hasText: 'IfcColumn' })).toHaveCount(1)
    // A search reaches inside a folded group without opening it.
    await picker(page).locator('input').fill('stair')
    await expect(options.filter({ hasText: 'IfcStairFlight' })).toHaveCount(1)
  })
})
