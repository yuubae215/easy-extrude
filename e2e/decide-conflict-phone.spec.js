import { test, expect, devices } from '@playwright/test'
import { store } from './uiStore.js'

/** Deciding a conflict that has no Decision yet, by touch on a phone's width (ADR-199). Desktop half: `decide-conflict.spec.js`. */
test.use({ ...devices['Pixel 5'] })

async function negotiate(page, template) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Toggle properties panel' })).toBeVisible()
  await store(page, `return s.callbacks.onSelectTemplate('${template}')`)
  await expect.poll(() => store(page, 'return !!s.context.variableStandings')).toBe(true)
  await store(page, `return s.callbacks.onContextNegotiate()`)
  await expect(page.locator('[data-floor-tabs]')).toBeVisible()
}

/** Every requirement is owned by its author. How the answers are typed is the Questions tab's own test. */
async function declareOwners(page) {
  for (;;) {
    const left = await store(page, `const q = s.context.form.find(q => q.answerKind === 'owner'); if (!q) return 0
      const r = s.context.requirements.find(r => r.ref === q.target)
      s.callbacks.onAnswerQuestion(q.ref, q, { owner: r.by })
      return s.context.form.filter(q => q.answerKind === 'owner').length`)
    if (left === 0) break
    await expect.poll(() => store(page, `return s.context.form.filter(q => q.answerKind === 'owner').length`)).toBeLessThan(left)
  }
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
  await declareOwners(page)
  const [a, b] = await store(page, `return s.context.conflicts[0].between.map(r => s.context.requirements.find(q => q.ref === r).by)`)
  await raise(page, CONFLICT, a)
  await page.getByTitle(`Approve as ${b}`).tap()

  const value = page.getByLabel('Value to decide')
  await value.tap()
  await value.fill('500')
  await page.getByLabel('Reason for the decision').fill('A longer lens keeps the resolution')
  const decide = page.locator(`[data-decide="${CONFLICT}"]`)
  await decide.scrollIntoViewIfNeeded()
  expect((await decide.boundingBox()).height).toBeGreaterThanOrEqual(44)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await decide.tap()
  await expect(page.locator(`[data-decided-value="${CONFLICT}"]`)).toContainText('v_working_distance = 500 mm')
})
