import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

/** Where people walk, said on a floor line and kept out of by the arm's check (ADR-197 D11). */
const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)
const pick = (page, name) => store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === ${JSON.stringify(name)}).id)`)
const layoutLine = page => page.evaluate(() => window.__easyExtrude.layoutSnapshot().entities.find(e => e.type === 'AnnotatedLine'))

test('a floor line says people walk there: the arm keeps out, and the answer follows the line', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await page.waitForFunction(() => window.__easyExtrude?.tcpState)
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_robotics_context.json', import.meta.url), 'utf8'))
  const entities = doc.specification.layout.entities
  const part = entities.find(e => e.ref === 'workpiece')
  const { x, y } = part.position
  // A line of the document, 3 m away: a Route nobody has said anything about.
  entities.push({ ref: 'aisle', type: 'AnnotatedLine', name: 'Aisle', placeType: 'Route', vertices: [{ x: x + 3000, y: y - 2000 }, { x: x + 3000, y: y + 2000 }] })
  doc.specification.trace.push({ ...doc.specification.trace.find(t => t.to === 'workpiece'), to: 'aisle' })
  doc.meta.name = 'people'
  doc.acceptance = [{ ref: 'a_clear', mode: 'static', predicate: { kind: 'collision_free', robot: 'robot_base', target: 'workpiece' }, requires: [] }]
  const chooser = page.waitForEvent('filechooser')
  await store(page, `s.callbacks.onImportCtxJson()`)
  await (await chooser).setFiles({ name: 'p.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => store(page, 'return s.context.docMeta?.name ?? null')).toBe('people')

  const row = page.locator('[data-sensing-row^="collision_free:"]').first()
  const verdict = row.locator('[data-sensing-verdict]')
  await pick(page, part.name)
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
  await expect(verdict).toHaveText('yes')
  await expect(row).toContainText('not said whether people walk on “aisle”')

  await pick(page, 'Aisle')
  await page.getByLabel('what passes').selectOption('people')
  await pick(page, part.name)
  await expect(verdict).toHaveText('cannot tell yet')
  await expect(row).toContainText('needs: the width of "aisle", where people walk')
  await pick(page, 'Aisle')
  const width = page.getByTestId('route-traffic').locator('input')
  await width.fill('800')
  await width.press('Enter')
  await pick(page, part.name)
  await expect(verdict).toHaveText('yes')
  await expect(row).toContainText('no pose of the arm reaches “aisle”')

  // The line is moved ON THE SCREEN, twice: the check must read where it is now.
  const moveTo = async (to) => {
    await pick(page, 'Aisle')
    const field = page.locator('[data-section-title="Location (World)"] input[type="number"]').first()
    await field.fill(String(to))
    await field.press('Enter')
    await expect.poll(async () => (await layoutLine(page)).vertices[0].x).toBeCloseTo(to, 3)
    await pick(page, part.name)
  }
  for (let round = 0; round < 2; round++) {
    await moveTo(x)
    await expect(verdict).toHaveText('no')
    await expect(row).toContainText('comes into “aisle”, where people walk')
    await moveTo(x + 3000)
    await expect(verdict).toHaveText('yes')
  }
  await store(page, 's.callbacks.onUndoClick()')
  await expect(verdict).toHaveText('no')
  expect((await layoutLine(page)).traffic).toEqual({ kind: 'people', width: 800 })
})
