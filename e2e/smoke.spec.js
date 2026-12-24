import { test, expect } from '@playwright/test'
import { expandAll } from './outlinerRows.js'

/**
 * Smoke E2E — ADR-064 Phase 4.
 *
 * The minimal round-trip described in the ADR: boot → box add → undo →
 * template load → negotiate tab. The goal is only to prove the experience
 * layer's wiring is live end-to-end (React overlay + Three.js scene + command
 * stack + Context overlay), NOT to cover behaviour (PHILOSOPHY #20 — a narrow
 * smoke, not a coverage net). Assertions lean on user-visible text / roles
 * rather than internal ids.
 */

/** How many objects the scene holds. Not a count of rows: those open and close (#495). */
const objectCount = (page) => page.evaluate(() => window.__easyExtrude.visibilityState().length)

/**
 * Add one robot through the user's own entry (Shift+A ▸ Robot ▸ UR5e — ADR-179 S3).
 *
 * The boot scene holds ZERO robots since ADR-132 D5 — it used to seed one, hidden,
 * so the scene carried cardinality 1 while presenting cardinality 0. Tests that
 * need a robot therefore create one the way a user does, which is also the only
 * path that produces a VISIBLE robot (ADR-096 §Decision 3).
 */
/**
 * The Outliner row for an entity, by EXACT name.
 *
 * `getByText(name).locator('..')` is not enough once the entity is SELECTED: the
 * active-object header echoes the name, so the locator matches twice and Playwright
 * refuses in strict mode. Adding a robot selects it, which is why this only started
 * mattering when ADR-132 D5 made these tests create their own robot instead of
 * inheriting a boot-seeded (and unselected) one. Scoping to the draggable rows keeps
 * "the row" unambiguous, and `has:` with exact text keeps `robot_base` from matching
 * `robot_base_2`.
 */
function outlinerRow(page, name) {
  return page.locator('[draggable="true"]').filter({ has: page.getByText(name, { exact: true }) }).first()
}

/**
 * Place an ordinary CoordinateFrame through the user's own entry (select the
 * Cube → Shift+A ▸ Coordinate Frame → click the canvas), and return its name.
 * The name is read off the scene rather than assumed, so a change to the
 * auto-naming rule cannot make the caller look up a row that does not exist.
 */
async function placeUserFrame(page) {
  const names = async () => new Set((await page.evaluate(() => window.__easyExtrude.visibilityState()))
    .filter(o => o.isFrame).map(o => o.name))
  const before = await names()
  const outliner = page.getByText('Scene Collection', { exact: true }).locator('../..')
  await outliner.getByText('Cube', { exact: true }).click()
  const canvas = page.locator('#canvas-container canvas')
  await canvas.hover()
  // Frame the Cube first: the placement click lands at the canvas centre, and a
  // scene that already holds a robot is framed around both, so the centre can
  // miss the Cube (placement then cancels — the pick needs the parent's surface).
  //
  // "Settled" is judged with a tolerance, not string equality: the damped orbit
  // controls keep nudging the camera by ~1e-12 mm every frame long after the
  // motion has visibly ended, so two exact snapshots 200 ms apart matched only
  // when a sample happened to land between updates (PR #412 CI flake).
  const cam = () => page.evaluate(() => {
    const s = window.__easyExtrude.cameraState()
    return [s.position.x, s.position.y, s.position.z, s.target.x, s.target.y, s.target.z]
  })
  const maxDiff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
  const camBefore = await cam()
  await page.keyboard.press('f')
  await expect.poll(async () => {
    const a = await cam()
    await page.waitForTimeout(200)
    const b = await cam()
    return maxDiff(a, b) < 1e-3 && maxDiff(b, camBefore) > 1
  }, { message: 'F did not settle the camera on the Cube' }).toBe(true)
  await page.keyboard.press('Shift+A')
  await page.getByText('Coordinate Frame', { exact: true }).click()
  await canvas.click()
  let added = []
  await expect.poll(async () => {
    added = [...(await names())].filter(n => !before.has(n))
    return added.length
  }, { message: 'Coordinate Frame を置いたのにフレームが増えていない' }).toBe(1)
  return added[0]
}

async function addRobot(page) {
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.locator('[data-robot-model="ur5e"]').click()   // Add ▸ Robot ▸ UR5e (ADR-179 S3)
  await expandAll(page)   // its frames' rows
}

async function boot(page) {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Skip the launch Home overlay (ADR-089) so these tests boot straight into the
  // interactive editor — the same escape the Blender-style "don't show on
  // startup" checkbox persists. Runs on every navigation (incl. reload), like
  // the ee_tour flag the tour test relies on. The Home surface itself is
  // covered by its own test below.
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('/easy-extrude/')
  // 3D scene mounted (canvas appended to #canvas-container by SceneView) …
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  // … and the React overlay booted (Outliner is always present on desktop).
  // exact: the tour card's quest text also mentions "Scene Collection".
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  // The controller finished wiring (exposes its console API).
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
  return errors
}

// Start ▾ → context template → pick an example. Selecting an example loads its
// canonical doc and enters negotiate mode (ADR-051 Phase 2), so the production
// ContextLayer (Matrix / Cluster tabs, where the Phase-4 flashes live) mounts.
// Shared by the plain and the reduced-motion test.
//
// The door moved in ADR-108: "New Project" was one of five separate `始める`
// entrances and is now an ARGUMENT of the single `Start ▾` verb.
async function startFromContextTemplate(page) {
  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByText('From a requirements template (New Project)', { exact: true }).click()
  await expect(page.getByText(/Start from a blank project/)).toBeVisible()
}

async function loadTemplateIntoNegotiate(page) {
  await startFromContextTemplate(page)
  await page.getByRole('button', { name: 'Robot Cell — Simple' }).click()
  // ADR-134: replacing the scene asks for confirmation first only when the
  // current project has undoable edits at stake (`commandStack.canUndo`). Most
  // callers boot fresh (nothing to lose, no dialog); a caller that has made an
  // undoable edit first (e.g. deleting a robot) sees the "Replace Scene" confirm
  // and must click through it — same helper handles both.
  const replaceButton = page.locator('button:text-is("Replace")')
  const asked = await replaceButton.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false)
  if (asked) await replaceButton.click()
  // ContextLayer negotiate header + its Matrix tab.
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Matrix' })).toBeVisible()
}

test('boots the 3D scene and the React overlay without a page error', async ({ page }) => {
  const errors = await boot(page)
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('box add then undo round-trips through the command stack', async ({ page }) => {
  await boot(page)

  const before = await objectCount(page)

  // The Outliner footer "+ Add" adds a Box directly (_addObject defaults to
  // 'box'); the Shift+A menu is the alternative path.
  await page.getByRole('button', { name: /\+ Add/ }).click()

  await expect.poll(() => objectCount(page)).toBeGreaterThan(before)

  // Undo (Ctrl+Z) removes the just-added entity/entities.
  await page.keyboard.press('Control+z')
  await expect.poll(() => objectCount(page)).toBe(before)
})

test('F frames the selection via the camera flight without a page error', async ({ page }) => {
  const errors = await boot(page)
  // The boot scene already has one selected Solid; F spawns the focus flight
  // (ADR-068). checkJs excludes the controller, so this is the wiring guard for
  // the key → focusSelection → CameraFlight path. Click the canvas centre first
  // so key events land on the viewport (not a chrome control).
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('f')
  // Let the flight tick a few frames (it lands within DURATION.cameraFocus).
  await page.waitForTimeout(800)
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('world gizmo axis click flies the camera without a page error', async ({ page }) => {
  const errors = await boot(page)
  // Finish the boot fly-in so the camera rests at its default pose (the gizmo
  // dot projection is computed from it): a click on the viewport pre-empts it.
  await page.locator('#canvas-container canvas').click()
  // The gizmo is a separate fixed canvas (aria-labelled). Clicking the +Z dot
  // (top-centre at canvas 64,23 for the default camera) routes through
  // GizmoView._onClick → AppController.flyToView → CameraFlight. checkJs
  // excludes the controller, so this is the wiring guard for that path — the
  // gizmo used to teleport the camera in one frame (ADR-068).
  const gizmo = page.getByRole('img', { name: /World orientation gizmo/ })
  await expect(gizmo).toBeVisible()
  await gizmo.click({ position: { x: 64, y: 23 } })
  await page.waitForTimeout(700)          // let the flight land (DURATION.cameraFocus)
  // Clicking the same axis again flies back (toggle path).
  await gizmo.click({ position: { x: 64, y: 23 } })
  await page.waitForTimeout(700)
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ── ADR-103: Map はモードではなく視点 ───────────────────────────────────────
//
// 旧 Map モードは「向き・投影・ツール・トップレベルモード」を 1 つのボタンで同時に
// 変えていた。分解した後に問うべきは **4 つが独立に動くか** であって、個々の機能が
// 動くことではない (機能は前から動いていた — 動かなかったのは *組み合わせ* である)。

const HEADING = (page) => page.evaluate(() => window.__easyExtrude.viewState())

test('投影は往復する — 同じ操作を 2 回通して姿勢が戻る (ADR-103)', async ({ page }) => {
  const errors = await boot(page)
  await page.locator('#canvas-container canvas').click()
  await page.waitForTimeout(700)   // boot fly-in settles

  const before  = await page.evaluate(() => window.__easyExtrude.cameraState())
  const toggle  = page.getByRole('button', { name: /projection/i })
  await expect(toggle).toBeVisible()

  // 1 回目: 透視 → 正射。カメラの姿勢は **1 mm も動かない** — 投影は向きと直交する
  // ビュー設定であって、視点を倒す操作ではない (ADR-103 §未解決: ツールが勝手に
  // 視点を倒すと、それは裏口から復活したモードになる)。
  await toggle.click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.viewState().projection))
    .toBe('orthographic')
  const mid = await page.evaluate(() => window.__easyExtrude.cameraState())
  const near = (a, b, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol)
  near(mid.position.x, before.position.x)
  near(mid.position.y, before.position.y)
  near(mid.position.z, before.position.z)

  // 2 回目: 正射 → 透視。同じ要求を 2 回通すのが要点 — 1 回だけの証拠は「1 フレーム
  // 古い状態を読む」欠陥を構造的に隠す (ADR-098 が緑のまま出荷し ADR-101 で起票し
  // 直した先例)。往復して元の値ちょうどに戻ること。
  await toggle.click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.viewState().projection))
    .toBe('perspective')
  const after = await page.evaluate(() => window.__easyExtrude.cameraState())
  near(after.position.x, before.position.x)
  near(after.position.y, before.position.y)
  near(after.position.z, before.position.z)
  near(after.target.x,   before.target.x)
  near(after.target.y,   before.target.y)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('正射のまま Edit Mode に入れる — 旧 Map モードでは表現不能だった組み合わせ (ADR-103)', async ({ page }) => {
  const errors = await boot(page)
  await page.locator('#canvas-container canvas').click()
  await page.waitForTimeout(700)

  // 台帳 §既知の負債 1 の逆向き。畳んで禁止する処方では `edit ∧ 真上から見る` まで
  // 表現不能になるが、それは実際にやりたい操作である。3 つの軸 (mode / projection /
  // tool) が同時に読めることそのものが、直積が正当になった証拠。
  await page.getByRole('button', { name: /projection/i }).click()
  await page.getByRole('img', { name: /World orientation gizmo/ }).click({ position: { x: 64, y: 23 } })
  await page.waitForTimeout(700)   // Z 軸スナップの eased flight が着地

  // Outliner の行から Solid を選び、Tab で Edit Mode へ (Tab の分岐は選択の種類で変わるので
  // 対象を明示的に選ぶ)。上の canvas 中央のクリックで Cube が選ばれていて (ADR-198)、
  // ヘッダーにも同じ名前が出ているので、行の名前に絞る。
  await page.locator('[data-row-name]').getByText('Cube', { exact: true }).click()
  await page.keyboard.press('Tab')
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.viewState().mode)).toBe('edit')

  const view = await HEADING(page)
  expect(view.projection, '正射のまま').toBe('orthographic')
  expect(view.mode, 'かつ Edit Mode').toBe('edit')

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('place tool: Anchor は + Add から置け、undo で消える (ADR-103 / ADR-073)', async ({ page }) => {
  const errors = await boot(page)
  const before = await objectCount(page)
  await page.locator('#canvas-container canvas').click()
  await page.waitForTimeout(700)

  // 5 つの place type は `+ Add` の Place グループに居る — モードに入る必要は無い。
  // Shift+A で Add メニューを開く (Outliner の "+ Add" は Box 直行なので別経路)。
  await page.keyboard.press('Shift+A')
  await page.getByText('Anchor', { exact: true }).click()

  // ツールが武装しただけで、モードもカメラも動いていないこと (これが ADR-103)。
  const armed = await HEADING(page)
  expect(armed.placeTool).toBe('anchor')
  expect(armed.mode, 'ツールはモードではない').toBe('object')

  // ADR-073: クリックで即生成 — 命名フォームも Confirm も無い。
  await page.locator('#canvas-container canvas').click({ position: { x: 480, y: 320 } })
  await expect.poll(() => objectCount(page)).toBeGreaterThan(before)

  // ESC はツールを解除するだけ (抜けるモードが無い)。
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.viewState().placeTool)).toBe(null)

  // 置いた Anchor を動かす: map オブジェクトは平板で、床か屋根に必ず座る
  // (ADR-097/098 の clamp 配線のライブネス — SceneService は checkJs の外)。
  await page.getByText('Anchor', { exact: true }).first().click()
  const box = await page.locator('#canvas-container canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 })
  await page.keyboard.press('Escape') // cancel — 配置コマンドには触らない

  // 配置は CommandStack に載っている: undo で消える。
  await page.keyboard.press('Control+z')
  await expect.poll(() => objectCount(page)).toBe(before)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('二本指ピンチは OrbitControls へ返っている — ツール武装中も (ADR-103)', async ({ page }) => {
  // 旧 Map モードは OrbitControls を止めて自前の pinch トラッカーを持っていた。
  // ADR-103 はカメラを返したので、ピンチ・パン・ホイールは全部 OrbitControls が
  // 持つ。ツールが奪うのは RMB と一本指ドラッグだけ (原則 #14)。
  // Playwright にネイティブ pinch は無く controller は checkJs 外なので、合成
  // ポインタイベントがこの配線の唯一のライブネス検査。
  const errors = await boot(page)
  await page.locator('#canvas-container canvas').click()
  await page.waitForTimeout(700)

  await page.keyboard.press('Shift+A')
  await page.getByText('Route', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.viewState().placeTool)).toBe('route')

  const before = await page.evaluate(() => window.__easyExtrude.viewState().worldHeight)

  const box = await page.locator('#canvas-container canvas').boundingBox()
  const cx = Math.round(box.x + box.width / 2)
  const cy = Math.round(box.y + box.height / 2)
  await page.evaluate(({ cx, cy }) => {
    const el = document.querySelector('#canvas-container canvas')
    // 合成 PointerEvent は本物のポインタキャプチャを作らないので、OrbitControls の
    // set/releasePointerCapture が InvalidStateError を投げる。これは**計測装置の
    // 制約**であって製品の欠陥ではないため、この 1 回の dispatch の間だけ無害化して
    // 元に戻す (pageerror の assertion を緩めない — 緩めると本物のエラーも見逃す)。
    const setCap = Element.prototype.setPointerCapture
    const relCap = Element.prototype.releasePointerCapture
    Element.prototype.setPointerCapture = function () {}
    Element.prototype.releasePointerCapture = function () {}
    try {
      const fire = (type, id, x, y, buttons) => el.dispatchEvent(new PointerEvent(type, {
        pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y,
        button: 0, buttons, bubbles: true, cancelable: true,
      }))
      fire('pointerdown', 1, cx - 30, cy, 1)
      fire('pointerdown', 2, cx + 30, cy, 1)
      for (let h = 40; h <= 170; h += 15) { fire('pointermove', 1, cx - h, cy, 1); fire('pointermove', 2, cx + h, cy, 1) }
      fire('pointerup', 1, cx - 170, cy, 0)
      fire('pointerup', 2, cx + 170, cy, 0)
    } finally {
      Element.prototype.setPointerCapture = setCap
      Element.prototype.releasePointerCapture = relCap
    }
  }, { cx, cy })
  await page.waitForTimeout(200)

  const after = await page.evaluate(() => window.__easyExtrude.viewState().worldHeight)
  expect(after, `指を広げたら見える世界が狭まるはず (before ${before}, after ${after})`)
    .toBeLessThan(before)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('sketch add auto-enters draw mode, drag draws the rect, Enter extrudes', async ({ page }) => {
  // Regression guard: _addObject('sketch') called a method that did not exist,
  // so the Add-menu Sketch entry threw and the user stayed in Object Mode —
  // where a touch drag orbits instead of drawing. typecheck does not cover the
  // controller layer (tsconfig include is scoped to types/domain), so this
  // wiring has no static guard; the smoke is its only liveness check (ADR-064).
  await boot(page)

  await page.keyboard.press('Shift+A')
  await page.locator('div').filter({ hasText: /^Sketch$/ }).last().click()
  // Adding a Sketch lands directly in Edit Mode 2D ready to draw.
  await expect(page.getByText('Click and drag to draw rectangle')).toBeVisible()

  // Drag out the rectangle on the ground plane (input-agnostic wiring: the
  // same _onPointerDown path serves mouse and touch).
  const canvas = await page.locator('#canvas-container canvas').boundingBox()
  const cx = canvas.x + canvas.width / 2
  const cy = canvas.y + canvas.height / 2
  await page.mouse.move(cx - 60, cy - 40)
  await page.mouse.down()
  await page.mouse.move(cx + 60, cy + 40, { steps: 8 })
  await page.mouse.up()
  await expect(page.getByText(/Press Enter to extrude/)).toBeVisible()

  // Enter → extrude phase, Enter → confirm (lands in Edit Mode 3D:
  // the sub-element status line "1 Vertex  2 Edge  3 Face" appears).
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/1 Vertex\s+2 Edge\s+3 Face/)).toBeVisible()

  // Undo chain: extrude → add; the scene returns to its boot state.
  const before = await objectCount(page)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect.poll(() => objectCount(page)).toBeLessThan(before)
})

test('grab + stack mode engages the snap and its flash wiring stays live', async ({ page }) => {
  // Liveness guard for the snap engagement flash (ADR-065 Phase 2, last
  // candidate): `apply()` → `_syncSnapFx()` → `ctrl._spawnSnapFx()` crosses
  // the controller layer, which checkJs does not cover. If any link in that
  // chain dangles, the pointermove handler throws before `updateStatus()`
  // runs, so "Stack: ON" never renders and the pageerror listener fires.
  // ADR-071: stack assist is now ON by default — no S press needed to engage;
  // S is the escape hatch and must surface the "Free" state (#11).
  const errors = await boot(page)

  // Add a second box (auto-selected) so the initial cube is a stack target.
  await page.getByRole('button', { name: /\+ Add/ }).click()
  await expect.poll(() => objectCount(page)).toBeGreaterThan(1)

  // G grab (stack default ON), then sweep across the initial cube at centre.
  const canvas = await page.locator('#canvas-container canvas').boundingBox()
  const cx = canvas.x + canvas.width / 2
  const cy = canvas.y + canvas.height / 2
  await page.mouse.move(cx + 100, cy)
  await page.keyboard.press('g')
  await page.mouse.move(cx, cy, { steps: 12 })
  await expect(page.getByText('Stack: ON')).toBeVisible()

  // S now DISABLES the assist (ADR-071) — the escaped state is visible.
  await page.keyboard.press('s')
  await expect(page.getByText('Free (S: stack)')).toBeVisible()

  await page.keyboard.press('Escape') // cancel — scene state untouched
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('the selected entity shows its floating identity label (ADR-070)', async ({ page }) => {
  // Wiring liveness only: SceneService._syncIdentityVisuals → MeshView label →
  // AppController animation loop updateLabelPosition crosses the controller
  // layer (no checkJs). The boot Solid is auto-selected, so its label div
  // must render with the entity name.
  const errors = await boot(page)
  await expect(page.locator('.ee-entity-label', { hasText: 'Cube' }).first()).toBeVisible()
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('desktop onboarding tour derives its quest from scene facts', async ({ page }) => {
  // Fresh browser context = no ee_tour flag → the first quest opens at boot
  // (ADR-065 Phase 6; the tour never blocks input — it is a corner card).
  await boot(page)
  await expect(page.getByText('Getting started · 1/5')).toBeVisible()
  // The boot scene already holds the Cube, so the quest says "another" (#479).
  await expect(page.getByText('Add another box')).toBeVisible()

  // Completing the quest through the real affordance advances the trail:
  // the added box is auto-selected, so "select" is skipped and "grab" opens.
  await page.getByRole('button', { name: /\+ Add/ }).click()
  await expect(page.getByText('Move it')).toBeVisible()

  // Skip hides the card and persists the dismissal as a display setting
  // (Widening 3) — a reload does not re-seed the tour.
  await page.getByRole('button', { name: 'Skip tour' }).click()
  await expect(page.getByText('Move it')).not.toBeVisible()
  await page.reload()
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  await expect(page.getByText(/Getting started/)).not.toBeVisible()
})

test('template load opens the negotiate tab (production Context overlay)', async ({ page }) => {
  await boot(page)
  await loadTemplateIntoNegotiate(page)
  // A mouse reads the counters' legend in their tooltip, so the panel does not
  // spend a row printing it (the touch lane asserts the opposite — PR #509).
  await expect(page.locator('[data-counter-legend]')).toHaveCount(0)
})

test('launch Home screen loads a process-layout template (ADR-089)', async ({ page }) => {
  // Deliberately does NOT use boot() — a fresh context has no ee_home flag, so
  // the launch overlay opens over the boot stage (the feature under test).
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/easy-extrude/')
  // The launch overlay is up (its subtitle is unique to HomeScreen).
  await expect(page.getByText('Start from a process layout')).toBeVisible()

  // Selecting a layout card replaces the scene through compileLayout →
  // importFromJson and closes Home; the conveyor's stations land in the Outliner.
  await page.getByText('Straight conveyor line', { exact: true }).click()
  await expect(page.getByText('Start from a process layout')).not.toBeVisible()
  await expect(page.getByText('Infeed station', { exact: true }).first()).toBeVisible()

  // The header reopens Home after it has closed — now as an argument of the
  // single `Start ▾` verb rather than its own `Layouts` button (ADR-108 D1).
  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByText('From a layout template', { exact: true }).click()
  await expect(page.getByText('Start from a process layout')).toBeVisible()

  // Checking "起動時に表示しない" persists the skip flag → Home stays down on reload.
  await page.getByText("Don't show on startup").click()
  await page.reload()
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  await expect(page.getByText('Start from a process layout')).not.toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('Home "Empty project" replaces a loaded template with the default scene', async ({ page }) => {
  // The defect: the Empty card only closed Home, so after a template it kept the
  // template's cell — "Empty" meant the default scene only on first boot.
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/easy-extrude/')
  const names = () => page.evaluate(() => window.__easyExtrude.visibilityState()
    .filter(o => !o.isFrame).map(o => o.name).sort())

  await page.getByText('Straight conveyor line', { exact: true }).click()
  await expect(page.getByText('Infeed station', { exact: true }).first()).toBeVisible()

  // Unedited template → nothing to lose → no confirm.
  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByText('From a layout template', { exact: true }).click()
  await page.getByText('Empty project', { exact: true }).click()
  await expect(page.getByText('Start from a process layout')).not.toBeVisible()
  await expect.poll(names).toEqual(['Cube'])

  // Twice, with an edit in between: the result is the same default scene, and
  // the edit is not discarded without asking (ADR-134).
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.getByText('Box', { exact: true }).click()
  await expect.poll(async () => (await names()).length).toBe(2)
  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByText('From a layout template', { exact: true }).click()
  await page.getByText('Empty project', { exact: true }).click()
  await page.locator('button:text-is("Replace")').click()
  await expect.poll(names).toEqual(['Cube'])

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('experience layer renders under prefers-reduced-motion (degraded, not dead)', async ({ page }) => {
  // Emulate the OS motion-reduction preference for the whole page.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const errors = await boot(page)
  // The preference is actually seen by the page …
  expect(await page.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )).toBe(true)
  // … and the play layer (landing flashes / badge pulses degrade to static cues
  // rather than disappearing — the exact static shape is unit-tested on
  // FeedbackMath.flashStyle) still mounts and works.
  await loadTemplateIntoNegotiate(page)
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('deleting the robot asks first, and a template load does not resurrect it (ADR-090)', async ({ page }) => {
  // The two defects ADR-090 measured, in one flow. Before: the ✕ took the robot
  // (and its tcp child) away with NO dialog and no toast (§力学(2)), and the very
  // next scene entry re-seeded it because the scene service "repaired" every
  // entry path — the seed rule outranked the user's scene (§力学(4)).
  //
  // ADR-132 D5 removed the boot seed, so the robot this test deletes is now one
  // the USER adds. That is the stronger premise, not a weaker one: the point of
  // ADR-090 is that the scene — not a rule — decides how many robots exist, and a
  // robot the user created and then deleted is exactly the case the seed rule used
  // to overrule.
  const errors = await boot(page)
  await addRobot(page)

  const robotRow = outlinerRow(page, 'robot_base')
  await robotRow.hover()
  await robotRow.locator('[data-row-menu]').click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()

  // 1. It asks, and the question names what is being removed and what remains.
  await expect(page.getByText('Delete Robot', { exact: true })).toBeVisible()
  await expect(page.getByText(/The scene will have no robot/)).toBeVisible()
  await page.locator('button:text-is("Delete")').click()

  // 2. Zero robots is a state the scene can actually hold: both frames are gone.
  await expect(page.getByText('robot_base', { exact: true })).toHaveCount(0)
  await expect(page.getByText('tcp', { exact: true })).toHaveCount(0)

  // 3. …and it survives a scene entry (loading a template) instead of springing back.
  await loadTemplateIntoNegotiate(page)
  await expect(page.getByText('robot_base', { exact: true })).toHaveCount(0)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('a second robot can be added and is a distinct entity (ADR-090 G1)', async ({ page }) => {
  const errors = await boot(page)

  // Two robots, both user-added (ADR-132 D5 removed the boot seed — the scene
  // starts at zero, which is the state ADR-090 made first-class). Shift+A → Robot
  // is unconditional (it is the way OUT of 0 robots), unlike "Coordinate Frame",
  // which needs a selected parent.
  await addRobot(page)
  await addRobot(page)

  // Two robots now: each has its own row (ROBOT badge) above its base and tcp, from
  // the roster (a name-keyed badge would have missed this second base).
  // (the active-object header echoes the name too, hence first())
  await expect(page.getByText('robot_base_2', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('tcp_2', { exact: true }).first()).toBeVisible()
  expect(await page.getByText('ROBOT', { exact: true }).count()).toBe(2)

  // Both are DRAWN — a robot the user asked for appears (ADR-096 §Decision 3 /
  // 原則 #11). Before ADR-132 the first row here was the boot seed and shipped
  // hidden; that asymmetry is gone, so the per-robot keying below is now tested by
  // hiding one rather than by revealing the one that started hidden.
  const roster = await page.evaluate(() => window.__easyExtrude.robotState())
  expect(roster.map(r => r.label)).toEqual(['robot_base', 'robot_base_2'])
  expect(roster.map(r => r.skeletonVisible)).toEqual([true, true])
  expect(roster.every(r => r.hasTcp)).toBe(true)

  // One eye moves ONE arm (ADR-090): hiding the first leaves the second drawn.
  // A single shared RobotStage could not even express this — and the aria-label
  // assertions below/above cannot see it, since they read the row, not the scene.
  const firstRow = outlinerRow(page, 'robot_base')
  await firstRow.hover()
  await firstRow.locator('[aria-label="Hide"]').click()
  await expect
    .poll(async () => (await page.evaluate(() => window.__easyExtrude.robotState()))
      .map(r => r.skeletonVisible))
    .toEqual([false, true])

  // Undo removes the pair together (one command owns the base + tcp pairing).
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Control+z')
  await expect(page.getByText('robot_base_2', { exact: true })).toHaveCount(0)
  await expect(page.getByText('tcp_2', { exact: true })).toHaveCount(0)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('the Outliner eye round-trips an entity between hidden and shown (ADR-087)', async ({ page }) => {
  // The controller layer is outside checkJs, so this is the only net for the
  // eye's wiring. It regresses a real one-way bug: `_setObjectVisible` drove
  // the meshes and the robot skeleton but never the Outliner row, so the row's
  // `visible` flag stayed frozen at its seeded value and the toggle kept
  // sending the same argument — the robot could be revealed once and then never
  // hidden again, with the click consumed and nothing happening (#11).
  const errors = await boot(page)
  await addRobot(page)

  // The robot the user just added ships SHOWN (ADR-096 §Decision 3 / 原則 #11).
  // ADR-132 D5 removed the boot seed that used to ship HIDDEN, so this round trip
  // now starts from the other end — which is the same claim, and the direction that
  // actually regressed: the frozen flag made the SECOND toggle impossible, so a
  // round trip has to cross the toggle twice whichever end it starts from.
  const row = outlinerRow(page, 'robot_base')
  await row.hover()
  const eye = row.locator('[aria-label="Hide"]')
  await expect(eye).toBeVisible()

  // Hide → the eye flips to the "Show" action …
  await eye.click()
  await expect(row.locator('[aria-label="Show"]')).toBeVisible()

  // … and showing again works, which the frozen flag made impossible.
  await row.hover()
  await row.locator('[aria-label="Show"]').click()
  await expect(row.locator('[aria-label="Hide"]')).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('the row never lies: no CF ships shown, one click reveals, and the selection cannot take it back (ADR-096)', async ({ page }) => {
  // The four symptoms ADR-096 opens with, asked of the live app. The unit lane
  // cannot ask them: SceneService goes through vite-only imports (`?url` /
  // `?worker`) so it does not construct under `node --test`, and the pure lane
  // can only prove the composition, not that the boot path routes through it.
  const errors = await boot(page)
  const state = () => page.evaluate(() => window.__easyExtrude.visibilityState())

  // 症状 1/3 — at boot, the number of CoordinateFrames claiming to be shown is
  // ZERO. Counted over an enumerated kind, not eyeballed off the rows: the old
  // defect was `tcp` sitting there with an open eye and nothing drawn, and a
  // check that walks what is visible would never have visited it (原則 #31).
  const atBoot = await state()
  const framesShown = atBoot.filter(o => o.isFrame && o.explicit)
  expect(framesShown.map(o => o.name), 'ブート直後に explicit が真の CF').toEqual([])
  // …and no entity is drawn while its row says otherwise, in either direction.
  for (const o of atBoot) {
    expect(o.drawn, `${o.name}: 行が語る値と描画が食い違う`).toBe(o.explicit || o.contextual !== null)
  }

  // 症状 1 の鏡像 — **ユーザーが足したロボットの行も嘘をつかない** (ADR-132)。
  // これは ADR-096 が閉じたはずの主張が、閉じていなかった経路である: `addRobot` は
  // base フレームを作った時点で `objectAdded` を出すが、robotRole を刻むのはその
  // 後なので、行が目を seed する瞬間そのフレームは**ただの CoordinateFrame**に
  // 分類され、宣言された既定 `false` を拾っていた。軸はその直後に true へ直され
  // メッシュも追従したが、**行に伝える経路が無かった**。結果、腕は描かれているのに
  // 行の目は "Show" と言い続けていた。
  //
  // boot の seed が在ったあいだ誰も見なかったのは、皆が見ていたロボットが seed の
  // ほうで、そちらの既定は本当に false だったから。D5 が seed を消して add 経路が
  // **唯一の経路**になった日に見えた — 欠陥が生まれたのではなく、隠れ場所が無く
  // なった。数えるのは行が語る値と描画の一致で、ここは「足した直後」を問う。
  await addRobot(page)
  const afterAdd = await state()
  const addedBase = afterAdd.find(o => o.name === 'robot_base')
  expect(addedBase.explicit, 'ユーザーが足したロボットは見える (原則 #11)').toBe(true)
  const baseRow = outlinerRow(page, 'robot_base')
  await baseRow.hover()
  await expect(baseRow.locator('[aria-label="Hide"]'),
    '行の目が「Show」= 隠れていると言っているのに腕は描かれている (ADR-096 G1 の破れ)').toBeVisible()

  // 症状 2/4 は**ユーザーが置いた普通の CF** に問う。以前はここで `tcp` を使って
  // いたが、ADR-151 で tcp は「腕が描く、ロボットとグリッパの共有点」になり、
  // 自分の画素も自分の目も持たない (行は腕の目を映し、クリックは腕の目へ案内する
  // — e2e/tcp-mount.spec.js)。症状が問うているのは「目を持つ CF の 2 本の軸」で
  // あって tcp という名前ではないので、目を持つ CF をユーザーの入口で作って問う。
  const frameName = await placeUserFrame(page)

  // 症状 2 — ONE click on the frame's eye changes something. It used to send
  // "hide" to something already hidden: the input was consumed, nothing moved.
  // Scoped to the Outliner row: once the frame is drawn it also owns a floating
  // 3D label with the same text, so a bare text lookup stops being unique.
  await expandAll(page)
  const frameRow = outlinerRow(page, frameName)
  await frameRow.click()                    // select it → the CONTEXT draws it …
  await expect.poll(async () => (await state()).find(o => o.name === frameName)?.drawn).toBe(true)
  await frameRow.hover()
  const frameEye = frameRow.getByRole('button', { name: /^(Show|Hide)$/ })
  // … while the eye still reads "Show", because the eye is the persistent axis,
  // not the pixel. One click must move that axis.
  await expect(frameEye).toHaveAttribute('aria-label', 'Show')
  await frameEye.click()
  await expect.poll(async () => (await state()).find(o => o.name === frameName)?.explicit).toBe(true)

  // 症状 4 — selecting another entity does not take it back. The context axis
  // moves; the axis the user wrote does not. The other entity must be UNRELATED
  // to the frame: the placed frame belongs to the Cube, so selecting the Cube
  // dims it by design (ADR-087 — a Solid's frames appear with it), which is the
  // context axis working, not the defect. The robot is unrelated.
  await outlinerRow(page, 'robot_base').click()
  await expect.poll(async () => (await state()).find(o => o.name === frameName)?.contextual).toBe(null)
  const afterSelect = (await state()).find(o => o.name === frameName)
  expect(afterSelect.explicit, 'eye で開けた軸が選択変更で落ちている').toBe(true)
  expect(afterSelect.drawn, '別の実体を選んだ瞬間に軸が消えている (症状 4)').toBe(true)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('選んだシーンのロボットは目を触らずに描かれ、行と画素は読み込んだシーンでも一致する (ADR-142 / ADR-143)', async ({ page }) => {
  // boot() は使わない — それは ee_home を skip するので Home が開かず、この回帰が
  // 問う入口 (`_selectLayoutTemplate`) そのものを通らない。上の「the row never
  // lies」が同じ不変条件をブートで問うているのに import の欠陥がそこに出なかった
  // のは、まさにブートの母集団が import を一度も通らないからである (原則 #31 —
  // 数えるべきは違反ではなく、検査が覆えていない母集団のほう)。
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/easy-extrude/')
  await expect(page.getByText('Start from a process layout')).toBeVisible()
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect(page.getByText('Start from a process layout')).not.toBeVisible()

  // ADR-142 の Goal — ロボットが主役のシーンを選んだのだから、Outliner の目を
  // 一度も触らずに腕が描かれること。骨格は robot_base の `explicit` 軸に従う
  // (AppController._syncRobotStage) ので、宣言された既定が届いていなければ落ちる。
  await expect.poll(
    async () => (await page.evaluate(() => window.__easyExtrude.robotState())).length,
  ).toBe(1)
  const robots = await page.evaluate(() => window.__easyExtrude.robotState())
  expect(robots[0].skeletonVisible,
    '選んだシーンのロボットが描かれていない — 選択の結果が何も起きない (原則 #11)').toBe(true)

  // ADR-143 — 行が語る値と描画の一致を、**読み込んだシーン**という別の母集団へ。
  // import は addObject しか呼んでおらず合成 (applyEntityVisibility) に届かない
  // ため、既定 true を宣言した robot_base は「行は表示・画素は非表示」になっていた。
  const vis = await page.evaluate(() => window.__easyExtrude.visibilityState())
  const observable = vis.filter(o => o.drawn !== null)
  // 除外の個数を宣言する: 注釈系の meshView は group も cuboid も持たないので
  // visibilityState は drawn を読めない。黙って filter すると「違反 0 件」と
  // 「そもそも数個しか見ていない」が同じ緑になる (原則 #31)。
  expect(observable.length, '描画を観測できた実体が少なすぎる — 検査が母集団を失っている')
    .toBeGreaterThan(vis.length / 2)
  const disagreeing = observable.filter(o => o.drawn !== (o.explicit || o.contextual !== null))
  expect(disagreeing.map(o => `${o.name}(explicit=${o.explicit}, drawn=${o.drawn})`),
    '読み込んだシーンで行が語る値と描画が食い違う (ADR-096 症状 1)').toEqual([])

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})


// ── ADR-097: 接地は実体の状態であってジェスチャの副作用ではない ────────────────
//
// 当事者の報告に 1:1 対応する回帰。症状はすべて「入口ごとに実装していた」ことの
// 直接の結果だったので、検査も入口ごとに置く — 1 本でも落ちたら、その入口が方針を
// 迂回し始めたということ。
//
// SceneService は vite 専用 import を持ち `node --test` では構築できないため、
// シーンを要する不変条件はここでしか問えない (ADR-096 の visibilityState と同じ
// 理由)。純粋な決定 (3 方針 × 支持有無 × Z 成分有無) は src/domain/placement.test.js。

const placementRows = (page) => page.evaluate(() => window.__easyExtrude.placementState())
const byName = (rows, name) => rows.find(r => r.name === name)

test('Z 拘束の Grab: どこにも属さない Cube は床を持たず、潜れるが知らせは出る (ADR-170 D4)', async ({ page }) => {
  // ADR-097 症状 2 (「Z 拘束するとなぜか突き抜ける」) の回帰はここに在ったが、ADR-170 S2 で
  // 床は種類ではなく所属から来るようになった。起動時の Cube はどこにも属さないので床を
  // 持たない (何も定義しなくても一手目が詰まらない — G2)。Z 拘束が床を迂回しないこと
  // (症状 2 そのもの) は、床を持つ物で e2e/zone-elevation.spec.js が問う。
  // ここで問うのは対の側: 床が無いことは「無言で潜る」ではない — 宣言は書かれず、知らせは出る。
  const errors = await boot(page)
  const canvas = await page.locator('#canvas-container canvas').boundingBox()
  const cx = canvas.x + canvas.width / 2
  const cy = canvas.y + canvas.height / 2

  await page.mouse.move(cx, cy)
  await page.keyboard.press('g')
  await page.keyboard.press('z')                       // 垂直方向の意図 = 補助は退く
  await page.mouse.move(cx, cy + 400, { steps: 15 })   // 画面下 = 世界の下へ
  await page.keyboard.press('Enter')

  await expect(page.getByText(/Below ground level \(Z < 0\)/).first()).toBeVisible()
  const cube = byName(await placementRows(page), 'Cube')
  expect(cube.placement).toBe('resting')
  expect(cube.floorZ, 'どこにも属さない Cube が床を持っている (種類の床が残っている — DEF-076)').toBeNull()
  expect(cube.belowGradeIntent, '宣言していないのに床下の意図が立っている').toBe(false)
  expect(cube.bottomZ, `床の無い Cube が Z=0 で止められた (bottomZ=${cube.bottomZ})`).toBeLessThan(-0.001)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S は床の無い物には何も宣言しない — 補助を切るだけ (ADR-170 S2 / O3)', async ({ page }) => {
  // ADR-097 G3 (S が床下を宣言にし、宣言がジェスチャを越えて残る) は、床を持つ物の
  // 規則として e2e/zone-elevation.spec.js に移った。床は所属から来る (S2) ので、どこにも
  // 属さない Cube には「床の下」が無く、S は積み上げ補助を切るだけ。宣言が残らないので、
  // 次の掴みは Stack から始まる。
  const errors = await boot(page)
  const canvas = await page.locator('#canvas-container canvas').boundingBox()
  const cx = canvas.x + canvas.width / 2
  const cy = canvas.y + canvas.height / 2

  await page.mouse.move(cx, cy)
  await page.keyboard.press('g')
  await page.keyboard.press('s')                       // Free = 補助を切る (床が無いので宣言はしない)
  await expect(page.getByText('Free (S: stack)')).toBeVisible()
  await page.keyboard.press('z')
  await page.mouse.move(cx, cy + 400, { steps: 15 })
  await page.keyboard.press('Enter')                   // ジェスチャ終了

  const cube = byName(await placementRows(page), 'Cube')
  expect(cube.floorZ).toBeNull()
  expect(cube.belowGradeIntent, '床の無い物に床下の宣言が書かれた — 宣言する床が無い').toBe(false)
  expect(cube.bottomZ, '床の無い物が潜れていない').toBeLessThan(-0.001)

  // 宣言が無いので、次のジェスチャは既定の Stack から始まる。
  await page.mouse.move(cx, cy)
  await page.keyboard.press('g')
  await expect(page.getByText('Free (S: stack)')).toHaveCount(0)
  await page.keyboard.press('Escape')

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('接地した実体のドラッグ結果がカメラの向きに依存しない (ADR-097 症状 4)', async ({ page }) => {
  // 「Grab は突き抜けても良い前提で設計されているので、すごく動かしづらい」の
  // 機構的な原因: 自由ドラッグ平面がカメラ正対面だったので、カメラを回すと同じ
  // マウス操作が違う Z を生み、そこへ stack snap が Z を引き戻していた。
  //
  // 「動かしやすい」自体は主観なのでテストでは閉じない (証拠は当事者の dogfooding
  // 記録)。ここで閉じるのは *機構* の方だけであり、そう宣言する。
  const errors = await boot(page)
  const canvas = await page.locator('#canvas-container canvas').boundingBox()
  const cx = canvas.x + canvas.width / 2
  const cy = canvas.y + canvas.height / 2

  // カメラを大きく回してから、同じ形のクイックドラッグを行う。
  await page.mouse.move(cx + 200, cy + 150)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(cx + 340, cy - 60, { steps: 12 })
  await page.mouse.up({ button: 'middle' })
  await page.waitForTimeout(200)

  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 60, cy + 90, { steps: 12 })
  await page.mouse.up()

  const cube = byName(await placementRows(page), 'Cube')
  expect(cube.bottomZ, `カメラ姿勢由来の Z がドラッグに漏れている (bottomZ=${cube.bottomZ})`).toBeGreaterThan(-0.001)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('supported な実体で支持を持たないものは 0 個 (ADR-097 / 原則 #31)', async ({ page }) => {
  // 散文にしか無かった不変条件 ("must stay pinned to the ground plane or a
  // building roof, never floating") を述語で問う。
  //
  // 形が重要: *在るもの* を辿るのではなく「支持を要する種を列挙して、支持を持たない
  // 個体の**個数**が 0 か」を問う。支持が **無い** 状態は検査対象のノードを持たない
  // ので、前者の形では必ず素通りする (ADR-090 / ADR-093 と同じ構図の 3 例目)。
  const errors = await boot(page)

  // マップオブジェクトを 1 個置いて母数が 0 でないことを先に確かめる — 対象が
  // 0 個であることは、不変条件が成り立っていることと区別がつかない。
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.getByText('Anchor', { exact: true }).click()
  await page.locator('#canvas-container canvas').click({ position: { x: 480, y: 320 } })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)

  const rows = await placementRows(page)
  const supported = rows.filter(r => r.placement === 'supported')
  expect(supported.length, 'supported な実体が 1 個も無い — 検査が空回りしている').toBeGreaterThan(0)

  const floating = supported.filter(r => r.support === null)
  expect(floating.map(r => `${r.name} (bottomZ=${r.bottomZ})`), '浮いている supported 実体').toEqual([])

  // resting 側の対の不変条件: 床を持ち、宣言していない実体は床下に居ない (床は所属から — ADR-170 S2)。
  const sunk = rows.filter(r => r.placement === 'resting' && r.floorZ !== null && !r.belowGradeIntent && r.bottomZ < r.floorZ - 0.001)
  expect(sunk.map(r => `${r.name} (bottomZ=${r.bottomZ}, floorZ=${r.floorZ})`), '宣言なしで床下に居る実体').toEqual([])

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ── ADR-098: 「何の上に載れるか」は種ではなく方針の帰結 ─────────────────────────
//
// 当事者の報告「キューブはスタックするのにロボットはスタックしない」への 1:1 の
// 回帰。ADR-097 が pose の入口を 1 つにした後も、その入口の**中**に
// `instanceof Solid` の門が 2 枚残っており、方針語 `grounded` が種によって
// 2 つの意味を持っていた。
//
// ジェスチャは**数値 Grab** (`G` → 軸 → 距離 → Enter) を使う。画面座標を経由しない
// ので、カメラ姿勢にも実体の投影位置にも依存せず、「たまたま届いた」と
// 「方針どおりに効いた」を取り違えない。数値 Grab は軸が `z` でない限り
// stack assist を通る経路なので、補助そのものを問うている。

/** 選択中の実体を数値 Grab で 1 軸だけ動かす (画面座標に依存しないジェスチャ)。 */
async function numericGrab(page, axis, distance, { escapeAssist = false } = {}) {
  await page.keyboard.press('g')
  await page.keyboard.press(axis)
  if (escapeAssist) await page.keyboard.press('s')
  for (const ch of distance.toFixed(3)) {
    await page.keyboard.press(ch === '-' ? 'Minus' : ch === '.' ? 'Period' : ch)
  }
  await page.keyboard.press('Enter')
}

/**
 * Outliner の行から実体を選ぶ (3D ラベルとテキストが衝突しないよう行に限定)。
 *
 * セレクタは `[draggable]` — 値ではなく属性の有無で引く。行の `draggable` は
 * **再親子化できるか** (CF だけ true) を表しており、選べるかどうかではない。
 * `[draggable="true"]` で引くと geometry の行が静かに 0 件になり、テストは
 * 「何も起きなかった」ではなく「見つからない」で落ちる (ADR-099 実装時に踏んだ)。
 */
async function selectRow(page, name) {
  await expandAll(page)
  await page.locator('[draggable]').filter({ hasText: name }).first().click()
}

/**
 * robot_base をキューブの真上へ運び、その後の placement 行を返す。
 *
 * ロボットは**呼び手が先に作る** (ADR-132 D5 でブートは 0 台)。ここで作らないのは、
 * 呼び手の 1 本が運ぶ*前*の placement 行を読むからで、helper 側で作ると「作った直後」
 * と「読んだ時点」がズレる。運ぶ相手が「起動時から在ったもの」から「ユーザーが置いた
 * もの」に変わっただけで、ADR-098 が問う規則 (載る/載らないは種ではなく方針が決める)
 * は同じである。
 */
async function carryRobotOverCube(page, { escapeAssist = false } = {}) {
  const rows  = await page.evaluate(() => window.__easyExtrude.placementState())
  const robot = rows.find(r => r.name === 'robot_base')
  const cube  = rows.find(r => r.name === 'Cube')
  await selectRow(page, 'robot_base')
  // S は Grab 中に補助を降ろすトグル (ADR-071)。X の移動でだけ押して、
  // 「同じジェスチャで補助だけが違う」差分ペアにする。
  await page.keyboard.press('g')
  await page.keyboard.press('x')
  if (escapeAssist) await page.keyboard.press('s')
  for (const ch of (cube.footprint.x - robot.footprint.x).toFixed(3)) {
    await page.keyboard.press(ch === '-' ? 'Minus' : ch === '.' ? 'Period' : ch)
  }
  await page.keyboard.press('Enter')
  // S は床を持つ物にだけ床下を宣言し、宣言だけがジェスチャを越える (ADR-097 G3)。
  // ロボットはどこにも属さず床を持たない (ADR-170 S2 / O1) ので、S はそのジェスチャの
  // 補助を切るだけ — 2 つ目のジェスチャでも押す。
  await numericGrab(page, 'y', cube.footprint.y - robot.footprint.y, { escapeAssist })
  return { cube, after: await page.evaluate(() => window.__easyExtrude.placementState()) }
}

test('ロボットもキューブと同じ規則で面に載る (ADR-098 G1/G2 — 当事者の報告に 1:1)', async ({ page }) => {
  const errors = await boot(page)
  await addRobot(page)                    // ADR-132 D5: ブートは 0 台

  // 前提: 両者は同じ方針を宣言している。症状が方針の差でないことを先に固定する
  // — ここが違っていたら、以下の差は「正しく違う」であって欠陥ではない。
  const atBoot = await placementRows(page)
  expect(byName(atBoot, 'Cube').placement, 'キューブの方針').toBe('resting')
  expect(byName(atBoot, 'robot_base').placement, 'ロボットの方針 (例外にしない — ADR-170 O1)').toBe('resting')
  expect(byName(atBoot, 'robot_base').footprint, 'ロボットの足跡が宣言されていない').not.toBeNull()

  const { cube, after } = await carryRobotOverCube(page)
  const seated = byName(after, 'robot_base')

  expect(seated.support, 'ロボットが支持を持たない (載っていない)').not.toBeNull()
  expect(seated.support.kind, `ロボットが床のまま (support=${JSON.stringify(seated.support)})`).toBe('entity')
  expect(seated.support.id, '載った先がキューブでない').toBe(cube.id)
  expect(seated.bottomZ, 'キューブの天面に届いていない').toBeGreaterThan(0.001)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('同じジェスチャで S を押すとロボットは載らない (ADR-098 — 差分ペア)', async ({ page }) => {
  // 片方だけでは「ジェスチャがそもそも効いていない」可能性を排除できない
  // (ADR-097 の回帰が採った形)。逃げ道が効くことも同時に示す。
  const errors = await boot(page)
  await addRobot(page)                    // ADR-132 D5: ブートは 0 台

  const { after } = await carryRobotOverCube(page, { escapeAssist: true })
  const robot = byName(after, 'robot_base')

  expect(robot.bottomZ, 'S を押したのに天面へ吸い付いた (補助が降りていない)').toBeLessThan(0.001)
  expect(robot.bottomZ, '床を割った (方針は補助と一緒に降りてはいけない)').toBeGreaterThan(-0.001)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('free と宣言された CF は同じジェスチャで載らない (ADR-098 — 逆向きの回帰)', async ({ page }) => {
  // 「全部に効かせた」ことと「方針どおりに効いた」ことを区別する。ユーザー CF は
  // free なので、キューブの真上に持ち上げてから水平に動かしても、天面へは吸い付か
  // ない (空中に在ってよい)。以前はこれを tcp で問うていたが、ADR-151 で tcp は
  // ツールの取付けで決まり手では動かせなくなった — 問うているのは方針であって
  // tcp ではないので、free な CF をユーザーの入口で置いて問う。
  const errors = await boot(page)
  const frameName = await placeUserFrame(page)

  const placed = byName(await placementRows(page), frameName)
  expect(placed.placement, 'ユーザー CF の方針').toBe('free')

  await selectRow(page, frameName)
  // Z は補助を通らない軸 (ADR-097) — まず天面より上へ持ち上げて、補助が吸い付ける
  // 高さを作る。次の X は補助を通る軸なので、ここで吸い付けば方針が無視されている。
  await numericGrab(page, 'z', 500)
  const lifted = byName(await placementRows(page), frameName)
  await numericGrab(page, 'x', 10)

  const moved = byName(await placementRows(page), frameName)
  expect(lifted.bottomZ - placed.bottomZ, '持ち上げが効いていない (前提が崩れている)').toBeGreaterThan(1)
  expect(moved.bottomZ, 'free な CF が支持面へ吸い付いた (方針が無視されている)').toBeCloseTo(lifted.bottomZ, 3)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ── ADR-101: 同じ要求は同じ pose を生む (補助が自分の出力を読まない) ──────────
//
// 当事者の報告「Grab でキューブのところまで運ぶと、スタックしたり戻ったりする /
// 分身しているように見える」への 1:1 の回帰。ADR-098 でロボットは載るように
// なったが、載せる補助が**自分が今書いた pose を測り直して**次の判断をしていた。
// frame 由来の実体の world 原点は rAF ごとにしか再計算されないので、補助は前
// フレームの結果を読む → 載った → 「もう載っている」→ 補助を降ろす → 落ちる →
// 載せる … と 2 周期で振動する。
//
// 検査の形は「同じ要求を繰り返して、同じ pose になるか」。ジェスチャの途中で
// 数字を打ち足す (`2.500` → `2.5000`) と parseFloat は同じ値なので、**同一の要求**
// が何度も入口を通る。前フレームの結果が入力に混ざっていれば値が交互に変わり、
// 要求だけの関数なら変わらない。画面座標を経由しないので、カメラ姿勢にも依存
// しない (ADR-098 の数値 Grab と同じ理由)。

/** 1 セグメントの Grab でキューブの上へ到達し、同じ要求を n 回繰り返した pose 列。 */
async function samplesUnderRepeatedRequest(page, name, { select = true, repeats = 5 } = {}) {
  const cube  = byName(await placementRows(page), 'Cube')
  const start = byName(await placementRows(page), name)

  // Y を先に合わせて確定する (別セグメント)。残る 1 軸の移動でキューブへ「到達」
  // させたいので、到達がセグメントの途中で起きることがこの検査の前提になる。
  // Outliner の行を持つのは frame だけなので、既に選択済みの実体は選び直さない。
  if (select) await selectRow(page, name)
  await numericGrab(page, 'y', cube.footprint.y - start.footprint.y)

  const aligned = byName(await placementRows(page), name)
  await page.keyboard.press('g')
  await page.keyboard.press('x')
  for (const ch of (cube.footprint.x - aligned.footprint.x).toFixed(3)) {
    await page.keyboard.press(ch === '-' ? 'Minus' : ch === '.' ? 'Period' : ch)
  }

  const samples = []
  for (let i = 0; i < repeats; i++) {
    // 直前の要求が描画まで反映されてから読む (キャッシュ更新は rAF ごと)。
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    samples.push(byName(await placementRows(page), name))
    await page.keyboard.press('0')   // 末尾 0 = parseFloat は同値 = 同一の要求
  }
  await page.keyboard.press('Escape')
  return samples
}

test('同じ要求を繰り返してもロボットの pose は変わらない (ADR-101 — 当事者の報告に 1:1)', async ({ page }) => {
  const errors = await boot(page)
  await addRobot(page)                    // ADR-132 D5: ブートは 0 台

  const samples = await samplesUnderRepeatedRequest(page, 'robot_base')
  const zs = samples.map(s => Number(s.bottomZ.toFixed(6)))

  // 振動の形をそのまま落とす: 欠陥時は [0, 1, 0, 1, 0] のように交互になる。
  expect(new Set(zs).size,
    `同じ要求が違う pose を生んでいる (bottomZ の列 = ${JSON.stringify(zs)}) — ` +
    '補助が前フレームの結果を読んでいる').toBe(1)

  // 「動かないこと」だけでは、そもそも載っていない場合と区別がつかない。
  expect(samples[0].support, 'ロボットが載っていない (検査が空回りしている)').not.toBeNull()
  expect(samples[0].support.kind, 'ロボットが床のまま').toBe('entity')
  expect(zs[0], 'キューブの天面に届いていない').toBeGreaterThan(0.001)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('同じ不変条件が corners で測る実体にも成り立つ (ADR-101 — 種に依らない)', async ({ page }) => {
  // 欠陥が長く見えなかったのは、Solid が corners を同期的に書くので live 読みでも
  // たまたま新鮮だったから。片方だけを固定すると「キューブでは前から通っていた」
  // ことが記録されず、次に鮮度の軸で壊れたときに同じ非対称が再発する。
  const errors = await boot(page)

  await page.getByRole('button', { name: /\+ Add/ }).click()
  await expect.poll(() => objectCount(page)).toBeGreaterThan(1)
  // 追加ボタンにフォーカスが残ると Grab のキー入力がボタンへ行く (新しい箱は
  // 追加時点で選択済みなので、選び直す必要はない)。
  await page.evaluate(() => document.activeElement?.blur())

  const added = (await placementRows(page)).filter(r => r.placement === 'resting' && r.footprint).at(-1)
  const samples = await samplesUnderRepeatedRequest(page, added.name, { select: false })
  const zs = samples.map(s => Number(s.bottomZ.toFixed(6)))

  expect(new Set(zs).size,
    `同じ要求が違う pose を生んでいる (bottomZ の列 = ${JSON.stringify(zs)})`).toBe(1)
  expect(samples[0].support?.kind, 'キューブが載っていない (検査が空回りしている)').toBe('entity')

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ── ADR-099: 選択の往復は 1 つの決定 ─────────────────────────────────────────
//
// 当事者の報告「LINK NETWORK の項目を選択してもビューポート側がハイライトされない。
// 逆は有効なのに」への 1:1 の回帰。診断は実測だった: パネル行にポインタを置くと
// mouseover が 76 件、SVG 子要素の変異が 114〜120 件 (実行ごとに揺れる = 有界でない)
// 出る一方で、mousedown / mouseup / click は **0 件**。hover のたびに DOM を全部
// 作り直していたので、押下と離上が同じ要素に届かず click が合成されなかった
// (原則 #24 の DOM 版 — 導出値 hover が hit target の生成に戻る閉路)。
//
// テストは**差分ペア**にする。片方向だけ通ると「テストが何も動かしていない」状態と
// 区別できない — ADR-097 の回帰が採った形。

/** LINK NETWORK パネルの行を、ラベルと focus 状態の対で読む。 */
async function linkNetworkRows(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('[aria-label="Link Network panel"]')
    if (!panel) return null
    const graph = panel.querySelector('svg > g')
    if (!graph) return []
    return [...graph.querySelectorAll(':scope > g')].map(g => ({
      label:   g.querySelector('text')?.textContent ?? '',
      // focus は hit 矩形の塗りで表される (透明 = 非 focus)。
      focused: (g.querySelector('rect')?.getAttribute('fill') ?? 'transparent') !== 'transparent',
    }))
  })
}

/** Cube → robot_base の References リンクを張り、LINK NETWORK パネルを開かせる (Adjacent は ADR-168 S2-2 で退役)。 */
async function openLinkNetwork(page) {
  await addRobot(page)                            // ADR-132 D5: boot holds no robot
  await selectRow(page, 'Cube')
  await page.keyboard.press('l')
  await selectRow(page, 'robot_base')             // link mode ではこれが「相手」
  await page.getByText('References', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Link Network panel' })).toBeVisible()
}

test('LINK NETWORK ↔ ビューポートの選択は同じ 1 つの事実 (ADR-099 G1 — 差分ペア)', async ({ page }) => {
  const errors = await boot(page)
  await openLinkNetwork(page)

  // ── 向き 1: パネル → 3D。当事者が「効かない」と報告した側。
  const panelRow = page.locator('[aria-label="Link Network panel"] svg > g > g')
    .filter({ hasText: 'robot_base' })
  await panelRow.click()

  const afterPanelClick = await page.evaluate(() => window.__easyExtrude.selectionState())
  expect(afterPanelClick.names, 'パネルの行をクリックしても選択が動かない').toEqual(['robot_base'])
  expect(afterPanelClick.activeName).toBe('robot_base')
  expect(afterPanelClick.count, '基数 1').toBe(1)

  // ── 向き 2: 3D (Outliner) → パネル。既に効いていた側。両方を同じ 1 本で見ないと、
  //    片方向だけ通って「テストが何も動かしていない」ことに気づけない。
  await selectRow(page, 'Cube')
  const afterOutliner = await page.evaluate(() => window.__easyExtrude.selectionState())
  expect(afterOutliner.names).toEqual(['Cube'])

  const rows = await linkNetworkRows(page)
  const focused = rows.filter(r => r.focused).map(r => r.label)
  expect(focused, 'ビューポートで選んだ実体がパネルで光っていない').toEqual(['Cube'])

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('パネル行に触れ続けても仕事が増え続けない (ADR-099 G3 — 実測手順そのまま)', async ({ page }) => {
  const errors = await boot(page)
  await openLinkNetwork(page)

  // 実測と同じ計測器を仕掛ける: 行の DOM が作り直されるたびに childList が動く。
  await page.evaluate(() => {
    const graph = document.querySelector('[aria-label="Link Network panel"] svg > g')
    window.__lnv = { child: 0, attr: 0 }
    new MutationObserver(recs => {
      for (const r of recs) {
        if (r.type === 'childList') window.__lnv.child += r.addedNodes.length + r.removedNodes.length
        else                        window.__lnv.attr += 1
      }
    }).observe(graph, { childList: true, subtree: true, attributes: true })
  })

  const row = page.locator('[aria-label="Link Network panel"] svg > g > g')
    .filter({ hasText: 'robot_base' })
  await row.hover()
  await page.waitForTimeout(300)
  const resting = await page.evaluate(() => ({ ...window.__lnv }))
  await page.waitForTimeout(300)
  const later = await page.evaluate(() => ({ ...window.__lnv }))

  // 有界性は「閾値以下」ではなく「増えない」で問う。閾値だと、閉路が遅くなっただけの
  // 修正が通ってしまう (実測値は 114〜120 で実行ごとに揺れていた = 有界でない)。
  expect(resting.child, 'hover が行の DOM を作り直している — 閉路が戻っている').toBe(0)
  expect(later.attr, 'ポインタを止めているのに描画が走り続けている')
    .toBe(resting.attr)

  // 閉路が断たれた結果として click が合成されること (計測の主目的はこちら)。
  await row.click()
  expect((await page.evaluate(() => window.__easyExtrude.selectionState())).names)
    .toEqual(['robot_base'])

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('eye を閉じた実体をパネルから選ぶと、選択中だけ現れる (ADR-099 G2 — 原則 #11)', async ({ page }) => {
  // 力学 3 は ADR 起票時「CF を選んでも軸が描かれていなければ画面が沈黙する」と
  // 予測していたが、実装時の計測でその予測は **CF については外れて**いた:
  // showFrameChain は選ばれた当人を FULL で主張済みだったので、robot_base を
  // 選べば軸は出る。実際に沈黙していたのは **eye で伏せた geometry** で、
  // 文脈の主張の宛先が「フレーム」に限られていたからである。
  //
  // よってこのテストは差分が出る側 = Cube を eye で伏せてからパネルで選ぶ、を問う。
  // (GSN assumption ClickReachingIsNotSufficient が「予測のまま 3 つ同時に入れず
  //  実装時に再計測せよ」と言っていた、その再計測の結果がこれ。)
  const errors = await boot(page)
  await openLinkNetwork(page)

  const drawn = async (name) => (await page.evaluate(() => window.__easyExtrude.visibilityState()))
    .find(v => v.name === name)

  // 先に選択を Cube から外す — 選択中は文脈がそれを見せているので、
  // 「伏せたのに見えている」が前提として成立しない (それ自体が本 ADR の効果)。
  await selectRow(page, 'robot_base')

  // Outliner の eye で Cube を伏せる (explicit 軸の所有者はこのボタンだけ — ADR-096)。
  const cubeRow = page.locator('[draggable]').filter({ hasText: 'Cube' }).first()
  await cubeRow.hover()
  await cubeRow.getByRole('button', { name: 'Hide' }).click()

  const hidden = await drawn('Cube')
  expect(hidden.explicit, '前提: eye を閉じた').toBe(false)
  expect(hidden.drawn,    '前提: 伏せた実体は描かれていない').toBe(false)

  // パネルの行から選ぶ。選択という決定は「その結果が見えるところまで」を含む。
  await page.locator('[aria-label="Link Network panel"] svg > g > g')
    .filter({ hasText: 'Cube' }).click()

  const selected = await drawn('Cube')
  expect(selected.drawn, '選べたのに画面が沈黙する = 入力を消費して何も起きない').toBe(true)
  expect(selected.explicit, '選択が explicit 軸を書き換えている — eye の所有者は Outliner (ADR-096)')
    .toBe(false)

  // 選択を外すと eye の宣言どおりへ戻る (文脈は一時的な主張であって上書きではない)。
  await selectRow(page, 'robot_base')
  expect((await drawn('Cube')).drawn, '選択を外したのに文脈が残っている').toBe(false)

  // 報告者のシーンそのもの (CF) も往復すること — こちらは frame chain の主張で
  // 既に成立していた側で、上の geometry と対にして初めて「宛先が実体である」が言える。
  await page.locator('[aria-label="Link Network panel"] svg > g > g')
    .filter({ hasText: 'robot_base' }).click()
  expect((await drawn('robot_base')).drawn, 'CF 側の往復が壊れた').toBe(true)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('選択の基数 0·1·N が 1 つの表現で持たれる (ADR-099 §基数 / 原則 #31)', async ({ page }) => {
  // `_objSelected` と `_selectedIds` が別々の欄だったころ、
  // 「選択されているが 0 個」が表現可能かつ到達可能だった。導出にした今、
  // 両者が食い違う状態は書けない — その不可能性をシーン越しに 1 回問う。
  const errors = await boot(page)

  const snap = () => page.evaluate(() => window.__easyExtrude.selectionState())
  const agrees = (s) => s.objSelected === (s.count > 0) && s.count === s.names.length

  await selectRow(page, 'Cube')
  const one = await snap()
  expect(one.count, '1 個').toBe(1)
  expect(agrees(one), `基数と集合が食い違っている: ${JSON.stringify(one)}`).toBe(true)

  // 0 個 — 空きスペースのクリックで解除。0 は「状態の不在」ではなく状態である。
  await page.locator('#canvas-container canvas').click({ position: { x: 1000, y: 200 } })
  const zero = await snap()
  expect(zero.count, '0 個').toBe(0)
  expect(zero.objSelected, '0 個なのに「選択されている」').toBe(false)
  expect(agrees(zero), `基数と集合が食い違っている: ${JSON.stringify(zero)}`).toBe(true)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ── ADR-105 Phase 2: 発見を場の外へ ────────────────────────────────────────

test('場に入らずに「未検証」と分かる — 0 件ではなく未検証と書いてある (ADR-105 D2/D3)', async ({ page }) => {
  // Phase 2 の完了条件の前半。ADR-105 以前、この画面 (文書を採っていない起動直後)
  // に発見の集約は**存在しなかった** — 唯一の描き手が `if (!ctx.active) return null`
  // の内側に居たからである。場に入る必要があるかを教えるものが、場に入らないと
  // 存在しない、という循環がここで切れているかを問う。
  const errors = await boot(page)

  // ヘッダの集約: 3 つのゼロではなく「未検証」の語。
  // 語は「まだ検査していない」と読める形 (#479 — Unexamined はエラーに読まれた)。
  const aggregate = page.getByRole('button', { name: /Not checked yet/ })
  await expect(aggregate).toBeVisible()

  // 3D 左上の KPI HUD も同じ判断を持つ。「✓ 全部パス」は**出ていない** —
  // 検査していないことと検査して通ったことは別の事実である。
  // Scoped to the visible ones: ADR-110 made the N panel's Checks slot permanent,
  // so its own `Not checked yet` headline is in the DOM from boot — hidden, because
  // the panel itself is (desktop `display:none` until toggled). "First in DOM
  // order" stopped meaning "the HUD" the day a second declared zero appeared.
  const hud = page.getByText('Not checked yet', { exact: true })
  await expect(hud.locator('visible=true').first()).toBeVisible()
  await expect(page.getByText('All pass')).toHaveCount(0)

  // 0 は宣言され、出口が名指しされている (原則 #11 / #15)。
  // 同じ出口は N パネルの常設 Checks スロットにも在る (ADR-110) が、パネルが
  // 閉じているあいだは hidden なので、可視のものへ絞る。
  await expect(page.getByText('New project from a requirements template').locator('visible=true').first()).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('文書を採ると集約は数へ変わり、場を閉じても消えない (ADR-105 D4)', async ({ page }) => {
  // 書き手が 2 つあったころ、Context を抜けるリデューサがカウンタを {0,0,0} へ
  // 戻していた。「抜けた」は集約が変わる理由ではない — 抜けても衝突は同じ件数の
  // ままである。ここは*画面越しに*その 1 点を焼く。
  const errors = await boot(page)
  await loadTemplateIntoNegotiate(page)

  // 採ったので「未検証」は消え、3 数が出る。
  await expect(page.getByRole('button', { name: /^Not checked yet/ })).toHaveCount(0)
  const counted = page.getByRole('button', { name: 'Requirement counts — open the requirements panel' })
  await expect(counted).toBeVisible()
  const whileOpen = (await counted.textContent()).trim()

  // 場を閉じる (ContextLayer ヘッダの ✕ = onContextExit)。集約は残る。
  await page.getByRole('button', { name: '✕' }).click()
  await expect(page.getByRole('button', { name: 'Matrix' })).toHaveCount(0)
  await expect(counted).toBeVisible()
  expect((await counted.textContent()).trim(),
    '場を閉じたら集約が変わった — UI のライフサイクルが導出値を書いている (原則 #4/#24)')
    .toBe(whileOpen)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('Robot を選ぶと N パネルから grasp へ 1 クリックで届く (ADR-105 D5)', async ({ page }) => {
  // Phase 2 完了条件の後半。文書を 1 つも採らずに、選択だけを軸に entity-scope の
  // 検証へ入れること — `置く → 届くか見る → 置き直す` のループが場への往復なしで
  // 閉じるか。ADR-085 が既に無フォームの入口を作ってあるので、これは新機能では
  // なく**入口の付け替え**である。
  const errors = await boot(page)
  await addRobot(page)                    // ADR-132 D5: boot holds no robot

  await selectRow(page, 'robot_base')
  await page.keyboard.press('n')          // N パネルを開く (デスクトップの入口)
  const grasp = page.getByRole('button', { name: /Grasp candidates/ })
  await expect(grasp).toBeVisible()
  await grasp.click()

  // 1 クリックで grasp のパネルまで到達する。ADR-106 D3 でこの到達先は「場の Grasp
  // タブ」から**選んだロボットの隣**へ移った。
  //
  // **ADR-132 D4 でこの経路の意味が変わった。** かつてここは「文書を 1 つも持って
  // いないので starter を採用する」経路で、上のコメントは「この経路は場が開く」と
  // 断っていた — 文書の採用が場を開くのは ADR-051 の振る舞いだから、と。その採用は
  // ユーザーが選んだものではなく、**シーンを消していた**。いまは何も採らずに、
  // いま画面に在るものを探索する。「1 クリックで着く」という焼くべき主張は同じで、
  // 着いた先が別の誰かのセルではなくなった。
  await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeVisible({ timeout: 30_000 })

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ── ADR-106 Phase 3: 器を下部へ / 右端の奪い合いを解く ─────────────────────

test('場を開いてもギズモ・投影トグル・N パネル・LINK NETWORK が消えない (ADR-106 D1/D2)', async ({ page }) => {
  // Phase 3 の完了条件そのもの。ADR-103 が「投影はモードの外の直交軸」として常設に
  // 出したものが、場に入った瞬間に隠れていた — 場が z:100 で右端 [0,280] を覆い、
  // ギズモの [16,112] はその中に完全に含まれていたからである。しかも同じ 1 つの
  // 衝突に、N パネルを**消す**辺と LINK NETWORK を**消す**辺が別に書かれていた。
  // 3 つとも「場が右端に居る」ことの帰結なので、住所を変えれば同時に消える。
  const errors = await boot(page)

  // 場に入る前の状態を控える (差分ペア — 「元から出ていない」を通してしまわない)。
  await selectRow(page, 'Cube')
  await page.keyboard.press('n')
  const nPanel = page.locator('[data-properties-heading]')
  await expect(nPanel).toBeVisible()
  const projection = page.getByRole('button', { name: /projection — switch to/ })
  await expect(projection).toBeVisible()

  await loadTemplateIntoNegotiate(page)

  // 場は開いている。にもかかわらず右端の住人も投影トグルも生きている。
  await expect(page.getByRole('button', { name: 'Matrix' })).toBeVisible()
  await expect(projection).toBeVisible()
  await expect(nPanel).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('器に残るのは解消と記録だけ — 出ていった 5 タブは場に無い (ADR-106 D3/D5)', async ({ page }) => {
  // 退役は「消した」ではなく「数えた」で閉じる。静的な側 (FloorContainerCensus)
  // は値域と形を数えるので、ここは*画面越しに*タブ列そのものを問う。
  const errors = await boot(page)
  await loadTemplateIntoNegotiate(page)

  // 名前は**前方一致**で見る。バッジ付きのタブのアクセシブル名は区切りの空白を持たず
  // "Matrix1" になるので、`exact: true` も `\b` も「タブが在るのに落ちる」検査になる
  // (誤検知は誤緑と同じくらい規則を殺す)。前方一致なら、出ていったタブが戻ってきた
  // 場合はバッジの有無に関わらず捕まる。
  for (const stays of [/^Matrix/, /^Cluster/, /^Floor/, /^Why/, /^Overview/]) {
    await expect(page.getByRole('button', { name: stays })).toBeVisible()
  }
  for (const gone of [/^Checks/, /^Grasp/, /^Assets/, /^Wizard/, /^Intake/]) {
    await expect(page.getByRole('button', { name: gone })).toHaveCount(0)
  }

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('移設された入力タブは新住所から到達できる — 消えたのではなく着いた (原則 #16)', async ({ page }) => {
  // 移設の証拠は「消えたこと」ではなく **「着いたこと」**である。ADR-063 Phase 4 の
  // Assets は「作者本人が UI から到達できることを認識していなかった」という実績が
  // あるので、到達可能性は主張ではなく実行で示す。
  const errors = await boot(page)

  // Assets → `+ 追加` (モデリングの動詞と同じ入口 — ADR-103 の先例と同型)。
  await page.keyboard.press('Shift+A')
  await expect(page.getByText('Assets', { exact: true })).toBeVisible()
  await page.getByText('Robot Pedestal', { exact: true }).click()
  // スライダーは選んだものの隣 = N パネルに着く。
  await expect(page.getByRole('button', { name: /Commit as variables/ })).toBeVisible()

  // Wizard / Intake → 文書の入口 (ADR-112 が恒久住所として決着させた)。
  // 入口は ADR-108 の `Start ▾ → Guided intake (wizard)` ただ 1 つ — 動詞は「始める」で、
  // 誘導インテークはその**引数**である。ADR-106 が変えたのは器の側だけで、入口は増えない。
  await loadTemplateIntoNegotiate(page)
  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByText('Guided intake (wizard)', { exact: true }).click()
  await expect(page.getByText('Document intake', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Expert form' })).toBeVisible()
  // 決着したので、画面の但し書きは**更新ではなく削除**された (ADR-112 D1)。
  // 残っていれば「まだ残っている」という嘘を出し続けることになる。
  await expect(page.getByText(/Provisional address/)).toHaveCount(0)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('ロボットでない実体では grasp の入口が理由つきで閉じている (原則 #11)', async ({ page }) => {
  // 無言の no-op を作らないこと。使えない入口は「消える」のではなく、
  // *その位置に残ったまま*理由を運ぶ (原則 #15 — Fixed Slots)。
  const errors = await boot(page)

  await selectRow(page, 'Cube')
  await page.keyboard.press('n')
  await expect(page.getByRole('button', { name: /Grasp candidates/ })).toBeVisible()
  await expect(page.getByText(/select a robot frame/i)).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ── ADR-107: 選択できるものが 2 種になる ─────────────────────────────────────
//
// 場の行列の変数ヘッダは**窓**であって入口ではない。ここで焼くのは 3 つ:
// ① 1 クリックで変数が選べること、② 選んだ結果が 3D と右パネルに出ること
// (無言でない — 原則 #11)、③ 変数を選んでも、その変数が束縛している実体が
// 視界から消えないこと (D5 — DIMMED で残る)。
//
// **この e2e が構造的に見逃すもの**: 未確定帯そのものの*見え方* (WebGL の描画結果)。
// 帯が「出た」ことは選択の種と contextual の主張で確かめており、ピクセルは見て
// いない。逆に、種の入れ替わりは同じ操作を 2 回通して確かめる — 1 回だけの
// 検査は「2 回目に前の種が残る」形を隠す (ADR-098 が数値 Grab で緑のまま
// 振動を出荷した件と同じ理由)。

// 領域 Variable を持つテンプレを場へ。`Robot Cell — Simple` は変数 1 個だが
// **実体を 1 つも持たない**ので、変数の連鎖 (D5) が構造的に 0 になる —
// 「0 でないこと」を問うテストがそこを使うと、通っても何も示さない。
async function loadRegionTemplateIntoMatrix(page) {
  await startFromContextTemplate(page)
  await page.getByRole('button', { name: 'Robot Cell — Regions' }).click()
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()
  // 読み込み直後のタブは文書側の事情で決まる (Why / Questions)。行列は明示的に開く。
  await page.getByRole('button', { name: 'Matrix' }).click()
}

test('場の行列で変数を選べ、3D と右パネルが同じ 1 つの選択を語る (ADR-107 D1/D4/D6)', async ({ page }) => {
  const errors = await boot(page)
  await loadRegionTemplateIntoMatrix(page)

  // 窓: 変数の見出しセル。列 (actor) ではなく行 (variable) が変数の住所。
  const header = page.locator('[data-variable-header]').first()
  await expect(header).toBeVisible()
  const varRef = await header.getAttribute('data-variable-header')

  await header.click()

  const afterVar = await page.evaluate(() => window.__easyExtrude.selectionState())
  expect(afterVar.kind, '変数を選んでも種が entities のまま = 種が無い Set のまま').toBe('variables')
  expect(afterVar.variables).toEqual([varRef])
  expect(afterVar.names, '変数選択中に実体が選ばれたままになっている (混在)').toEqual([])
  expect(afterVar.count).toBe(1)

  // 右パネルが種で入れ替わる (v8 注釈⑤)。N パネルは `n` で開く。
  await page.keyboard.press('n')
  await expect(page.getByText('Shared variable')).toBeVisible()

  // 同じ窓をもう一度 = 選択を落とす。0 個の表現は 1 通りだけ (`empty`)。
  await header.click()
  const afterToggle = await page.evaluate(() => window.__easyExtrude.selectionState())
  expect(afterToggle.kind).toBe('empty')
  expect(afterToggle.count).toBe(0)

  // 2 回目の往復: 種が入れ替わっても前の種が残らないこと。
  await header.click()
  const second = await page.evaluate(() => window.__easyExtrude.selectionState())
  expect(second.kind, '2 回目で種が戻らない').toBe('variables')
  expect(second.names).toEqual([])

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('変数を選んでも、束縛している実体は視界から消えない (ADR-107 D5)', async ({ page }) => {
  const errors = await boot(page)
  await loadRegionTemplateIntoMatrix(page)

  // `v_base_footprint` は 2 つの Zone 実体を trace で束縛している変数。
  await page.locator('[data-variable-header]').first().click()

  const state = await page.evaluate(() => window.__easyExtrude.selectionState())
  expect(state.kind).toBe('variables')
  // FULL は選択集合 ∩ 実体 = ∅ なので、実体側の答えは DIMMED でなければならない。
  // 0 個なら「変数を選ぶと Robot が消える」= v8 が名指しした懸念そのもの。
  expect(state.contextualDimmed.length,
    '変数が束縛している実体が 1 つも文脈に残っていない (選択が無言になっている)').toBeGreaterThan(0)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ─── ADR-108: 畳むことは消すことではない ────────────────────────────────────
//
// 直積を畳んだあと、5 種の「始める」と 3 対象のファイル操作が**全部**到達可能で
// あることを焼く。ここが緑でなければ ADR-108 は IA の整理ではなく機能の削除である
// (原則 #16 — 発見可能性は成果物)。数えるのは入口ではなく **到達できた引数の個数**で、
// 引数は宣言表から来るので、表に行を足して UI に出し忘れればここで落ちる。

test('始める 5 種すべてが 1 つの入口から到達できる (ADR-108 D1/D3)', async ({ page }) => {
  const errors = await boot(page)

  // 宣言表 (src/view/HeaderEntrances.js) が正本。ここに文字列を並べ直すのは
  // 第二の源になるが、e2e はブラウザ側なので import できない — 代わりに
  // 「5 個ちょうど」を数え、ラベルの一致ではなく**個数と可用性**を問う。
  await page.getByRole('button', { name: /Start/ }).click()
  const labels = [
    'From a layout template',
    'From a requirements template (New Project)',
    'Guided story (tutorial)',
    'Quest tour (5 quests)',
    'Guided intake (wizard)',
  ]
  for (const label of labels) {
    await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible()
  }

  // 文書を採る前なので Guided intake は前提を満たさない。**消えず**、理由を持つ
  // (原則 #11 / #15) — 消えていたら「5 種ある」は接続状態の関数になってしまう。
  const wizard = page.getByRole('button', { name: 'Guided intake (wizard)', exact: true })
  await expect(wizard).toHaveAttribute('aria-disabled', 'true')
  await expect(wizard).toHaveAttribute('title', /No requirements file yet/)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('持ち出す / 持ち込む が 2 入口 × 3 対象になっている (ADR-108 D1)', async ({ page }) => {
  const errors = await boot(page)

  for (const [verb, sceneLabel, serverLabel] of [
    ['Export', 'Scene as JSON',   'Scene to server'],
    ['Import', 'Scene from JSON', 'Scene from server'],
  ]) {
    await page.getByRole('button', { name: new RegExp(`^${verb}`) }).click()
    // exact ではなく部分一致 — 行のアクセシブル名にはショートカット表示が入る
    // (`Scene as JSON Ctrl+E`)。名前の完全一致を要求すると、近道を出したこと自体で落ちる。
    for (const target of [sceneLabel, serverLabel, 'Requirements file (.ctx.json)']) {
      await expect(page.getByRole('button', { name: target })).toBeVisible()
    }
    // BFF 未接続でもサーバ対象は**消えない** — 消える入口は入口の個数を接続状態の
    // 関数にする。消さずに理由を運ぶ (原則 #11 / #15)。
    const server = page.getByRole('button', { name: serverLabel })
    await expect(server).toHaveAttribute('aria-disabled', 'true')
    await expect(server).toHaveAttribute('title', /Needs the server version/)
    // 熟練者の近道は畳んでも残る — 対象を選ぶ手が 1 つ増えるコストの受け皿 (ADR-108)。
    await expect(page.getByRole('button', { name: sceneLabel }))
      .toContainText(verb === 'Export' ? 'Ctrl+E' : 'Ctrl+I')
    await page.mouse.click(400, 300)
  }

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('Node Editor はファイル群から出て、BFF 未接続でも理由つきで残る (ADR-108 D4)', async ({ page }) => {
  const errors = await boot(page)

  // 表示条件 (BFF) は変えていない。変えたのは分類 — 消えずに理由を運ぶ。
  const nodes = page.getByRole('button', { name: /Nodes/ })
  await expect(nodes).toBeVisible()
  await expect(nodes).toHaveAttribute('aria-disabled', 'true')

  // そして `Export ▾` / `Import ▾` の引数ではない (動詞を共有していない)。
  await page.getByRole('button', { name: /^Export/ }).click()
  await expect(page.getByRole('button', { name: /Nodes/ })).toHaveCount(1)  // ヘッダの 1 つだけ

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ── ADR-113 — 押した回数と無関係に同じ所へ着く ────────────────────────────────
//
// **この 2 本が要る理由 (unit では構造的に見えない)。**
// `OverflowMenuState` の unit は「閉じたら段を捨てる」を証明するが、出荷された
// 欠陥の一段目は **DOM の側**にあった: React は行の onClick で起きた state 変化を
// `document` の click リスナが走る前に flush するので、押された行は既に DOM から
// 外れており、**切り離されたノードはどこにも含まれない** → 帰属の述語がどれだけ
// 正しくても「外側 click」と読む。純粋関数の検査はこの層を定義上見ない。
//
// そして症状は **1 手では出ない** — `Export ›` を押した瞬間は「閉じた」にしか
// 見えず、*次にもう一度開いたとき*に初めて違うものが出る。したがって
// **同じ要求を 2 回通す**形で焼く (ADR-098 の e2e が 1 手で書かれていたために
// 振動を出荷し ADR-101 で別途起票することになった教訓の適用)。

test('⋯ の一段目は潜れ、どの閉じ方の後でも次は一段目 (ADR-113 D1 / D2)', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 860 })
  const errors = await boot(page)

  const more = page.getByRole('button', { name: 'More actions' })
  await more.click()

  // 一段目 = 動詞。ここで押した行が「何も起きない」のが報告された症状。
  const exportRow = page.getByRole('button', { name: /^Export/ })
  await expect(exportRow).toBeVisible()
  await exportRow.click()

  // 二段目が実際に出ること (閉じてしまわないこと)。
  await expect(page.getByRole('button', { name: 'Scene as JSON Ctrl+E' })).toBeVisible()

  // 戻る → 一段目へ。
  await page.getByRole('button', { name: /^Export/ }).first().click()
  await expect(page.getByRole('button', { name: /^Import/ })).toBeVisible()

  // 外側 click で閉じ、**もう一度開く** — ここが 1 手では見えない場所。
  await page.mouse.click(210, 620)
  await expect(page.getByRole('button', { name: /^Import/ })).toHaveCount(0)
  await more.click()
  await expect(page.getByRole('button', { name: /^Start/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Scene as JSON Ctrl+E' })).toHaveCount(0)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('画面を占める面は同時に 1 枚 — 起動ホームと New Project は入れ替わる (ADR-113 D3)', async ({ page }) => {
  // boot() を使わない: 起動ホーム (stage の主張) が実際に立つ経路を通したいので、
  // ee_home を skip しない (ADR-108 の Home テストと同じ理由)。
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/easy-extrude/')

  const homeHeading = page.getByText('Start from a process layout')
  await expect(homeHeading).toBeVisible()

  // 起動ホームを閉じてから Not checked yet → New Project (報告 1 行目の経路)。
  // title で引く: ✕ ボタンのアクセシブル名は本文の「✕」なので name では引けない。
  await page.locator('button[title="Close (keep the current scene)"]').click()
  await expect(homeHeading).toHaveCount(0)

  await page.getByRole('button', { name: /^Not checked yet/ }).click()
  await expect(page.getByText('New Project', { exact: true })).toBeVisible()
  // **背後に居ない**こと — 2 枚同時が表現不能になったことの目に見える帰結。
  await expect(homeHeading).toHaveCount(0)

  // 逆向き: New Project が立っている状態から起動ホームを主張すると、
  // 積み重ならずに**入れ替わる** (stage は 1 欄なので)。
  await page.locator('button[title="Close"]').click()
  await expect(page.getByText('New Project', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /^Start/ }).click()
  await page.getByRole('button', { name: 'From a layout template' }).click()
  await expect(homeHeading).toBeVisible()
  await expect(page.getByText('New Project', { exact: true })).toHaveCount(0)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// ─── ADR-110 / ADR-111 / ADR-112: 住所を決め直した 3 本 ──────────────────────
//
// 3 本とも「機能を足した」のではなく **住所を決めた**判断なので、焼くのは
// 「在るか」ではなく **どこに在るか / 何が無くなったか**である。
// 静的な側 (census) が数えられるのは形までで、「押したら本当に届くか」
// 「覆われていないか」はここでしか見えない — 境界は宣言であって推論ではない。

test('把持探索は Context ▾ から消え、選択の隣に理由つきで在る (ADR-110 D1/D2)', async ({ page }) => {
  // 移設の証拠は 2 つ揃って初めて成立する: 元の住所から**消えた**ことと、
  // 新しい住所に**着いた**こと。片方だけなら、それは無言の削除か二重配置である。
  const errors = await boot(page)

  // ① 元の住所から消えた — `場を開く` の引数は全部 3 行とも器を開く。
  await page.getByRole('button', { name: /Context/ }).click()
  await expect(page.getByText('Resolve conflicts', { exact: true })).toBeVisible()
  await expect(page.getByText('Grasp search…', { exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // ② 新しい住所に着いた — スロットは主語が無くても**在る** (原則 #15) で、
  // 押せない理由を運ぶので無言の no-op にはならない (原則 #11)。
  //
  // **この e2e が見ていない側 (宣言)**: 選択が完全に空のときの 2 種の 0
  // (未選択 / ロボット 0 台) は、起動シーンが常に 1 つ選択済みで立ち上がるため
  // ここからは到達できない。そちらは `FloorContainerCensus.test.js` が
  // `graspEntryFor(null, …)` を直接通して焼いている — 境界は宣言であって推論ではない。
  await page.keyboard.press('n')
  const entry = page.getByRole('button', { name: /Grasp candidates/ })
  await expect(entry).toBeVisible()
  await expect(entry).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByText(/select a robot frame/i)).toBeVisible()

  // ③ 主語を選べば開く — 経路は消えていない、1 手増えただけである。
  // ADR-132 D5: ブートは 0 台なので、主語はまず**存在させる**。②の「主語が無い」は
  // その前に問い終えているので、この追加は②の主張を弱めない (むしろ②が本物の
  // 0 台状態を通るようになった — 以前は「ロボットは在るが選んでいない」だけだった)。
  await addRobot(page)
  await selectRow(page, 'robot_base')
  await expect(page.getByRole('button', { name: /Grasp candidates/ })).not.toHaveAttribute('aria-disabled', 'true')

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

// **0 台の理由文は e2e から焼いていない (宣言)。** 起動シーンのロボットを UI から
// 消すには確認モーダルを含む複数手が要り、その手数を焼くとこのテストの主語が
// 「0 台の理由」ではなく「削除フロー」になる。2 種の 0 が別々の文言を出すことと、
// 基数を渡さない呼びが throw することは `FloorContainerCensus.test.js` が
// `graspEntryFor` を直接通して焼いている (原則 #20 — 狭く名指しした証拠のほうが通る)。

test('文書が無いとき、意味側は「空」ではなく「文書がまだ無い」と言う (ADR-111 D4)', async ({ page }) => {
  // 2 種の 0 のうち、e2e が到達できる側。「文書が無い」と「文書に変数が 0 個」は
  // 次の一手が違うので、同じ「空」で賄うと片方に嘘の道案内を出す。
  const errors = await boot(page)

  // 意味側は文書が無くても**消えない** (原則 #15) — 消すと「文書を採る前は
  // 意味の層が存在しない」という誤ったモデルを教えることになる。
  const semantic = page.getByRole('button', { name: 'Document', exact: true })
  await expect(semantic).toBeVisible()
  await semantic.click()

  await expect(page.getByText('No requirements file yet')).toBeVisible()
  // 行き止まりにしない — 0 は出口を名指しする (原則 #11 / #16)。
  await expect(page.getByRole('button', { name: /Start from a template/ })).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('場を閉じたまま、意味側から共有変数を選べる (ADR-111 の完了条件)', async ({ page }) => {
  // ADR-111 が閉じた循環そのもの。ADR-107 の時点で変数を選ぶ窓は場の行列だけ
  // だったので、**場に入らないと変数が触れない**状態が選択の側に残っていた。
  const errors = await boot(page)
  await loadRegionTemplateIntoMatrix(page)

  // 場を閉じる。ここから先、行列の変数見出しは画面に無い。
  await page.getByRole('button', { name: '✕' }).click()
  await expect(page.getByRole('button', { name: 'Matrix' })).toHaveCount(0)
  await expect(page.locator('[data-variable-header]')).toHaveCount(0)

  await page.getByRole('button', { name: 'Document', exact: true }).click()
  const row = page.getByText('v_base_footprint', { exact: true })
  await expect(row).toBeVisible()
  await row.click()

  const state = await page.evaluate(() => window.__easyExtrude.selectionState())
  expect(state.kind, '意味側の行が選択を入れ替えていない (窓が繋がっていない)').toBe('variables')
  expect(state.variables).toEqual(['v_base_footprint'])
  expect(state.names, '変数を選んだのに実体も選ばれたまま (混在)').toEqual([])

  // 種が入れ替わったことは右パネルにも出る — 無言でないこと (原則 #11)。
  await page.keyboard.press('n')
  await expect(page.getByText('Shared variable')).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('文書を入力しているあいだ、左のナビゲータは覆われない (ADR-112 D2)', async ({ page }) => {
  // 覆う範囲の規則が**面の名前ではなく役割で**書かれていることの、画面側の証拠。
  //
  // 実装で分かったこと: 可否は「いま見せている面」ではなく「器が見せうる面」で
  // 決まる。側を切り替えるスイッチ自体が覆われる側に住んでいるので、幾何側だから
  // と覆うと意味側へ行く手段が消える — 規則が「覆ってよい」と言った瞬間に、
  // 規則を発動させる手段が無くなる (原則 #16)。
  const errors = await boot(page)
  await loadTemplateIntoNegotiate(page)

  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByText('Guided intake (wizard)', { exact: true }).click()
  await expect(page.getByText('Document intake', { exact: true })).toBeVisible()

  // 左のナビゲータは覆われない — 切替も、意味側の住人も、押せるままである。
  const semantic = page.getByRole('button', { name: 'Document', exact: true })
  await expect(semantic).toBeVisible()
  await semantic.click()
  await expect(page.getByRole('button', { name: 'Scene Collection' })).toBeVisible()

  // フォームはまだ在る (空けたのであって、閉じたのではない)。
  await expect(page.getByRole('button', { name: 'Expert form' })).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})
