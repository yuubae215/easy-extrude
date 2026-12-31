/**
 * EdgeOccupancy — 画面端の占有オフセットを計算する**唯一の場所** (左端・上端・下端)。
 *
 * 原則 #26: 画面端は共有資源であり、そこへ固定される要素は端を占有する。占有量の
 * 計算は 1 箇所が持ち、**呼び出し箇所ごとにパッチを当てない**。
 *
 * ## 端ごとに所有者が分かれている理由 (ADR-105 D6)
 *
 * 右端の所有者は `AppController._updateGizmoOffset()` である。あちらは N パネルの
 * **開閉で動く**ので、ストア購読を持つ statefull な所有者になっている (ADR-103)。
 *
 * 左端と上端は動かない — desktop の Outliner は常設 (ドロワーではない)、ヘッダは
 * 常に 40px である。したがって所有者は**純粋関数**でよく、右端と 1 つにまとめる
 * 理由が無い。ADR-105 の GSN が「上端と左上は互いに素なので所有者を共有する必要が
 * ないかもしれない」と反証形で書いた通りで、実測の結果そちらが正しかった。
 * **所有者は 2 つに分かれるが、どちらも 1 つである** — 禁じているのは所有者が
 * 複数あることではなく、同じ端の占有量が複数箇所で計算されることである。
 *
 * ここに来る前、左端の `188px` は LINK NETWORK パネル (ADR-205 で退役) に literal として
 * 1 箇所だけ在った。2 つ目の占有者 (ADR-105 の KPI HUD) が生まれる瞬間が、
 * literal が計算へ昇格すべき瞬間である (2 箇所目を書いてからでは遅い)。
 *
 * ## 下端 (ADR-106 D6) — 右端で起きたことを下端で繰り返さない
 *
 * ADR-106 は場 (解消の器) を右端 280px の縦ストリップから**下部の展開パネル**へ
 * 移した。下端には既に InfoBar (26px)・モバイルツールバー (60px)・
 * StoryBar・Toast が住んでおり、場が開けば必ず干渉する。右端で起きた病気は
 * 「同じ 1 つの衝突に、互いに知らない 3 つの回避策 (ずらす / 消す / 被せる) が
 * 当たっていた」ことなので、**器を動かす前に**下端の所有者を置く — 後から置くと、
 * その時点で既に書かれたパッチを剥がす作業になり、剥がし残しが緑を出す。
 *
 * 下端が右端と違うのは、占有物が**積み重なる**ことである。InfoBar の上にモバイル
 * ツールバーが乗り、その上に場が開き、その上に浮遊要素が乗る。したがって
 * 「下端の占有量」は 1 つの数ではなく**段 (tier) の関数**になる。段は
 * `BOTTOM_TIER` に列挙し、**未宣言の段では throw する** (原則 #31 — fall-through は
 * 「宣言された既定」と「誰も考えなかった段」を区別不能にする)。
 *
 * ## 上端の**幅** (ADR-114) — 端は 2 次元の資源である
 *
 * 上端はこれまで**高さ (40px) だけ**が占有量として扱われていた。ヘッダの住人は
 * 縦に積まれないので段は要らない — 代わりに**横に並ぶ**ので、上端の共有資源は幅
 * である。そしてその幅には所有者が居なかった。
 *
 * 結果として起きたこと: `Header.jsx` は `overflow:hidden` を持つので、住人の合計幅が
 * ビューポートを超えた瞬間、**右端の入口が無言で切り落とされる**。実測で mobile
 * ヘッダは 438px を要求し、320〜393px のどの実機幅でも N パネルのトグルは 1px も
 * 画面に無かった。DOM には在るので `HeaderEntranceCensus` は 7 個を数え続け、緑を
 * 出す — 数えていたのは「在る入口」で、問題は「**入らなかった入口**」だった
 * (原則 #31)。
 *
 * これは 2 度目である。`docs/code_contracts/ui_layout.md` の "Mobile Header Overflow"
 * は「Map ボタンは mobile で文字ラベルを隠す — さもないと 375px で N パネルの
 * アイコンが切れる」と書いていた。**特定の住人に当てた 1 箇所のパッチ**であって
 * 端の予算ではなかったので、ADR-103 が Map ボタンを退役させた時点でパッチごと
 * 消え、ADR-105 が 102px の集約を足したときには誰も残高を見ていなかった。
 * 原則 #26 が禁じている「呼び出し箇所ごとのパッチ」の、退役による現れ方である。
 *
 * したがって幅も**宣言**にする: 住人ごとの占有幅を `TOP_EDGE_OCCUPANTS` に書き、
 * 合計が `MIN_SUPPORTED_WIDTH` に収まることを機械が問う。住人が自分の padding や
 * 文字列で幅を決め、誰も合計を見ない形には戻さない。
 */

import { TOOLBAR, isNarrowPresence } from './ToolbarPresence.js'
import { FLOOR_STANCE } from './FloorSheet.js'

/** desktop の Outliner サイドバー幅 (常設・不透明・z:90)。使う人が縁を引いて変える (#495)。 */
export const LEFT_DOCK = Object.freeze({ initial: 240, min: 160, max: 480 })
/** 狭いレイアウトのドロワーの幅。上に重なるので端の予算には入らず、変えられない。 */
export const LEFT_DRAWER_WIDTH = 260
/** localStorage の鍵。表示の設定なのでシーンにもワイヤにも載せない (原則 #29)。 */
export const LEFT_DOCK_KEY = 'ee_left_dock_width'

/** 使う人が選べる幅へ丸める。 @param {number} px */
export function clampDockWidth(px) {
  return Math.round(Math.min(LEFT_DOCK.max, Math.max(LEFT_DOCK.min, px)))
}

/** 保存してあった幅。無い・読めない値は既定。 @param {string|null} raw */
export function parseDockWidth(raw) {
  const px = raw ? Number(raw) : NaN
  return Number.isFinite(px) ? clampDockWidth(px) : LEFT_DOCK.initial
}

/**
 * 画面に出ている幅。窓が狭くなったら半分まで退き、選んだ幅そのものは書き換えない
 * (窓を戻せば戻る)。
 * @param {{chosen: number, viewport: number}} p
 */
export function leftDockWidth({ chosen, viewport }) {
  return Math.max(LEFT_DOCK.min, Math.min(clampDockWidth(chosen), Math.floor(viewport / 2)))
}

/** 端に張り付いた要素と占有物のあいだの余白。 */
const EDGE_GAP = 8
/** ヘッダ (fixed top, h:40px)。 */
const HEADER_HEIGHT = 40
/** InfoBar (fixed bottom, h:26px)。場が開いても**動かない** (ADR-106 D1 / 原則 #15)。 */
const INFOBAR_HEIGHT = 26
/**
 * 操作ツールバー (InfoBar の直上, h:60px)。狭いレイアウトでは常設、広いレイアウトでも
 * タッチで操作の出口の列のあいだは一時的に出る (`ToolbarPresence` — Issue #491)。
 */
const MOBILE_TOOLBAR_HEIGHT = 60
/**
 * 中央に浮く StoryBar / 場のヘッダが要求する縦の余地。Toast はこれを跨いで
 * 上に出る (Toast と StoryBar はどちらも画面中央下なので、同じ段に置けない)。
 */
const CENTRE_BAR_RESERVE = 62

/** 下部の場 (ADR-106 D1) の高さ。3D を覆い切らない — 覆うならモーダルである。 */
const FLOOR_HEIGHT = { desktop: 260, mobile: 220 }
/** 畳んだ場 — 見出しの行だけ。指で押せる高さ (44px) + 上の罫線。 */
const FLOOR_FOLDED_HEIGHT = 45

/**
 * 左端に張り付く要素の `left` (px)。
 *
 * desktop は Outliner の**隣**に座る (後ろではない — Outliner は不透明)。
 * mobile の Outliner はドロワーなので端そのものが空いている。
 *
 * @param {{isMobile: boolean, dockWidth: number}} occupancy  dockWidth は `leftDockWidth` の値
 * @returns {number}
 */
export function leftEdgeOffset({ isMobile, dockWidth }) {
  return isMobile ? EDGE_GAP : dockWidth + EDGE_GAP
}

/**
 * 左端の**常設ドックを覆わない**一時オーバーレイの `left` (px) — ADR-112 D2。
 *
 * 一時オーバーレイは端の予算に参加しない (常設ではない) が、覆う相手が
 * 「いま入力しているものを映す面」のときだけは端を空ける。その判断そのものは
 * `view/DocIntake.js` の役割表が持ち、ここが答えるのは**空けるなら何 px か**
 * だけである — 幅の literal がオーバーレイ側へ写ると、Outliner の幅が変わった日に
 * 片方だけが直る (原則 #26 が端で禁じているのと同じ形)。
 *
 * mobile の Outliner はドロワーなので、覆う覆わない以前に端に居ない → 0。
 *
 * @param {{isMobile: boolean, clearLeftDock: boolean, dockWidth: number}} occupancy
 * @returns {number}
 */
export function transientOverlayLeft({ isMobile, clearLeftDock, dockWidth }) {
  if (isMobile || !clearLeftDock) return 0
  return dockWidth
}

/**
 * 端の住人に覆われていない 3D の範囲 (px、窓の左上から) — 「選んだ物が見えているか」を
 * 問う側が読む (#499)。端の量はここで計算し直さず、各端の関数から導く (原則 #26)。
 *
 * @param {object} occupancy
 * @param {boolean} occupancy.isMobile
 * @param {boolean} [occupancy.drawerOpen] 狭い画面で左の引き出しが 3D の上に出ているか (ADR-225)
 * @param {number} occupancy.dockWidth   `leftDockWidth` の値
 * @param {number} occupancy.rightOffset 右端の占有量 (余白込み — `uiStore.gizmoRightOffset`)
 * @param {string} occupancy.toolbar     `TOOLBAR` のいずれか
 * @param {string} occupancy.floor       `FLOOR_STANCE` のいずれか
 * @param {number} occupancy.viewportWidth
 * @param {number} occupancy.viewportHeight
 * @returns {{left: number, top: number, right: number, bottom: number}}
 */
export function freeViewRect({ isMobile, drawerOpen = false, dockWidth, rightOffset, toolbar, floor, viewportWidth, viewportHeight }) {
  const floorTop = bottomEdgeOffset({ toolbar, tier: BOTTOM_TIER.FLOOR }) + floorHeight({ toolbar, floor, viewportHeight })
  return {
    left:   isMobile ? (drawerOpen ? LEFT_DRAWER_WIDTH : 0) : dockWidth,
    top:    HEADER_HEIGHT,
    right:  viewportWidth - rightOffset,
    bottom: viewportHeight - floorTop,
  }
}

/**
 * ヘッダ直下に張り付く要素の `top` (px)。
 * @returns {number}
 */
export function belowHeaderOffset() {
  return HEADER_HEIGHT + 6
}

// ── 上端の幅 (ADR-114) ───────────────────────────────────────────────────────

/**
 * ヘッダ自身の寸法 — **描画側と予算側が同じここを読む**。
 *
 * `Header.jsx` がこの値を使わずに literal を書けば、宣言された予算と実際の幅が
 * 静かにずれる。予算は現実の写しでなければ意味がない (§1.1)。
 */
export const HEADER_METRICS = Object.freeze({
  /** 左右の内側余白 (片側)。 */
  padX:      { narrow: 4, wide: 8 },
  /** 住人と住人のあいだ。狭いレイアウトでは詰める。 */
  gap:       { narrow: 2, wide: 6 },
  /** アイコンボタンの左右 padding (片側)。 */
  iconPadX:  { narrow: 2, wide: 7 },
})

/**
 * 上端 (mobile ヘッダ) の住人と、それぞれが**最小まで縮んだときの占有幅** (px)。
 *
 * キーは `HeaderEntranceCensus` が `Header.jsx` の JSX から導出するものと同じ形
 * (`要素名` または `要素名:判別子`)。同じキー空間を使うので、入口を足して幅を
 * 宣言し忘れた場合に検査が突き合わせられる — 幅の表を第二の入口台帳にしない。
 *
 * `minWidth` は**上限の見積り**であって実測ではない。実測との一致は e2e が問う
 * (宣言はフォント・ロケール・ユーザー拡大を知らないため — この証拠が構造的に
 * 見逃すものの宣言)。
 */
export const TOP_EDGE_OCCUPANTS = Object.freeze({
  'IconBtn:Toggle outliner':          { minWidth: 30, why: '下の語 "Scene" 9px (実測 29.5)' },
  'IconBtn:Undo':                     { minWidth: 28, why: '下の語 "Undo" 9px + border 1px×2 (実測 27.5)' },
  'IconBtn:Redo':                     { minWidth: 28, why: '下の語 "Redo" 9px + border 1px×2 (実測 27.5)' },
  'ModeDropdown':                     { minWidth: 46, why: '狭レイアウトは短縮ラベル "Obj ▾" (実測 44)' },
  'div':                              { minWidth: 0,  why: 'flex:1 の不可視スペーサ — 0 まで縮む' },
  'DiscoveryCounters':                { minWidth: 84, why: '3 カウンタ × 最大 2 文字 ("9+") の最悪形 (実測 83)。'
                                                         + '合算はしない (ADR-104 D4) ので、狭さが削るのは桁であって個数ではない' },
  'MoreMenu':                         { minWidth: 30, why: '⋯ グリフと下の語 "More" (実測 24.5)' },
  'IconBtn:Toggle properties panel':  { minWidth: 45, why: '下の語 "Properties" 9px (実測 45)' },
})

/**
 * 宣言された住人が要求する上端の幅 (px)。
 *
 * @param {object} [opts]
 * @param {string[]} [opts.keys]   数える住人 (既定 = 宣言された全員)
 * @param {boolean}  [opts.narrow] 狭レイアウトの詰めた寸法で計算するか (既定 true)
 * @returns {number}
 */
export function topEdgeWidth({ keys = Object.keys(TOP_EDGE_OCCUPANTS), narrow = true } = {}) {
  const gap = narrow ? HEADER_METRICS.gap.narrow : HEADER_METRICS.gap.wide
  let sum = (narrow ? HEADER_METRICS.padX.narrow : HEADER_METRICS.padX.wide) * 2
  keys.forEach((key, i) => {
    const occupant = TOP_EDGE_OCCUPANTS[key]
    if (!occupant) {
      // 未宣言の住人では throw する (原則 #31)。既定 0 で埋めると、幅を宣言し
      // 忘れた入口が「予算を消費しない住人」として合計に現れず、予算は緑のまま
      // 画面だけが溢れる — それが ADR-114 が閉じた欠陥そのものである。
      throw new Error(
        `EdgeOccupancy: 未宣言の上端の住人 "${key}" — TOP_EDGE_OCCUPANTS に幅を足すこと。` +
        'ヘッダは overflow:hidden なので、予算に載らない住人は右端の入口を無言で切り落とす (原則 #26 / #11)')
    }
    sum += occupant.minWidth
    if (i > 0) sum += gap
  })
  return sum
}

/**
 * 上端の住人は指定幅のビューポートに収まるか。
 *
 * @param {object} opts
 * @param {number} opts.viewportWidth
 * @param {string[]} [opts.keys]
 * @param {boolean}  [opts.narrow]
 * @returns {{fits: boolean, width: number, overflowBy: number}}
 */
export function topEdgeFits({ viewportWidth, keys, narrow }) {
  const width = topEdgeWidth({ keys, narrow })
  return { fits: width <= viewportWidth, width, overflowBy: Math.max(0, width - viewportWidth) }
}

// ── 下端 (ADR-106 D6) ────────────────────────────────────────────────────────

/**
 * 下端の**段**。名前は「何の上に座るか」を言う。
 *
 * 段は宣言であって推論ではない。新しい下端の住人は必ずこのどれかを名乗る —
 * 名乗れないなら段が足りていないので、`bottom` に literal を書くのではなく
 * ここに段を足す (それが原則 #26 の「1 箇所で計算する」の実体)。
 */
export const BOTTOM_TIER = Object.freeze({
  /** InfoBar の直上 (= モバイルツールバー自身の住所)。場より下に居る。 */
  ABOVE_INFOBAR: 'above-infobar',
  /** 場そのものの住所 — InfoBar とモバイルツールバーの上、自分自身は数えない。 */
  FLOOR: 'floor',
  /** 端に密着する常設パネル (Outliner / N パネル)。余白を取らない。 */
  DOCK: 'dock',
  /** 動いている操作の持ち物 (打つ数、寄せた先の提案)。操作の列のすぐ上で、開いた場には重なる —
   *  操作のあいだ 3D を狭めない (#621)。 */
  OPERATION: 'operation',
  /** 浮遊する要素 (StoryBar / ツアーカード)。DOCK + 余白。 */
  FLOATING: 'floating',
  /** Toast — 画面中央下で StoryBar / 場のヘッダと重なるので、その分だけ高く出る。 */
  TOAST: 'toast',
})

/**
 * 段ごとの**追加の持ち上げ量** (px) と、その段が場の高さ・ツールバーの高さを含むか。
 *
 * ツールバーは出方ごとに宣言する (PR #500 のレビュー指摘 1):
 *
 * - `standing` — 狭いレイアウトの常設の列。InfoBar の上の段はすべて持ち上がって住む。
 * - `transient` — 広いレイアウト × タッチで、操作のあいだだけ出る列 (z 95)。
 *   **下に入る段** (`false`) は z がツールバーより下の常設の住人 — DOCK (Outliner /
 *   N パネル、z 90) と FLOOR (場、z 85)。操作のたびに常設パネルが上下するのは雑音で、
 *   一時のツールバーが上に重なっても、操作が終われば消える (原則 #26 の「一時で上」の道)。
 *   **持ち上がる段** (`true`) は z がツールバーより上の浮遊物 — FLOATING (StoryBar z 100 /
 *   ツアーカード) と TOAST。持ち上げないと Confirm の上に重なってタップを奪う (#497 と同じ形)。
 *
 * `EXPLICIT_DEFAULTS` / `PLACEMENT_BY_KIND` と同じ既定表の規律: 表に無い段は
 * 既定へ落ちず throw する。
 */
const BOTTOM_TIER_LIFT = Object.freeze({
  [BOTTOM_TIER.ABOVE_INFOBAR]: { toolbar: false, floor: false, gap: 0 },
  [BOTTOM_TIER.FLOOR]:         { toolbar: true, floor: false, gap: 0 },
  [BOTTOM_TIER.DOCK]:          { toolbar: true, floor: true,  gap: 0 },
  [BOTTOM_TIER.OPERATION]:     { toolbar: true, floor: false, gap: EDGE_GAP },
  [BOTTOM_TIER.FLOATING]:      { toolbar: true, floor: true,  gap: EDGE_GAP },
  [BOTTOM_TIER.TOAST]:         { toolbar: true, floor: true,  gap: EDGE_GAP + CENTRE_BAR_RESERVE },
})

/** 打つ数の札 (`OperationNumber`) が段の上に占める高さと余白。提案の札はこの上に座る (#621)。 */
export const OPERATION_NUMBER_RESERVE = 50 + EDGE_GAP

/** これより低い欠けは文字キーボードではない (ブラウザの帯や丸め)。 */
const KEYBOARD_MIN_HEIGHT = 120

/**
 * 文字キーボードが窓のどこを隠しているか (ADR-202 D5)。無ければ null。
 *
 * スマホのブラウザは、キーボードを出しても `innerHeight` と `position: fixed` の下端を
 * 変えない。変わるのは見えている範囲 (`visualViewport`) だけなので、そこから読む。
 * ブラウザが欄を見せようと画面をずらしたあとは `top` が 0 でなくなり、`inset` は減る。
 * 指で拡大した画面 (`scale`) も見えている範囲が縮むが、キーボードではない。
 *
 * @param {{ layoutHeight: number, visual: {height: number, offsetTop: number, scale: number}|null|undefined }} p
 * @returns {{inset: number, top: number}|null}  `inset` = 窓の下端から隠れている高さ、`top` = 見えている上端
 */
export function keyboardOcclusion({ layoutHeight, visual }) {
  if (!visual || Math.abs(visual.scale - 1) > 0.01) return null
  if (layoutHeight - visual.height < KEYBOARD_MIN_HEIGHT) return null
  const top = Math.max(0, Math.round(visual.offsetTop))
  return { top, inset: Math.max(0, Math.round(layoutHeight - visual.offsetTop - visual.height)) }
}

/** `TOOLBAR` の値 → 列が描かれていて、上の段を持ち上げるか。 */
const ROW_STANDS = Object.freeze({
  [TOOLBAR.NONE]:       false,
  [TOOLBAR.STANDING]:   true,
  [TOOLBAR.WIDE_TOUCH]: true,
  // 譲った列は描かれないので何も持ち上げない — その高さは場が受け取る (floorHeight)。
  [TOOLBAR.YIELDED]:    false,
})

/**
 * 下部の場の高さ (px)。場の器自身も、場の上に乗る要素も、同じここを読む。
 *
 * 幅はツールバーの出方から読む (`isNarrowPresence`)。狭いレイアウトでツールバーが
 * 場に譲ったときは (`TOOLBAR.YIELDED` — ADR-194 D1)、その 60px を場が受け取る —
 * 列を消すだけでは場は下へずれるだけで、中身の見える量は増えない。
 *
 * 狭いレイアウトでは高さが 3 段階ある (ADR-200 — `FloorSheet`)。「大きく」の上端は視点の
 * ギズモの真下で止まる: 3D を覆い切る器はモーダルであって場ではない (ADR-106 D1)。窓が低くて
 * そこが「半分」より低くなるなら「半分」と同じ高さになる。
 *
 * @param {object} occupancy
 * @param {string} occupancy.toolbar  `TOOLBAR` のいずれか (`toolbarPresence` の答え)
 * @param {string} occupancy.floor    `FLOOR_STANCE` のいずれか (`floorStance` の答え)
 * @param {number} [occupancy.viewportHeight]  窓の高さ — `LARGE` とキーボードのときだけ読む (必須)
 * @param {{inset: number, top: number}|null} [occupancy.keyboard]  `keyboardOcclusion` の答え。
 *   キーボードの上に見えている範囲より高くはならない — 見出しと閉じるボタンが画面の外へ出ない (ADR-202 D5)
 * @returns {number}
 */
export function floorHeight({ toolbar, floor, viewportHeight, keyboard = null }) {
  const height = pickedFloorHeight({ toolbar, floor, viewportHeight })
  if (!keyboard || height === 0) return height
  if (!Number.isFinite(viewportHeight)) {
    throw new Error('EdgeOccupancy: キーボードの上の場の高さには viewportHeight が要る (原則 #31)')
  }
  const room = viewportHeight - bottomEdgeOffset({ toolbar, tier: BOTTOM_TIER.FLOOR, keyboard })
    - Math.max(HEADER_HEIGHT, keyboard.top)
  return Math.max(FLOOR_FOLDED_HEIGHT, Math.min(height, room))
}

function pickedFloorHeight({ toolbar, floor, viewportHeight }) {
  if (!(toolbar in ROW_STANDS)) {
    throw new Error(`EdgeOccupancy: ツールバーの出方 "${toolbar}" は TOOLBAR のいずれでもない (原則 #31)`)
  }
  switch (floor) {
    case FLOOR_STANCE.CLOSED: return 0
    case FLOOR_STANCE.FOLDED: return FLOOR_FOLDED_HEIGHT
    case FLOOR_STANCE.HALF:   return halfFloorHeight(toolbar)
    case FLOOR_STANCE.LARGE: {
      if (!Number.isFinite(viewportHeight)) {
        throw new Error('EdgeOccupancy: 大きくした場の高さには viewportHeight が要る (原則 #31)')
      }
      const room = viewportHeight - rightCornerTop('projection') - bottomEdgeOffset({ toolbar, tier: BOTTOM_TIER.FLOOR })
      return Math.max(halfFloorHeight(toolbar), room)
    }
    default:
      throw new Error(`EdgeOccupancy: 場の出方 "${floor}" は FLOOR_STANCE のいずれでもない (原則 #31)`)
  }
}

function halfFloorHeight(toolbar) {
  if (toolbar === TOOLBAR.YIELDED) return FLOOR_HEIGHT.mobile + MOBILE_TOOLBAR_HEIGHT
  return isNarrowPresence(toolbar) ? FLOOR_HEIGHT.mobile : FLOOR_HEIGHT.desktop
}

/**
 * 場の上に乗る段が持ち上がる量。浮遊する要素は「半分」の高さまでしか
 * 上がらない: 「大きく」の上に残る帯には入り切らず、ヘッダの下へ突き抜ける。その
 * あいだは場 (z 85) が上に重なり、場を小さくすれば同じ場所に見える (ADR-200 D3)。
 */
function floorLift(tier, { toolbar, floor, viewportHeight, keyboard }) {
  const height = floorHeight({ toolbar, floor, viewportHeight, keyboard })
  return tier === BOTTOM_TIER.FLOATING ? Math.min(height, halfFloorHeight(toolbar)) : height
}

/**
 * 下端に張り付く要素の `bottom` (px) — **下端の占有量を計算する唯一の場所**。
 *
 * レイアウトの幅は `toolbar` から読む: 狭いこと ⇔ `STANDING` か `YIELDED` (`isNarrowPresence`)
 * (`toolbarPresence`)。幅とツールバーを別々の引数にすると、2 つが食い違う呼び手を
 * 表現できてしまう — 広いタッチのツールバーを知らなかったのがまさにその形だった。
 *
 * @param {object} occupancy
 * @param {string}  occupancy.toolbar    `TOOLBAR` のいずれか (`toolbarPresence` の答え)
 * @param {string}  occupancy.tier       `BOTTOM_TIER` のいずれか
 * @param {string}  [occupancy.floor=closed]  場の出方 (`FLOOR_STANCE` — `floorStance` の答え)
 * @param {number}  [occupancy.viewportHeight]  窓の高さ (場が `LARGE` のときは必須)
 * @param {{inset: number, top: number}|null} [occupancy.keyboard]  `keyboardOcclusion` の答え。
 *   InfoBar とツールバーはキーボードの下に残り、その上の住人はキーボードの上に座る
 * @returns {number}
 */
export function bottomEdgeOffset({ toolbar, tier, floor = FLOOR_STANCE.CLOSED, viewportHeight, keyboard = null }) {
  const lift = BOTTOM_TIER_LIFT[tier]
  if (!lift) {
    // 未宣言の段では throw する (原則 #31)。既定で埋めると、誰も考えなかった
    // 住人が「たまたま InfoBar の上」に置かれ、場が開いた日に沈黙で隠れる。
    throw new Error(
      `EdgeOccupancy: 未宣言の下端の段 "${tier}" — BOTTOM_TIER に段を足すこと。` +
      'bottom に literal を書くのは原則 #26 違反 (下端は共有資源で、占有量の計算は 1 箇所)')
  }
  if (!(toolbar in ROW_STANDS)) {
    // 既定で NONE にすると、ツールバーの出方を知らない呼び手が沈黙で通る (原則 #31)。
    throw new Error(
      `EdgeOccupancy: ツールバーの出方 "${toolbar}" は TOOLBAR のいずれでもない — ` +
      'toolbarPresence() の答えを渡すこと (Issue #491)')
  }
  const fixedRows = INFOBAR_HEIGHT + (ROW_STANDS[toolbar] && lift.toolbar ? MOBILE_TOOLBAR_HEIGHT : 0)
  return Math.max(fixedRows, keyboard?.inset ?? 0)
    + (lift.floor ? floorLift(tier, { toolbar, floor, viewportHeight, keyboard }) : 0)
    + lift.gap
}

/**
 * 右上の角の積み上げ (#496) — 上から gizmo → 投影の切り替え (PERSP) → 閉じた
 * Properties のタブ。それぞれの高さはここが正本で、3 つの住人は自分の `top` を
 * `rightCornerTop()` から読む。以前は gizmo の 46 + 128 を PERSP が自分のコメントの
 * 中で写していた — 写しは片方だけ動く (§1.1)。
 */
export const RIGHT_CORNER_STACK = Object.freeze([
  { occupant: 'gizmo',          height: 128 },
  { occupant: 'projection',     height: 20 },
  { occupant: 'properties-tab', height: 40 },
])

/** gizmo と PERSP の幅 (gizmo は正方形、PERSP はそれに揃う)。 */
export const RIGHT_CORNER_WIDTH = 128

/** 積み上げの住人どうしの隙間。 */
const RIGHT_CORNER_GAP = 8

/**
 * 右上の角の住人の高さ (px)。未宣言の住人では throw する (原則 #31)。
 * @param {string} occupant  `RIGHT_CORNER_STACK` の occupant
 * @returns {number}
 */
export function rightCornerHeight(occupant) {
  const row = RIGHT_CORNER_STACK.find(r => r.occupant === occupant)
  if (!row) throw new Error(`EdgeOccupancy: 未宣言の右上の住人 "${occupant}" — RIGHT_CORNER_STACK に足すこと (原則 #26 / #31)`)
  return row.height
}

/**
 * 右上の角の住人の `top` (px) — 上に積まれた住人の高さと隙間の和。
 * @param {string} occupant  `RIGHT_CORNER_STACK` の occupant
 * @returns {number}
 */
export function rightCornerTop(occupant) {
  const at = RIGHT_CORNER_STACK.findIndex(r => r.occupant === occupant)
  if (at === -1) throw new Error(`EdgeOccupancy: 未宣言の右上の住人 "${occupant}" — RIGHT_CORNER_STACK に足すこと (原則 #26 / #31)`)
  // 起点 (gizmo の上端) はヘッダーの真下 — belowHeaderOffset() から読む。手で 46 と書くと
  // ヘッダーの高さを変えたとき右上の角だけ取り残される (§1.1 / PR #513 レビュー)。
  return RIGHT_CORNER_STACK.slice(0, at).reduce((top, r) => top + r.height + RIGHT_CORNER_GAP, belowHeaderOffset())
}

/**
 * 右上の角で 3D の上に浮いている住人 (gizmo と PERSP) の四角 — 3D の名札がよけるために読む。
 * 閉じた Properties のタブは入れない: 幅が中の文字で決まり、ここからは分からない。
 * @param {{rightOffset: number, viewportWidth: number}} occupancy  `rightOffset` は `uiStore.gizmoRightOffset`
 * @returns {{x: number, y: number, w: number, h: number}[]}
 */
export function rightCornerBoxes({ rightOffset, viewportWidth }) {
  return ['gizmo', 'projection'].map(occupant => ({
    x: viewportWidth - rightOffset - RIGHT_CORNER_WIDTH, y: rightCornerTop(occupant),
    w: RIGHT_CORNER_WIDTH, h: rightCornerHeight(occupant),
  }))
}
