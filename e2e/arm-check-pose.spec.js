import { test, expect, devices } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * The pose behind an arm check's answer, drawn on the arm (ADR-197 D10). Measured off
 * the drawn arm (the TCP marker's world position), not off what was handed to it: the
 * judge and the drawing read the same URDF by different code.
 */
async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await page.waitForFunction(() => window.__easyExtrude?.tcpState)
}
const store = (page, body) => page.evaluate(async (body) => {
  const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
  return new Function('s', body)(useUIStore.getState())
}, body)
const pick = (page, name) => store(page, `s.callbacks.outlinerOnSelect(s.outlinerItems.find(i => i.name === ${JSON.stringify(name)}).id)`)

/** The bundled robot cell with both arm questions asked of its workpiece, plus what `more` adds. */
function cell(name, more = () => {}) {
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_robotics_context.json', import.meta.url), 'utf8'))
  doc.meta.name = name
  doc.acceptance = [
    { ref: 'a_reach', mode: 'static', predicate: { kind: 'robot_reach', robot: 'robot_base', target: 'workpiece' }, requires: [] },
    { ref: 'a_clear', mode: 'static', predicate: { kind: 'collision_free', robot: 'robot_base', target: 'workpiece' }, requires: [] },
  ]
  more(doc.specification)
  return doc
}
async function load(page, doc) {
  const chooser = page.waitForEvent('filechooser')
  await store(page, `s.callbacks.onImportCtxJson()`)
  await (await chooser).setFiles({ name: 'cell.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => store(page, 'return s.context.docMeta?.name ?? null')).toBe(doc.meta.name)
}
const partOf = (doc) => doc.specification.layout.entities.find(e => e.ref === 'workpiece')

/** How far each robot's tool tip is from the surface of the part standing at `at`, mm. */
async function tipToPart(page, doc, at = partOf(doc).position) {
  const size = partOf(doc).dimensions
  const { robots } = await page.evaluate(() => window.__easyExtrude.tcpState())
  return robots.map(({ marker }) => {
    const over = ['x', 'y', 'z'].map(a => Math.abs(marker[a] - at[a]) - size[a] / 2)
    return Math.hypot(...over.map(d => Math.max(0, d))) + Math.abs(Math.min(0, Math.max(...over)))
  })
}
const row = (page, kind) => page.locator(`[data-sensing-row^="${kind}:"]`).first()
const isAt = (page, doc, at) => expect.poll(async () => (await tipToPart(page, doc, at))[0]).toBeLessThan(0.5)
const isAway = (page, doc, at) => expect.poll(async () => (await tipToPart(page, doc, at))[0]).toBeGreaterThan(100)

test('the arm goes to the part, follows it when it moves, and comes back', async ({ page }) => {
  await boot(page)
  const doc = cell('pose')
  await load(page, doc)
  await pick(page, partOf(doc).name)
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
  await isAway(page, doc)

  const clear = row(page, 'collision_free')
  await clear.getByRole('button', { name: 'Show this pose' }).click()
  await isAt(page, doc)
  await expect(clear).toContainText(/The arm shows one of the \d+ directions that work/)

  // Moved TWICE: a pose left from the last place would show.
  const p = partOf(doc).position
  const x = page.locator('[data-section-title="Location (World)"] input[type="number"]').first()
  const setX = async (v) => { await x.fill(String(v)); await x.press('Enter') }
  for (let round = 0; round < 2; round++) {
    await setX(p.x + 60)
    await isAt(page, doc, { ...p, x: p.x + 60 })
    await setX(p.x)
    await isAt(page, doc)
  }
  // Out of reach there is no answer, so no pose — and it returns with the answer.
  await setX(p.x + 3000)
  await expect(clear.locator('[data-sensing-verdict]')).toHaveText('cannot tell yet')
  await expect(clear.locator('[data-shown-pose]')).toHaveCount(0)
  await isAway(page, doc)
  await setX(p.x)
  await isAt(page, doc)

  // The other question takes the arm over; pressing again puts it back.
  const reach = row(page, 'robot_reach')
  await reach.getByRole('button', { name: 'Show this pose' }).click()
  await expect(clear.getByRole('button', { name: 'Show this pose' })).toBeVisible()
  await isAt(page, doc)
  await reach.getByRole('button', { name: 'Put the arm back' }).click()
  await isAway(page, doc)

  // Selecting something else ends it: the row that says what is shown is gone.
  await clear.getByRole('button', { name: 'Show this pose' }).click()
  await isAt(page, doc)
  await pick(page, 'Pick table')
  await isAway(page, doc)
  expect(await store(page, 'return s.context.armCheck')).toBe(null)
})

test('a "no" shows where the arm touches, and a hidden robot says so', async ({ page }) => {
  await boot(page)
  const doc = cell('stopped', (spec) => {
    const part = spec.layout.entities.find(e => e.ref === 'workpiece')
    spec.layout.entities.push({ ref: 'lid', type: 'Solid', name: 'lid', dimensions: { x: 400, y: 400, z: 400 }, position: { ...part.position } })
    spec.trace.push({ ...spec.trace.find(t => t.to === 'workpiece'), to: 'lid' })
  })
  await load(page, doc)
  await pick(page, partOf(doc).name)
  if (await page.locator('[data-properties-tab]').count()) await page.locator('[data-properties-tab]').click()
  const clear = row(page, 'collision_free')
  await expect(clear.locator('[data-sensing-verdict]')).toHaveText('no')
  await clear.getByRole('button', { name: 'Show this pose' }).click()
  await expect(clear).toContainText(/The arm shows where the .* touches “\w+” at the part/)
  await isAt(page, doc)

  const robotId = await store(page, `return s.outlinerItems.find(i => i.name === 'robot_base').id`)
  await page.evaluate(async (id) => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    useUIStore.getState().callbacks.outlinerOnVisible(id, false)
  }, robotId)
  await expect(clear).toContainText('The robot is hidden')
  await clear.getByRole('button', { name: 'Show the robot' }).click()
  await expect(clear).toContainText('The arm shows where')
  await isAt(page, doc)
})

test('with two robots, only the one the check names moves', async ({ page }) => {
  await boot(page)
  const doc = cell('two robots', (spec) => {
    const of = ref => spec.layout.entities.find(e => e.ref === ref)
    spec.layout.entities.push(
      { ...of('robot_base'), ref: 'second_base', name: 'second_base', position: { ...of('robot_base').position, y: of('robot_base').position.y + 2500 } },
      { ...of('tcp'), ref: 'second_tcp', name: 'second_tcp', parentRef: 'second_base' })
    for (const [from, to] of [['robot_base', 'second_base'], ['tcp', 'second_tcp']]) spec.trace.push({ ...spec.trace.find(t => t.to === from), to })
  })
  await load(page, doc)
  await pick(page, partOf(doc).name)
  const before = await tipToPart(page, doc)
  expect(before).toHaveLength(2)
  await store(page, `s.callbacks.onShowArmCheck('a_reach')`)
  await expect.poll(async () => Math.min(...await tipToPart(page, doc))).toBeLessThan(0.5)
  const after = await tipToPart(page, doc)
  expect(after.filter((d, i) => Math.abs(d - before[i]) > 1)).toHaveLength(1)
})

test.describe('phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['Pixel 5']
  test.use(phone)
  test('the arm is in view beside the open Properties', async ({ page }) => {
    await boot(page)
    const doc = cell('phone')
    await load(page, doc)
    await pick(page, partOf(doc).name)
    await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
    const button = row(page, 'collision_free').getByRole('button', { name: 'Show this pose' })
    await button.scrollIntoViewIfNeeded()
    await button.tap()
    await isAt(page, doc)
    // The open panel dims the view; closing it leaves the arm where it is.
    await page.locator('[data-properties-close]').tap()
    await isAt(page, doc)
  })
})
