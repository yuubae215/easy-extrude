# Layout Design

Defines the placement, dimensions, and responsive behavior of UI components in easy-extrude.

> **When to update this document**
> - When changing the dimensions, position, or z-index of a component
> - When adding a new UI element (panel, drawer, modal, etc.)
> - When the number or order of slots in the mobile toolbar changes
> - When changing responsive breakpoints

---

## Responsive Breakpoints

| Category | Condition | Key Changes |
|----------|-----------|-------------|
| **Desktop** (wide) | everything else | Sidebars beside the 3D view, toolbar hidden (on touch it is shown while an operation runs) |
| **Mobile** (narrow) | width < 768px, or a phone on its side: width < 1000px and height < 500px | Sidebars become drawers, toolbar shown |

> Both questions are answered in `src/view/Viewport.js` (`isNarrowViewport()`, `hasFinePointer()`).
> Touch input detection uses `matchMedia('(pointer: coarse)')` and is independent of the size check.
> The smallest supported width is 320px (`MIN_SUPPORTED_WIDTH`).

---

## Desktop Layout

```mermaid
block-beta
  columns 3
  header["HEADER\nfixed, h:40px, z:100\n[Mode▾] [Nodes] — status — [Start▾][Save▾][Open▾] [counters] [Context▾] [Help]"]:3
  outliner["OUTLINER\nfixed, w:240px (drag 160–480)\nz:90"] viewport["3D VIEWPORT (canvas)\nabsolute\ntop:40px, the panels lie over it\n\nGizmo 128×128px (top-right)"] npanel["N PANEL\nfixed, w:200px\nz:90"]
  statusbar["INFO BAR\nfixed, h:26px, z:100 — key hints / operation guidance"]:3
```

### Component Dimensions (Desktop)

| Component | Size | Position | z-index |
|-----------|------|----------|---------|
| Header | w:100vw, h:40px | fixed top:0 left:0 | 100 |
| Outliner sidebar | w:240px at first, 160–480px by dragging its right edge (≤ half the window; `EdgeOccupancy.LEFT_DOCK`), from the header to the info bar (`bottom` = `EdgeOccupancy` DOCK) | fixed top:40px left:0 | 90 |
| N Panel sidebar | w:200px, from the header to the info bar (`bottom` = `EdgeOccupancy` DOCK) | fixed top:40px right:0 | 90 |
| 3D Canvas | w:calc(100vw-440px), h:calc(100vh-64px) | absolute top:40px | 0 |
| Info bar (key hints) | w:100vw, h:26px | fixed bottom:0 left:0 | 100 |
| Gizmo | w:128px, h:128px | fixed top:46px right:16px (+200px when N panel open — `_updateGizmoOffset()`, **2 項**)。ADR-106 D2 で `+280` (Context Inspector) の項は消えた: 器が下端へ移り、右端の常設は N パネルだけになったため | 10 |
| Projection toggle | w:128px, h:20px | fixed top = `rightCornerTop('projection')` (182px), right = gizmo offset (ADR-103 — ギズモ直下。右端の占有計算は `_updateGizmoOffset()` ただ 1 箇所が持つ, 原則 #26) | 10 (`Z.gizmo`) |
| Properties tab (ADR-190 — desktop, panel closed) | w:auto (max 180px), h:40px | fixed top = `rightCornerTop('properties-tab')` (210px) right:0 — **右上の角の積み順 (ギズモ → PERSP → タブ) は `view/EdgeOccupancy.js` の `RIGHT_CORNER_STACK` ただ 1 箇所が持つ** (原則 #26)。パネル自身の閉じた姿なので右端の常設は 1 つのまま (ADR-106 D2) | 90 (`Z.edgePanel`) |
| Scene checks HUD (ADR-105 D1/D3) | w:auto (max-w:244px), h:auto | fixed top:46px left: panel width + 8px (**左端の占有計算は `view/EdgeOccupancy.js` の `leftEdgeOffset()` ただ 1 箇所が持つ**, 原則 #26 / ADR-105 D6。上端は `belowHeaderOffset()`)。場の開閉と独立に常設 — `ctx.active` を読まない | 10 (`Z.gizmo`) |
| Discovery counters (ADR-105 D1) | w:auto, h:22px | ヘッダ内 (`Context ▾` の左隣)。desktop は `≈ conflicts / ⚑ on the floor / ◇ unowned`、mobile は glyph + 数のみ (`compact`)。**新しい端は食わない** — ヘッダの既存 flex 行に載る | 100 (Header) |
| Toast | w:auto, wraps inside a 16px gutter on each side | fixed, centered; `bottom` = `EdgeOccupancy` TOAST (96px with nothing open: info bar 26 + gap 8 + 62) | 200 |
| Onboarding tour card (ADR-065 Phase 6) | w:248px, h:auto | fixed bottom:38px left: panel width + 8px (offset past Outliner + InfoBar 26px — #26; toasts are bottom-center and never collide). Narrow layout: `left/right` 8px, above the operation toolbar (Issue #490) | 90 (`Z.edgePanel` — under the header, whose menus drop over it on a phone) |
| Context menu | w:auto | fixed (cursor position) | 400 |
| Mode dropdown, header menus | min-w:140px / 230px, max-w:340px (header menus) | fixed (below the button, from its `getBoundingClientRect()`) | 200 |

---

## Mobile Layout

```mermaid
block-beta
  columns 1
  header["HEADER\nfixed, h:40px, z:100\n[Scene][Undo][Redo][Mode▾] · · · [counters][⋯ More][Properties]"]
  viewport["3D VIEWPORT (canvas)\nw:100vw\n\nGizmo 128×128px (top-right)"]
  toolbar["MOBILE TOOLBAR\nfixed, bottom:26px, h:60px, z:95\n[1] [2] [3] [4] [5] [6]"]
  infobar["INFO BAR\nfixed, bottom:0, h:26px, z:100\n(status text and hints)"]
```

**Drawers (overlay, not in main flow):**

- **Outliner Drawer** — slides in from left: `fixed top:40px left:0`, `bottom` = `EdgeOccupancy` DOCK, w:260px, z:90
- **N Panel Drawer** — slides in from right: `fixed top:40px right:0`, `bottom` = `EdgeOccupancy` DOCK, w:200px, z:90 (its backdrop z:80)

### Component Dimensions (Mobile)

| Component | Size | Position | z-index |
|-----------|------|----------|---------|
| Header | w:100vw, h:40px | fixed top:0 left:0 | 100 |
| 3D Canvas | w:100vw, h:calc(100vh-126px) | top:40px | 0 |
| Info bar | w:100vw, h:26px | fixed bottom:0 left:0 | 100 |
| Mobile toolbar | w:100vw, h:60px | fixed bottom:26px left:0 (above the info bar) | 95 |
| Outliner drawer | w:260px, from the header to the toolbar | fixed top:40px left:0 | 90 |
| N Panel drawer | w:200px, from the header to the toolbar | fixed top:40px right:0 | 90 |
| Toast | w:auto, wraps inside a 16px gutter on each side | fixed centered、`bottom` は `EdgeOccupancy` の `toast` 段が計算する (ADR-106 D6)。かつては `96px` の literal で、**mobile でも同じ値**だった (ツールバーだけで 86px 食う) | 200 |
| Context menu | w:auto | fixed (tap position) | 400 |
| Gizmo | w:128px, h:128px | fixed top:46px right:16px | 10 |

> **Toast bottom** is never written by hand: `bottomEdgeOffset({ …, tier: BOTTOM_TIER.TOAST })`
> gives 96px with nothing open, 156px with the toolbar, and more while the panel at the bottom is open.

---

## Header Internal Layout

**入口は動詞、対象は引数** (ADR-108)。常設入口の個数は **desktop 10 / mobile 7** で
固定され、`src/HeaderEntranceCensus.test.js` の ratchet が**超えても下回っても**落とす。
母集団は `Header.jsx` の JSX から構文で導出するので、ここに書いた図は正本ではなく
**写し**である (§1.1 — 数の正本は検査、分類の正本は `src/view/HeaderEntrances.js`)。

### Desktop (10)
```
[Mode▾] ([Undo] [Redo]) [Nodes] │ ── status (flex:1) ── │ [Start▾] [Save▾] [Open▾] [◌ 発見] [Context▾] [Help]
```

`Undo` と `Redo` はタッチの端末だけに出る (#618 — キーボードがあれば `Ctrl+Z` で足りる)。

`Nodes` は**作業面のトグル**であってファイル動詞ではない (ADR-108 D4 — `Save`/`Load` の
隣に居たのは表示条件が一致していたからで、動詞を共有していたからではない)。BFF 未接続でも
消えず、理由つき disabled で在り続ける ⇒ **入口の個数が接続状態の関数にならない**。

### Mobile (7)
```
[Scene] [Undo] [Redo] [Mode▾] │ visibility:hidden (flex:1 spacer) │ [◌ 発見] [⋯ More] [Properties]
```

アイコンの下に語が付く。各住人の幅は `EdgeOccupancy.TOP_EDGE_OCCUPANTS` が宣言し、320px に
収まるかを検査が問う (ADR-114)。

`⋯` は**動詞を先に**出し (Start / Save / Open / Context と `Help`)、選んだ動詞の対象を次の段で
出す。以前はここに 11 項目が平坦に並んでいた — 狭い画面ほど直積が効くので、モバイル側を
畳まないとデスクトップだけ整理した形になる。

- The spacer must use **`visibility:hidden`**, not `display:none`: it has to go on taking the `flex:1` room.
  The status text itself is in the info bar on this layout.

---

## Mobile Toolbar Slot Design

Six equal slots in every state; a place keeps its role (ADR-204). What each state puts in them:
`docs/code_contracts/ui_layout.md` § Mobile Toolbar Stability (the one table).

**While the requirements panel shows its contents on a narrow layout, the row is not drawn** and the panel
takes its 60px (`TOOLBAR.YIELDED` — ADR-194 D1); folded to its title row, the row is back (ADR-200 D2). An exit row (Confirm / Cancel) never yields.

---

## z-index Hierarchy

```
z:500  ── Dialogs (rename, unit conversion …)                       SCREEN_TIER.DIALOG
z:400  ── First-use hints (gesture overlay, term coach)               SCREEN_TIER.COACH
        ── Context menu
z:300  ── Whole-screen claims (Home, template gallery, Help,
          Results, Equipment)                                       SCREEN_TIER.STAGE
        ── Add menu
z:200  ── Toast notifications
        ── Header dropdowns (mode, Start / Save / Open / Context, ⋯)
        ── Pickers of the N panel, link type picker
z:150  ── Extrusion distance label
z:120  ── Document intake (desktop)
z:110  ── Guided story: Decision Card (ADR-047)
z:100  ── Header (fixed top) · Info bar (fixed bottom)
z:95   ── Mobile toolbar
z:90   ── Outliner · N Panel (sidebars and drawers), Properties tab, tour card
z:85   ── Requirements panel · value bars · guided story · Document intake (phone)
z:80   ── Backdrop of a drawer
z:50   ── Labels in the 3D view (entity names, measured lengths)
z:10   ── Gizmo, projection toggle, scene checks HUD

z:0    ── 3D canvas (Three.js renderer)
```

The order of the top three is declared in `src/view/ScreenClaim.js` (`tierZIndex`), the common tiers
in `Z` of `src/theme/tokens.js`; the rest are written where the component is.

---

## N Panel Internal Layout

```
┌─────────────────────────────────┐
│  Properties ⓘ               [▸] │  ← sticky heading, ▸ closes
├─────────────────────────────────┤
│  NAME                           │
│  [ Cube                       ] │
├─────────────────────────────────┤
│  ▾ Shape & position             │
│  Location (World, mm)           │
│  X [ 100 ]  Y [ 0 ]  Z [ 50 ]   │
│  Size (W × D × H, mm)           │
│  X [ 100 ]  Y [ 100 ] Z [ 100 ] │
│  Rotation (°)                   │
│  X [ 0 ]    Y [ 0 ]   Z [ 0 ]   │
├─────────────────────────────────┤
│  ▾ Checks                       │
├─────────────────────────────────┤
│  ▸ Relations                    │
├─────────────────────────────────┤
│  ▸ Declarations                 │  ← IFC class, mass …, description
└─────────────────────────────────┘
```

**中身は選択の種で入れ替わる (ADR-107).** 上図は `entities` 選択のときの姿。
`variables` 選択のときは同じ器に別の body が入る — 器の寸法・住所・z は変わらない
(スロットは固定、変わるのは中の文 — 原則 #15):

```
┌─────────────────────────────────┐
│  ITEM                           │
├─────────────────────────────────┤
│  SHARED VARIABLE  ───────────── │
│  v_base_footprint [mm]          │
│  セル床の設置許容ゾーン         │
│  3D: 未確定帯を表示中           │  ← 種ごとに宣言された姿 (D4)
├─────────────────────────────────┤
│  CLAIMS (2)  ────────────────── │
│  vision  [200, 350)             │
│  mech    [600, 1200)            │
├─────────────────────────────────┤
│  CONFLICT  ──────────────────── │
│  共通部分なし — gap [350, 600)  │
├─────────────────────────────────┤
│  CONSTRAINS (2)  ────────────── │
│  視野要求ゾーン                 │  ← クリックで実体の選択へ戻る
│  据付要求ゾーン                 │
└─────────────────────────────────┘
```

どの body が出るかは `NPANEL_BY_SELECTION_KIND` の宣言で決まり、未宣言の種は throw する
(`src/view/SelectionKinds.js`)。

- Location, size and rotation are typed in where the thing can be moved, sized or turned; otherwise they are read-only
- N Panel width: 200px
- Which group holds what: `src/view/PropertiesGroups.js` (ADR-192)

---

## Outliner Internal Layout

```
┌─────────────────────────────────┐
│  SCENE HIERARCHY                │
├─────────────────────────────────┤
│  □ Cube           [⋮] [○]      │  ← Solid
│  □ Cube.001       [⋮] [○]      │  ← Solid
│    ├ ⊕ Origin    [⋮] [○]      │  ← CoordinateFrame (indent 12px)
│    └ ⊕ Frame.001 [⋮] [○]      │  ← CoordinateFrame (indent 12px)
│  ⊡ Sketch.001     [⋮] [○]     │  ← Profile
│  ── Measure.001   [⋮] [○]     │  ← MeasureLine
│  ▲ Import.001     [⋮] [○]     │  ← ImportedMesh
└─────────────────────────────────┘
```

- Icon legend: the boxes above are schematic; the marks are declared in `src/view/OutlinerRowMath.js` (`ROW_MARKS`)
- Indent: CoordinateFrame indented 12px under its parent
- Row height: one line, with a mouse (`rowMetrics` in `OutlinerRowMath.js`). On touch 44px, growing when the name wraps or a badge goes to the next line (Issue #495)
- Active row: `accentSoft`

---

## Context DSL Demo Overlay (ADR-047)

| Component | Position | Dimensions |
|-----------|----------|------------|
| Context Inspector (tutorial, ADR-047) | `fixed; left:0; right:0; bottom:<EdgeOccupancy FLOOR>` | height 260px desktop / 220px mobile (280px while the mobile toolbar yields — ADR-194 D1; `floorHeight`, always the half height) — **the same container as the production floor** (ADR-106 D2) |
| Context Layer (ADR-050 — production negotiation / authoring / region ghost) | `fixed; left:0; right:0; bottom:<EdgeOccupancy FLOOR>; z:85` (full-width bottom panel, above the InfoBar) | height 260px desktop / 220px mobile, on a phone one of three heights (ADR-200): folded 45px, half **280px**, large up to y 182 (just below the view gizmo). At half and large the mobile toolbar yields its 60px to it unless the row is an exit (ADR-194 D1, `TOOLBAR.YIELDED`). All three `context.mode`s (negotiate/author/ghost) share this one container. The tab row is width-driven, not `flex:1`, and scrolls sideways when wider than the screen (ADR-194 D2) |
| Document intake (ADR-106 D3, permanent since ADR-112) | desktop `fixed; top:40px; left:<EdgeOccupancy>; bottom:<EdgeOccupancy DOCK>; z:120`; phone `fixed; left:0; bottom:<EdgeOccupancy FLOOR>; z:85` | width 420px desktop, a transient overlay that does NOT join the edge budget. On a phone a full-width bottom sheet in the requirements panel's place with its three heights (`floorHeight`); one of the two is in front (ADR-202) |
| Template Gallery (ADR-051 Phase 2 — starter-template picker) | `fixed; inset:0` centred modal over a `rgba(0,0,0,0.6)` backdrop; **z-index 300** (above all edge panels — transient, PHILOSOPHY #26) | dialog `width: min(720px, 92vw); max-height: 86vh`; category-grouped card grid `repeat(auto-fill, minmax(200px, 1fr))` |
| Grasp Search panel (ADR-057 placement — UI→DSL→BFF→grasp-search verification) | A **section inside `NPanel`**, beside the selected robot (ADR-105 D5 / ADR-106 D3). It was the `'grasp'` tab of the floor, which meant a single-owner question was routed through the room built for multi-owner ones. Rides the existing right dock, so **no new edge footprint / no `_updateGizmoOffset` term** (PHILOSOPHY #26) | weights/topN input row + Run button + status line + ranked candidate cards (boolean chips + `objectiveScores` bars + client sort + `selectedRank` highlight) |
| Parametric asset viewer (ADR-063 Phase 4) | Catalog = the **Assets group of the AddMenu**; sliders = a section inside `NPanel` (ADR-106 D3 — shaping a jig is modelling) | one slider per parameter + commit preview |
| Decision Card | `fixed; right:12px; top:56px` — top-anchored so it never covers the ghost-collapse animation or the StoryBar ✕; shown at step ④ only. The `292px` dodge is gone with the 280px slot (ADR-106 D2) | width 320px max |
| Story Bar | the head of the guided story's panel at the bottom (`StoryPanel`, #611) — no longer floating | beside the Inspector; on a phone the panel holds the Story Bar alone |
| Uncertainty ghost label | HTML overlay, projected via `SceneView.activeCamera` | z-index 50 (Three.js label tier) |

Demo colors: uncertainty amber `#d5a23a`, decision blue `#3a7bd5`, reveal ripple green `#10b981`.

**左端の占有 (ADR-105 D6):** 左端に張り付く要素は Scene checks HUD とツアーカード。占有オフセットの計算は **`src/view/EdgeOccupancy.js`** ただ 1 箇所が持ち、
両者がそれを引く — `188px` の literal を 2 箇所目に書いた瞬間が原則 #26 の違反になるので、
2 つ目の占有者が生まれる PR で literal を関数へ昇格させた。右端の所有者
(`AppController._updateGizmoOffset()`) と分かれているのは、右端が N パネル / Inspector の
**開閉で動く**のに対し左端と上端は動かないため — 所有者は端ごとに 1 つであればよく、
全端で 1 つである必要はない。

**右端の占有 (ADR-106 D2):** 右端 `right:0` の**常設は N パネル 200px ただ 1 つ**である。
かつて 3 者 (N パネル / production の場 / チュートリアル Inspector) が同じ端を要求し、
互いに知らない 3 つの回避策 — ずらす (`NPanel` の `inspectorOpen` シフト)・消す
(`ContextController` の排他 7 箇所)・被せる (場の `z:100` がギズモと投影トグルを隠す) —
が当たっていた。280px スロットの退役でその 3 つは**書く理由を失った**。
世界ギズモの占有式は `16 + 200·(nPanelVisible)` の **2 項**で、`280` の項は無い
(所有者は `AppController._updateGizmoOffset()` ただ 1 つ)。個数は
`src/FloorContainerCensus.test.js` が構文から数える。

**下端の占有 (ADR-106 D6):** 下端も共有資源であり、右端で起きたことを繰り返さないため
**器を移す前に**所有者を置いた。占有量の計算は `src/view/EdgeOccupancy.js` の
`bottomEdgeOffset({ toolbar, tier, floor, viewportHeight, keyboard })` ただ 1 箇所。下端は占有物が
**積み重なる**ので 1 つの数ではなく**段の関数**になっており、段は `BOTTOM_TIER` に
列挙して**未宣言の段では throw する** (原則 #31):

| 段 | 誰が名乗るか | 場が開いたとき | 一時のツールバー (広い画面のタッチ) |
|---|---|---|---|
| `above-infobar` | 操作ツールバー | 動かない (InfoBar は下端の基準 — 位置も高さも変えない) | — (自分自身) |
| `floor` | 場の器そのもの (production / tutorial) | 自分の高さは数えない | 下に入る (z 85 < 95) |
| `dock` | Outliner · N パネル · 文書の入口 | 場の高さだけ退く | 下に入る (z 90 < 95) |
| `operation` | 打つ数の札 (`OperationNumber`) · 寄せた先の提案 | 動かない (場に重なる — 操作のあいだ 3D を狭めない、#621) | 持ち上がる |
| `floating` | TourCard | 同上 + 余白 | 持ち上がる |
| `toast` | Toast | 同上 + 中央下の帯 (StoryBar / 場のヘッダ) の予約分 | 持ち上がる |

操作ツールバーの出方は `toolbarPresence` (`src/view/ToolbarPresence.js`) の 3 値で、
`bottomEdgeOffset` は幅ではなくこの値を受け取る。狭いレイアウトでは**常設** (どの段も持ち上がる)、
広いレイアウトでもタッチで操作の出口の列のあいだは**一時**に出る (Issue #491)。一時のときに
常設のパネルまで上下させると操作のたびに画面が揺れるので、z が下の段は下に入り、z が上の
浮遊物だけが持ち上がる (PR #500 のレビュー指摘 1)。

場は 3D を**覆わない** (`d_ref` は空間量なので隠して交渉できない)。覆うなら場ではなく
モーダルであり、それは v1 で却下済み。
See CODE_CONTRACTS §3 "Edge-Anchored Panels Must Coordinate Occupancy".

---

## Color Palette

The token column is pinned equal to `COLOR` in `src/theme/tokens.js` by the
drift test `src/theme/tokens.test.js` (ADR-065 Phase 0 — same mechanism as the
ADR-064 schema drift tests). One row = one token = one hex. Rows without a
token (`—`) are outside the token vocabulary (e.g. Three.js material presets).

**Names are roles, not values (ADR-100).** A token is named after what it
REPORTS, never after its hue — `fxGreen` could not survive its own colour
changing, `factTone` can. Adding a colour starts with "what state does this
report?"; a colour with no state to report should be neutral.

**Saturation is spent on state (ADR-100 G1).** The entity default is neutral so
that "carries colour" and "carries meaning" are the same set on screen. The
ground (backdrop, grid) is unchanged from ADR-067 — it was the FIGURE that moved
to neutral, not the ground.

**One meaning, one colour (ADR-100 G2).** `accent` is the only colour for "this
is what you are operating on". It replaced four (Outliner salmon, `accent`
blue-violet, indicator cyan, CF origin gold). The reverse rule holds too: two
meanings never share a hue, machine-checked over `STATE_TOKENS` at
`COLOR_RULES.minHueSeparationDeg`.

**Using a colour is checked too, not just declaring one (ADR-100 G3).** The old
rule — "migrate any line you touch" — was never asked at the moment of writing.
`tokens.test.js` now counts hex literals living OUTSIDE this vocabulary and
fails when that count goes up. Colours that carry DATA meaning (link types,
personas, node types, IFC classes) are declared out of scope in
`src/theme/semantic.js` and excluded from that count by name.

| Usage | Token | Color |
|-------|-------|-------|
| Background (header, panels) | `surface` | `#242424` |
| Background (recessed) | `surfaceSunken` | `#2b2b2b` |
| Background (buttons, raised) | `surfaceRaised` | `#383838` |
| Border | `border` | `#4a4a4a` |
| Text (primary) | `textPrimary` | `#e0e0e0` |
| Text (secondary — lifted from `#888888` for WCAG AA, ADR-100) | `textSecondary` | `#9a9a9a` |
| Scene backdrop, radial centre — the lit work cell (ADR-166 M2) / flat pre-stage | `backdropCenter` | `#232833` |
| Scene backdrop, radial edge (ADR-166 M2) | `backdropEdge` | `#0b0d12` |
| Ground grid, major lines (graphite — ADR-166 M2) | `gridMajor` | `#4a505e` |
| Ground grid, minor lines (graphite — ADR-166 M2) | `gridMinor` | `#2a2e38` |
| **Entity default body — neutral, no state to report (ADR-100 G1)** | `entityDefault` | `#b9bcc0` |
| **Selection / active / focus — the only colour for it (ADR-100 G2)** | `accent` | `#ff7d2e` |
| Selected-row ground (same meaning, lower strength) | `accentSoft` | `#4a2c18` |
| Feedback — a result is settled (ADR-062, was `fxGreen`) | `factTone` | `#22c55e` |
| Feedback — seed / example / take care (ADR-058, was `fxAmber`) | `cautionTone` | `#d9b23c` |
| Feedback — a decision landed (ADR-047/065, was `fxBlue`) | `infoTone` | `#3a7bd5` |
| Reveal ripple — something came into view (ADR-047, was `fxReveal`) | `revealTone` | `#0dbd97` |
| Snap lock — a constraint engaged (ADR-065 Phase 2, was `fxSnap` orange) | `snapTone` | `#a86ceb` |
| Destructive (Delete, was `danger`) | `dangerTone` | `#c04040` |
| Confirmed (Confirm, was `success`) | `successTone` | `#3a7a3a` |
| Measure line (was `#f5a623` declared / `#f9a825` drawn — one meaning, two sources) | `measure` | `#1fb6d6` |
| CoordinateFrame axis X (ROS REP-103 — never re-tuned here) | `axisX` | `#e05252` |
| CoordinateFrame axis Y (ROS REP-103) | `axisY` | `#52e052` |
| CoordinateFrame axis Z (ROS REP-103) | `axisZ` | `#5252e0` |
| The one stage light — light pool / rim light, atmosphere, not state (ADR-166 M2) | `stageLight` | `#ffe6c7` |
| 3D face highlight | — | Yellow (Three.js material) |

### Why `snapTone` and `measure` moved hue

`accent` is orange, and the wheel around 20–40° was already crowded: snap
(`#ff9800`, 36°), measure (`#f9a825`, 38°) and caution (`#d5a23a`, 40°) all sat
within 16° of it. "One hue, one meaning" is a rule, so something had to move.
Danger keeps red and caution keeps yellow (both culturally locked); snap and
measure have no such anchor, so they moved — measure to cyan, which is the
conventional CAD dimension colour and which the retired indicator cyan vacated.

Today's tightest pair is `successTone` ↔ `factTone` at ~22°, against a 20°
budget. A new state colour must find ~20° of clear wheel or displace an existing
meaning; that cost is deliberate.

---

## Animations & Transitions

Durations are tokenised in `src/theme/tokens.js` `DURATION` (ADR-065 Phase 0).
All transient 3D effects run through `MotionGovernor` (budget 8, reduced-motion
→ static held cue — ADR-065 Phase 1).

| Element | Animation | Duration |
|---------|-----------|----------|
| Drawer slide in/out | `transform: translateX()`, in on `land`, out on `exit` / none when reduced | 200ms (`drawer`) |
| Dropdown / menu open | `eaPopoverEnter` scale-fade from the trigger, rows one after another (`eaChromeEnter`) / none when reduced (ADR-080 Phase 1) | 150ms (`popoverEnter`), 24ms per row (`menuStagger`) |
| Toast appear | `eaChromeEnter` slide-fade / in place when reduced (ADR-065 Phase 3) | 150ms (`toastIn`) |
| Toast disappear | after 3000ms (7000ms when it carries an action): `opacity: 1 → 0` | 300ms (`toastOut`) |
| Button hover (header chrome) | `background`/`border` brighten + 1px lift (`tierAMotion`); colour only when reduced | 150ms (`hover`) |
| Button press (chrome, Tier A) | scale 0.94 down / spring back (`EASING.spring`); none when reduced | 90ms down (`press`), 260ms back (`pressRelease`) |
| Active tool glow (mobile toolbar) | `eaBreatheGlow` breathing box-shadow / static midpoint glow when reduced | 2600ms loop (`breathe`) |
| Locked control (disabled-as-quest, ADR-065 rule 5) | static: dashed border + `cursor:help`; tap prints the gate reason as a toast | — |
| Info-bar hints swap (mode change) | `eaChromeEnter` slide-fade of the new hint set / in place when reduced | 180ms (`chromeEnter`) |
| Proof-feedback landing flash (DOM, ADR-062) | keyframe fade / static tint when reduced | 700ms (`flash`) |
| "Something arrived here" ripple (3D, guided story) | wireframe sphere expand 1×→4× + fade (a new link is drawn by `LinkBindEffect` since ADR-166 M4b) | 600ms (`ripple`) |
| Lifecycle voxel — materialize (3D, ADR-065 Phase 2 volume revision; ADR-166 M5) | every shape (a cuboid included — ADR-166 M5b retired its outline construction) is cut into its own surface cells (`ShapeVoxelMath.voxelCells`) and each cell flies to ITS place, lands square, lights toward the stage light and melts into the surface — nothing gathers at a point (`factTone`); every cell held in place at half size when reduced | 640ms (`voxelMaterialize`) |
| Lifecycle voxel — dissolve (3D, ADR-166 M5) | the entity breaks into its own surface cells where it stands, which fly off their faces on `land`, tumble and leave on `exit` in a wave from the centre (`infoTone`); every cell held in place when reduced. Pose ops (Move / Rotate / Face Extrude + their undo/redo) render NOTHING — silent by the volume design | 860ms (`voxelDissolve`) |
| Celebration burst (DOM, ADR-065 Phase 4) | `eaCelebrateBanner` pop + `eaCelebrateParticleFly` / `eaCelebrateParticleFade` radial fan / static glowing banner, no particles when reduced | 1600ms (`celebration`) |
| Celebration field (3D, ADR-065 Phase 4) | InstancedMesh radial particle burst (`particleFrame` curve) / frozen mid-burst cue when reduced | 1600ms (`celebration`) |
| Grasp three-beat reveal (3D, ADR-065 Phase 5) | committed select: approach slide → finger close → neutral→score colour flood + caption (`revealFrame`); hover previews and reduced motion jump to the final stage | 900ms total (`REVEAL_TIMELINE` 400/240/260) |
| Region-conflict resolve (3D, ADR-065 Phase 5) | old gap band recolours red→green then dissolves (`resolveFrame`, `RegionResolveEffect` via MotionGovernor); the rebuilt settled state renders instantly underneath / static settled-green cue when reduced | 700ms (`regionResolve`) |
| Uncertainty band collapse (3D, ADR-047 + ADR-065 Phase 5) | band condenses onto the nominal while the two extreme wireframes converge onto it; reduced motion snaps immediately and holds a static shell (onSnapped fires at once) | 800ms + 250ms fade (view constants) |
| Onboarding tour card entry (ADR-065 Phase 6) | `eaChromeEnter` slide-fade keyed per quest advance / in place when reduced; the "+ Add" anchor pulse reuses `eaBreatheGlow` (static midpoint glow when reduced) | 180ms (`chromeEnter`) / 2600ms loop (`breathe`) |
| Map annotation entry (3D, ADR-093) | every new annotation pops in on `easeOutBack` scale × `easeOutCubic` opacity (re-armed on the undo of a soft delete) / in place when reduced | 280ms (`ENTRY_POP`) |
| Map Hub ping (3D, Tier A, ADR-093) | a train of 2 rings, `easeOutCubic` radius against a `(1-p)³` alpha tail (brightest while small), over a two-frequency core/halo breathe. **Phase per entity** (`phaseFor(entityId)`) so no two Hubs ping together / one parked ring when reduced | 2600ms loop (`HUB_PING_PERIOD`), 700ms when tact-violated |
| Map Anchor datum (3D, Tier A, ADR-093 / ADR-166 M3) | crosshair over a tight spot of light on the floor; a long HOLD then a short overshoot re-seat (stillness is the assertion) / still crosshair when reduced | 4200ms loop (`ANCHOR_PERIOD`), 1000ms when tolerance-violated |
| Map Route flow (3D, Tier A, ADR-093) | 5 comet heads + 3 tapering trail beads each, ONE InstancedMesh, additive; bounded positional wobble (never speed offsets — those integrate and bunch) / beads parked at spawn offsets when reduced | continuous (0.20 length/s) |
| Map Boundary light wall (3D, Tier A, ADR-093 / ADR-166 M3) | a light curtain standing on the wall, with a crest travelling along it; replaces ADR-031 §8's deliberate stillness / uniform mid intensity when reduced | 5200ms sweep + 0.30 units/s dash march |
| Map Zone area (3D, Tier A/D, ADR-093) | light on the floor (an edge band and a light curtain) that breathes on `breathe()` (0.16–0.46, seamless sin²) + 2 rim rings on `easeOutCubic` radius, all on the entity's own phase / light held mid-band + one held rim when reduced | 6400ms fill loop, 3000ms rim loop |

---

## Related Documents

- `docs/SCREEN_DESIGN.md` — per-screen information architecture
- `docs/STATE_TRANSITIONS.md` — state transitions
- `docs/adr/ADR-023-mobile-input-model.md` — mobile input model
- `docs/adr/ADR-024-mobile-toolbar-architecture.md` — mobile toolbar architecture
- `docs/code_contracts/ui_layout.md` — UI layout coding rules
