/**
 * EdgeOccupancy.test.js — 画面端の占有計算 (原則 #26 / ADR-105 D6 / ADR-106 D6)
 *
 * 「所有者が 1 個か」は `FloorContainerCensus.test.js` が構文から数える。
 * こちらが問うのは**所有者の中身**: 段が宣言であって推論でないこと、未宣言の段で
 * throw すること、場が開いたときに下端の住人が退く量が段ごとに一貫していること。
 *
 * 下端が右端と違うのは占有物が**積み重なる**ことである。1 つの数では表せないので
 * 段の関数にした — そして段を関数の引数にすると「誰も考えなかった段」が既定へ
 * 落ちる経路が生まれるので、既定表は未宣言の種で throw する (原則 #31。
 * `EXPLICIT_DEFAULTS` / `PLACEMENT_BY_KIND` / `SUPPORT_SURFACE_BY_KIND` と同じ規律)。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  leftEdgeOffset, belowHeaderOffset, freeViewRect, LEFT_DRAWER_WIDTH,
  LEFT_DOCK, clampDockWidth, parseDockWidth, leftDockWidth,
  BOTTOM_TIER, bottomEdgeOffset, floorHeight, keyboardOcclusion,
  TOP_EDGE_OCCUPANTS, HEADER_METRICS, topEdgeWidth, topEdgeFits,
} from './EdgeOccupancy.js'
import { MIN_SUPPORTED_WIDTH } from './Viewport.js'
import { FLOOR_STANCE } from './FloorSheet.js'
import { TOOLBAR, isNarrowPresence } from './ToolbarPresence.js'

const PRESENCES = Object.values(TOOLBAR)

test('未宣言の下端の段では throw する — 既定へ落ちない (原則 #31)', () => {
  assert.throws(() => bottomEdgeOffset({ toolbar: TOOLBAR.NONE, tier: 'somewhere-new' }),
    /未宣言の下端の段/)
  // 段を渡し忘れた場合も同じ。undefined は「既定でよい」の意味ではない。
  assert.throws(() => bottomEdgeOffset({ toolbar: TOOLBAR.NONE }), /未宣言の下端の段/)
})

test('ツールバーの出方を渡さない呼び手は throw する — NONE へ落ちない (Issue #491)', () => {
  assert.throws(() => bottomEdgeOffset({ tier: BOTTOM_TIER.DOCK }), /ツールバーの出方/)
  assert.throws(() => bottomEdgeOffset({ isMobile: true, tier: BOTTOM_TIER.DOCK }), /ツールバーの出方/)
})

test('一時のツールバー (広い画面のタッチ) — z が上の浮遊物は持ち上がり、z が下の常設は下に入る (PR #500 指摘 1)', () => {
  const lifted = tier => bottomEdgeOffset({ toolbar: TOOLBAR.TRANSIENT, tier })
                       - bottomEdgeOffset({ toolbar: TOOLBAR.NONE, tier })
  // StoryBar (z 100) / Toast は、持ち上げないと Confirm の上に重なってタップを奪う。
  assert.equal(lifted(BOTTOM_TIER.FLOATING), 60)
  assert.equal(lifted(BOTTOM_TIER.TOAST), 60)
  // Outliner / N パネル (z 90) と場 (z 85) は操作のたびに上下しない。ツールバーが一時的に上に重なる。
  assert.equal(lifted(BOTTOM_TIER.DOCK), 0)
  assert.equal(lifted(BOTTOM_TIER.FLOOR), 0)
  // ツールバー自身の住所は出方で変わらない。
  assert.equal(lifted(BOTTOM_TIER.ABOVE_INFOBAR), 0)
  // 場の高さは広いレイアウトのもの (TRANSIENT は狭くない)。
  assert.equal(
    bottomEdgeOffset({ toolbar: TOOLBAR.TRANSIENT, tier: BOTTOM_TIER.DOCK, floor: FLOOR_STANCE.HALF })
      - bottomEdgeOffset({ toolbar: TOOLBAR.TRANSIENT, tier: BOTTOM_TIER.DOCK }),
    floorHeight({ toolbar: TOOLBAR.NONE, floor: FLOOR_STANCE.HALF }))
})

test('宣言された段はすべて計算できる (宣言と実装が揃っている)', () => {
  for (const tier of Object.values(BOTTOM_TIER)) {
    for (const toolbar of PRESENCES) {
      const px = bottomEdgeOffset({ toolbar, tier })
      assert.ok(Number.isFinite(px) && px >= 0, `段 ${tier} (toolbar=${toolbar}) が数を返さない`)
    }
  }
})

test('InfoBar は場が開いても動かない — 下端の基準である (ADR-106 D1 / 原則 #15)', () => {
  // モバイルツールバーは InfoBar の直上に座り、場はその**上に**開く。したがって
  // この段だけは場の開閉に反応しない。キーヒントを読む位置が場の開閉で変わると、
  // 「使えない操作は消さない」を守っている意味が無くなる。
  for (const toolbar of PRESENCES) {
    const closed = bottomEdgeOffset({ toolbar, tier: BOTTOM_TIER.ABOVE_INFOBAR, floor: FLOOR_STANCE.CLOSED })
    const open   = bottomEdgeOffset({ toolbar, tier: BOTTOM_TIER.ABOVE_INFOBAR, floor: FLOOR_STANCE.HALF })
    assert.equal(closed, open, 'モバイルツールバーの住所が場の開閉で動いている')
    assert.equal(closed, 26, 'InfoBar の高さが下端の基準になっていない')
  }
})

test('場自身は自分の高さの上に立たない (段 FLOOR は場を項に含まない)', () => {
  const closed = bottomEdgeOffset({ toolbar: TOOLBAR.NONE, tier: BOTTOM_TIER.FLOOR, floor: FLOOR_STANCE.CLOSED })
  const open   = bottomEdgeOffset({ toolbar: TOOLBAR.NONE, tier: BOTTOM_TIER.FLOOR, floor: FLOOR_STANCE.HALF })
  assert.equal(closed, open)
  assert.equal(closed, 26)
  // mobile では InfoBar + ツールバーの上に開く。
  assert.equal(bottomEdgeOffset({ toolbar: TOOLBAR.STANDING, tier: BOTTOM_TIER.FLOOR }), 26 + 60)
})

test('場が開くと下端の住人はちょうど場の高さだけ退く — 覆われも消されもしない', () => {
  // 右端で起きた「ずらす / 消す / 被せる」を下端で再演しないことの、算術側の表明。
  for (const tier of [BOTTOM_TIER.DOCK, BOTTOM_TIER.FLOATING, BOTTOM_TIER.TOAST]) {
    for (const toolbar of PRESENCES) {
      const closed = bottomEdgeOffset({ toolbar, tier, floor: FLOOR_STANCE.CLOSED })
      const open   = bottomEdgeOffset({ toolbar, tier, floor: FLOOR_STANCE.HALF })
      assert.equal(open - closed, floorHeight({ toolbar, floor: FLOOR_STANCE.HALF }),
        `段 ${tier} (toolbar=${toolbar}) の退き量が場の高さと一致しない`)
    }
  }
})

test('段は単調 — 上の段ほど高い (重なりを算術で禁じる)', () => {
  const order = [
    BOTTOM_TIER.ABOVE_INFOBAR,
    BOTTOM_TIER.DOCK,
    BOTTOM_TIER.FLOATING,
    BOTTOM_TIER.TOAST,
  ]
  for (const toolbar of PRESENCES) {
    for (const floor of [FLOOR_STANCE.CLOSED, FLOOR_STANCE.FOLDED, FLOOR_STANCE.HALF]) {
      const px = order.map(tier => bottomEdgeOffset({ toolbar, tier, floor }))
      for (let i = 1; i < px.length; i++) {
        assert.ok(px[i] >= px[i - 1],
          `段の順序が崩れている (toolbar=${toolbar}, floor=${floor}): ${JSON.stringify(px)}`)
      }
    }
  }
  // Toast は StoryBar / 場のヘッダを跨ぐので、浮遊段より明確に高い —
  // どちらも画面中央下なので、同じ段に置くと必ず重なる。
  assert.ok(bottomEdgeOffset({ toolbar: TOOLBAR.NONE, tier: BOTTOM_TIER.TOAST })
          > bottomEdgeOffset({ toolbar: TOOLBAR.NONE, tier: BOTTOM_TIER.FLOATING }) + 40)
})

test('譲られたツールバーの高さは場が受け取る — 3D の高さは変わらず、場の中身が増える (ADR-194 D1)', () => {
  const standingTop = bottomEdgeOffset({ toolbar: TOOLBAR.STANDING, tier: BOTTOM_TIER.FLOOR }) + floorHeight({ toolbar: TOOLBAR.STANDING, floor: FLOOR_STANCE.HALF })
  const yieldedTop  = bottomEdgeOffset({ toolbar: TOOLBAR.YIELDED,  tier: BOTTOM_TIER.FLOOR }) + floorHeight({ toolbar: TOOLBAR.YIELDED, floor: FLOOR_STANCE.HALF })
  assert.equal(yieldedTop, standingTop, '場の上端が動くと 3D の見える量が変わってしまう')
  assert.equal(floorHeight({ toolbar: TOOLBAR.YIELDED, floor: FLOOR_STANCE.HALF }) - floorHeight({ toolbar: TOOLBAR.STANDING, floor: FLOOR_STANCE.HALF }), 60)
  // 譲ったあいだ、端に密着する住人 (N パネル) も動かない。
  assert.equal(
    bottomEdgeOffset({ toolbar: TOOLBAR.YIELDED,  tier: BOTTOM_TIER.DOCK, floor: FLOOR_STANCE.HALF }),
    bottomEdgeOffset({ toolbar: TOOLBAR.STANDING, tier: BOTTOM_TIER.DOCK, floor: FLOOR_STANCE.HALF }))
  assert.ok(isNarrowPresence(TOOLBAR.YIELDED))
  assert.throws(() => floorHeight({ toolbar: 'somewhere', floor: FLOOR_STANCE.HALF }), /TOOLBAR のいずれでもない/)
})

test('場は 3D を覆い切らない高さである (ADR-106 D1 の禁止事項)', () => {
  // 覆うなら場ではなくモーダルであり、それは v1 で却下されている。ここで問えるのは
  // 「器の高さがビューポートに対して支配的でない」ことまで — 実際に 3D が読めるかは
  // e2e の側 (境界は宣言であって推論ではない)。
  for (const toolbar of PRESENCES) {
    const h = floorHeight({ toolbar, floor: FLOOR_STANCE.HALF })
    assert.ok(h >= 180, `場が低すぎて actor × variable の表が読めない (${h}px)`)
    assert.ok(h <= 320, `場が高すぎる — 3D を覆い切る器はモーダルであって場ではない (${h}px)`)
  }
})

test('畳んだ場は見出しの行だけ — 指で押せる高さで、幅にもツールバーにもよらない (ADR-200 D1)', () => {
  for (const toolbar of PRESENCES) {
    assert.equal(floorHeight({ toolbar, floor: FLOOR_STANCE.FOLDED }), 45)
    assert.equal(floorHeight({ toolbar, floor: FLOOR_STANCE.CLOSED }), 0)
  }
})

test('大きくした場はギズモの真下で止まる — 上端はツールバーの出方で動かない (ADR-200 D1 / ADR-106 D1)', () => {
  for (const viewportHeight of [667, 740, 915]) {
    for (const toolbar of [TOOLBAR.YIELDED, TOOLBAR.STANDING]) {
      const at = { toolbar, floor: FLOOR_STANCE.LARGE, viewportHeight }
      const top = viewportHeight - bottomEdgeOffset({ ...at, tier: BOTTOM_TIER.FLOOR }) - floorHeight(at)
      assert.equal(top, 182, `上端が ${top}px (toolbar=${toolbar}, 窓 ${viewportHeight}px)`)
    }
  }
  // 低い窓 (横向き) では「半分」より小さくならない。
  assert.equal(floorHeight({ toolbar: TOOLBAR.YIELDED, floor: FLOOR_STANCE.LARGE, viewportHeight: 375 }),
    floorHeight({ toolbar: TOOLBAR.YIELDED, floor: FLOOR_STANCE.HALF }))
  assert.throws(() => floorHeight({ toolbar: TOOLBAR.YIELDED, floor: FLOOR_STANCE.LARGE }), /viewportHeight/)
  assert.throws(() => floorHeight({ toolbar: TOOLBAR.YIELDED }), /FLOOR_STANCE/)
})

test('大きくした場の上へ浮遊する要素は上がらない — 残りの帯に入らないので「半分」の位置に留まる (ADR-200 D3)', () => {
  const at = floor => ({ toolbar: TOOLBAR.YIELDED, floor, viewportHeight: 667 })
  assert.equal(bottomEdgeOffset({ ...at(FLOOR_STANCE.LARGE), tier: BOTTOM_TIER.FLOATING }),
               bottomEdgeOffset({ ...at(FLOOR_STANCE.HALF),  tier: BOTTOM_TIER.FLOATING }))
  // 通知は読まれなければ意味が無いので、場の上に出る。
  assert.ok(bottomEdgeOffset({ ...at(FLOOR_STANCE.LARGE), tier: BOTTOM_TIER.TOAST })
          > bottomEdgeOffset({ ...at(FLOOR_STANCE.HALF),  tier: BOTTOM_TIER.TOAST }))
})

test('左端と上端は場の開閉に反応しない (端ごとに所有者は 1 つ / ADR-105 D6)', () => {
  assert.equal(leftEdgeOffset({ isMobile: false, dockWidth: 240 }), 248)   // 左パネル + 余白
  assert.equal(leftEdgeOffset({ isMobile: true }), 8)      // mobile はドロワー = 端が空く
  assert.equal(belowHeaderOffset(), 46)
})

// ─── 上端の**幅** (ADR-114 D1) ───────────────────────────────────────────────

test('mobile ヘッダの住人は最小対応幅に収まる — 切り落とされる入口は 0 個', () => {
  const { fits, width, overflowBy } = topEdgeFits({ viewportWidth: MIN_SUPPORTED_WIDTH })
  assert.ok(fits,
    `\nmobile ヘッダが宣言幅 ${width}px を要求し、最小対応幅 ${MIN_SUPPORTED_WIDTH}px を ${overflowBy}px 超えている。\n\n` +
    '  ヘッダは overflow:hidden なので、超過分は**右端の入口から無言で消える** — DOM には\n' +
    '  在り続けるので HeaderEntranceCensus は数え続け、緑のまま出荷される (ADR-114 の欠陥)。\n' +
    '  直し方は 3 つのどれか: 住人の語を短くする / 入口を ⋯ へ畳んで TOP_EDGE_OCCUPANTS から\n' +
    '  外す / 最小対応幅そのものを意図的に上げる (= 約束を下げる宣言)。\n' +
    '  「入るはずだから」で予算を上げるのは禁止 — 予算は実測の上界である。\n')
})

test('数えるのは*在る入口*ではなく*入らなかった入口* — 予算は住人が 1 人増えれば必ず動く', () => {
  // 母集団は宣言表なので、幅を書かずに住人を足すと throw する (原則 #31)。
  assert.throws(() => topEdgeWidth({ keys: ['IconBtn:Something New'] }),
    /未宣言の上端の住人/)
  // 表に在る住人を 1 人足すと合計は必ず増える (予算が空回りしていない)。
  const keys = Object.keys(TOP_EDGE_OCCUPANTS)
  const all  = topEdgeWidth({ keys })
  const less = topEdgeWidth({ keys: keys.slice(0, -1) })
  assert.ok(all > less, '住人を減らしても合計が変わらない — 予算が入力を読んでいない')
})

test('狭レイアウトの寸法は広いレイアウトより詰まっている (詰めが実際に効いている)', () => {
  assert.ok(HEADER_METRICS.gap.narrow < HEADER_METRICS.gap.wide)
  assert.ok(HEADER_METRICS.iconPadX.narrow < HEADER_METRICS.iconPadX.wide)
  assert.ok(topEdgeWidth({ narrow: true }) < topEdgeWidth({ narrow: false }),
    '狭レイアウトの合計が広いレイアウトより小さくない — 詰めた寸法が計算に入っていない')
})

test('幅を宣言した住人はすべて理由を持つ (理由なしの数は次の人が動かせない)', () => {
  for (const [key, decl] of Object.entries(TOP_EDGE_OCCUPANTS)) {
    assert.ok(Number.isFinite(decl.minWidth) && decl.minWidth >= 0, `${key} の minWidth が数でない`)
    assert.ok(decl.why && decl.why.length > 10,
      `${key} が幅の理由を持たない — 由来の無い定数は、次に狭くする人が「削ってよい 4px」を判断できない`)
  }
})

test('右上の角: gizmo → PERSP → Properties のタブが重ならずに積まれ、未宣言の住人で throw する (#496)', async () => {
  const { RIGHT_CORNER_STACK, rightCornerTop, rightCornerHeight } = await import('./EdgeOccupancy.js')
  assert.equal(rightCornerTop('gizmo'), 46, 'ヘッダー (40px) のすぐ下')
  for (let i = 1; i < RIGHT_CORNER_STACK.length; i++) {
    const above = RIGHT_CORNER_STACK[i - 1].occupant
    const here  = RIGHT_CORNER_STACK[i].occupant
    assert.ok(rightCornerTop(here) >= rightCornerTop(above) + rightCornerHeight(above),
      `${here} が ${above} に重なる`)
  }
  assert.throws(() => rightCornerTop('toast'), /未宣言の右上の住人/)
  assert.throws(() => rightCornerHeight('toast'), /未宣言の右上の住人/)
})

test('左パネルの幅: 範囲に収め、読めない保存値は既定、狭い窓では半分まで退く', () => {
  assert.equal(clampDockWidth(10), LEFT_DOCK.min)
  assert.equal(clampDockWidth(9999), LEFT_DOCK.max)
  assert.equal(clampDockWidth(300.4), 300)
  for (const raw of [null, '', 'wide', 'NaN', 'Infinity']) assert.equal(parseDockWidth(raw), LEFT_DOCK.initial, String(raw))
  assert.equal(parseDockWidth('300'), 300)
  assert.equal(parseDockWidth('50'), LEFT_DOCK.min)
  assert.equal(leftDockWidth({ chosen: 480, viewport: 1280 }), 480)
  assert.equal(leftDockWidth({ chosen: 480, viewport: 800 }), 400)
  assert.equal(leftDockWidth({ chosen: 240, viewport: 800 }), 240)
})

test('覆われていない 3D の範囲は、開いている場の上端で終わる (#499)', () => {
  const phone = { isMobile: true, dockWidth: 0, rightOffset: 16, toolbar: TOOLBAR.YIELDED, viewportWidth: 375, viewportHeight: 667 }
  const half = freeViewRect({ ...phone, floor: FLOOR_STANCE.HALF })
  const lifted = bottomEdgeOffset({ toolbar: TOOLBAR.YIELDED, tier: BOTTOM_TIER.FLOOR }) + floorHeight({ toolbar: TOOLBAR.YIELDED, floor: FLOOR_STANCE.HALF })
  assert.equal(half.bottom, 667 - lifted)
  assert.ok(freeViewRect({ ...phone, floor: FLOOR_STANCE.LARGE }).bottom < half.bottom)
  // 引き出しが 3D の上に出ているあいだは、その幅も覆われている (ADR-225)。
  assert.equal(freeViewRect({ ...phone, floor: FLOOR_STANCE.HALF }).left, 0)
  assert.equal(freeViewRect({ ...phone, drawerOpen: true, floor: FLOOR_STANCE.HALF }).left, LEFT_DRAWER_WIDTH)
  // 広いレイアウトでは左の一覧と右の Properties の分も狭くなる。
  const wide = freeViewRect({ isMobile: false, dockWidth: 240, rightOffset: 216, toolbar: TOOLBAR.NONE, floor: FLOOR_STANCE.HALF, viewportWidth: 1280, viewportHeight: 800 })
  assert.deepEqual([wide.left, wide.right], [240, 1064])
})

// ── The phone's own keyboard (ADR-202 D5) ───────────────────────────────────

test('what the keyboard hides is read from the visible part of the window', () => {
  const at = (height, offsetTop = 0, scale = 1) => keyboardOcclusion({ layoutHeight: 684, visual: { height, offsetTop, scale } })
  assert.deepEqual(at(405), { inset: 279, top: 0 })
  assert.deepEqual(at(338, 330), { inset: 16, top: 330 }, 'panned by the browser to show the field')
  assert.equal(at(684), null)
  assert.equal(at(628), null, 'a browser bar is not a keyboard')
  assert.equal(at(342, 0, 2), null, 'a pinch is not a keyboard')
  assert.equal(keyboardOcclusion({ layoutHeight: 684, visual: undefined }), null)
})

test('above the keyboard a sheet stands on it, inside what is visible, at every picked height', () => {
  const viewportHeight = 684
  for (const keyboard of [{ inset: 279, top: 0 }, { inset: 346, top: 0 }, { inset: 16, top: 330 }]) {
    for (const floor of [FLOOR_STANCE.HALF, FLOOR_STANCE.LARGE]) {
      const edge   = { toolbar: TOOLBAR.YIELDED, floor, viewportHeight, keyboard }
      const bottom = bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.FLOOR })
      const height = floorHeight(edge)
      assert.ok(bottom >= keyboard.inset)
      assert.ok(viewportHeight - bottom - height >= Math.max(40, keyboard.top), 'the title row stays on screen')
      assert.ok(height >= 200, `${height}px shows a field under the title and the tabs`)
      assert.equal(bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.DOCK }), bottom + height)
    }
  }
  assert.throws(() => floorHeight({ toolbar: TOOLBAR.YIELDED, floor: FLOOR_STANCE.HALF, keyboard: { inset: 279, top: 0 } }), /viewportHeight/)
})
