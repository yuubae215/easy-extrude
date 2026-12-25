import { test, expect, devices } from '@playwright/test'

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

test('writing your own is one tap away, and so are the examples', async ({ page }) => {
  await openGuided(page)
  await press(page, '✎ Write my own')
  await expect(page.getByPlaceholder('a_robot')).toHaveValue('')
  await press(page, '← Back to examples')
  await pick(page, 'robot_engineer').tap()
  await expect(page.getByPlaceholder('a_robot')).toHaveValue('robot_engineer')
})
