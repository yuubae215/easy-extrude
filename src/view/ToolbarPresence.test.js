import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TOOLBAR, toolbarPresence } from './ToolbarPresence.js'

// 幅 × 入力 × 列の種類の 8 通りを列挙する (原則 #31 — 辿るのではなく数える)。
const CASES = [
  // narrow, finePointer, exitRow → presence
  [true,  true,  true,  TOOLBAR.STANDING],   // 狭い窓 + マウス: 常設の列 (#497 の端末)
  [true,  true,  false, TOOLBAR.STANDING],
  [true,  false, true,  TOOLBAR.STANDING],   // スマホ縦
  [true,  false, false, TOOLBAR.STANDING],
  [false, false, true,  TOOLBAR.TRANSIENT],  // 横向きスマホ・タブレットの Grab 中 (#491)
  [false, false, false, TOOLBAR.NONE],       // 同じ端末の待機中 — 広いレイアウトの常設 UI がある
  [false, true,  true,  TOOLBAR.NONE],       // デスクトップ: Enter / Esc が出口
  [false, true,  false, TOOLBAR.NONE],
]

test('the operation toolbar is drawn wherever its row is the only way out', () => {
  assert.equal(CASES.length, 8)
  for (const [narrow, finePointer, exitRow, presence] of CASES) {
    assert.equal(
      toolbarPresence({ narrow, finePointer, exitRow }), presence,
      JSON.stringify({ narrow, finePointer, exitRow }))
  }
})

test('every presence is reached, and standing is exactly the narrow layout', () => {
  const reached = new Set(CASES.map(c => c[3]))
  assert.deepEqual([...reached].sort(), Object.values(TOOLBAR).sort())
  for (const [narrow, , , presence] of CASES) {
    assert.equal(presence === TOOLBAR.STANDING, narrow)
  }
})
