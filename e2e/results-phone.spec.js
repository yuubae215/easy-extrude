import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { store } from './uiStore.js'

/**
 * How a project turned out is recorded and looked at beside the others, on a phone (ADR-254).
 * What a result keeps: `src/context/Outcomes.test.js`.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }) } }
const record = page => page.getByRole('dialog', { name: 'Record result' }), results = page => page.getByRole('dialog', { name: 'Results' })
const cards = page => page.locator('[data-result]')

const example = () => {
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_together_context.json', import.meta.url), 'utf8'))
  Object.assign(doc.actors.find(a => a.ref === 'line_manager'), { endUser: true, mix: { D: 40, Q: 25, C: 15, S: 20 } })
  Object.assign(doc.decisions[0].nominals, { v_opening: 128, v_lift: 136 })
  return doc
}
async function open(page, doc) {
  const chooser = page.waitForEvent('filechooser')
  await store(page, 's.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'cell.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  const replace = page.getByRole('button', { name: /replace/i })
  await expect.poll(async () => { if (await replace.isVisible()) await replace.tap(); return store(page, 'return s.context.active') }, { timeout: 30_000 }).toBe(true)
}

test('recorded when decided and after running, found again from the start screen, and there once', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  await open(page, example())

  await shot(page, 'entry')
  await page.getByRole('button', { name: 'Record result' }).tap()
  const takt = page.locator('[data-outcome-row="takt"]')
  await expect(takt).toContainText('calculated', { timeout: 30_000 })
  await expect(page.locator('[data-outcome-people]')).toContainText('line_manager · production eng · D 40 Q 25 C 15 S 20')
  expect(await record(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await shot(page, 'record')

  // A word is no number, and it says so instead of leaving it out.
  const cost = page.getByLabel('Equipment cost, JPY')
  await cost.fill('about 7M')
  await expect(record(page)).toContainText('is not a number')
  await expect(page.getByRole('button', { name: 'Save this result' })).toBeDisabled()
  await cost.fill('7,200,000')
  await page.getByLabel('Why it settled here').fill('The jaw clears the tray')
  await page.getByRole('button', { name: 'Save this result' }).tap()

  await expect(results(page)).toContainText('Recorded.')
  await expect(cards(page)).toHaveCount(1)
  await expect(cards(page)).toContainText('7,200,000 JPY')
  await expect(cards(page)).toContainText('The jaw clears the tray')
  await shot(page, 'kept')

  // The file has it.
  const saved = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save project' }).tap()
  const file = JSON.parse(readFileSync(await (await saved).path(), 'utf8'))
  expect(file.outcomes).toHaveLength(1)
  expect(file.outcomes[0].numbers.find(n => n.element === 'takt').actual.basis).toBe('derived')
  await page.getByRole('button', { name: 'Close Results' }).tap()

  // After running: what was calculated is beside it, and is not kept as if it had been read.
  await page.getByRole('button', { name: 'Record result' }).tap()
  await page.getByRole('button', { name: 'After running' }).tap()
  await expect(record(page)).toContainText('Enter at least one number')
  await expect(takt).toContainText('calculated', { timeout: 30_000 })
  await page.getByLabel('Takt time, s').fill('6.4')
  await page.getByRole('button', { name: 'Save this result' }).tap()
  await expect(cards(page)).toHaveCount(2)
  await expect(cards(page).first()).toContainText('not met · measured')
  await expect(cards(page).first()).not.toContainText('calculated')
  await shot(page, 'after-running')

  // One undo takes the last one back, off the list too.
  await page.getByRole('button', { name: 'Close Results' }).tap()
  await store(page, 's.callbacks.onUndoClick()')
  await store(page, 's.callbacks.onOpenHome()')
  await page.getByRole('button', { name: 'Results' }).tap()
  await expect(cards(page)).toHaveCount(1)
  await shot(page, 'list')

  // The browser forgot; the file brings it back, and opened twice it is there once.
  await page.evaluate(() => localStorage.removeItem('ee_results'))
  await page.getByRole('button', { name: 'Close Results' }).tap()
  await expect(page.getByText('Start from a process layout')).toBeVisible()
  await store(page, 's.callbacks.onCloseHome()')
  await open(page, file)
  await open(page, file)
  await store(page, 's.callbacks.onShowResults()')
  await expect(cards(page)).toHaveCount(1)

  await cards(page).getByRole('button').first().tap()
  await cards(page).getByRole('button', { name: 'Remove…' }).tap()
  await cards(page).getByRole('button', { name: 'Remove', exact: true }).tap()
  await expect(results(page)).toContainText('No results yet')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ee_results')))).toEqual([])
})

test('where nobody said a ratio, it is asked while recording, and goes with one undo', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  await open(page, JSON.parse(readFileSync(new URL('../examples/cell_together_context.json', import.meta.url), 'utf8')))
  const save = page.getByRole('button', { name: 'Save this result' }), ask = page.getByRole('group', { name: 'What matters more to line_manager' })

  // Said by nobody: the result says so in words, with no empty shape.
  await page.getByRole('button', { name: 'Record result' }).tap()
  await expect(save).toBeEnabled({ timeout: 30_000 })
  await shot(page, 'ratio-ask')
  await save.tap()
  await expect(cards(page)).toContainText('No ratio was said')
  await expect(cards(page).locator('svg[data-mix-shape]')).toHaveCount(0)
  await shot(page, 'ratio-none')
  await page.getByRole('button', { name: 'Close Results' }).tap()

  await page.getByRole('button', { name: 'Record result' }).tap()
  await page.getByRole('button', { name: 'Never miss' }).tap()
  await page.getByLabel('Safety, line_manager').fill('much')
  await expect(record(page)).toContainText('“much” is not a number')
  await page.getByLabel('Safety, line_manager').fill('30')
  expect(await record(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await expect(save).toBeEnabled({ timeout: 30_000 })
  await shot(page, 'ratio-typed')
  await save.tap()
  await expect(cards(page).first()).toContainText('D 20 Q 45 C 15 S 30')
  await expect(cards(page).first().locator('svg[data-mix-shape]')).toHaveCount(1)
  await shot(page, 'ratio-kept')
  const saved = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save project' }).tap()
  const file = JSON.parse(readFileSync(await (await saved).path(), 'utf8'))
  expect(file.actors.find(a => a.ref === 'line_manager')).toMatchObject({ endUser: true, mix: { D: 20, Q: 45, C: 15, S: 30 } })

  await page.getByRole('button', { name: 'Close Results' }).tap()
  await store(page, 's.callbacks.onUndoClick()')
  await page.getByRole('button', { name: 'Record result' }).tap()
  await expect(ask).toBeVisible()
  await page.getByRole('button', { name: 'Close Record result' }).tap()
  await store(page, 's.callbacks.onShowResults()')
  await expect(cards(page)).toHaveCount(1)
})
