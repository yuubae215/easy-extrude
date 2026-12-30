import { test, expect } from '@playwright/test'
import { boot } from './measuring.js'
import { store } from './uiStore.js'

/**
 * The help is looked up by what one wants to do, on a phone (ADR-249), and what it says
 * works: a few of its rows are followed press by press. That every operation has a row:
 * `src/HelpCensus.test.js`.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const shot = (page, name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/${name}.png` })
const row = (page, id) => page.locator(`[data-help-topic="${id}"]`)
async function openHelp(page) {
  await page.getByRole('button', { name: /^More/ }).tap()
  await page.getByRole('button', { name: 'Help', exact: true }).tap()
  await expect(page.getByRole('dialog', { name: 'Help' })).toBeVisible()
}

test('looked up in Japanese, it says the steps and opens the place; coming back, it is where it was', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: /^More/ }).tap()
  await page.getByRole('button', { name: 'Help', exact: true }).tap()
  if (process.env.SHOT) await page.waitForTimeout(600)   // the picture is taken after it has come in
  await shot(page, 'help-1')
  expect(await page.locator('[data-help-list]').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await page.getByLabel('Search the help').fill('レーンをまたぐ')
  await expect(page.locator('[data-help-topic]').first()).toHaveAttribute('data-help-topic', 'flow-next')
  await row(page, 'flow-next').getByRole('button').first().tap()
  await expect(row(page, 'flow-next')).toContainText('Press the place where the first one puts them.')
  await shot(page, 'help-2')
  await row(page, 'flow-next').getByRole('button', { name: 'Open Flow' }).tap()
  await expect(page.getByRole('dialog', { name: 'Help' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Show the scene as' }).getByRole('button', { name: 'Flow' })).toBeInViewport()
  expect(await store(page, 'return s.outlinerForm')).toBe('flow')

  await page.touchscreen.tap(380, 400)
  await openHelp(page)
  await expect(row(page, 'flow-next')).toContainText('Press the place where the first one puts them.')
  await page.getByRole('button', { name: 'Close the help' }).tap()
  await expect(page.getByRole('dialog', { name: 'Help' })).toHaveCount(0)
})

test('the steps carry the pictures of their buttons, and a gesture is drawn', async ({ page }) => {
  await boot(page)
  await openHelp(page)
  for (const id of ['view', 'pull', 'measure', 'link', 'flow-next']) {
    await row(page, id).getByRole('button').first().tap()
    await expect(row(page, id).locator('[data-help-figure] svg').first()).toBeVisible()
    await row(page, id).scrollIntoViewIfNeeded()
    if (process.env.SHOT) await page.waitForTimeout(400)
    await shot(page, `help-fig-${id}`)
  }
  await row(page, 'move').getByRole('button').first().tap()
  await expect(row(page, 'move').locator('[data-help-icon] svg')).toHaveCount(8)
  await shot(page, 'help-icons')
  expect(await page.locator('[data-help-list]').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
})

test.describe('on a phone in Japanese', () => {
  test.use({ locale: 'ja-JP' })
  test('it begins in Japanese, changes to English at a press, and stays so', async ({ page }) => {
    await boot(page)
    await openHelp(page)
    await expect(page.getByText('何をしたいですか？')).toBeVisible()
    await shot(page, 'help-ja-1')
    for (const id of ['view', 'move', 'flow-next']) {
      await row(page, id).getByRole('button').first().tap()
      await row(page, id).scrollIntoViewIfNeeded()
      if (process.env.SHOT) await page.waitForTimeout(400)
      await shot(page, `help-ja-${id}`)
    }
    await expect(row(page, 'flow-next').getByRole('button', { name: 'Flow を開く' })).toBeVisible()
    expect(await page.locator('[data-help-list]').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
    await page.getByRole('button', { name: 'English' }).tap()
    await expect(row(page, 'flow-next')).toContainText('Press the place where the first one puts them.')
    await page.reload()
    await openHelp(page)
    await expect(page.getByText('What do you want to do?')).toBeVisible()
  })
})

test('what it says works: measure from its button, and nothing found has a way out', async ({ page }) => {
  await boot(page)
  await openHelp(page)
  await page.getByLabel('Search the help').fill('qqq')
  await page.getByRole('button', { name: 'see everything' }).tap()
  await row(page, 'measure').getByRole('button').first().tap()
  await row(page, 'measure').getByRole('button', { name: 'Open Add' }).tap()
  await page.getByText('Measure Line', { exact: true }).tap()
  await expect(page.getByTestId('mobile-toolbar').getByText('Keep')).toBeVisible()
  await page.getByTestId('mobile-toolbar').getByText('Done').tap()
})

test.describe('with a keyboard', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false })
  test('? opens it, typing goes to the search and not to the 3D view, Esc closes it', async ({ page }) => {
    await boot(page)
    await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeInViewport()
    await page.keyboard.press('?')
    await page.keyboard.type('move')
    await expect(page.getByLabel('Search the help')).toHaveValue('move')
    await expect(page.locator('[data-help-topic]').first()).toBeVisible()
    await page.locator('[data-help-topic="move"]').getByRole('button').first().click()
    await shot(page, 'help-3')
    await page.getByLabel('Search the help').fill('view')
    await page.locator('[data-help-topic="view"]').getByRole('button').first().click()
    await expect(page.locator('[data-help-figure="view"]')).toContainText('Right button: turn')
    await shot(page, 'help-4')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Help' })).toHaveCount(0)
    expect(await page.evaluate(() => window.__easyExtrude.selectionState().names)).not.toEqual([])
  })
})
