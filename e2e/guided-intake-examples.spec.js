import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/**
 * From an empty project to a finished requirement without typing — Issue #480.
 *
 * On a phone, the guided intake put a blank form first: three names and five
 * numbers to invent before one requirement stood. Each step now offers examples.
 * This lane walks all the steps and never touches the keyboard.
 *
 * What it cannot see: whether the examples are the ones a person would want.
 */
const { defaultBrowserType: _, ...phone } = devices['iPhone SE']
test.use(phone)

const pick = (page, id) => page.locator(`[data-guided-example="${id}"]`)
const press = (page, name) => page.getByRole('button', { name, exact: true }).tap()

async function openApp(page, { home }) {
  await page.addInitScript(skipHome => {
    try {
      localStorage.setItem('ee_onboarded', '1')
      if (skipHome) localStorage.setItem('ee_home', 'skip')
    } catch { /* denied */ }
  }, !home)
  await page.goto('/easy-extrude/')
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
}

async function guidedFromStartMenu(page) {
  await press(page, 'More actions')
  await press(page, 'Start')
  await press(page, 'Guided intake (wizard)')
}

/**
 * Every way into the guided intake. They differ in whether the requirements
 * panel is open behind it, and from the start screen it is not: `+ Add` did
 * nothing there while this lane walked only the first route (#480).
 */
const ROUTES = {
  'the requirements templates': async page => {
    await openApp(page, { home: false })
    await page.getByRole('button', { name: /^Not checked yet/ }).first().tap()
    await page.getByRole('button', { name: /^Empty Project/ }).tap()
    await press(page, '▶ Start guided intake')
  },
  'the Guided Intake card': async page => {
    await openApp(page, { home: false })
    await page.getByRole('button', { name: /^Not checked yet/ }).first().tap()
    await page.getByRole('button', { name: /^Guided Intake/ }).tap()
  },
  'the start screen': async page => {
    await openApp(page, { home: true })
    await page.getByRole('button', { name: /^Empty project/ }).tap()
    await guidedFromStartMenu(page)
  },
}
const openGuided = ROUTES['the requirements templates']

/** In sight and on top where a finger would press it, without scrolling first. */
const inSight = locator => expect.poll(() => locator.evaluate(el => {
  const r = el.getBoundingClientRect()
  return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
})).toBe(true)

for (const [route, open] of Object.entries(ROUTES)) {
  test(`an empty project reaches the review by picking only, from ${route}`, async ({ page }) => {
    await open(page)

    // No text field stands in front of the first choice.
    await expect(pick(page, 'vision_engineer')).toBeVisible()
    await expect(page.getByPlaceholder('a_robot')).toHaveCount(0)

    await pick(page, 'vision_engineer').tap()
    await inSight(page.getByRole('button', { name: '+ Add Actor', exact: true }))
    await press(page, '+ Add Actor')
    await expect(pick(page, 'vision_engineer')).toHaveCount(0)   // added, so not offered again
    await inSight(page.getByRole('button', { name: 'Next →', exact: true }))
    await press(page, 'Next →')

    await inSight(page.getByText('What is being decided?', { exact: true }))
    await pick(page, 'v_camera_distance').tap()
    await inSight(page.getByRole('button', { name: '+ Add Variable', exact: true }))
    await press(page, '+ Add Variable')
    await press(page, 'Next →')

    await inSight(page.getByText('What must hold?', { exact: true }))
    await expect(page.locator('[data-guided-example]')).toHaveCount(2)   // only what limits the camera distance
    await pick(page, 'r_camera_detail').tap()
    await inSight(page.getByRole('button', { name: '+ Add Requirement', exact: true }))
    await press(page, '+ Add Requirement')
    await press(page, 'Review →')
    await expect(page.getByText('1 actor · 1 variable · 1 requirement')).toBeVisible()
    await press(page, '✓ Finish')
    await expect(page.locator('[data-guided-example]')).toHaveCount(0)
  })
}

test('writing your own is one tap away, and Cancel comes back to the examples', async ({ page }) => {
  await openGuided(page)
  await press(page, '✎ Write my own')
  await expect(page.getByPlaceholder('a_robot')).toHaveValue('')
  await inSight(page.getByRole('button', { name: 'Cancel', exact: true }))
  await press(page, 'Cancel')
  await pick(page, 'robot_engineer').tap()
  await expect(page.getByPlaceholder('a_robot')).toHaveValue('robot_engineer')
  await inSight(page.getByRole('button', { name: 'Cancel', exact: true }))
  await press(page, 'Cancel')
  await expect(pick(page, 'robot_engineer')).toBeVisible()   // nothing was added
})

test('Expert form: Cancel closes the new variable and drops what was typed', async ({ page }) => {
  await openGuided(page)
  await press(page, 'Expert form')
  await press(page, '▸ Variables')
  const name = page.getByPlaceholder('v_reach', { exact: true }).first()
  await name.fill('v_mistake')
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().tap()
  await expect(page.getByRole('button', { name: '+ Add Variable', exact: true })).toHaveCount(0)
  await press(page, '▸ Variables')
  await expect(name).toHaveValue('')
})

test('what was added can be removed from its row, and Undo brings it back', async ({ page }) => {
  await ROUTES['the start screen'](page)
  await pick(page, 'vision_engineer').tap()
  await press(page, '+ Add Actor')
  const remove = page.getByRole('button', { name: 'Remove vision_engineer', exact: true })
  await remove.tap()
  await expect(remove).toHaveCount(0)
  await expect(pick(page, 'vision_engineer')).toBeVisible()   // offered again
  await page.getByRole('button', { name: /^Undo/ }).tap()
  await expect(remove).toBeVisible()
  await press(page, 'Expert form')
  await remove.tap()
  await expect(remove).toHaveCount(0)
})

test('an empty scene does not lay its first moves over the form', async ({ page }) => {
  await openApp(page, { home: true })
  await page.getByRole('button', { name: /^Empty project/ }).tap()
  await store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems[0].id)`)
  await page.keyboard.press('Delete')
  const firstMoves = page.locator('[data-empty-scene-prompt]')
  await expect(firstMoves).toBeVisible()
  await guidedFromStartMenu(page)
  await expect(pick(page, 'vision_engineer')).toBeVisible()
  await expect(firstMoves).toHaveCount(0)
})

test('closing the requirements panel halfway does not stop the form', async ({ page }) => {
  await openGuided(page)
  await pick(page, 'vision_engineer').tap()
  await press(page, '+ Add Actor')
  await press(page, 'Next →')
  await pick(page, 'v_camera_distance').tap()
  await press(page, '+ Add Variable')
  await store(page, 's.callbacks.onContextExit()')
  await press(page, 'Next →')
  await pick(page, 'r_camera_detail').tap()
  await press(page, '+ Add Requirement')
  await press(page, 'Review →')
  await expect(page.getByText('1 actor · 1 variable · 1 requirement')).toBeVisible()
})
