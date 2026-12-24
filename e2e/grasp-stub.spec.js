/**
 * Grasp stub lane — the UX scenarios, executed (ADR-117).
 *
 * Run with the lane enabled:
 *
 *   VITE_GRASP_STUB=1 pnpm test:e2e -- grasp-stub
 *
 * ## What these are for
 *
 * `docs/dogfooding/ux-scenarios.md` names the states a reviewer must be able to
 * reach. This file is the machine-checked half of that document: each scenario
 * below drives the real UI to the state the document promises, so the document
 * cannot rot into a description of a screen that no longer exists (原則 #19 Q3 —
 * the deliverable is a check, not a paragraph).
 *
 * They also pin the thing the stub exists to guarantee: that the whole path from
 * a cold boot to a ranked candidate runs with **no backend of any kind**. If
 * `pnpm dev` alone stops being enough, these go red.
 *
 * The suite SKIPS (not passes) when the lane is off, and the skip says why.
 */
import { openPropertiesGroups } from './propertiesGroups.js'
import { test, expect } from '@playwright/test'
import { expandAll } from './outlinerRows.js'

const STUB_ON = process.env.VITE_GRASP_STUB === '1'

test.skip(!STUB_ON,
  'grasp stub lane is off — run with VITE_GRASP_STUB=1 (see docs/dogfooding/ux-scenarios.md)')

/** Boot into the editor, skipping the launch Home overlay (same escape as smoke). */
async function boot(page, scenario) {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto(`/easy-extrude/${scenario ? `?graspStub=${scenario}` : ''}`)
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => typeof window.__easyExtrude === 'object' && window.__easyExtrude !== null))
    .toBe(true)
  return errors
}

async function selectRow(page, name) {
  await expandAll(page)
  await page.locator('[draggable]').filter({ hasText: name }).first().click()
}

/**
 * The fast path the whole exercise is about: cold boot → the grasp panel, with
 * no forms and no server. Leaves the panel open, ready to Run.
 *
 * **ADR-132 changed what "cold boot" gives you, and the path got shorter.** It used
 * to lean on two things that are now gone: a robot the boot scene seeded (hidden —
 * cardinality 1 presenting as 0, D5) and the entrance auto-loading `cell_robotics`
 * when no document existed (which REPLACED the scene, D4). So the setup now builds
 * the cell the way a user would — add a robot, add a second solid — and the search
 * runs against that live scene with no document at all. That is the stronger
 * version of the claim this file exists to pin: no backend AND no document.
 *
 * The second box matters: with one solid the target roster is `single` and resolves
 * implicitly, so S2's "N objects, pick one" branch would never be entered and the
 * scenario would pass while asserting nothing (原則 #31 — a guard that is never
 * reached is not a guard).
 */
async function reachGraspPanel(page, scenario) {
  const errors = await boot(page, scenario)
  await page.locator('#canvas-container canvas').click()
  await page.getByRole('button', { name: /\+ Add/ }).click()   // a second graspable solid
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.locator('[data-robot-model="ur5e"]').click()   // Add ▸ Robot ▸ UR5e (ADR-179 S3)
  await selectRow(page, 'robot_base')
  await page.keyboard.press('n')
  await page.getByRole('button', { name: /Grasp candidates/ }).click()
  await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeVisible({ timeout: 30_000 })
  return errors
}

/** Pick the first real option when the layout offers several graspable objects. */
/**
 * Take the robot's hand back to UNDECLARED on the tcp's own panel (ADR-152 D3 —
 * the hand lives on the tcp; ADR-164 D1 — so its editor does too, not in the
 * grasp panel). A new robot is born with a declared default hand (a 60 mm jaw),
 * so the grasp gate is ON by default — and a 60 mm jaw honestly cannot close on
 * the 1 m default cube. Scenarios whose premise is "no gripper declared"
 * (objective presentation, arm preview) state that premise here instead of
 * relying on the old default, which was the panel's form switched off.
 *
 * The grasp panel stays open across the selection change (it is a live search),
 * so the caller can Run right after.
 */
async function undeclareHand(page) {
  // The check names where the hand lives and links there (ADR-164 D1).
  await page.getByRole('button', { name: /^▸ .* tcp$/ }).click()
  const toggle = page.getByRole('checkbox', { name: 'declare the hand on this tcp' })
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await expect(page.getByText(/No hand: every grasp passes/)).toBeVisible()
  await expect(page.getByText(/hand: not declared/)).toBeVisible()   // the check reads it back
}

/**
 * Follow the grasp panel's link to the selected object's own panel, where its
 * mass is declared (ADR-164 D1). Returns the mass editor there.
 */
async function openObjectMassEditor(page) {
  // The object's mass row by name: since ADR-164 D2 the grasp relation's row
  // ("how to grasp") also links out, and it comes first.
  await page.getByTestId('owner-link-mass').click()
  return page.getByTestId('mass-editor')
}

async function pickAnObjectIfAsked(page) {
  const picker = page.locator('select').filter({ hasText: /pick one of/ })
  if (await picker.count() === 0) return null
  const values = await picker.first().locator('option').evaluateAll(
    opts => opts.map(o => o.value).filter(Boolean))
  if (values.length === 0) return null
  await picker.first().selectOption(values[0])
  return values[0]
}

/** A point of the canvas right of the open document's form, which covers the centre. */
const CLEAR_OF_FORM = { x: 900, y: 360 }

test('S1 — バックエンド無しで、起動から候補まで到達する', async ({ page }) => {
  // これが成立しない限り他のシナリオは意味を持たない。ADR-117 以前は、
  // ここまで来ても答えは常に「0 件生成」だった。
  const errors = await reachGraspPanel(page, 'solve')

  // スタブであることが画面に出ていること — 記録が虚構を実測として拾わないための条件。
  await expect(page.getByText(/Stubbed results/)).toBeVisible()

  await pickAnObjectIfAsked(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()

  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/0 candidate poses generated/)).toHaveCount(0,
    { timeout: 5_000 })

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S2 — 掴む対象を選ぶまで Run は理由つきで閉じている (ADR-117)', async ({ page }) => {
  // 無言の disabled を作らない (原則 #11)。starter は複数のソリッドを持つので
  // ここは N 個・未選択の分岐に入る。
  const errors = await reachGraspPanel(page, 'solve')
  const picker = page.locator('select').filter({ hasText: /pick one of/ })
  if (await picker.count() > 0) {
    await expect(page.getByText(/pick which one to grasp/)).toBeVisible()
    await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeDisabled()
    await pickAnObjectIfAsked(page)
    await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeEnabled()
  }
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S3 — 全棄却のファネルが 5 段そろって描ける', async ({ page }) => {
  const errors = await reachGraspPanel(page, 'allRejected')
  await pickAnObjectIfAsked(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })
  // 0 件でも「入力を直せ」ではなく、どの段で落ちたかが出ること。
  await expect(page.getByText(/0 candidate poses generated/)).toHaveCount(0)
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S4 — 生成 0 件のときは段の説明ではなく入力の案内が出る', async ({ page }) => {
  const errors = await reachGraspPanel(page, 'empty')
  await pickAnObjectIfAsked(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/0 candidate poses generated/)).toBeVisible({ timeout: 30_000 })
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S5 — 候補 1 件の thin 結果が壊れずに描ける', async ({ page }) => {
  const errors = await reachGraspPanel(page, 'thin')
  await pickAnObjectIfAsked(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done — 1 candidate/)).toBeVisible({ timeout: 30_000 })
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S6 — 503 / 502 / 400 が理由つきで画面に出る (無言の失敗が無い)', async ({ page }) => {
  for (const scenario of ['error503', 'error502', 'error400']) {
    const errors = await reachGraspPanel(page, scenario)
    await pickAnObjectIfAsked(page)
    await page.getByRole('button', { name: /Run grasp search/ }).click()
    await expect(page.getByText(/Failed —/)).toBeVisible({ timeout: 30_000 })
    expect(errors, `${scenario}: unexpected page errors: ${errors.join(' | ')}`).toEqual([])
  }
})

test('未宣言のシナリオ名は既定へ倒れず、画面上で拒否される (原則 #31 + #11)', async ({ page }) => {
  // `?graspStub=emtpy` のような打ち間違いで solve 画面を見せられると、レビュアーは
  // 「見ていない画面」について所見を書くことになる。かといって boot 中に throw する
  // だけでは、その拒否は devtools を開いている人にしか届かない — 静かな失敗の
  // 着替えでしかない。**画面に出ること**までがこの検査の対象。
  await reachGraspPanel(page, 'emtpy')
  await pickAnObjectIfAsked(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Failed —/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/unknown scenario "emtpy"/)).toBeVisible()
})

test('S8 — 測っていない objective は 0 のバーではなく「測っていない」と出る (ADR-120)', async ({ page }) => {
  // フロントはリーチ範囲 (plan{}) を集めていないので、`reach_margin` は
  // **評価できない** objective である。これを 0 のバーで描くと「余裕ゼロ」に読め、
  // 候補が実際より悪く見える。0 と未測定は画面上で別物でなければならない。
  const errors = await reachGraspPanel(page, 'solve')
  await pickAnObjectIfAsked(page)
  await undeclareHand(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })

  // 重み付けした名前は消えず (無言の省略をしない — 原則 #11)、測れなかったことが
  // 言葉で出る。測れた objective のバーは今までどおり出ている。
  await expect(page.getByText(/not measured: reach_margin/).first()).toBeVisible()
  await expect(page.getByText('approach_clearance').first()).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S9 — 宣言すれば同じ objective が測れる: 不在の正の対照 (ADR-120)', async ({ page }) => {
  // S8 は「測れなかった」側しか見せない。**現れさせられない不在は証拠にならない** —
  // このスタブがそもそも `reach_margin` を出せないだけ、と読めてしまうため。
  // `reachDeclared` は同じ solve 経路にリーチ範囲を宣言した request を通すので、
  // 差は宣言だけ。GitHub Pages にはフォームも curl も無いので、この 2 つの URL を
  // 行き来することが唯一の対照になる (原則 #31 — 負の対照だけでは何も示さない)。
  const errors = await reachGraspPanel(page, 'reachDeclared')
  await pickAnObjectIfAsked(page)
  await undeclareHand(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })

  // 測れた側: バーが出て、「測っていない」の断り書きは消える。
  await expect(page.getByText('reach_margin').first()).toBeVisible()
  await expect(page.getByText(/not measured: reach_margin/)).toHaveCount(0)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S11 — core/ が居なくても腕は動き、かつ「解いた腕」を名乗らない (ADR-144)', async ({ page }) => {
  // ADR-144 の Goal そのもの。スタブは IK を解かないので `reachSolution` は常に
  // `undeclared` — ADR-135 の配線だけでは、GitHub Pages の腕は永久に rest のまま
  // だった。ここで問うのは 2 つで、**どちらか片方では足りない**:
  //   (a) 腕が実際に動いたか (動かないなら Goal 未達)
  //   (b) 動いた腕が「未検証」と名乗っているか (名乗らないなら、権威の無い近似が
  //       権威のふりをしている = ADR-144 が払うと決めたコストの踏み倒し)
  // 関節角は THREE に書かれた**後**の値を読み戻す (RobotStage.previewState) ので、
  // 「渡したつもり」では緑にならない。
  // **どのシーンで問うかがこの検査の半分である。** `reachGraspPanel` が組む場面は
  // ロボットを Shift+A で足すので、台座は既定の原点から 2.8 m (ADR-083) に立つ。
  // UR5e の到達は 0.9 m なので、そこでは近似は正直に「無い」を返し腕は rest の
  // まま — それは欠陥ではなく仕様 (原則 #11) だが、Goal の証拠にはならない。
  // だから Home の単腕ピック&プレイスセル (台座と対象が同じセルの中にある実在の
  // 配置) で問う。**届かない場合の rest は S11b が別に焼く。**
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/easy-extrude/?graspStub=solve')
  await expect(page.getByText('Start from a process layout')).toBeVisible()
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect(page.getByText('Start from a process layout')).not.toBeVisible()
  await expect
    .poll(async () => (await page.evaluate(() => window.__easyExtrude.robotState())).length)
    .toBe(1)

  await selectRow(page, 'robot_base')
  await page.keyboard.press('n')
  await page.getByRole('button', { name: /Grasp candidates/ }).click()
  await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeVisible({ timeout: 30_000 })
  await pickAnObjectIfAsked(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })

  const snapshot = () => page.evaluate(() => window.__easyExtrude.armPreview())
  const before = await snapshot()
  const ids = Object.keys(before)
  expect(ids.length, '腕が 1 台も観測できていない — 母集団が痩せたこと自体で落とす').toBe(1)
  expect(before[ids[0]].unverified, '何も選んでいないのに未検証の腕が出ている').toBe(false)

  // 候補を選ぶ = 探索の主語の腕がその候補の配置を取る。
  await page.getByText(/^#1$/).click()

  await expect.poll(async () => (await snapshot())[ids[0]].unverified,
    { timeout: 10_000 }).toBe(true)
  const after = await snapshot()
  const moved = Object.keys(after[ids[0]].joints)
    .filter(name => Math.abs(after[ids[0]].joints[name] - before[ids[0]].joints[name]) > 1e-6)
  expect(moved.length, `腕が rest のまま動いていない: ${JSON.stringify(after[ids[0]].joints)}`)
    .toBeGreaterThan(0)

  // 画面側の名乗り: 行は「ワイヤに解は無い」と言い、近似であることを述べる。
  await expect(page.getByText(/solved by this\s+browser and checked against nothing/).first()).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S11b — 腕が届かない配置では、近似は出さず rest のまま (ADR-144 / 原則 #11)', async ({ page }) => {
  // S11 の対照。ここでは台座が既定位置 (原点から 2.8 m) に立つので、対象は
  // 0.9 m の腕の作業領域の外にある。**近い配置は存在する**ので、「一番近いもの」を
  // 出す実装ならここで腕が動いてしまう — 動かないことが主張であり、S11 だけでは
  // この区別は焼けない (常に何か出す実装も S11 なら緑になる)。
  const errors = await reachGraspPanel(page, 'solve')
  await pickAnObjectIfAsked(page)
  await undeclareHand(page)
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })

  const snapshot = () => page.evaluate(() => window.__easyExtrude.armPreview())
  const before = await snapshot()
  const ids = Object.keys(before)
  expect(ids.length).toBe(1)
  await page.getByText(/^#1$/).click()
  await page.waitForTimeout(500)

  const after = await snapshot()
  expect(after[ids[0]].unverified, '届かない候補に未検証の腕が出ている').toBe(false)
  expect(after[ids[0]].joints, '届かない候補で腕が動いた — 一番近い配置を出している')
    .toEqual(before[ids[0]].joints)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S12 — TCP の印は腕と一緒にプレビュー姿勢へ行き、候補の点に立つ (ADR-151 D2)', async ({ page }) => {
  // 当事者の報告「tcp のラベルとロボットゴーストの tcp が離れている」への 1:1 の回帰。
  // 以前の印はシーンの tcp 実体で、辺 robot_base → tcp に休止姿勢の FK を焼き込んで
  // いたので、腕が候補の姿勢を取っても動かなかった。いまの印は腕の wrist_3_link の子で、
  // 取付け (tool0 → tcp) に立つ — だから候補を解いた腕なら、印はその候補の点に居る。
  //
  // **同じ要求を 2 回通す** (#1 → #2 → #1)。入力が毎回変わる検査は 1 フレーム古い状態を
  // 読む欠陥を隠す (ADR-098 → ADR-101)。最後に探索をやり直して rest へ戻ることも問う。
  // 読むのは THREE が合成した行列から取った印の世界位置 (tcpState) で、意図では緑にならない。
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/easy-extrude/?graspStub=solve')
  await expect(page.getByText('Start from a process layout')).toBeVisible()
  await page.getByText('Single-arm pick & place cell', { exact: true }).click()
  await expect(page.getByText('Start from a process layout')).not.toBeVisible()
  await expect
    .poll(async () => (await page.evaluate(() => window.__easyExtrude.robotState())).length)
    .toBe(1)
  await selectRow(page, 'robot_base')
  await page.keyboard.press('n')
  await page.getByRole('button', { name: /Grasp candidates/ }).click()
  await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeVisible({ timeout: 30_000 })
  // A workpiece in the part bin, by name — not "the first option": the first is
  // the whole worktable, whose candidates stand beside the pedestal where no
  // UR5e pose exists, and a check whose arm never moves asks nothing (see
  // `posed` below). Since ADR-155 D2 the bin is five solids with parts inside,
  // so the thing to pick is a part, not the bin.
  await page.locator('select').filter({ hasText: /pick one of/ }).first().selectOption('work_1')
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })

  const tcp = () => page.evaluate(() => window.__easyExtrude.tcpState())
  const arm = () => page.evaluate(() => window.__easyExtrude.armPreview())
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  const TOL_MM = 1   // the client's closed form realises the candidate pose exactly (ADR-147)

  const rest = (await tcp()).robots[0]
  expect(dist(rest.marker, rest.sceneTcp), '休止姿勢で印とシーンの tcp が離れている').toBeLessThan(TOL_MM)

  // ADR-155 D1: the marker's NAME is the shared screen-space label, not a
  // world-sized sprite — the same element (and so the same px size) as every
  // other name in the scene. Exactly one per arm (原則 #31: count, not "some").
  const tcpLabel = page.locator('.ee-entity-label', { hasText: /^tcp$/ })
  await expect(tcpLabel).toHaveCount(1)
  await expect(tcpLabel).toBeVisible()

  let posed = 0
  for (const rank of [1, 2, 1]) {
    await page.getByText(new RegExp(`^#${rank}$`)).click()
    await expect.poll(async () => (await tcp()).selectedCandidateTcp !== null).toBe(true)
    const ids = Object.keys(await arm())
    // Whether THIS candidate poses the arm is the client solver's answer, not ours.
    // Posed → the marker must be on the candidate; rested → it must be at rest.
    await page.waitForTimeout(300)
    const unverified = (await arm())[ids[0]].unverified
    if (unverified) {
      posed++
      await expect.poll(async () => {
        const s = await tcp()
        return dist(s.robots[0].marker, s.selectedCandidateTcp)
      }, { message: `#${rank}: 腕は候補を取ったのに印が候補の点に居ない` }).toBeLessThan(TOL_MM)
    } else {
      const s = await tcp()
      expect(dist(s.robots[0].marker, s.robots[0].sceneTcp), `#${rank}: 腕は rest なのに印が rest に居ない`)
        .toBeLessThan(TOL_MM)
    }
  }
  expect(posed, '腕が一度も候補を取らなかった — この検査は何も問えていない (母集団 0)').toBeGreaterThanOrEqual(2)

  // A new run clears the preview (ADR-059 §B-5): the arm rests, and the marker with it.
  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => {
    const s = (await tcp()).robots[0]
    return dist(s.marker, s.sceneTcp)
  }, { message: '探索をやり直しても印が rest に戻らない' }).toBeLessThan(TOL_MM)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S10 — 掴む場所は「言っていない」が画面に出て、文書が無くてもその場で宣言できる (ADR-128 / ADR-119 D2 / ADR-159)', async ({ page }) => {
  // 沈黙には欄が無い (原則 #31)。導出に落ちたことが画面に出ていなければ、ユーザーは
  // 自分が「どこを掴むか」を一度も言っていないことに気づけない。宣言と沈黙が *同じ*
  // サンプルを出す以上、区別を運ぶのはこの文だけなので、文そのものを焼く。
  const errors = await reachGraspPanel(page, 'solve')
  await pickAnObjectIfAsked(page)

  // 既定 = 何も宣言していない。「導出に落ちた」と書いてあること。
  await expect(page.getByText(/not declared — sampling/).first()).toBeVisible()

  // 掴み方の編集欄は把持の関係のパネルに住む (ADR-164 D2)。検査の行から ▸ で渡る —
  // まだ宣言が無い物でも、最初の宣言を始める入口はそこにある。
  await page.getByTestId('owner-link-grasp').click()
  await expect(page.getByTestId('grasp-relation-title')).toBeVisible()

  // 把持仕様の宣言は**文書**に書かれる (ADR-119)。このシナリオは文書を採用していない。
  // かつては「先に文書を採れ」で止まった (DEF-049)。いまは同じ押下が画面の物を文書へ
  // 取り込み、宣言を書く (ADR-159) — 起きたことはトーストで言う (原則 #11)。
  await page.getByRole('button', { name: '+ grasp spec', exact: true }).click()
  await expect(page.getByText(/Started a document from the screen/)).toBeVisible()
  await expect(page.getByText(/not declared — sampling/)).toHaveCount(0)
  const robots = await page.evaluate(() => window.__easyExtrude.graspSource().robots)

  // undo 1 回で、文書の無い元の画面へ戻る (ADR-159 D3 — シーン全体のスナップショット)。
  // ロボットも同じ台数で戻る — 再読み込みが腕を落とさないこと。
  await page.keyboard.press('Control+z')
  await expect(page.getByText(/not declared — sampling/).first()).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.graspSource().robots)).toBe(robots)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S13 — フロントだけで ADR-152 を評価できる: 仕様・戦略・手の形が答えを分ける (スタブ)', async ({ page }) => {
  // バックエンド無し (GitHub Pages と同じレーン) で、宣言の違いが答えの違いになることを
  // 焼く。cell_robotics のワーク (80×40×60 mm) に 3 つの仕様を並べる:
  //   across x — x で挟む: 80 + clearance 10 > 開口 60 → 把持性で落ちる
  //   across y — y で挟む: 40 + 10 ≤ 60 → 取れる (priority なのでこれだけが返る)
  //   too deep — 深さ 70 mm: 開いた爪の先がテーブルの天面より下 → 干渉で落ちる
  // スタブの判定は粗い写しだが、core/ が「取れない」と言う宣言を「取れる」とは言わない。
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('/easy-extrude/?graspStub=solve')
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude?.openGrasp === 'function')).toBe(true)
  await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    window.__ui = useUIStore
    await useUIStore.getState().callbacks.onForkTemplate('cell_robotics')
  })
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.graspSource().robots)).toBe(1)
  const cb = (name, ...args) => page.evaluate(([n, a]) => window.__ui.getState().callbacks[n](...a), [name, args])

  await page.evaluate(() => window.__easyExtrude.openGrasp())
  await cb('onSelectGraspTarget', 'workpiece')
  await cb('onSetRobotHand', null, {
    kind: 'parallelJaw', maxOpening: 60, fingerClearance: 10,
    body: { kind: 'cylinder', radius: 32, length: 78 },
    fingers: { length: 72, thickness: 12, width: 21 },
  })
  await expect.poll(() => page.evaluate(() => window.__ui.getState().context.robots?.hand?.state)).toBe('declared')
  await cb('onSetGraspFeature', 'workpiece', {
    kind: 'specs',
    specs: [
      { name: 'across x', hand: 'parallelJaw', approach: { from: '+z' }, closing: 'x', depth: 20 },
      { name: 'across y', hand: 'parallelJaw', approach: { from: '+z' }, closing: 'y', depth: 20 },
      { name: 'too deep', hand: 'parallelJaw', approach: { from: '+z' }, closing: 'y', depth: 70 },
    ],
  })
  await expect.poll(() => page.evaluate(() => window.__ui.getState().context.graspTargets?.feature?.state)).toBe('declared-specs')

  await page.getByRole('button', { name: /Run grasp search/ }).click()
  await expect(page.getByText(/Done —/)).toBeVisible({ timeout: 30_000 })

  const g = await page.evaluate(() => window.__ui.getState().context.grasp)
  // Contract v13 (ADR-172): one row per source, and each row says where its candidates fell out.
  const rows = Object.fromEntries(g.diagnostics.bySource.filter(r => r.source.kind === 'spec').map(r => [r.source.id, r]))
  const rejectedAt = (row, stage) => row.stages.find(v => v.stage === stage).rejected
  expect(rows['across x'].feasible, 'x across an 80 mm part with a 60 mm opening').toBe(0)
  expect(rejectedAt(rows['across x'], 'grasp'), 'the opening is what stopped it').toBeGreaterThan(0)
  expect(rows['across y'].feasible).toBeGreaterThan(0)
  expect(rows['too deep'].feasible, 'fingers below the table top').toBe(0)
  expect(rejectedAt(rows['too deep'], 'interference'), 'the table is what stopped it').toBeGreaterThan(0)
  expect(new Set(g.candidates.map(c => c.graspSpecId))).toEqual(new Set(['across y']))
  // The panel says it too: per-source rows with where they fell out, and "via <spec>" on each candidate.
  await expect(page.getByText(/by source/)).toBeVisible()
  await expect(page.getByTestId('source-stages-across x')).toContainText(/grasp −\d+/)
  await expect(page.getByText('via across y').first()).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S14 — 供給ビンは 1 つの殻で、ワークはその子 (ADR-155 D2)', async ({ page }) => {
  // 以前のサンプルは 5 枚の Solid を手で並べ、ワークを世界座標で置いていた — 容器の名前が
  // 消え、ビンを動かすとワークが置き去りになった。いまは 1 実体 (外寸 + 内寸) で、画面の殻と
  // 障害物は同じ関数 (hollowBody.shellParts) から出る。ここで焼くのは画面側の 3 つ:
  //   (1) ワークは殻の床に載る (支え = part_bin、底 = 内底面 z 810) — 殻の空洞が本当に空いている
  //   (2) 容器は把持対象の一覧に並ばない (ADR-133 D4)
  //   (3) ビンを動かすとワークが同じだけ動く (fixed / fastened — robot_base と同じ語)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/easy-extrude/?graspStub=solve')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click({ timeout: 20_000 })
  await expect.poll(async () => (await page.evaluate(() => window.__easyExtrude.robotState())).length).toBe(1)

  const bodies = async () => Object.fromEntries((await page.evaluate(() => window.__easyExtrude.placementState()))
    .filter(o => /^(Workpiece \d|Supply bin \(|Output tray)/.test(o.name))
    .map(o => [o.name, { bottomZ: o.bottomZ, support: o.support?.id ?? null, fp: o.footprint }]))
  const works = ['Workpiece 1', 'Workpiece 2', 'Workpiece 3']
  await expect.poll(async () => Object.keys(await bodies()).length).toBe(5)
  const before = await bodies()
  for (const w of works) {
    expect(before[w].support, `${w} が殻の床に載っていない`).toBe('solid_part_bin')
    expect(Math.abs(before[w].bottomZ - 810), `${w} の底が内底面に無い`).toBeLessThan(0.5)
  }

  await selectRow(page, 'robot_base')
  await page.keyboard.press('n')
  await page.getByRole('button', { name: /Grasp candidates/ }).click()
  await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeVisible({ timeout: 30_000 })
  const options = await page.locator('select').filter({ hasText: /pick one of/ }).first()
    .locator('option').evaluateAll(os => os.map(o => o.value).filter(Boolean))
  expect(options).toEqual(expect.arrayContaining(['work_1', 'work_2', 'work_3']))
  expect(options, '容器が把持対象に並んでいる').not.toContain('part_bin')
  expect(options).not.toContain('output_tray')

  await page.keyboard.press('Escape')
  await selectRow(page, 'Supply bin')
  const box = await page.locator('canvas').first().boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('g')
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 8 })
  await page.mouse.down(); await page.mouse.up()
  await expect.poll(async () => (await bodies())['Supply bin (bulk workpieces)'].fp.x, { message: 'ビンが動いていない — この検査は何も問えていない' })
    .not.toBe(before['Supply bin (bulk workpieces)'].fp.x)
  const after = await bodies()
  const bin = k => [after[k].fp.x - before[k].fp.x, after[k].fp.y - before[k].fp.y]
  const [dx, dy] = bin('Supply bin (bulk workpieces)')
  for (const w of works) {
    const [wx, wy] = bin(w)
    expect(Math.hypot(wx - dx, wy - dy), `${w} がビンと一緒に動いていない`).toBeLessThan(0.5)
  }
  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S15 — サンプルのワーク 1 (ビンの床に留まる) にその場で質量を宣言できる (ADR-162)', async ({ page }) => {
  // 以前、Home のテンプレは DSL をコンパイルして捨てていた。文書が無いので宣言は画面からの
  // 取り込み (ADR-159) へ回り、ビンの床へ fastened のワークは毎回 DEF-060 で拒否された。
  // いまテンプレは文書として開くので、宣言は普通の doc edit — 警告が出ないことを焼く。
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/easy-extrude/?graspStub=solve')
  await page.getByText('Single-arm pick & place cell', { exact: true }).click({ timeout: 20_000 })
  await expect.poll(async () => (await page.evaluate(() => window.__easyExtrude.robotState())).length).toBe(1)

  await selectRow(page, 'robot_base')
  await page.keyboard.press('n')
  await page.getByRole('button', { name: /Grasp candidates/ }).click()
  await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeVisible({ timeout: 30_000 })
  await page.locator('select').filter({ hasText: /pick one of/ }).first().selectOption('work_1')

  // The mass is the object's own declaration — reached from the check by its link
  // and edited on the object's panel (ADR-164 D1), never in the robot's.
  await expect(page.getByTestId('mass-editor')).toHaveCount(0)
  const editor = await openObjectMassEditor(page)
  await expect(editor.getByText(/not declared/).first()).toBeVisible()
  await editor.locator('input[type="number"]').first().fill('0.12')
  await editor.getByRole('button', { name: 'declare mass' }).click()

  await expect(editor.getByRole('button', { name: 'clear mass' })).toBeVisible()
  await expect(page.getByText(/DEF-060/)).toHaveCount(0)
  await expect(page.getByText(/from the screen/)).toHaveCount(0)   // 取り込みに迷い込んでいない

  // undo 1 回で宣言前へ — 普通の doc edit の undo。
  await page.keyboard.press('Control+z')
  await expect(editor.getByRole('button', { name: 'declare mass' })).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S16 — 画面で留めた箱 2 個の片方へ質量を宣言すると、2 個とリンクが文書へ入る (ADR-163)', async ({ page }) => {
  // ADR-159 は物を 1 個切ってから逆変換していたので、リンクを持つ画面の物は毎回
  // DEF-060 で拒否された。ADR-163 はシーン全体を逆変換してから、文書に無い物の
  // 連結成分を切り出す — 留めた相手ごと文書へ入り、それをトーストが言う (原則 #11)。
  const errors = await boot(page, 'solve')
  await page.locator('#canvas-container canvas').click()
  await page.getByRole('button', { name: /\+ Add/ }).click()   // Cube.001

  // 本物の Fasten: Cube の Origin を選び、L、Cube.001 の Origin の行、Fixed · Fastened。
  const origins = page.locator('[draggable]').filter({ hasText: 'Origin' })
  await expandAll(page)
  await origins.nth(0).click()
  await page.keyboard.press('l')
  await origins.nth(1).click()
  await page.getByText('Fixed · Fastened', { exact: true }).click()
  await expect(page.getByText(/Fastened to/)).toBeVisible()

  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.locator('[data-robot-model="ur5e"]').click()   // Add ▸ Robot ▸ UR5e (ADR-179 S3)
  await selectRow(page, 'robot_base')
  await page.keyboard.press('n')
  await page.getByRole('button', { name: /Grasp candidates/ }).click()
  await expect(page.getByRole('button', { name: /Run grasp search/ })).toBeVisible({ timeout: 30_000 })
  await pickAnObjectIfAsked(page)

  const editor = await openObjectMassEditor(page)
  await expect(editor.getByText(/not declared/).first()).toBeVisible()
  await editor.locator('input[type="number"]').first().fill('1.5')
  await editor.getByRole('button', { name: 'declare mass' }).click()

  await expect(page.getByText(/Started a document from the screen.*together with 1 attached object and 1 link/)).toBeVisible()
  await expect(page.getByText(/DEF-060/)).toHaveCount(0)
  await expect(page.getByText(/Cannot declare/)).toHaveCount(0)
  await expect(editor.getByRole('button', { name: 'clear mass' })).toBeVisible()

  // undo 1 回で、文書の無い元の画面へ — 留めた 2 個とリンクごと (ADR-159 D3 / ADR-163 D5)。
  await page.keyboard.press('Control+z')
  await expect(editor.getByRole('button', { name: 'declare mass' })).toBeVisible()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S17 — 把持は関係の行: 手を名指し、ワークが消えると ⚠ 壊れた行として残る (ADR-164 D2 / DEF-035)', async ({ page }) => {
  // 関係 (ワーク × tcp) は文書の宣言とシーンからの導出で、行を保存しない。数えるのは
  // 文書の宣言のほう — シーンを辿る表示は、消えたワークの宣言を原理的に出せない (原則 #31)。
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('/easy-extrude/?graspStub=solve')
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude?.openGrasp === 'function')).toBe(true)
  await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    window.__ui = useUIStore
    await useUIStore.getState().callbacks.onForkTemplate('cell_robotics')
  })
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.graspSource().robots)).toBe(1)
  const rel = () => page.evaluate(() => window.__ui.getState().context.graspRelations)
  const row = page.getByTestId('outliner-relation-row')

  // 宣言 → 関係が 1 行。手は名指していない (tcp が 1 本でも既定で埋めない — ADR-164 §俯瞰 1)。
  await page.evaluate(() => window.__ui.getState().callbacks.onSetGraspFeature('workpiece', { kind: 'anywhere' }))
  await expect.poll(async () => (await rel()).total).toBe(1)
  await page.getByRole('button', { name: 'Document', exact: true }).click()
  await expect(row).toHaveCount(1)
  await expect(row).toHaveAttribute('data-relation-state', 'hand-undeclared')
  await expect(row).toContainText('hand not declared')

  // 行を選ぶ = 第 3 の選択の種。パネルは関係を語り、ワークと tcp を同時に光らせる。
  await row.click()
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.selectionState().kind)).toBe('relations')
  await page.locator('#canvas-container canvas').hover({ position: CLEAR_OF_FORM })
  if (!(await page.evaluate(() => window.__ui.getState().nPanelVisible))) await page.keyboard.press('n')
  await expect(page.getByTestId('grasp-relation-title')).toContainText('hand not declared')
  await page.getByRole('button', { name: /^name / }).click()
  await expect(row).toHaveAttribute('data-relation-state', 'ok')
  await expect(page.getByTestId('grasp-relation-title')).not.toContainText('hand not declared')
  expect((await rel()).list[0].tcpRef, '名指した手は文書に書かれる').toBeTruthy()
  // 関係の体は対: 名指した tcp もワークも、関係を選んでいる間は文脈として見えている。
  const { tcpLabel, objectLabel } = (await rel()).list[0]
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.selectionState().contextualDimmed))
    .toEqual(expect.arrayContaining([tcpLabel, objectLabel]))

  // ワークを消す → 行は落ちずに ⚠ 壊れた行として残る (DEF-035)。undo で戻る。
  const objectId = (await rel()).list[0].objectSceneId
  await page.evaluate((id) => window.__ui.getState().callbacks.outlinerOnSelect(id), objectId)
  await page.locator('#canvas-container canvas').hover({ position: CLEAR_OF_FORM })
  await page.keyboard.press('Delete')
  await expect(row).toHaveAttribute('data-relation-state', 'broken-object')
  await expect(row.locator('[data-relation-mark="broken"]')).toBeVisible()
  expect((await rel()).broken).toBe(1)
  await page.keyboard.press('Control+z')
  await expect(row).toHaveAttribute('data-relation-state', 'ok')

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S18 — 引き上げは関係のパネルで宣言し、where を言わなくても関係になる (ADR-164 D4)', async ({ page }) => {
  // 引き上げは把持の関係 (ワーク × 手) の欄。仕様 0 個でも言えること (§俯瞰 D4)、
  // 宣言が where を発明しないこと、undo で関係ごと戻ることを走っているアプリで問う。
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* denied */ } })
  await page.goto('/easy-extrude/?graspStub=solve')
  await expect.poll(() => page.evaluate(() => typeof window.__easyExtrude?.openGrasp === 'function')).toBe(true)
  await page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    window.__ui = useUIStore
    await useUIStore.getState().callbacks.onForkTemplate('cell_robotics')
  })
  await expect.poll(() => page.evaluate(() => window.__easyExtrude.graspSource().robots)).toBe(1)
  const rel = () => page.evaluate(() => window.__ui.getState().context.graspRelations)
  const lift = () => page.evaluate(() => window.__ui.getState().context.graspTargets?.lift ?? null)
  expect((await rel()).total, '前提: テンプレは把持を宣言していない').toBe(0)

  // 宣言の無いワークの関係を開く (最初の宣言の入口 — ADR-164 D2)。
  await page.evaluate(() => window.__ui.getState().callbacks.onSelectGraspRelation('workpiece'))
  await page.locator('#canvas-container canvas').hover({ position: CLEAR_OF_FORM })
  if (!(await page.evaluate(() => window.__ui.getState().nPanelVisible))) await page.keyboard.press('n')
  const editor = page.getByTestId('lift-editor')
  await expect(editor).toContainText('not declared')

  // 向きと距離を選んで宣言 — 既定の距離は入っていない (ADR-157)。
  await editor.getByRole('button', { name: 'straight up (+Z)' }).click()
  await editor.getByLabel('distance (mm)').fill('50')
  await editor.getByRole('button', { name: 'declare lift' }).click()
  await expect.poll(async () => (await rel()).total).toBe(1)
  await expect.poll(async () => (await lift())?.state).toBe('declared')
  expect(await lift()).toMatchObject({ along: 'worldUp', distanceMm: 50, source: 'relation' })
  await expect(editor).toContainText('lift out: straight up (+Z), 50 mm')
  // where は発明されない: 宣言は引き上げだけで、仕様の状態は「誰も言っていない」のまま。
  expect(await page.evaluate(() => window.__ui.getState().context.graspTargets?.feature?.state)).toBe('derived')

  // undo で関係ごと戻る (宣言は 1 回の doc edit)。
  await page.locator('#canvas-container canvas').hover({ position: CLEAR_OF_FORM })
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await rel()).total).toBe(0)

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S19 — カメラはシーンの実体: 足すと見えるかを問い、視点を写した姿勢がワイヤに載り、消すと問わない (ADR-164 D3)', async ({ page }) => {
  // カメラは探索の設定ではなく、シーンに居て選べる物。0 台は「見えるかを問わない」状態で、
  // 1 台は暗黙、ワイヤの camera はその実体の世界姿勢から導出される (パネルの値ではない)。
  await openPropertiesGroups(page)   // the camera's fields are in Declarations (ADR-203)
  const errors = await reachGraspPanel(page, 'solve')
  await pickAnObjectIfAsked(page)
  const cams = () => page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    return useUIStore.getState().context.cameras
  })
  const runAndRequest = () => page.evaluate(async () => {
    const { useUIStore } = await import('/easy-extrude/src/store/uiStore.js')
    await useUIStore.getState().callbacks.onRunGraspSearch({})
    const g = useUIStore.getState().context.grasp
    return { status: g?.status, camera: g?.request?.graspSearch?.camera ?? null, reason: g?.reason ?? null }
  })

  // 0 台: 状態であって gap ではない。理由つきで「問わない」と言い、Run は通り、camera は載らない。
  await expect(page.getByText(/visibility is not asked/)).toBeVisible()
  expect((await cams()).cardinality).toBe('none')
  const r0 = await runAndRequest()
  expect(r0.status).toBe('results')
  expect(r0.camera).toBeNull()

  // 足す: Add メニューから。行に CAMERA の札、カメラのパネルに宣言の欄。
  await page.locator('#canvas-container canvas').hover({ position: CLEAR_OF_FORM })
  await page.keyboard.press('Shift+A')
  await page.getByText('Camera', { exact: true }).click()
  await expect.poll(async () => (await cams()).cardinality).toBe('single')
  await expect(page.getByText('CAMERA', { exact: true })).toBeVisible()
  await page.locator('#canvas-container canvas').hover({ position: CLEAR_OF_FORM })
  if (!(await page.getByText('Declarations (vision camera)').isVisible())) await page.keyboard.press('n')
  await expect(page.getByText('Declarations (vision camera)')).toBeVisible()

  // 既定の姿勢 (真上から真下) がそのままワイヤに載る — optical +Z = 世界 −Z。
  const r1 = await runAndRequest()
  expect(r1.status).toBe('results')
  expect(r1.camera.viewAxis).toEqual([0, 0, -1])
  // 描く矩形がそのまま判定される (ADR-171): 半角 2 つ + 画像の上方向。
  expect(r1.camera.fovHalfAngles).toEqual({ horizontal: 0.6, vertical: 0.6 })
  expect(r1.camera.imageUp).toEqual([1, 0, 0])

  // 「今の視点を写す」: カメラが視点の位置に立ち、視線の向きを見る (1 回の undo)。
  const view = await page.evaluate(() => window.__easyExtrude.cameraState())
  await page.getByTestId('camera-copy-view').click()
  await expect.poll(async () => (await cams()).selected?.wire?.position?.[2]).not.toBe(1.2)
  const r2 = await runAndRequest()
  const d = [view.target.x - view.position.x, view.target.y - view.position.y, view.target.z - view.position.z]
  const n = Math.hypot(...d)
  r2.camera.viewAxis.forEach((v, i) => expect(Math.abs(v - d[i] / n)).toBeLessThan(1e-3))
  r2.camera.position.forEach((v, i) => expect(Math.abs(v - [view.position.x, view.position.y, view.position.z][i] / 1000)).toBeLessThan(1e-3))
  // 同じ要求をもう 1 回通しても同じ答え (1 フレーム古い姿勢を読んでいない)。
  const r2b = await runAndRequest()
  expect(r2b.camera).toEqual(r2.camera)

  // undo ×2 (写した視点 → 追加) で 0 台へ戻り、camera は再び載らない。
  await page.locator('#canvas-container canvas').hover({ position: CLEAR_OF_FORM })
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await cams()).selected?.wire?.position?.[2]).toBe(1.2)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await cams()).cardinality).toBe('none')
  const r3 = await runAndRequest()
  expect(r3.status).toBe('results')
  expect(r3.camera).toBeNull()

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})

test('S21 — 把持探索の ▸ は、持ち主を選ぶだけでなく宣言の欄が見える所に着く (原則 #34)', async ({ page }) => {
  // ADR-192 が Properties を畳める群にしたとき、質量の ▸ は閉じた Declarations の手前で
  // 止まっていた。どの ▸ も、押した直後にその欄がパネルの中に見えていること。
  const errors = await boot(page, 'solve')
  await page.locator('#canvas-container canvas').click()
  await page.keyboard.press('Shift+A')
  await page.locator('[data-robot-model="ur5e"]').click()
  const openSearch = async () => {
    await selectRow(page, 'robot_base')
    const run = page.getByRole('button', { name: /Run grasp search/ })
    if (!await page.locator('[data-properties-heading]').isVisible()) await page.keyboard.press('n')
    if (!await run.isVisible()) await page.getByRole('button', { name: /Grasp candidates/ }).click()
    await expect(run).toBeVisible({ timeout: 30_000 })
  }
  await openSearch()
  await pickAnObjectIfAsked(page)

  for (const [link, declaration] of [['grasp', 'graspFeature'], ['mass', 'mass'], ['hand', 'hand'], ['reach', 'reachEnvelope']]) {
    await openSearch()
    await page.getByTestId(`owner-link-${link}`).click()
    await expect(page.locator(`[data-declaration="${declaration}"]`).first(), link).toBeInViewport()
  }

  // リンクが開いた分は、覚えてある開閉に書かない。
  await openSearch()
  await page.getByTestId('owner-link-mass').click()
  const declarations = page.locator('[data-properties-group="declarations"]')
  await expect(declarations).toHaveAttribute('data-open', 'true')
  expect(await page.evaluate(() => localStorage.getItem('ee_properties_groups'))).toBeNull()
  // 見出しを押せば、1 回で畳める。
  await declarations.locator('> button').click()
  await expect(declarations).toHaveAttribute('data-open', 'false')

  expect(errors, `unexpected page errors: ${errors.join(' | ')}`).toEqual([])
})
