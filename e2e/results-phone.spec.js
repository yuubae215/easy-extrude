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

test('earlier projects that cared about the same are counted while recording, and stand first beside this one', async ({ page }) => {
  const past = (ref, project, on, mix, takt, values) => ({ ref: `out_${ref}`, on, stage: 'ran', project, people: [{ actor: 'boss', role: 'productionEng', mix }],
    values, numbers: [{ element: 'takt', unit: 's', expected: [{ by: 'boss', op: '<=', value: 7 }], actual: { value: takt, basis: 'measured' } }], why: 'Slower, further away' })
  const distance = value => ({ variable: 'v_robot_distance', value, unit: 'mm' })
  const shelf = [
    past('d', 'Tray loader', '2026-12-04', { D: 35, Q: 25, C: 15, S: 25 }, 5, [distance(600)]),
    past('b', 'Bin picking, dock B', '2026-11-20', { D: 20, Q: 20, C: 15, S: 45 }, 7.6, [{ variable: 'v_other', value: 3, unit: 'mm' }]),
    past('a', 'Pallet cell, line 3', '2026-11-18', { D: 15, Q: 20, C: 15, S: 50 }, 6.9, [distance(820), { variable: 'v_other', value: 3, unit: 'mm' }]),
  ]
  await page.addInitScript(kept => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1'); localStorage.setItem('ee_results', kept) } catch { /* storage denied */ } }, JSON.stringify(shelf))
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_together_context.json', import.meta.url), 'utf8'))
  Object.assign(doc.decisions[0].nominals, { v_opening: 128, v_lift: 136 })
  await open(page, doc)

  await page.getByRole('button', { name: 'Record result' }).tap()
  const hint = page.locator('[data-alike-hint]'), closest = page.getByRole('group', { name: 'Closest to' }), alike = page.getByRole('region', { name: '2 projects alike' })
  await expect(hint).toContainText('Fill in all four')
  await page.getByRole('button', { name: 'Cheap and fast' }).tap()
  await expect(hint).toContainText('No earlier project cared about the same yet')
  await page.getByRole('button', { name: 'Nobody gets hurt' }).tap()
  await expect(hint).toContainText('2 earlier projects cared about the same')
  await shot(page, 'alike-hint')
  await hint.getByRole('button', { name: 'Show' }).tap()

  // The nearest first, although it is the oldest; the other one is still there, below.
  await expect(closest.getByRole('button', { name: 'This project' })).toHaveAttribute('aria-pressed', 'true')
  await expect(alike.locator('[data-result]')).toHaveText([/Pallet cell, line 3.*Nobody gets hurt/, /Bin picking, dock B.*Leans to Nobody gets hurt/])
  await expect(page.getByRole('region', { name: /Other priorities/ })).toContainText('Tray loader')
  await shot(page, 'alike-list')
  await alike.getByRole('button', { name: /Pallet cell/ }).tap()
  const beside = page.locator('[data-beside]')
  await expect(beside.getByRole('row', { name: /v_robot_distance/ })).toContainText('820 mm')
  await expect(beside).toContainText('Decided only there: v_other 3 mm')
  await expect(beside.getByRole('row', { name: /Takt time/ })).toContainText('calculated', { timeout: 30_000 })
  expect(await results(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await shot(page, 'alike-beside')

  await closest.getByRole('button', { name: 'Never stop the line' }).tap()
  await expect(page.getByRole('region', { name: '1 project alike' })).toContainText('Tray loader')
  await closest.getByRole('button', { name: 'Never stop the line' }).tap()
  await expect(cards(page).first()).toContainText('Tray loader')

  // Closing leads back to what was being recorded, with what was typed.
  await page.getByRole('button', { name: 'Close Results' }).tap()
  await expect(page.getByLabel('Safety, line_manager')).toHaveValue('50')
})
