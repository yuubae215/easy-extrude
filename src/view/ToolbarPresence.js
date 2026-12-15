/**
 * ToolbarPresence — 下端の操作ツールバー (`MobileToolbar`) を描くかどうかの
 * **唯一の述語** (原則 #25 / #4)。
 *
 * ## なぜ幅だけでは決まらないか (Issue #491)
 *
 * ツールバーは 2 つの役を持つ:
 *
 * 1. 狭いレイアウトの常設の操作列 (Add / Grab / Edit …) — 幅の問い。
 * 2. 操作の**出口** (Grab / Rotate の Confirm・Cancel、測定・配置の Cancel …)。
 *    タッチでは指を離しても確定しない (ADR-023 §6) ので、キーボードの無い
 *    タッチ端末にとってはこの列が**唯一の**出口になる — 入力の問い。
 *
 * 幅だけで決めていたので、横向きのスマホやタブレット (幅 ≥ 768px かつタッチ) で
 * Grab を始めると出口が無く、掴んだまま抜けられなかった。
 *
 * 2 つの問いは `Viewport.js` が別々の名前で答える (`isNarrowViewport` /
 * `hasFinePointer`)。ここはその 2 つの答えと「今の列は出口か」を受け取って
 * 合成するだけで、どちらの問いも自分では答えない。
 *
 * @param {{ narrow: boolean, finePointer: boolean, exitRow: boolean }} facts
 *   narrow      — 狭いレイアウトか (`isNarrowViewport`)
 *   finePointer — 精密ポインタを持つか (`hasFinePointer`)
 *   exitRow     — 今の列が操作の出口か (`UIStateManager.updateMobileToolbar` が宣言する)
 * @returns {boolean}
 */
export function showsOperationToolbar({ narrow, finePointer, exitRow }) {
  if (narrow) return true
  return exitRow && !finePointer
}
