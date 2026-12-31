import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TOOLBAR, toolbarPresence, isNarrowPresence } from './ToolbarPresence.js'
import { isNarrowViewport } from './Viewport.js'

// 幅 × 入力 × 列の種類 × 場の開閉の 16 通りを列挙する (原則 #31 — 辿るのではなく数える)。
const CASES = [
  // narrow, finePointer, exitRow, floorOpen → presence
  [true,  true,  true,  false, TOOLBAR.STANDING],   // 狭い窓 + マウス: 常設の列 (#497 の端末)
  [true,  true,  false, false, TOOLBAR.STANDING],
  [true,  false, true,  false, TOOLBAR.STANDING],   // スマホ縦
  [true,  false, false, false, TOOLBAR.STANDING],
  [true,  true,  true,  true,  TOOLBAR.STANDING],   // 出口の列は場に譲らない (原則 #14)
  [true,  true,  false, true,  TOOLBAR.YIELDED],    // 場で話しているあいだ Add / Grab は使わない (ADR-194 D1)
  [true,  false, true,  true,  TOOLBAR.STANDING],   // スマホで Grab 中に場が開いていても Confirm は残る
  [true,  false, false, true,  TOOLBAR.YIELDED],    // 2026-12-20 の指摘: 場が 1 項目ぶんしか見えなかった端末
  [false, false, true,  false, TOOLBAR.WIDE_TOUCH],  // 横向きスマホ・タブレットの Grab 中 (#491)
  [false, false, false, false, TOOLBAR.WIDE_TOUCH], // 同じ端末の待機中 — Grab / Edit を始める場所はここだけ (#618)
  [false, true,  true,  false, TOOLBAR.NONE],       // デスクトップ: Enter / Esc が出口
  [false, true,  false, false, TOOLBAR.NONE],
  [false, false, true,  true,  TOOLBAR.WIDE_TOUCH],  // 広いレイアウトでは場が開いても変わらない
  [false, false, false, true,  TOOLBAR.WIDE_TOUCH],
  [false, true,  true,  true,  TOOLBAR.NONE],
  [false, true,  false, true,  TOOLBAR.NONE],
]

test('the operation toolbar is drawn wherever its row is the only way out', () => {
  assert.equal(CASES.length, 16)
  for (const [narrow, finePointer, exitRow, floorOpen, presence] of CASES) {
    assert.equal(
      toolbarPresence({ narrow, finePointer, exitRow, floorOpen }), presence,
      JSON.stringify({ narrow, finePointer, exitRow, floorOpen }))
  }
})

test('every presence is reached, and the narrow presences are exactly the narrow layout', () => {
  const reached = new Set(CASES.map(c => c[4]))
  assert.deepEqual([...reached].sort(), Object.values(TOOLBAR).sort())
  for (const [narrow, , , , presence] of CASES) {
    assert.equal(isNarrowPresence(presence), narrow)
  }
})

test('an exit row never yields, whatever is open (ADR-194 D1 / 原則 #14)', () => {
  for (const [, , exitRow, , presence] of CASES) {
    if (exitRow) assert.notEqual(presence, TOOLBAR.YIELDED)
  }
})

test('a phone on its side is a narrow layout, a tablet and a low desktop window are not (#618)', () => {
  for (const [w, h, narrow] of [[390, 844, true], [844, 390, true], [932, 430, true], [667, 375, true], [1024, 768, false], [768, 1024, false], [1180, 820, false], [1760, 480, false]]) {
    assert.equal(isNarrowViewport(w, h), narrow, `${w}×${h}`)
  }
})
