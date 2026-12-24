/**
 * ADR-168 S1b — a declared relation is shown where its words point, and a
 * mismatch is on screen without selecting anything (D4).
 *
 * The pure layer (`ArrangementConfirmation.test.js`) proves every word has a
 * picture and that the picture sits where the word points. What only a running
 * app can show is that a Context document's `arrangements` actually reach the
 * Relations section and the viewport, and that the selection moves the focus.
 * The picture is read through `window.__easyExtrude.arrangements()`, not pixels.
 *
 * The document is the single-arm pick & place template turned into a context
 * document (the same `docFromLayout` the Home card uses), plus two actors, a
 * declared viewer and three relations — one holding, one broken, and two people
 * disagreeing — imported through the File → Import path a person uses.
 */
import { test, expect, devices } from '@playwright/test'

async function boot(page) {
  // The speaker picker sits in the Relations group, folded by default (#496):
  // open it as someone who unfolded it before would find it.
  await page.addInitScript(() => { try { localStorage.setItem('ee_properties_groups', JSON.stringify({ relations: true })) } catch { /* denied */ } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ }
  })
  await page.goto('/easy-extrude/')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude?.arrangements === 'function'))
    .toBe(true)
  return errors
}

async function importDoc(page, trayAt = null) {
  const doc = await page.evaluate(async (trayAt) => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    window.__ui = useUIStore
    const { docFromLayout } = await import('/easy-extrude/src/context/DocBuilder.js')
    const layout = (await import('/easy-extrude/examples/layout_pick_place_cell.json')).default
    const withViewer = JSON.parse(JSON.stringify(layout))
    if (trayAt) withViewer.entities.find(e => e.ref === 'output_tray').position = trayAt
    // Added BEFORE the document is built, so the viewer gets its trace like every
    // other template entity (an untraced entity is an orphan spec — ADR-046).
    withViewer.entities.push({
      ref: 'operator', type: 'CoordinateFrame', name: 'Operator', frameRole: 'viewer',
      position: { x: -1500, y: 0, z: 1600 },
    })
    const d = docFromLayout(withViewer, 'Relations e2e')
    d.actors = [{ ref: 'ann' }, { ref: 'ben' }]
    d.arrangements = [
      { ref: 'bin_on_bench', by: 'ann', subject: 'part_bin', sides: [{ of: 'worktable', contact: 'touching', toward: '+z' }] },
      { ref: 'bin_left',     by: 'ann', subject: 'part_bin', sides: [{ of: 'output_tray', contact: 'apart', toward: { dir: 'right', viewer: 'operator' } }] },
      { ref: 'work_ann',     by: 'ann', subject: 'work_1',   sides: [{ of: 'part_bin', contact: 'touching' }] },
      { ref: 'work_ben',     by: 'ben', subject: 'work_1',   sides: [{ of: 'part_bin', contact: 'apart' }] },
    ]
    return d
  }, trayAt)
  const chooser = page.waitForEvent('filechooser')
  await page.evaluate(() => window.__ui.getState().callbacks.onImportCtxJson())
  await (await chooser).setFiles({ name: 'relations.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.arrangements()?.model?.kind)).toBe('listed')
}

const snap = (page) => page.evaluate(() => window.__easyExtrude.arrangements())

test('関係の宣言が画面に出る — 不一致は何も選ばなくても見え、選ぶとその物の関係が語の指す先に描かれる (ADR-168 S1b)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)

  // Nothing selected: the counts, and only the broken / disputed relations drawn.
  let s = await snap(page)
  expect(s.focusRefs).toEqual([])
  expect(s.model.summary).toEqual({ relations: 4, mismatched: 2, conflicts: 1 })
  const kinds = s.picture.items.map(i => i.kind)
  expect(kinds).toContain('caption')
  expect(s.picture.items.some(i => i.kind === 'caption' && /^conflict on contact/.test(i.text))).toBe(true)
  // `bin_left` says RIGHT, but seen from the operator the bin is on the tray's left.
  // The picture stays neutral (C4); the caption's mark carries the mismatch.
  expect(s.picture.items.some(i => i.kind === 'viewerAxes' && i.tone === 'entityDefault')).toBe(true)
  expect(s.picture.items.some(i => i.kind === 'caption' && /direction ✗/.test(i.text)
    && i.segments.some(g => g.text === '✗' && g.tone === 'cautionTone')
    && i.segments.every(g => g.text === '✗' || g.tone !== 'cautionTone'))).toBe(true)

  // Select the workpiece through the section's own name link.
  await page.evaluate(() => window.__ui.getState().callbacks.onSelectRelationEntity('work_1'))
  await expect.poll(async () => (await snap(page)).focusRefs).toEqual(['work_1'])
  s = await snap(page)
  expect(s.model.rows.map(r => r.ref)).toEqual(['work_ann', 'work_ben'])
  // `touching` points at the bin's inner floor: the patch is under the workpiece.
  const patch = s.picture.items.find(i => i.kind === 'contactPatch')
  expect(patch).toBeTruthy()
  for (const c of patch.corners) expect(c[2]).toBeCloseTo(810, 3)

  // Select the bin: the holding relation's face is painted on the bench top.
  await page.evaluate(() => window.__ui.getState().callbacks.onSelectRelationEntity('part_bin'))
  await expect.poll(async () => (await snap(page)).focusRefs).toEqual(['part_bin'])
  s = await snap(page)
  const face = s.picture.items.find(i => i.kind === 'facePaint')
  expect(face.tone).toBe('entityDefault')
  for (const c of face.corners) expect(c[2]).toBeCloseTo(800, 3)

  // The section is on screen and says the counts in words.
  if (!(await page.evaluate(() => window.__ui.getState().nPanelVisible))) await page.keyboard.press('n')
  await expect(page.getByText('4 relations · 2 mismatched · 1 conflict')).toBeVisible()

  await expect(page.getByText('Relations (part_bin)')).toBeVisible()
  if (process.env.SHOT) {
    // A person's view of it: framed on the bin, the section scrolled into view.
    await page.keyboard.press('f')
    await page.waitForTimeout(1500)
    await page.getByText('Relations (part_bin)').scrollIntoViewIfNeeded()
    await page.screenshot({ path: process.env.SHOT })
  }

  expect(errors).toEqual([])
})

test('動かした物の関係は、話している人がいなくても差し出され、帯で話し手を選んで受けると文書に主張として入る (ADR-168 S2-1 → ADR-183 D3)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  if (!(await page.evaluate(() => window.__ui.getState().nPanelVisible))) await page.keyboard.press('n')

  // The tray stands on the bench (the template's old "above"); nobody claims it yet.
  await page.evaluate(() => window.__ui.getState().callbacks.onSelectRelationEntity('output_tray'))
  await expect.poll(async () => (await snap(page)).focusRefs).toEqual(['output_tray'])
  const speaker = page.getByTestId('relation-speaker')
  await expect(speaker).toHaveValue('')
  await expect(page.getByText(/Nobody is speaking/)).toBeVisible()

  const box = await page.locator('#canvas-container canvas').boundingBox()
  const grabAndDrop = async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.press('g')
    await page.keyboard.press('Enter')
  }

  // Nobody speaking: the drop still offers "resting on" — but asks who speaks
  // first, and Enter does not take it (a claim needs a claimant — ADR-168 D5,
  // none is guessed — ADR-183 D3).
  await grabAndDrop()
  const banner = page.getByTestId('offer-banner')
  await expect(banner).toHaveAttribute('data-phase', 'needs-speaker')
  await expect(page.getByTestId('offer-take')).toBeDisabled()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  await expect(banner).toBeVisible()
  expect((await snap(page)).model.rows.some(r => r.subject === 'output_tray' && r.by)).toBe(false)

  // Choosing in the banner makes Ann the session's speaker (ADR-183 D3).
  await page.getByTestId('offer-speaker').selectOption('ann')
  await expect.poll(async () => (await snap(page)).speaker).toBe('ann')
  await expect(speaker).toHaveValue('ann')
  const claim = page.getByRole('button', { name: 'Claim as ann' })
  await expect(claim).toBeVisible()
  // The offer's own words (the Relations section also lists the template's
  // unclaimed "resting on" relations since S2-2, so the text is scoped).
  await expect(page.getByText(/Output tray resting on/)).toBeVisible()
  await claim.click()

  // The claim is in the document, read back by the Relations section as holding.
  await expect.poll(async () => (await snap(page)).model.rows.map(r => `${r.by}:${r.subject}`)).toContain('ann:output_tray')
  const row = (await snap(page)).model.rows.find(r => r.by === 'ann' && r.subject === 'output_tray')
  expect(row.sides[0].of).toBe('worktable')
  expect(row.sides[0].contact).toMatchObject({ declared: 'touching', status: 'match' })
  expect(row.sides[0].toward).toMatchObject({ declared: '+z', status: 'match' })

  // Undo takes the claim back out — it went through the one doc-edit command.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await snap(page)).model.rows.some(r => r.by === 'ann' && r.subject === 'output_tray')).toBe(false)

  expect(errors).toEqual([])
})

test('旧 above / adjacent の文書を開くと持ち主のいない旧主張として並び、話している人の名前で引き取れる (ADR-168 S2-2)', async ({ page }) => {
  const errors = await boot(page)
  // The pick & place template as it was saved before S2-2: layout/1.0, its three
  // resting relations still said with the retired link word `above`, traced.
  const doc = await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    window.__ui = useUIStore
    const { docFromLayout } = await import('/easy-extrude/src/context/DocBuilder.js')
    const layout = JSON.parse(JSON.stringify((await import('/easy-extrude/examples/layout_pick_place_cell.json')).default))
    layout.version = 'layout/1.0'
    for (const u of layout.unclaimedRelations) {
      layout.constraints.push({ source: u.subject, target: u.of, jointType: null, semanticType: 'above', properties: u.properties })
    }
    delete layout.unclaimedRelations
    const d = docFromLayout(layout, 'Old relations e2e')
    d.actors = [{ ref: 'ann' }]
    return d
  })
  const chooser = page.waitForEvent('filechooser')
  await page.evaluate(() => window.__ui.getState().callbacks.onImportCtxJson())
  await (await chooser).setFiles({ name: 'old.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.arrangements()?.model?.unclaimed?.rows?.length)).toBe(3)
  if (!(await page.evaluate(() => window.__ui.getState().nPanelVisible))) await page.keyboard.press('n')

  // Read without loss and without saying more than the old word did.
  let u = (await snap(page)).model.unclaimed
  expect(u.rows.map(r => [r.subject, r.of, r.reading, r.was])).toEqual([
    ['robot_pedestal', 'worktable', 'contact not said, above', 'above'],
    ['part_bin', 'worktable', 'contact not said, above', 'above'],
    ['output_tray', 'worktable', 'contact not said, above', 'above'],
  ])
  expect(u.rows[1].note).toBe('Supply bin placed on the top')
  await expect(page.getByTestId('relation-unclaimed')).toBeVisible()
  await expect(page.getByText('Choose who is speaking to claim these in their name.')).toBeVisible()
  await expect(page.getByTestId('relation-unclaimed-claim')).toHaveCount(0)

  // Ann speaks: each one can be claimed in her name.
  await page.getByTestId('relation-speaker').selectOption('ann')
  await expect(page.getByTestId('relation-unclaimed-claim')).toHaveCount(3)
  await page.getByRole('button', { name: 'Claim part_bin → worktable as ann' }).click()

  await expect.poll(async () => (await snap(page)).model.unclaimed?.rows.length).toBe(2)
  const row = (await snap(page)).model.rows.find(r => r.by === 'ann' && r.subject === 'part_bin')
  expect(row.sides[0].of).toBe('worktable')
  expect(row.sides[0].toward.declared).toBe('above')
  expect(row.sides[0].contact.declared).toBe(null)

  // One undo puts the unclaimed relation back and takes the claim out.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await snap(page)).model.unclaimed?.rows.length).toBe(3)
  expect((await snap(page)).model.rows.some(r => r.by === 'ann' && r.subject === 'part_bin')).toBe(false)

  expect(errors).toEqual([])
})

// ── Issue #477 S0 — accepting an offer while moving ───────────────────────────
// Two paths reached the claim without going through the one accept entry: the
// G-key Enter called `createDirect` with a relation offer's (absent) link ends,
// and the mouse drag never wrote its move to the document, so the doc-edit the
// claim triggered re-placed the moved thing where the document still had it.

const trayFootprint = async (page) => (await page.evaluate(() => window.__easyExtrude.placementState()))
  .find(p => p.name === 'Output tray').footprint

async function selectTrayAsAnn(page, speaker = 'ann') {
  if (!(await page.evaluate(() => window.__ui.getState().nPanelVisible))) await page.keyboard.press('n')
  await page.evaluate(() => window.__ui.getState().callbacks.onSelectRelationEntity('output_tray'))
  await expect.poll(async () => (await snap(page)).focusRefs).toEqual(['output_tray'])
  await page.getByTestId('relation-speaker').selectOption(speaker)
  await expect.poll(async () => (await snap(page)).speaker).toBe(speaker)
}

const annClaimsTray = async (page) => (await snap(page)).model.rows.some(r => r.by === 'ann' && r.subject === 'output_tray')

test('G キーで掴んだまま Enter で受けた接触の提案は、壊れたリンクではなく主張として文書に入る (Issue #477 S0-1)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  await selectTrayAsAnn(page)
  const before = await trayFootprint(page)

  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  // A few pointer moves: the live offer is computed on move (ADR-041 Phase 3).
  for (let i = 1; i <= 4; i++) await page.mouse.move(box.x + box.width / 2 + i * 3, box.y + box.height / 2)
  await expect.poll(() => page.evaluate(() => window.__ui.getState().dragTooltip?.suggestion?.kind ?? null)).toBe('arrangement')
  await page.keyboard.press('Enter')

  await expect.poll(() => annClaimsTray(page)).toBe(true)
  const after = await trayFootprint(page)
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(1)

  // One undo takes back the move AND the claim (決定 Q6).
  await page.keyboard.press('Control+z')
  await expect.poll(() => annClaimsTray(page)).toBe(false)
  const undone = await trayFootprint(page)
  expect(undone.x).toBeCloseTo(before.x, 3)
  expect(undone.y).toBeCloseTo(before.y, 3)

  expect(errors).toEqual([])
})

test('マウスで動かしてから受けた主張は、動かした位置のまま文書に残り、undo 1 回で移動ごと戻る (Issue #477 S0-2)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  await selectTrayAsAnn(page)
  // Frame on the tray so it is big enough to press on.
  await page.keyboard.press('f')
  await page.waitForTimeout(1500)
  const before = await trayFootprint(page)
  // Framed, the tray fills the middle of the view. Press beside the centre:
  // the tray's own Origin frame sits there and wins the press (ADR-140).
  const box = await page.locator('#canvas-container canvas').boundingBox()
  const at = { x: box.x + box.width / 2 - 130, y: box.y + 340 }

  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(at.x + i * 4, at.y)
  await page.mouse.up()
  const moved = await trayFootprint(page)
  expect(Math.hypot(moved.x - before.x, moved.y - before.y)).toBeGreaterThan(1)

  const claim = page.getByRole('button', { name: 'Claim as ann' })
  await expect(claim).toBeVisible()
  await claim.click()
  await expect.poll(() => annClaimsTray(page)).toBe(true)
  // The regeneration the claim triggered must not put the tray back.
  const kept = await trayFootprint(page)
  expect(kept.x).toBeCloseTo(moved.x, 3)
  expect(kept.y).toBeCloseTo(moved.y, 3)

  await page.keyboard.press('Control+z')
  await expect.poll(() => annClaimsTray(page)).toBe(false)
  const undone = await trayFootprint(page)
  expect(undone.x).toBeCloseTo(before.x, 3)
  expect(undone.y).toBeCloseTo(before.y, 3)

  expect(errors).toEqual([])
})

// ── Issue #477 S1 / ADR-182 — offers ranked by what the move showed ───────────

test('スタックで机に着地させると、隣の箱に触れていても「机に載っている」が先に出る (ADR-182)', async ({ page }) => {
  const errors = await boot(page)
  // The tray on the floor beside the bench, lined up so that on the bench top it
  // will touch the bin's -y face. By name the bin (part_bin) comes before the
  // bench (worktable); by evidence the bench, where it was stacked, comes first.
  await importDoc(page, { x: 500, y: 0, z: 20 })
  // Ben speaks: in Ann's name the bin–tray pair is already claimed (`bin_left`),
  // so the bin would not be offered at all and the order would prove nothing.
  await selectTrayAsAnn(page, 'ben')

  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.keyboard.press('x')
  for (const k of '-300') await page.keyboard.press(k)
  await expect.poll(() => page.evaluate(() => window.__ui.getState().dragTooltip?.suggestion ?? null))
    .toMatchObject({ partnerRef: 'worktable', because: 'stack', cell: 'touching:+z' })
  await page.keyboard.press('Enter')

  // Enter took the first offer: the claim is "resting on the bench", not "touching the bin".
  const benRow = async () => (await snap(page)).model.rows.find(r => r.by === 'ben' && r.subject === 'output_tray')
  await expect.poll(async () => Boolean(await benRow())).toBe(true)
  const row = await benRow()
  expect(row.sides[0].of).toBe('worktable')
  expect(row.sides[0].toward).toMatchObject({ declared: '+z', status: 'match' })

  expect(errors).toEqual([])
})

test('掴んだときから接していた相手は「前から接している」と言われ、新しく接した相手が先に来る (ADR-182 決定 Q3)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  // Ben speaks: Ann already claims something about the bin and the tray
  // (`bin_left`), so in her name that pair is not offered again.
  await selectTrayAsAnn(page, 'ben')

  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  // Slide along the bench top until the tray meets the bin's -y face.
  await page.keyboard.press('y')
  for (const k of '150') await page.keyboard.press(k)
  await expect.poll(() => page.evaluate(() => window.__ui.getState().dragTooltip?.suggestion ?? null))
    .toMatchObject({ partnerRef: 'part_bin', because: 'new-contact' })
  // The bench was under it when grabbed: a kept contact, offered after the new one.
  await page.keyboard.press('Escape')

  // Small slide that meets nothing new: the only offer is the bench, kept.
  await page.keyboard.press('g')
  await page.keyboard.press('x')
  for (const k of '-10') await page.keyboard.press(k)
  await expect.poll(() => page.evaluate(() => window.__ui.getState().dragTooltip?.suggestion ?? null))
    .toMatchObject({ partnerRef: 'worktable', because: 'kept-contact' })
  await page.keyboard.press('Escape')

  expect(errors).toEqual([])
})

// ── Issue #477 S2 / ADR-183 — choosing among the offers, and closing them ─────

test('落とした後の帯で 2 番目を選んで受けられ、undo 1 回で移動ごと戻る。掴んでいる間は Tab で選び直せる (ADR-183)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  await selectTrayAsAnn(page, 'ben')
  const before = await trayFootprint(page)
  const tooltip = () => page.evaluate(() => window.__ui.getState().dragTooltip ?? null)
  const bannerOf = () => page.evaluate(() => {
    const b = window.__ui.getState().offerBanner
    return b ? { partners: b.offers.map(o => o.targetName), selected: b.selected, phase: b.phase } : null
  })

  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  for (const k of '150') await page.keyboard.press(k)
  // Two offers while moving: the bin it just met (first), the bench it stayed on.
  await expect.poll(tooltip).toMatchObject({ index: 0, count: 2, suggestion: { partnerRef: 'part_bin' } })
  await expect(page.getByTestId('drag-offer-count')).toHaveText(/1\/2/)
  await page.keyboard.press('Tab')
  await expect.poll(tooltip).toMatchObject({ index: 1, suggestion: { partnerRef: 'worktable' } })
  await page.keyboard.press('Tab')
  await expect.poll(tooltip).toMatchObject({ index: 0, suggestion: { partnerRef: 'part_bin' } })

  // Drop with a click, not Enter (Enter would take the selected offer): the banner opens.
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(bannerOf).toMatchObject({ selected: 0, phase: 'ready' })
  const shown = (await bannerOf()).partners
  expect(shown).toHaveLength(2)
  await expect(page.getByTestId('offer-banner')).toContainText('moved into contact')
  await expect(page.getByTestId('offer-banner')).toContainText('kept in contact')

  // 2 picks the second; ← twice comes back round to it.
  await page.keyboard.press('2')
  await expect.poll(async () => (await bannerOf())?.selected).toBe(1)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await bannerOf())?.selected).toBe(1)
  await expect(page.getByTestId('offer-chip-2')).toHaveAttribute('aria-pressed', 'true')
  const moved = await trayFootprint(page)
  await page.keyboard.press('Enter')

  // The second offer — the bench — is claimed in Ben's name, and said back.
  const benRow = async () => (await snap(page)).model.rows.find(r => r.by === 'ben' && r.subject === 'output_tray')
  await expect.poll(async () => Boolean(await benRow())).toBe(true)
  expect((await benRow()).sides[0].of).toBe('worktable')
  await expect(page.getByText(/Claimed: .* \(ben\)/)).toBeVisible()
  expect(await bannerOf()).toBeNull()
  const kept = await trayFootprint(page)
  expect(kept.y).toBeCloseTo(moved.y, 3)

  // One undo takes back the claim and the move together (Issue #477 決定 Q6).
  await page.keyboard.press('Control+z')
  await expect.poll(async () => Boolean(await benRow())).toBe(false)
  const undone = await trayFootprint(page)
  expect(undone.y).toBeCloseTo(before.y, 3)

  expect(errors).toEqual([])
})

test('Esc で閉じた提案は、同じ場所に置き直しても出ず、離してから付け直すとまた出る (ADR-183 D5)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  await selectTrayAsAnn(page, 'ben')
  const tooltip = () => page.evaluate(() => window.__ui.getState().dragTooltip?.suggestion ?? null)
  const banner = () => page.evaluate(() => window.__ui.getState().offerBanner?.offers.map(o => o.key) ?? null)

  const box = await page.locator('#canvas-container canvas').boundingBox()
  const drop = async () => { await page.mouse.down(); await page.mouse.up() }
  const slide = async (axis, by) => {
    await page.keyboard.press('g')
    await page.keyboard.press(axis)
    for (const k of by) await page.keyboard.press(k)
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

  // Meet the bin; close what is offered with Esc.
  await slide('y', '150')
  await expect.poll(tooltip).toMatchObject({ partnerRef: 'part_bin' })
  await drop()
  await expect.poll(async () => (await banner())?.length).toBe(2)
  await page.keyboard.press('Escape')
  await expect.poll(banner).toBeNull()

  // A small slide keeps both contacts: nothing is offered again.
  await slide('x', '-10')
  await page.waitForTimeout(200)
  expect(await tooltip()).toBeNull()
  await drop()
  await page.waitForTimeout(300)
  expect(await banner()).toBeNull()

  // Apart from the bin (still on the bench), then back: the bin is offered
  // again — the bench, never left, stays closed.
  await slide('y', '-150')
  await page.waitForTimeout(200)
  expect(await tooltip()).toBeNull()
  await drop()
  await slide('y', '150')
  await expect.poll(tooltip).toMatchObject({ partnerRef: 'part_bin', because: 'new-contact' })
  await drop()
  await expect.poll(banner).toEqual([expect.stringMatching(/^arrangement\|/)])

  expect(errors).toEqual([])
})

// ── Issue #477 S3 / ADR-184 — a robot base is a point a relation can name ─────

test('台座を G キーで台から机へ動かすと「机に載っている」が台座の名前で差し出され、受けると一致と読まれる (ADR-184)', async ({ page }) => {
  const errors = await boot(page)
  // The template bolts the base to its pedestal (fastened → a guarded move);
  // unbolted, the base is free to be put somewhere else.
  const doc = await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    window.__ui = useUIStore
    const { docFromLayout } = await import('/easy-extrude/src/context/DocBuilder.js')
    const layout = JSON.parse(JSON.stringify((await import('/easy-extrude/examples/layout_pick_place_cell.json')).default))
    layout.constraints = layout.constraints.filter(c => c.source !== 'robot_base')
    const d = docFromLayout(layout, 'Robot base e2e')
    d.actors = [{ ref: 'ann' }]
    return d
  })
  const chooser = page.waitForEvent('filechooser')
  await page.evaluate(() => window.__ui.getState().callbacks.onImportCtxJson())
  await (await chooser).setFiles({ name: 'robot-base.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.arrangements()?.model?.kind)).toBe('none-declared')

  if (!(await page.evaluate(() => window.__ui.getState().nPanelVisible))) await page.keyboard.press('n')
  await page.evaluate(() => window.__ui.getState().callbacks.onSelectRelationEntity('robot_base'))
  await expect.poll(async () => (await snap(page)).focusRefs).toEqual(['robot_base'])
  await page.getByTestId('relation-speaker').selectOption('ann')

  // Off the pedestal (y −150..150) onto the bench beside it: the stack assist
  // lands the base's origin on the bench top (z 800).
  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  for (const k of '200') await page.keyboard.press(k)
  await expect.poll(() => page.evaluate(() => window.__ui.getState().dragTooltip?.suggestion ?? null))
    .toMatchObject({ subjectRef: 'robot_base', partnerRef: 'worktable', because: 'stack', cell: 'touching:+z' })
  // Confirm with a click: the banner is the main path (ADR-183).
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  const claim = page.getByRole('button', { name: 'Claim as ann' })
  await expect(claim).toBeVisible()
  await expect(page.getByTestId('offer-chip-1')).toContainText('landed on it')
  await claim.click()

  const row = async () => (await snap(page)).model.rows?.find(r => r.by === 'ann' && r.subject === 'robot_base')
  await expect.poll(async () => Boolean(await row())).toBe(true)
  const r = await row()
  expect(r.sides[0].of).toBe('worktable')
  expect(r.sides[0].toward).toMatchObject({ declared: '+z', status: 'match' })
  expect(r.sides[0].contact).toMatchObject({ declared: 'touching', status: 'match' })

  // One undo takes back the move and the claim together (決定 Q6).
  await page.keyboard.press('Control+z')
  await expect.poll(async () => Boolean(await row())).toBe(false)

  expect(errors).toEqual([])
})

// ── Issue #477 S4 / ADR-185 — the face snap is where "snap" evidence comes from ──

/**
 * Slide the grabbed tray along +y with the mouse (axis-constrained grab) until
 * the live offer says the move snapped. Which screen direction is +y depends on
 * the camera, so it is probed first, never assumed.
 */
async function slideTowardBinUntilSnap(page, { stopAtY = 100 } = {}) {
  const box = await page.locator('#canvas-container canvas').boundingBox()
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const y = async () => (await trayFootprint(page)).y
  const y0 = await y()
  await page.mouse.move(cx + 20, cy)
  const dx = (await y()) - y0
  await page.mouse.move(cx, cy - 20)
  const dy = (await y()) - y0
  const len = Math.hypot(dx, dy)
  expect(len).toBeGreaterThan(0)
  const ux = dx / len, uy = -dy / len   // screen step that increases world y
  const offer = () => page.evaluate(() => window.__ui.getState().dragTooltip?.suggestion ?? null)
  for (let i = 1; i <= 200; i++) {
    await page.mouse.move(cx + ux * i * 2, cy + uy * i * 2)
    const o = await offer()
    if (o?.because === 'snap') return o
    if ((await y()) > stopAtY) break
  }
  return offer()
}

test('横の面に近づけると面に寄り、提案の先頭が「スナップ」の横の接触になる (ADR-185 / Issue #477 S4)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  // Ben speaks: in Ann's name the bin–tray pair is already claimed (`bin_left`).
  await selectTrayAsAnn(page, 'ben')

  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  // The tray's +y side (y = −75) faces the bin's −y face (y = 75) on the bench top.
  const o = await slideTowardBinUntilSnap(page)
  expect(o).toMatchObject({ partnerRef: 'part_bin', because: 'snap', cell: 'touching:-y' })
  // Snapped means flat on the face: the tray's centre is 75 + 75 below the bin face.
  expect((await trayFootprint(page)).y).toBeCloseTo(0, 3)
  await page.keyboard.press('Enter')

  const benRow = async () => (await snap(page)).model.rows.find(r => r.by === 'ben' && r.subject === 'output_tray')
  await expect.poll(async () => Boolean(await benRow())).toBe(true)
  const row = await benRow()
  expect(row.sides[0].of).toBe('part_bin')
  expect(row.sides[0].toward).toMatchObject({ declared: '-y', status: 'match' })
  expect(errors).toEqual([])
})

test('数値で入れた移動は面に寄らない — 打った位置にそのまま行く (ADR-185 D1)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  await selectTrayAsAnn(page, 'ben')
  const before = await trayFootprint(page)

  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  // 140 leaves 10 mm to the bin's face — inside any reach the snap would use.
  for (const k of '140') await page.keyboard.press(k)
  await expect.poll(async () => (await trayFootprint(page)).y).toBeCloseTo(before.y + 140, 3)
  const o = await page.evaluate(() => window.__ui.getState().dragTooltip?.suggestion ?? null)
  expect(o?.partnerRef ?? null).not.toBe('part_bin')
  await page.keyboard.press('Escape')
  expect(errors).toEqual([])
})

test('Alt を押している間は寄らず、離すと寄る — S を押さずに外せる (ADR-185 D1 改訂)', async ({ page }) => {
  const errors = await boot(page)
  await importDoc(page)
  await selectTrayAsAnn(page, 'ben')

  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  await page.keyboard.down('Alt')
  // Slide to within ~20 mm of the bin's face: inside the reach, but Alt holds the snap off.
  const o = await slideTowardBinUntilSnap(page, { stopAtY: -20 })
  expect(o?.because ?? null).not.toBe('snap')
  const held = (await trayFootprint(page)).y
  expect(held, `stopped at y = ${held}`).toBeLessThan(-1)   // not on the face: the tray went where the hand put it
  await expect(page.getByText('No snap (Alt)')).toBeVisible()
  // Releasing Alt re-reads the same request: now it is laid on the face.
  await page.keyboard.up('Alt')
  await expect.poll(async () => (await trayFootprint(page)).y).toBeCloseTo(0, 3)
  await expect(page.getByText(/^Snap: side of Supply bin/)).toBeVisible()
  await expect(page.getByText('Alt: no snap')).toBeVisible()
  // S kept its own meaning: the stack assist is still on.
  await expect(page.getByText('Free (S: stack)')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(errors).toEqual([])
})

test('スマホ幅でも、掴んでいる間のツールバーの Snap で寄せを外せる — 6 枠が画面に収まる (ADR-185 D1 改訂)', async ({ browser }, testInfo) => {
  // A touch phone at the width the toolbar is drawn for: a finger's tap is a
  // fresh pointer, which is how the Snap button is reached during a grab.
  const context = await browser.newContext({
    ...devices['Pixel 5'], viewport: { width: 375, height: 720 }, baseURL: testInfo.project.use.baseURL,
  })
  const page = await context.newPage()
  const errors = await boot(page)
  await importDoc(page)
  await page.evaluate(() => window.__ui.getState().callbacks.onSelectRelationEntity('output_tray'))
  await expect.poll(async () => (await snap(page)).focusRefs).toEqual(['output_tray'])

  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  const snapButton = page.getByRole('button', { name: 'Snap', exact: true })
  await expect(snapButton).toBeVisible()
  // Every slot of the grab toolbar is a press a finger can reach.
  const slots = await page.evaluate(() => window.__ui.getState().toolbar.map(b => b.label ?? null))
  expect(slots).toEqual(['Cancel', 'Along X', 'Along Y', 'Along Z', 'Snap', 'Confirm'])
  const boxes = await page.evaluate(() => [...document.querySelectorAll('[data-testid="mobile-toolbar"] button')]
    .map(el => { const r = el.getBoundingClientRect(); return { text: el.textContent.trim(), left: r.left, right: r.right } }))
  expect(boxes).toHaveLength(6)
  for (const b of boxes) {
    expect(b.left, b.text).toBeGreaterThanOrEqual(0)
    expect(b.right, b.text).toBeLessThanOrEqual(375)
  }
  await snapButton.tap()
  await expect(page.getByRole('button', { name: 'No snap', exact: true })).toBeVisible()
  await page.keyboard.press('y')
  const o = await slideTowardBinUntilSnap(page, { stopAtY: -20 })
  expect(o?.because ?? null).not.toBe('snap')
  const held = (await trayFootprint(page)).y
  expect(held, `stopped at y = ${held}`).toBeLessThan(-1)
  await page.keyboard.press('Escape')
  expect(errors).toEqual([])
  await context.close()
})
