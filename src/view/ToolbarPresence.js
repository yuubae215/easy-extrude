/**
 * ToolbarPresence — 下端の操作ツールバー (`MobileToolbar`) が**どう出ているか**の
 * **唯一の述語** (原則 #25 / #4)。描く側 (`MobileToolbar`) も、下端の占有量を
 * 計算する側 (`EdgeOccupancy.bottomEdgeOffset`) も、ここの答えを読む (原則 #26)。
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
 * ## なぜ真偽値ではなく 3 値か (PR #500 のレビュー指摘 1)
 *
 * 下端の隣人にとって「出ている」は 1 通りではない。狭いレイアウトでは**常設**
 * (いつも 60px 占める — 隣は持ち上がって住む) か、要求パネルに譲って描かれないか。広いタッチ
 * でも常設で (#618)、場の高さは広いレイアウトのもの、譲りもしない。
 */

export const TOOLBAR = Object.freeze({
  /** 描かれていない — 広いレイアウトのマウスの端末 (Enter / Esc が出口)。 */
  NONE: 'none',
  /** 狭いレイアウトの常設の列。狭いこと ⇔ STANDING。 */
  STANDING: 'standing',
  /**
   * 広いレイアウト × タッチの**常設**の列 (#618)。操作のあいだだけ出していた頃は、タブレットで
   * Grab も Edit も始める場所が無かった — キーボードの無い端末ではこの列が出口であり、入口でもある。
   */
  WIDE_TOUCH: 'wideTouch',
  /**
   * 狭いレイアウトで、要求パネル (場) が開いていて、今の列が出口ではない —
   * 列は**場に高さを譲って**描かれない (ADR-194 D1)。Add / Grab … は場で話している
   * あいだ使わない一方、場はスマホで 1 項目ぶんしか見えなかった (2026-12-20 の指摘)。
   * 出口の列 (Confirm / Cancel) は譲らない — 出口は幅ではなく入力で決める (原則 #14)。
   */
  YIELDED: 'yielded',
})

/** 狭いレイアウトか — `STANDING` と `YIELDED` のどちらか (幅の答えは出方から読む)。 */
export const isNarrowPresence = presence =>
  presence === TOOLBAR.STANDING || presence === TOOLBAR.YIELDED

/**
 * @param {{ narrow: boolean, finePointer: boolean, exitRow: boolean, floorOpen?: boolean }} facts
 *   narrow      — 狭いレイアウトか (`isNarrowViewport`)
 *   finePointer — 精密ポインタを持つか (`hasFinePointer`)
 *   exitRow     — 今の列が操作の出口か (`UIStateManager.updateMobileToolbar` が宣言する)
 *   floorOpen   — 下部の要求パネル (場) が中身を見せているか (`floorShowsContents`)。
 *                 見出しだけに畳んでいるあいだは列を取り上げない (ADR-200 D2)
 * @returns {string} `TOOLBAR` のいずれか
 */
export function toolbarPresence({ narrow, finePointer, exitRow, floorOpen = false }) {
  if (narrow) return floorOpen && !exitRow ? TOOLBAR.YIELDED : TOOLBAR.STANDING
  return finePointer ? TOOLBAR.NONE : TOOLBAR.WIDE_TOUCH
}
