import { test } from 'node:test'
import assert from 'node:assert/strict'
import { showsOperationToolbar } from './ToolbarPresence.js'

// 幅 × 入力 × 列の種類の 8 通りを列挙する (原則 #31 — 辿るのではなく数える)。
const CASES = [
  // narrow, finePointer, exitRow → shown
  [true,  true,  true,  true],   // 狭い窓 + マウス: 常設の列 (#497 の端末)
  [true,  true,  false, true],
  [true,  false, true,  true],   // スマホ縦
  [true,  false, false, true],
  [false, false, true,  true],   // 横向きスマホ・タブレットの Grab 中 (#491)
  [false, false, false, false],  // 同じ端末の待機中 — 広いレイアウトの常設 UI がある
  [false, true,  true,  false],  // デスクトップ: Enter / Esc が出口
  [false, true,  false, false],
]

test('the operation toolbar shows wherever its row is the only way out', () => {
  assert.equal(CASES.length, 8)
  for (const [narrow, finePointer, exitRow, shown] of CASES) {
    assert.equal(
      showsOperationToolbar({ narrow, finePointer, exitRow }), shown,
      JSON.stringify({ narrow, finePointer, exitRow }))
  }
})
