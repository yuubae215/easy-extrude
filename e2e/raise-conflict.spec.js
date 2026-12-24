import { test, expect } from '@playwright/test'

/**
 * Putting a conflict up for a decision, from the screen (#483): the Floor tab
 * asked for it while no button did it. Raise → undo → raise → close → raise
 * again, and what the Floor tab says after a decision. Phone half:
 * `raise-conflict-phone.spec.js`.
 */

const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)

async function negotiate(page, template) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, `return s.callbacks.onContextNegotiate()`)
  await expect(page.locator('[data-floor-tabs]')).toBeVisible()
}

const tab = (page, name) => page.locator('[data-floor-tabs]').getByRole('button', { name: new RegExp(`^${name}`) })
const agenda = (page) => store(page, 'return s.context.agendaRows.map(r => ({ state: r.state, by: r.by, supersedes: r.supersedes ?? null }))')
const CONFLICT = 'conflict_v_camera_standoff'

test('a conflict is raised from its Matrix card, undone, closed and raised again', async ({ page }) => {
  await negotiate(page, 'cell_region')

  // The empty Floor tab leads to a button that raises, in view.
  await tab(page, 'Floor').click()
  await page.locator('[data-raise-from-matrix]').click()
  await expect(page.locator('[data-raise-conflict]').first()).toBeInViewport()

  // Nobody is assumed: with no approval right held, the person says who raises it.
  const raise = page.locator(`[data-raise-conflict="${CONFLICT}"]`)
  await expect(raise).toBeDisabled()
  const who = raise.locator('xpath=..').getByLabel('Who raises it')
  await who.selectOption('robot_engineer')
  await raise.click()

  // One open item: the button is now the way to it.
  const raised = page.locator(`[data-raised-conflict="${CONFLICT}"]`)
  await expect(raised).toBeVisible()
  await expect(raise).toHaveCount(0)
  expect(await agenda(page)).toEqual([{ state: 'open', by: 'robot_engineer', supersedes: null }])

  await page.keyboard.press('Control+z')
  await expect(raise).toBeVisible()
  expect(await agenda(page)).toEqual([])
  if (await raise.isDisabled()) await who.selectOption('robot_engineer')
  await raise.click()

  await raised.click()
  await expect(page.getByText('raised by robot_engineer')).toBeVisible()
  await expect(tab(page, 'Floor').locator('span')).toHaveText('1')

  // Closing names who closed it, too — and the badge stops counting it.
  const close = page.getByRole('button', { name: 'Close without deciding', exact: true })
  await expect(close).toBeDisabled()
  await page.getByLabel('Who closes it').selectOption('vision_engineer')
  await close.click()
  await expect(tab(page, 'Floor').locator('span')).toHaveCount(0)

  // Raised again = a new item that names the one it follows.
  await tab(page, 'Matrix').click()
  await expect(raise).toHaveText('Raise again for a decision')
  await who.selectOption('robot_engineer')
  await raise.click()
  const rows = await agenda(page)
  expect(rows.map(r => r.state)).toEqual(['closed_undecided', 'open'])
  expect(rows[1].supersedes).toBeTruthy()
})

test('after Decide the Floor tab says the conflict itself is still open', async ({ page }) => {
  await negotiate(page, 'cell_region')
  // Owners are declared on the Questions tab; the answers are not what this test is about.
  for (;;) {
    const left = await store(page, `const q = s.context.form.find(q => q.answerKind === 'owner'); if (!q) return 0
      const r = s.context.requirements.find(r => r.ref === q.target)
      s.callbacks.onAnswerQuestion(q.ref, q, { owner: r.by })
      return s.context.form.filter(q => q.answerKind === 'owner').length`)
    if (left === 0) break
    await expect.poll(() => store(page, `return s.context.form.filter(q => q.answerKind === 'owner').length`)).toBeLessThan(left)
  }
  await tab(page, 'Floor').click()
  // One approval right held: that role raises it, no choosing needed.
  await page.getByTitle('Approve as robot_engineer').click()
  await tab(page, 'Matrix').click()
  await page.locator(`[data-raise-conflict="${CONFLICT}"]`).click()
  await page.locator(`[data-raised-conflict="${CONFLICT}"]`).click()
  await page.getByTitle('Approve as vision_engineer').click()
  await page.getByRole('button', { name: 'Decide', exact: true }).click()

  await expect(page.locator(`[data-decided-still-open="${CONFLICT}"]`)).toContainText('v_camera_standoff is still ◐ awaiting approval')
  await expect(tab(page, 'Floor').locator('span')).toHaveCount(0)
})

test('the read-only persona view offers no raising', async ({ page }) => {
  await negotiate(page, 'cell_region')
  await store(page, 's.callbacks.onContextExit()')
  await store(page, 's.callbacks.onContextRegionGhost()')
  await expect(page.locator('[data-variable-header="v_camera_standoff"]')).toBeAttached()
  await expect(page.locator('[data-raise-conflict]')).toHaveCount(0)
})
