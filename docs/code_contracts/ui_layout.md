# Mental Model: UI & Layout Adaptability

Detail file for `docs/CODE_CONTRACTS.md` Section 3.

---

## Mobile Toolbar Stability

- **Principle**: Mobile UI elements must maintain consistent layout dimensions and button placements to prevent misclicks caused by layout shifts during state changes.
- **Concrete Rule**: Each mode shows a fixed number of slots. Object mode uses **5 slots** (widest); Edit 3D uses **4 slots**. Within a mode, use `disabled: true` for temporarily unavailable actions. Pad with `{ spacer: true }` invisible placeholders so the slot count stays constant and the toolbar width never changes.

| Mode | Slot 1 | Slot 2 | Slot 3 | Slot 4 | Slot 5 |
|------|--------|--------|--------|--------|--------|
| Object (generic / no selection) | Add | Grab | Edit | Delete | Stack |
| Object (Solid selected) | Add | **Grab** | Edit | Delete | Rotate |
| Object (CoordinateFrame selected) | Add Frame | **Move** | *(spacer)* | Delete | Rotate |
| Edit 2D sketch | <- Object | *(spacer)* | *(spacer)* | Extrude | — |
| Edit 2D extrude | Cancel | *(spacer)* | *(spacer)* | Confirm | — |
| Edit 3D | <- Object | Vertex | Edge | Face | — |
| Grab active | Cancel | Stack | *(spacer)* | Confirm | — |
| Rotate active | Cancel | *(spacer)* | *(spacer)* | Confirm | — |

**Semantic slot rule (transient operation bars)**: Slot 1 is always Cancel/Back (retreat). Slot 4 is always Confirm (advance). Slots 2–3 are contextual tools. This fixed semantic mapping enables muscle memory — users always tap the same corner to abandon or commit an operation, regardless of what operation is active.

### Why sequential (pack-left) mapping is forbidden

3D modelling operations demand high visual attention on the canvas preview. When a user's eyes are tracking a grab position or rotation angle, they cannot afford to scan the toolbar to locate Cancel or Confirm. If those buttons shift position because a different operation has one fewer contextual tool, every operation becomes a visual search task.

The forbidden anti-pattern is **sequential mapping**: filling slots left-to-right with only the available buttons, so the slot count drops when fewer actions are relevant. This makes Cancel appear at index 0 in Measure mode but at index 2 in Rotate mode — breaking muscle memory silently.

The correct pattern is **semantic mapping**: slot semantics are fixed for the entire category of transient operation bars, regardless of how many contextual tools the current operation needs. Missing actions become spacers, never position shifts.

### Transient operation bar — 4-slot layout contract

All states that interrupt Object mode (Grab, Rotate, Edit-extrude, Edit-sketch, Measure, Frame-placement, Map) use a **4-slot bar**. The semantic assignment is:

| Index | Role | Visual treatment |
|-------|------|-----------------|
| **0** (leftmost) | **Cancel / Back** — always retreat | `danger: true` |
| **1** | Contextual tool A | `active` reflects toggle state |
| **2** | Contextual tool B | `active` reflects toggle state |
| **3** (rightmost) | **Confirm / Advance** — always commit | default style |

When no contextual tool is needed, use `{ spacer: true }` at slots 1 and/or 2. Never omit the slot — omission causes index shift.

```js
// ❌ forbidden — Cancel moves from index 0 to index 1 when a contextual tool is absent
this._uiView.setMobileToolbar([
  { icon: ICONS.confirm, label: 'Confirm', onClick: () => this._confirm() },
  { icon: ICONS.cancel,  label: 'Cancel',  onClick: () => this._cancel(), danger: true },
])

// ✓ correct — semantic positions are fixed; absent tools become spacers
this._uiView.setMobileToolbar([
  { icon: ICONS.cancel,  label: 'Cancel',  onClick: () => this._cancel(), danger: true }, // [0] always
  { spacer: true },                                                                         // [1] unused
  { spacer: true },                                                                         // [2] unused
  { icon: ICONS.confirm, label: 'Confirm', onClick: () => this._confirm() },               // [3] always
])
```

Object mode is a **5-slot home state** with different semantics (Add / Grab / Edit / Delete / Rotate-or-Stack) — it does not follow the 4-slot transient rule. ADR-042 defines the target unified 4-slot design (`[ Deselect | Grab | Rotate | Add [Context] ]`) to be adopted in a future implementation pass.

`{ spacer: true }` renders as a `visibility: hidden` div of identical dimensions. It occupies layout space without being tappable.

Grab and Edit are disabled for `ImportedMesh`. Edit and Stack are also disabled for `CoordinateFrame` (CF has its own toolbar). Delete remains enabled for all object types. Dup was removed from the toolbar to make room for Grab; it remains available via the long-press context menu. All Object-mode slots maintain consistent disabled states so slot positions never shift.

**Origin CF disabled actions**: Move, Delete, and Rotate are disabled for the Origin CF (`name === 'Origin'`) since it is rigidly fixed to its parent Solid's centroid. Only Add Frame remains enabled. ADR-042 §2 defines the planned locked-state visual treatment (🔒 icon + toast) to replace the current silent `disabled` state.

**CoordinateFrame exception**: when a CoordinateFrame is selected the entire toolbar switches to a specialised 5-slot layout `[Add Frame | Move | spacer | Delete | Rotate]`. Slot 2 (Move/Grab) and slot 5 (Rotate) intentionally mirror the Solid toolbar positions so that the muscle memory for "tap slot 2 to move, tap slot 5 to rotate" carries across both entity types. Add Frame (slot 1) is **always enabled** — even for the auto-managed Origin CF, adding a child CF is valid per ADR-037.

**Axis sub-bar during Grab / Rotate** (planned, ADR-042): a floating axis selector bar will appear above the main toolbar during Grab/Rotate: `[ X | Y | Z ]` for Rotate, `[ X | Y | Z | XY-plane ]` for Grab. The last-used axis is remembered. This supersedes the 5-slot Grab bar expansion planned in ADR-024 §Future; the transient bar will remain 4 slots.

The Object-mode Stack button pre-sets `_grab.stackMode` before a grab gesture. `_startGrab()` does not reset `stackMode`, so the pre-set is respected. `_confirmGrab()` and `_cancelGrab()` reset it to `false` when the grab ends.

Face extrude on mobile is a gesture-only operation (tap face -> drag -> release = confirm). No Extrude button is shown in Edit 3D.

**Consolidated update (2026-07-02, migrated from the CODE_CONTRACTS.md index row — where this overlaps the text above, this is newer):**

Fixed slot counts per mode; use `disabled` + `{spacer: true}` to prevent layout shifts. Object mode (5 slots): `[Add | Grab | Edit | Delete | Rotate-or-Stack]`. Solid selected: slot 5 = Rotate. CF selected: `[Add Frame | Move | spacer | Delete | Rotate]` — slots 2 (Move) and 5 (Rotate) intentionally mirror Solid positions for cross-entity muscle memory; Add Frame is always enabled even for Origin CF. Dup removed from toolbar; remains in long-press context menu. Semantic slot rule for transient operation bars: slot 1 = Cancel/Back, slot 4 = Confirm — fixed regardless of which operation is active.

## Mobile Touch Gesture Model (2026-03-28, updated Phase 2)

- **Principle**: On mobile, the primary navigation gesture (one-finger drag) must always orbit the camera. Intercepting it for object dragging makes navigation unreliable and forces two-step flows to do basic panning.
- **Concrete Rule**: Touch (`e.pointerType === 'touch'`) in Object mode:
  - **Quick tap on object** -> selection (unchanged).
  - **One-finger drag anywhere** -> orbit via OrbitControls (no `_objDragging`, no rect selection).
  - **Long press >= 400 ms, < 8 px movement on a *selected* object** -> `_showLongPressContextMenu()` with options Grab / Duplicate / Delete / Rename. Timer stored in `_longPress.{ timer, pointerId, startX, startY }`. Cancelled in `_onPointerMove` (threshold exceeded) or `_onPointerUp` (quick release).
  - **Touch on empty space** -> orbit (no rect selection started).
  - Rect selection and `_objDragging` are mouse-only paths.
- **OrbitControls config**: `touches.ONE` must be `THREE.TOUCH.ROTATE` (not `null`). AppController returns early for touch so OrbitControls gets all single-finger events.

```js
// _longPress timer pattern (Object mode, touch hit):
if (e.pointerType === 'touch') {
  if (this._objSelected && this._selectedIds.has(obj.id)) {
    this._longPress.timer = setTimeout(() => {
      this._showLongPressContextMenu(startX, startY, obj)
    }, 400)
  }
  return  // no drag setup
}
```

## Long-Press Context Menu

- **Principle**: A single long-press action (previously direct Grab) is too opaque for first-time users. Presenting a small action popup provides discovery and reduces misfire risk.
- **Concrete Rule**: one list, `ContextMenuHandler._itemsFor(obj)`, for the 3D view and the left panel's rows (Issue #495). It lists only what works on the entity; `_noteFor(obj)` says why a usual entry is missing. An entry that answers with nothing is a defect: `Duplicate` was offered on frames and did nothing.
- Whether a frame may change parent is asked in one place, `reparentBlockedReason` — by a drag, by the N panel's dropdown and by the menu. A frame that is the source of a fixed link is refused: the new parent would not move it, and the left panel would nest the new parent's object under the link's target.
- `UIView.showContextMenu` is dismissed on any outside `pointerdown` via a one-shot handler. `UIView.hideContextMenu()` is safe to call multiple times.
- `UIView.showRenameDialog(currentName, callback)` renders an inline modal (not `window.prompt`) with an auto-focused input, OK/Cancel buttons, and Enter/Escape keyboard support.

## Measure Point Placement (Mobile: Hold-to-Snap, Release-to-Confirm)

- **Principle**: On touch devices, placement of a single point requires the user to see snap feedback before committing. A tap-and-release offers no time to adjust; hold-and-release does.
- **Concrete Rule**: Measure point confirmation happens in `_onPointerUp`, not `_onPointerDown`. On `pointerdown`, set `_measure.pressing = true` and `_activeDragPointerId`. On `pointerup`, if `_measure.pressing && _activeDragPointerId === e.pointerId`, call `_confirmMeasurePoint()`. During the hold, `_onPointerMove` continues updating snap candidates so the user sees live snap feedback. `_cancelMeasure()` also resets `pressing = false`.

## Stack Mode (Grab)

- **Principle**: When stacking objects, the Z position should be determined by what is physically below the grabbed object, not by cursor height.
- **Concrete Rule**: Stack mode is toggled with **S** during grab (or the Stack toolbar button on mobile). When active, `_applyStackSnap()` runs after the normal movement each frame — both during `_grab.active` (G-key path) **and** during `_objDragging` (touch-drag path). It casts downward rays (`(0,0,-1)`) from **Z=10000** (not from the object's current bottom) from the 4 bottom-face corners + centroid, and finds the highest surface among non-grabbed objects. `zOffset = highestHitZ - gZMin`; if `|zOffset| >= 0.001`, all selected objects' vertex Z is shifted by `zOffset` so the bottom face rests exactly on that surface. The `_grab.stacking` flag tracks whether a snap surface was found this frame.
- **Why ray origin must be HIGH_Z**: casting from `gZMin + epsilon` misses surfaces whose top face is *above* the grabbed object's current bottom (e.g. target is taller than where we're dragging from). Starting from Z=10000 ensures the ray finds the topmost surface at (x,y) regardless of current object height.
- **Why _objDragging path**: on desktop, mouse-dragging an object uses `_objDragging`, not `_grab.active`. Stack snap must be called in both paths. Note: touch no longer uses `_objDragging` (2026-03-28 — single-finger touch orbits; Grab via long-press uses `_grab.active`). The `_objDragging` path therefore only fires on desktop mouse drag.

## Viewport-Aware Z-Index and Positioning

- **Principle**: Floating UI elements must dynamically adjust their spatial positioning to avoid colliding with or being hidden behind device-specific layouts (like mobile toolbars).
- **Concrete Rule**: The mobile floating toolbar's top edge is at **86px** from the bottom (`bottom: 26px` + `height: 60px`). `showToast()` must check `_isMobile()` and set `bottom: 96px` (instead of the desktop `64px`) so it appears above the toolbar. If the toolbar height or position changes, update both the toolbar CSS and this constant together.

```js
const bottomPx = this._isMobile() ? '96px' : '64px'
```

On the narrow layout, status text is shown in the info bar (`InfoBar.jsx`) instead of the header, because the narrow header has no room for it. **It must stay drawn there**: the React bar once dropped it, and a phone could read neither the angle of a Rotate nor how to end it (Issue #490). Which *hints* the bar shows is a different question — the input, not the width: keys for a fine pointer (`getInfoText`), gestures for touch (`getTouchInfoText`).

**Mobile canvas status pill removed (2026-06-18)**: the React `CanvasStatusPill` (a rounded pill floating over the 3-D canvas at `bottom:96px`) was deleted. It frequently rendered an *empty rounded-rectangle background* because `setStatus('')` produced `[{ text: '' }]` (a non-empty array → the pill rendered with no text). Mobile status now lives only in the footer info bar; the desktop `HeaderStatus` (no background box) is unchanged. `setStatus('')` now yields `[]` so an empty status renders nothing on either surface. Do not reintroduce a canvas-overlay status pill — the empty-background artifact is the reason it was removed.

**Mobile header right-alignment**: `_headerStatusEl` uses `visibility: hidden` (not `display: none`) on mobile so it still acts as a `flex: 1` spacer, pushing the right-side buttons (⋯ and N) to the far right without needing `marginLeft: auto` on any individual button.

**Export/Import on mobile**: `_exportJsonBtn` and `_importJsonBtn` are hidden on mobile. They are replaced by `_moreMenuBtn` (⋯), a single overflow button that opens a dropdown containing Export and Import. This keeps the header width within the mobile viewport. The ⋯ button is inserted into the flex header before `_nToggleBtn`, giving the order: `⋯ | N` at the right edge.

**Map button text on mobile**: The Map button shows icon + "Map" label on desktop. On mobile the label is hidden (`display:none` on the `<span>`) and the padding is tightened to `4px`. Without this, the minimum content width of all header items exceeds 375px (a common phone width) by ~9px, causing the N-panel icon to be clipped by the viewport edge. `_applyMobileLayout` toggles both the span visibility and the padding. The header also has `overflow: hidden` so any future content addition cannot push icons off-screen.

**Mode dropdown must be appended to body**: `_modeDropdownEl` uses `position: fixed` and is appended to `document.body`, NOT to the `_modeSelectorEl` inside the header. The header has `overflow: hidden`, which clips absolutely-positioned children that extend below the header boundary. The dropdown's `top`/`left` are set dynamically via `getBoundingClientRect()` on the button each time it opens. The outside-click handler must check both `_modeSelectorEl` and `_modeDropdownEl` since they are now separate DOM subtrees.

## Pointer-Anchored Popovers Clamp Themselves Into the Viewport

- **Principle**: a popover that opens AT the pointer (`AddMenu`, `ContextMenu`, `LinkTypePicker`) decides its own reachability: its height and the pointer's position together determine whether the last item can be clicked. Anchoring blindly to `(x, y)` puts items off-screen for pointers near an edge — they are in the DOM, they pass `toBeVisible()`, and they cannot be clicked. "It exists" is not "it is reachable" (PHILOSOPHY #16 / #11).
- **Concrete rule**: clamp horizontally (`Math.max(gap, Math.min(x, W − width))`), and vertically either clamp (`LinkTypePicker`) or anchor to the opposite edge when the pointer is past the midpoint and cap the height with `overflowY: auto` (`AddMenu`, whose length is data-driven). Flip the CSS transform origin with the anchor so the grow-from-the-click-point motion still points at the click.
- **Bug history (2026-08-02, ADR-106 D3)**: `AddMenu` gained the Assets group (5 catalog entries moved out of the floor) and, with the pointer in the lower half of the viewport, the new group fell off the bottom. `ContextMenu` and `LinkTypePicker` had clamped for years — **two of three popovers already implemented the rule and nowhere was it written down**, so the one that did not was invisible to anyone reading the ones that did (PHILOSOPHY #31's shape). Caught by the smoke E2E (`element is outside of the viewport`), which is where this is asked: the interaction of z-index, layout and pointer position is not statically visible.
- **A menu a held finger opens stays clear of that finger, and lifting it chooses nothing.** Clamping into the viewport is not enough: near mid-screen on a 375×667 phone `ContextMenu` fitted on neither side of the press, was pushed back over the finger, and the lift pressed "Grab" — Rename and Delete could not be reached. `menuPlacement` therefore takes the side with more room and scrolls there; it never covers the press. Apart from where it is, `ContextMenu` ignores a click whose press did not begin in the menu (a click with `detail` 0, from the keyboard or a screen reader, counts). Asked at `src/view/MenuPlacement.test.js` and `e2e/context-menu-phone.spec.js` (3D view and left-panel rows).
- **Corollary**: relocating a feature asks about the CAPACITY of its new address, not only its meaning. ADR-106 chose `+ Add` as the Assets group's home on responsibility grounds and that choice stands — the container simply had to grow a rule it never had.

## A Reason Wraps Inside the Viewport — Never `nowrap` on Text of Unbounded Length (ADR-157 D8)

- **Principle**: a reason is only a reason if all of it can be read (PHILOSOPHY #11). Gate reasons, error messages and toasts carry refs, field paths and enumerations — long tokens with few natural break points — so their length is unbounded by construction.
- **Concrete rule**: a fixed-position text surface spans the viewport minus a 16px gutter (`left:16px; right:16px`) and centres its content INSIDE that span; the text itself uses `white-space: normal` + `overflow-wrap: anywhere`. Never centre a box as wide as its text with `left:50%; translateX(-50%)` while forbidding the wrap. A panel sets `overflow-wrap: anywhere` once at its root (the property inherits) instead of on each reason line.
- **Bug history (2026-09-30, ADR-157)**: the toast stack was `left:50%` + `translateX(-50%)` and each toast `whiteSpace:'nowrap'`. On a 320–390px phone the lift gate's reason (`The object "…": lift.along must be one of reverseApproach / worldUp`) started at x = −255px and was cut on both sides. The owner reported it as "エラーとかのテキスト表記がスマホだと画面はみ出て見切れる". It had been true for every long toast; the short ones hid it.
- **Where it is asked**: `e2e/mobile-reach.spec.js` → `reasons fit on a phone` measures the toast's bounding box at the narrowest supported width (inside the 16px gutter, and taller than one line). Reverting the fix fails it (`x = −255`).

---

## Edge-Anchored Panels Must Coordinate Occupancy

- **Principle**: A `position: fixed` element anchored to a screen edge implicitly claims that edge. Any other element anchored to the same edge must either own a higher z-index *and* be transient (drawer, dropdown), or offset itself past the occupant. Layering two persistent opaque panels on the same edge silently hides the lower one (PHILOSOPHY #26).
- **Concrete Rules** (desktop):
  - **Left edge**: the Outliner (180px, z:90, opaque, always visible) owns `left:0`. `LinkNetworkView` (`setMobile(false)`) and the Map Mode toolbar (`MapToolbar.jsx`) sit beside it at `left:188px`; on mobile the Outliner is a drawer, so `left:8px` is free.
  - **Left-edge column is also shared vertically**: the Link Network panel grows *upward* from `bottom:34px` while the Map toolbar (`top:50%`, ~259px tall → lower edge ≈490px on a 720px viewport) hangs into the same `left:188px` column. The panel's SVG height is therefore capped at `MAX_PANEL_H = 160` (ADR-048 §2.3); the 192px candidate overlapped the toolbar by 23.5px. The legend strip (`LEGEND_H = 14`, ADR-094) lives INSIDE that height — the graph area is `svgH − LEGEND_H`, so adding the legend cost rows, not clearance. Since the ADR-094 fusion dropped the common scene from 3 rows to 2, the panel now usually sits at `MIN_PANEL_H = 152` and reaches the cap only on real CF-under-CF depth. Raising the cap requires re-measuring both elements together (Playwright, 1280×720, Map mode + links present).
  - **Bottom edge (ADR-106 D6)**: the InfoBar (26px, z:100) owns `bottom:0` and **never moves** — the floor opens *above* it (PHILOSOPHY #15: the key hints must not change position when the floor opens). Everything else at that edge derives its `bottom` from **one owner**, `bottomEdgeOffset({ isMobile, tier, floorOpen })` in `src/view/EdgeOccupancy.js`. Never write a `bottom` literal on a bottom-anchored fixed element. The bottom edge differs from the right edge in that occupants **stack** (InfoBar → mobile toolbar → floor → floating), so the occupancy is a function of a **tier**, and the tier table `BOTTOM_TIER` **throws on an undeclared tier** (PHILOSOPHY #31 — a fall-through would silently place an unconsidered occupant on the InfoBar and hide it the day the floor opens). Declared tiers: `above-infobar` (mobile toolbar) / `floor` (the floor container itself) / `dock` (Outliner, N panel, document intake) / `floating` (LinkNetworkView, StoryBar, TourCard) / `toast`.
  - **Bottom-left corner (Issue #479)**: a tier says what an occupant sits on along the whole edge, not the order of two occupants of the *same corner*. LinkNetworkView and TourCard both claimed `leftEdgeOffset` × `floating` and covered each other once a layout with links was loaded. The corner's order is declared in `LEFT_CORNER_STACK` (`link-network` below — a persistent scene panel; `tour-card` above — a transient hint), and `leftCornerBottom({ occupant, toolbar, floorOpen, heights })` stacks an occupant on the **on-screen heights** of those below it. The panel reports its height through a `ResizeObserver` (0 while `display:none`) to `AppController`, which writes `uiStore.linkNetworkHeight`; an undeclared occupant, or a missing height for one below, throws (PHILOSOPHY #31). Asked at `e2e/tour-follows-scene.spec.js` (the two bounding boxes do not intersect after loading the Single-arm layout).
  - **Right edge (ADR-106 D2)**: the **only** permanent occupant is the N panel (200px). The 280px slot the tutorial Inspector and the production floor both wanted is retired — both moved to the bottom. The world gizmo offset is owned **solely** by `AppController._updateGizmoOffset()` and is now `16 + 200·nPanel` (**two terms**); never call `GizmoView.setRightOffset()` from individual toggle handlers. `src/FloorContainerCensus.test.js` counts the right-edge occupants and the terms of that sum from the syntax, so a second occupant fails the build rather than being discovered visually.
  - **A container never resolves an edge collision by shifting, deleting, or covering another occupant.** Those three were the workarounds ADR-106 removed — written independently, unaware of each other, so fixing any one of them produced a *green* build with the other two alive. If a new panel cannot state its tier, add a tier to the owner; do not patch at the call site.
  - **Full-screen overlays**: the Context demo hides the Link Network panel because it would spoil the staged step-⑤ link reveal — that is **choreography**, and it is the only surviving reason. (The "and the StoryBar sweeps across it" half of the old justification was an address collision, and ADR-106 D6 removed it: the StoryBar and the panel both read the bottom-edge owner now.) `ContextDemoController` calls `LinkNetworkView.setForceHidden(true)` on `_start()` and `false` on `exit()`; `_applyVisibility()` is the sole writer of **both** display styles — the panel's (`forceHidden` × `hasContent`) and the SVG canvas's (`collapsed`) — so the two orthogonal axes cannot drift apart (PHILOSOPHY #4; `_toggleCollapse()` owns the axis, never the pixel).
- **Bug history (2026-06-12)**: the Link Network panel rendered fully behind the Outliner (z:50 < 90, same `left:8px`); the Map Mode toolbar floated on top of the Outliner rows (`left:8px`, z:150); the N panel and world gizmo rendered behind the Context DSL demo inspector. All were silent overlaps — no error, the element simply "disappeared" or blocked another.
- **Bug history (2026-08-02, ADR-106)**: opening the production floor hid the world gizmo and the projection toggle. The gizmo occupies `right:[16,112]`, which is strictly inside the floor's `[0,280]`, and the floor carried `z:100` — so this was not a bug anyone wrote, it was the *third* workaround for the right edge being over-subscribed. Two more findings came out of the census that closed it: the toast stack carried `bottom:96px` as a literal **identical on mobile**, where the toolbar alone eats 86px; and `TourCard` cited PHILOSOPHY #26 in a comment while writing `left:192` and `bottom:38` as literals. A comment is not a computation — the two drift, and only the comment claims otherwise.

---

## Three.js Canvas Must Mount in #canvas-container

> Migrated verbatim from the CODE_CONTRACTS.md index row (2026-07-02); the index now carries a summary.

`SceneView` appends `renderer.domElement` to `document.getElementById('canvas-container')` (fallback: `document.body`). Never append directly to `document.body` — the implicit stacking order is fragile when a React overlay exists. Explicit z-index contract: `#canvas-container` (z-index:0) → GizmoView canvas (z-index:10, `position:fixed`) → `#react-ui-root` (z-index:100). Adding React UI layers without this container caused a black-screen regression after Phase 5.

**Body-mounted layers stack on a declared `Z` tier (2026-10-31).** `#react-ui-root` is `position:fixed; z-index:100`, so it is its own stacking context — a React panel's inner z never competes with the 3D labels. An element appended straight to `document.body` has no such shelter: it competes with `EntityLabel` (`Z.sceneLabel`) directly, and on a tie the later DOM node wins. Such an element writes its tier as a token (`String(Z.edgePanel)` for an edge panel, which the token table puts above `Z.sceneLabel`), never a literal number. **Bug history:** the LINK NETWORK panel wrote `'50'` — the same number as `Z.sceneLabel` — so any label projected under the panel printed across the tree (seen while checking ADR-168 S3: `tcp` over the panel). **Asked at:** `src/view/BodyMountStacking.test.js` — the population is derived (files that call `document.body.appendChild(`) and each declares its tier or why it paints no layer.

---

## CF Label getBoundingClientRect Cache

> Migrated verbatim from the CODE_CONTRACTS.md index row (2026-07-02); the index now carries a summary.

`CoordinateFrameView.updateLabelPosition()` caches the result of `canvas.getBoundingClientRect()` (keyed on `clientWidth`/`clientHeight`) and reuses it across frames. Calling `getBoundingClientRect()` every frame on mobile returns slightly varying values during viewport-resize animations (address-bar show/hide), which pushes the rounded pixel position across a 0.5-pixel boundary on alternate frames and causes visible jitter. The cache is invalidated whenever canvas dimensions change (i.e., on window resize). Additionally, the transform is only written to the DOM when the rounded position changes, preventing GPU recomposition on static scenes.

---

## Mobile Header Overflow

> Migrated verbatim from the CODE_CONTRACTS.md index row (2026-07-02); the index now carries a summary.

Export/Import hidden on mobile; replaced by `_moreMenuBtn` (⋯) dropdown. `_headerStatusEl` uses `visibility:hidden` (not `display:none`) to remain a flex:1 spacer. Map button hides its `<span>` text label on mobile (padding tightened to `4px`) — without this the N-panel icon is clipped on 375px viewports. Header has `overflow:hidden`. Mode dropdown (`_modeDropdownEl`) is appended to `document.body` with `position:fixed` and positioned via `getBoundingClientRect()` — if placed inside the header it gets clipped by `overflow:hidden`

> **この節の "Map button …" の一文は、ADR-114 が置き換えた形の記録である。** Map ボタンは
> ADR-103 で退役し、**パッチと一緒に予算の担い手も消えた**。以下が現行の規則。


## The Top Edge Has a WIDTH Budget, and It Is Declared (ADR-114 D1)

**原則:** 画面端は共有資源であり (原則 #26)、上端は**高さだけでなく幅**も資源である。
ヘッダは `overflow:hidden` を持つので、住人の合計幅がビューポートを超えた分は
**右端の入口から無言で消える** (原則 #11 の最悪形 — DOM に在るので検査も census も緑)。

**具体的な規則:**

- 上端に住人を足す・寸法を変えるときは、`src/view/EdgeOccupancy.js` の
  `TOP_EDGE_OCCUPANTS` に**占有幅と理由**を宣言する。未宣言の住人では `topEdgeWidth()`
  が throw する (既定 0 で埋めない — 幅を書き忘れた入口は「予算を消費しない住人」として
  合計に現れず、予算だけが緑になる)。
- **寸法を component 側で決めない。** `padding` / `gap` は `HEADER_METRICS` から読む。
  描画と予算が別々の数を持てば、予算は現実の写しでなくなる (§1.1)。
- 合計は `MIN_SUPPORTED_WIDTH` (`src/view/Viewport.js`, 現在 320px) 以下。この定数を
  上げるのは「対応の約束を下げる」意図的行為で、レビューに出る。
- **狭レイアウトの絵だけのボタンは下に語を持つ** (`IconWord`、ADR-203 D5)。語の幅も `minWidth` に含める。
- 狭レイアウトで削ってよいのは**語と桁**であって**入口と区別**ではない。
  `Object Mode ▾` → `Obj ▾` は可、N トグルを `⋯` へ隠すのは不可 (原則 #15 — トグルは
  自分の面の状態表示)。`DiscoveryCounters` の 3 数は**合算しない** (ADR-104 D4) —
  桁を `9+` に固定するのは精度の宣言、3 を 1 に潰すのは区別の消滅で、別種の操作。
- **機械側の問い所は 2 レーン**: `src/view/EdgeOccupancy.test.js` +
  `src/HeaderEntranceCensus.test.js` が**宣言**を数え、`e2e/mobile-reach.spec.js` が
  320px で**押せる箱の矩形**を数える。宣言はフォント・ロケール・拡大を知らず、e2e は
  列挙した幅しか見ない — どちらか片方では閉じない。
- **測るのは指が触れる箱。** e2e で矩形を測るときは `header.children` ではなく
  `querySelectorAll('button')` を数える。`position:relative` のラッパは flex-shrink
  できるので、中のボタンが画面外へ出てもラッパの矩形は viewport 内に留まる
  (この検査の初版が実際にそれで負の対照を素通りさせた)。


## Every Camera Degree of Freedom Has a Gesture (ADR-114 D2)

**原則:** 割当を持たない自由度は**行を持たない**ので、割当表を読んでも不在が見えない。
母集団は割当の側ではなく**自由度の側**に置く (原則 #31)。

**具体的な規則:** カメラ操作のジェスチャは `src/view/CameraGestures.js` の
`TOUCH_DOF_ASSIGNMENT` が唯一の宣言で、`CAMERA_DOF` (orbit / dolly / pan) に対して
**全射**でなければならない。`SceneView` の `controls.touches` はそこからの*翻訳*
(`orbitControlsTouches()`) であって第二の宣言ではない — 直値を書かない。
`pan` はこの表が生まれるまで割当 0 個のまま出荷されていた。


## A Browser Gesture Event Is a Candidate, Not a Decision (ADR-114 D3)

**原則:** `dblclick` のような合成イベントは、ブラウザの閾値で作られる**候補**である。
タッチでは離れた 2 タップもオービットを挟んだ 2 タップも同じ `dblclick` になる。

**具体的な規則:** 受理するかは純粋述語 `src/view/TapGesture.js: acceptDoubleTap()` が
決め、ハンドラにインライン early-return を並べない (原則 #25)。却下は必ず理由を返す
(呼び手が握り潰してよいが、*なぜ*落としたかは常に言える — 原則 #11)。
**フォールバックの被害を判定に含める**: 空振り (当たりも選択も無い) を受理すると
`_focusSphere()` がシーン全体へ落ちるので、意図の最も薄いジェスチャが最大のカメラ
跳躍を起こす。


## A Drawer's Backdrop Is DERIVED From the Drawer (ADR-114 D4)

**原則:** 必ず同時に動く 2 つの欄は、書き手を 1 つにする (§1.1 / 原則 #4)。

**具体的な規則:** `backdropCallback` の書き手は `AppController._syncDrawerBackdrop()`
ただ 1 つで、drawer の開閉状態から導出する。開閉の入口は `_toggleNPanel()` ただ 1 つ
(原則 #1)。トグルの隣で `showBackdrop` / `hideBackdrop` を書かない — そうすると
`N` キー経路のような別経路が開閉だけを動かし、**出口の無い drawer** ができる。


## "Is This Narrow?" and "Is This Coarse?" Are Different Questions (ADR-114 D5)

**具体的な規則:** レイアウトの寸法計算 (`EdgeOccupancy` の `isMobile` を含む) は
`isNarrowViewport()` を読む。`hasFinePointer()` は hover 前提の affordance
(原則 #13) とドラッグ精度の可否だけが読む。React 側の購読口は
`useIsNarrowViewport()` ただ 1 つ (同じフックが 3 ファイルにコピーされていた)。
粗いポインタの広いタブレットは狭くないし、狭くしたデスクトップ窓は粗くない。


## An Operation's Exit Row Shows on Touch at Any Width (Issue #491 / #497 — 原則 #14 の後半)

**具体的な規則:**

1. 操作を終わらせる列 (Grab / Rotate の Confirm・Cancel、測定・フレーム配置の Cancel、
   配置ツールの Done、スケッチの Extrude、押し出しの Confirm・Cancel) は
   `setMobileToolbar(buttons, EXIT_ROW)` で**出口であることを宣言する**。
   出方は `toolbarPresence({ narrow, finePointer, exitRow })` ただ 1 つが答える —
   `TOOLBAR.STANDING` (狭いレイアウトでは常に) / `TOOLBAR.TRANSIENT` (広いレイアウトで、タッチ
   (精密ポインタなし) かつ出口の列のときだけ) / `TOOLBAR.NONE`。下端の持ち上げ
   (`bottomEdgeOffset({ toolbar, tier, floor })`) も同じ値を受け取り、段ごとに standing /
   transient のどちらで避けるかを宣言する — 一時のツールバーを StoryBar・トーストが覆わない。
   タッチでは指を離しても確定しないので (ADR-023 §6)、キーボードの無い端末ではこの列が唯一の出口。
2. **入力で出す飾りも幅を問う。** クエストカードの置き方は広いレイアウトのものだけで、狭い窓では
   ツールバーに重なり、Confirm のクリックを奪った。いまは狭い画面でツールバーの上に帯で立ち
   (`leftCornerBottom({ toolbar })`)、開いた引き出しの下では隠れる (`tourVisible({ drawerOpen })` — Issue #490)。

### なぜ (実際に起きたこと)

幅だけで出していたので、横向きのスマホ (844×390) とタブレット (1024×768) で長押しメニューから
Grab を始めると、確定も取消もできなかった (#491)。幅 375px のマウスでは、ツールバーは在るのに
カードが覆っていた (#497)。

### 機械側の問い所

`src/view/ToolbarPresence.test.js` (8 通りを列挙)、`src/view/TourMath.test.js` (`drawerOpen`)、`e2e/touch-tour-phone.spec.js` (カードの下端がツールバーの上端より上)、
`e2e/operation-exit.spec.js` (狭い窓 + マウスのクリック、広い画面 + タッチのタップ — どちらも Grab が終わる)。


## A Picker Opened From a Drawer Leaves the Drawer (Issue #498)

**具体的な規則:** N パネル (幅 200px、`transform` で出入りし、`overflow-y: auto` で巻く引き出し) の
中から開く選択肢の一覧は、`createPortal(…, document.body)` で引き出しの外に描く。置き場所は
`pickerPlacement({ narrow, width, maxHeight })` (`src/view/PickerPlacement.js`) ただ 1 つが答える —
広いレイアウトではパネルの左に浮く窓、狭いレイアウトでは全幅のボトムシート (行の高さ 44px 以上、
正式名は 2 行目に省略せず出す、検索欄は自動でフォーカスしない — 画面キーボードがシートの半分を覆うため)。
IFC クラスと Place Type のピッカーは `PickerSurface` / `PickerRow` (`NPanelGeneric.jsx`) を共有する。

### なぜ (実際に起きたこと)
`transform` を持つ要素は、子孫の `position: fixed` の基準になる。引き出しの中の 220px のピッカーは
窓ではなく 200px の引き出しに対して置かれ、その巻き取りの箱で切られた — スマホで検索欄の「S」と
「STRUCTURAL」の頭が欠け、`IfcBuildingElementProxy` などの正式名は「…」で省略され、行は約 22px だった。
z-index をいくら上げても祖先の切り取りは越えられない。

問い所: `src/DrawerPortalCensus.test.js` (引き出しの子が `fixed` を描くなら `createPortal` を通す)、
`src/view/PickerPlacement.test.js`、`e2e/npanel-picker.spec.js` (スマホでピッカーの全体が窓の内にあり、
切れた文字が 0 個、行が 44px 以上、タップで分類が付く)。

## Inline SVG Goes Through `iconMarkup` (Issue #497)

**具体的な規則:** アイコンの SVG を `dangerouslySetInnerHTML` に渡すときは `iconMarkup(html)` の返り値を使う。
`iconMarkup` は文字列ごとのオブジェクトをページの寿命のあいだ持ち続けるので、入力は**固定の集合** (アイコン) に限る
(原則 #9 — PR #500 の指摘 3)。実行時に組み立てる HTML (色や id を埋めた SVG、文書の断片) は、モジュールの定数に
持ち上げるか、持ち主のコンポーネントで `useMemo(() => ({ __html }), [html])` にする。どちらにしても**インラインの
オブジェクトは書かない**。
問い所: `src/IconMarkupCensus.test.js` がインラインの `{{ __html` を数え (0)、`iconMarkup(` の引数が
名前・メンバ参照・`iconFor(…)` のどれかであること (テンプレート文字列や `+` の連結でないこと) を問う。
インラインの `{{ __html: … }}` は描くたびに新しいオブジェクトになり、React 19 はその**同一性**で
`innerHTML` を書き直す。自分の押下で再描画するボタン (押下のばね、hover の色) は
`pointerdown` と `pointerup` のあいだに押された `<svg>` を作り直され、ブラウザは `click` を出さない。
指のタップでは起きないので、マウスだけの故障に見えた。

### 機械側の問い所

`src/IconMarkupCensus.test.js` — `src/components/` のインラインの `{{ __html` の個数 (期待値 0)。


## Outside-Click Dismissal: One Predicate, and `pointerdown` (ADR-113 D1)

A popup that escapes `overflow:hidden` by rendering `position:fixed` is **not a
DOM descendant of its trigger**, so "did this click land inside me?" must be
asked of the trigger *and* the surface. Ask only the trigger and every in-panel
click reads as an outside click — invisible wherever selecting a row happens to
close the menu anyway, and fatal wherever a row only changes state.

- The predicate has ONE owner: `isInsideDropdown(target, { trigger, surface })`
  in `src/view/DropdownContainment.js`. It **throws** if you pass only one of
  the two fields, so the defective call shape cannot be written. Re-deriving it
  (`ref.current.contains(e.target)`) is caught by `IDENTITY_RULES` in
  `src/IdentityContainment.test.js` — that rule declares `scope: 'all'`, which
  is what makes the guard scan `.jsx` (the default `js` scope would silently
  never fire for a presentation-layer rule).
- **Listen on `pointerdown`, not `click`.** React flushes the state change a
  row's own `onClick` made *before* a `document` click listener runs, so the
  clicked row can already be detached from the document — and a detached node is
  inside nothing, so even a correct predicate reads "outside". `pointerdown`
  asks while the target is still in the tree.
- A menu with levels keeps the level **inside** its one state
  (`src/view/OverflowMenuState.js`), never as a second field beside a boolean:
  `{closed, verb:'export'}` must not be representable, and the level must be
  decided when *opening* rather than reset when closing (closing paths multiply;
  opening paths do not).

## Full-Screen Overlays Do Not Choose Their Own z-index (ADR-113 D3)

Any overlay that takes the whole screen (`position:'fixed'` + `inset:0`) is a
declared **screen claim** in `src/view/ScreenClaim.js`, with a tier
(`stage` / `coach` / `dialog`) and no z-index of its own — `tierZIndex(tier)` is
the single owner of the order, the same discipline PHILOSOPHY #26 applies to
screen edges. Two overlays that each pick the same literal have their winner
decided by mount order, a fact written in neither file.

- The `stage` tier is **one slot** (`uiStore.stage`), so two starting points
  cannot be up at once. Write it only through `claimStage` / `releaseStage`;
  release **names its claim**, so a late close cannot clear a claim someone else
  has taken since.
- `src/ScreenClaimCensus.test.js` derives its population by scanning
  `src/components/**` and counts BOTH undeclared overlays and overlays that pick
  their own z. Counting only the first is not enough: the original defect was in
  the *order*, and every overlay already had a flag.

---

## Disabled-as-Quest: Locked Chrome Controls Explain Their Gate (ADR-065 Phase 3)

Every disable-able chrome control (mobile toolbar slots, header undo/redo)
derives its `disabled` flag AND the rendered reason from ONE gate-predicate
return value in `src/view/ChromeGates.js` (`{enabled, reason}`). The shape
makes the ADR-058 "same function reference" rule structural: a locked gate
always carries a non-empty reason and an open gate always carries
`reason: null` (machine-tested in `ChromeGates.test.js`), so a disable can
never drift apart from its explanation and a *silent* disabled is
unrepresentable (PHILOSOPHY #11/#25).

- Presentation: the locked state is stylized (`ChromeMath.lockedStyle()` —
  dashed border, legible label, `cursor:help`), replacing the former mute
  `opacity:0.35`-only treatment. Tapping a locked control calls
  `onLockedTap(reason)` → info toast (`uiStore.actions.pushToast`); desktop
  additionally sets `title={reason}`. Do NOT set the native `disabled`
  attribute — it swallows the tap and the quest reason with it; use
  `aria-disabled` instead.
- The gates restate the entity-capability contracts (§1 "Entity Capability
  Contracts", PHILOSOPHY #2 instanceof); when a capability changes, update the
  gate and the contract row in the same commit.
- Tier A chrome motion (press spring, hover lift, active-tool breathing glow,
  toast/menu/hint entry) derives via the pure `ChromeMath` (PHILOSOPHY #30):
  fragments carry ONLY transform/transition/animation — colours stay
  component-owned so affordance motion cannot fake a Tier F judgment. Under
  reduced motion every fragment degrades to the static colour/glow cue
  (single boundary `src/theme/motion.js` via `useReducedMotion`). Keyframes
  live in `ChromeMath.CHROME_CSS`, mounted once by `ChromeDefs` in `UIShell`;
  the breathing-glow keyframes are generated from `MotionMath.breathe` so the
  CSS and the curve cannot drift (§1.1).

---

## An Entrance Is a Verb; Its Objects Are Arguments (ADR-108)

**表示条件が同じであることは、同じ場所に居る理由ではない。** ヘッダの常設入口が
担うのは**動詞**であり、対象 (シーン / サーバ / Context 文書、レイアウトテンプレ /
Context テンプレ / 物語 / クエスト / 誘導フォーム) は入口ではなく**引数**である。

### なぜ (実際に起きたこと)

`{持ち出す, 持ち込む} × {シーン, サーバ, Context}` の直積が 6 つの平坦なボタンになり、
`{始める} × 5 種` が 5 つの入口になっていた。対象ごとに入口を生やすと**対象が増える
たびにヘッダが伸び、伸びは有界でない** (ADR-060 が契約について禁じた「`optional`
兄弟を生やさない」の UI 版)。

さらに `Nodes` (Geometry DAG の編集器) が `Save` / `Load` の隣に居たのは、3 つとも
「BFF 接続時のみ表示」で**表示条件が一致していた**からで、動詞を共有していたからでは
なかった。同じ誤分類は `Assets` でも起きている (実装された**時期**が住所を決めた)。

### 規則

1. **入口を足すのは動詞を足すこと。** 対象を足したいだけなら宣言表
   (`FILE_TARGETS_BY_VERB` / `START_ENTRY_BY_KIND`) に行を足す — 入口の個数は動かない。
2. **分類の権威は `src/view/HeaderEntrances.js` ただ 1 つ。** ヘッダの component が
   `callbacks.onExportJson?.()` のような配線を直に持つと、その 1 行が第二の源になり、
   次の対象は「そこにもう 1 行足す」形で入る (= 平坦な 6 個が戻る経路)。
3. **可用性は住所ではない。** 前提が満たされない入口・引数は**消さず**、
   `availabilityOf()` が返す理由つきで disabled にする (原則 #15 / #11)。
   消える入口は「入口の個数」を接続状態の関数にし、上界が二値になる。
   **理由はメニューの行に印字する** — tooltip は hover が、toast は失敗した押下が要る (Issue #480)。
   `Start` の行は束 (`START_GROUP`) を宣言し、`hint` は対訳表の `explain` から引く (写さない)。
4. **未宣言の種・動詞・前提・作業面で throw する。** fall-through は「宣言された既定」と
   「誰も考えなかった種」を区別不能にする (原則 #31)。
5. **多入口が正当な動詞は宣言する** (`MULTI_ENTRANCE_VERBS`)。今日は `toggle-surface`
   だけ — トグルは対象を選ばず、**その面の状態の表示そのもの**なので、メニューへ畳むと
   1 タップの可逆操作が 2 手になり開閉が画面から消える (原則 #15 / #4)。

### 機械側の問い所

`src/HeaderEntranceCensus.test.js` — 母集団は `Header.jsx` の 2 つのレイアウト関数直下の
JSX 要素を**構文で**導出する (手書きの入口リストを持たない — ADR-102)。常設入口の個数は
desktop 7 / mobile 7 の ratchet で、**超えても下回っても** fail する。
`src/InventoryCoverage.test.js` — `01-inventory.md` の 48 行のうち住所を持たない行が 0 個。

---

## The Boot Gate Owns How the Boot Ended (Issue #482)

`src/main.js` creates the `SceneView` **before** mounting the React shell, and wraps the whole synchronous boot (`startEditor(new SceneView())`) in one try/catch — the one place that decides how the boot ended (`BOOT_OUTCOME`, STATE_TRANSITIONS §起動の結末). On a throw it asks `canCreateWebGL2Context()` (`src/view/RenderCapability.js`), not the error text:

- no WebGL 2 context → `NO_3D`: log the error, render `BootFailureNotice` **instead of** the shell, with steps that fit the device (no desktop-only setting on a touch device).
- 3D works → `EDITOR_ERROR`: render the "editor couldn't open" notice (never blame the browser) and **re-throw**.

Rules:

- Do not mount editor chrome before the scene exists. A shell whose controller never started shows menus that do nothing — worse than no menus.
- Do not catch the boot failure anywhere else (a second catch is a second answer to "did the editor start?" — PHILOSOPHY #1).
- A failure path that shows nothing is still silent. Catching only the case you can explain, and re-throwing the rest onto a blank root, was the first version of this fix (PR #506 review): it made app errors *quieter* than before, because the shell was no longer mounted first.
- The notice speaks to the user; the exception stays in the console (#481). Each outcome declares its copy in `bootFailureCopy()`, which throws for one without copy.

**Bug history (2026-12, Issue #482):** with `--disable-webgl`, `new SceneView()` threw `Error creating WebGL context.` after `UIShell` had already been mounted. The viewport stayed black, Home and the Outliner never appeared, the header menus did nothing, and the only trace was a console exception. **Asked at:** `e2e/render-unavailable.spec.js` (`--disable-webgl`, desktop and phone), `e2e/boot-failure.spec.js` (3D works, the renderer's own context request throws), `src/view/BootFailure.test.js`, `src/view/RenderCapability.test.js`.

---

## Screen Words Come From the Glossary (Issue #481)

The design vocabulary is precise inside the ADRs and opaque on screen: a first-time user met "the floor", "keys", "receipt", "criteria line", "Region ghosts", "context document", `(ADR-104 D3)` in tooltips, `R12:no-end-user` on Questions rows, and `BFF unavailable — start the server on :3001` in a toast. A control whose words mean nothing is not pressed.

- `src/view/Glossary.js` is the one table: internal term → `label` (the screen's words) → `explain` (one sentence for the tooltip) → `retired` (phrasings that must not reach the screen). Internal names stay in code, docs and the `internal` column.
- Use `glossary(TERM.X).label` / `explainTerm(TERM.X)` where a term is a label or tooltip; prose on screen uses the label's words. An undeclared term throws.
- **Changing a label:** append the new label to `LABEL_HISTORY` (in the census) and put a phrase matching the old one into the same row's `retired`. The new wording is copied as text into many places; retiring the old label is what lets the census find the copies left behind (#508 review).
- **An icon belongs to a word, and a menu row reads it through its word.** Each menu row (`src/view/HeaderEntrances.js`) names its glossary `term`; the glyph for that term is chosen once in `TERM_ICON` (`src/view/Glossary.js`), so the same thing draws the same icon on every screen, and one icon stands for one term. A row never writes `icon:` itself. The markup lives in `src/components/Header/HeaderIcons.js`. Rows of one menu never share a glyph and never borrow the trigger's — before #481 every row drew its menu's icon, so the icon told the rows apart from nothing. Asked by `src/HeaderEntranceCensus.test.js` (rows) and `src/GlossaryCensus.test.js` (one icon, one word).
- **An explanation is never hover-only.** Next to a term whose explanation would otherwise sit in `title` only, render `<TermHint term={TERM.X} />` (`src/components/Chrome/TermHint.jsx`): hover shows the tooltip, a tap opens the same sentence inline. Touch has no hover (PHILOSOPHY #13). When the thing explained is itself a button whose tap goes somewhere (the header's discovery counters open the requirements panel), the ⓘ cannot sit inside it — print the legend where the tap lands instead: `CounterLegend` at the top of the requirements panel names `≈ ⚑ ◇` with an ⓘ each, and the template gallery says what `◌` means. Both legends read one table, `src/view/DiscoveryLegend.js` (`◌`'s words are the UNEXAMINED declaration the button itself prints); the printed one never reads the counts (ADR-105). The printed row appears only without a fine pointer (`hasFinePointer()`): a mouse already has the tooltip, and a row of panel height is not free (#492).
- **A word a feature introduces is shown once, on the real screen, when that feature first opens** (ADR-188). The word comes from the floor mode (`COACH_BY_FLOOR_MODE` in `src/view/TermCoach.js` — an undeclared mode throws; the modes themselves come from `FLOOR_MODE` in `src/view/FloorMode.js`, and `ContextController` writes only its members — a bare string fails `TermCoach.test.js`, so a new mode throws in CI, not on a user's screen), its label and sentence from the glossary, and what it lights up from `COACH_TARGET`: the panel element carrying `data-coach-target="panel"`, or the open mode's ranges, which the controller projects to the screen each frame (`onCoachRegionsRect` → `regionsScreenRect()`, from each view's `worldCorners()`). Never a drawn or captured picture of the screen: a picture goes stale with every layout change and cannot match both phone and desktop. The ring is `revealTone`, never `accent`; the card goes beside the light (`placeCoachCard`). The card says `aria-modal`, so Tab stays in it (and never reaches the app's Tab key behind it). The card shares the COACH tier with the gesture hint, and `coachToShow()` alone decides which one stands (the hint first). Seen words live in localStorage `ee_terms_seen`; e2e starts with every word seen (`playwright.config.js` `storageState`) except `e2e/term-coach.spec.js`. The card names the panel header's ⓘ as where to look again, so that ⓘ must exist. Adding a coached word = a glossary row + a target + a mode row; `src/view/TermCoach.test.js` fails otherwise.
- **A `title` reaches a finger through one bubble** (Issue #490). `src/components/Chrome/TouchTip.jsx`, mounted once in `UIShell`, shows any element's `title` (or the `aria-label` of a button that is only an icon): by a **tap** where a tap does nothing else (a disabled button, plain text), by a **hold** on a control — and then the control is not pressed. So a new `title` needs no touch work of its own. An element that already uses a hold (an Outliner row, the ⓘ) declares `data-own-hold`. The rule is the pure `tipFor` (`src/view/TouchTip.js`; an undeclared gesture throws). It does not replace the ⓘ: a word whose meaning the user needs to go on still gets a `TermHint`, because a hold is not visible on the screen. A sentence that is not a glossary term uses `<TapHint label text />` from the same file as `TermHint`. Asked by `src/view/TouchTip.test.js` and `e2e/touch-tip-phone.spec.js`.
- **A sentence that names a gesture has two wordings** (Issue #490). "Shift+A", "Esc", "hover to …" are no instruction on a phone. Such a sentence is a row of `src/view/InputWords.js` with a wording per input, read by `inputWords('KEY')` when it is drawn — never frozen into a module constant. The touch wording names the button by its label or the finger's gesture, and a "Cancel" it names must be on the toolbar at that moment (an `EXIT_ROW`). Asked at: `src/InputWordsCensus.test.js`; `e2e/touch-guidance-phone.spec.js` reads the rendered bar.
- Robotics terms are the target users' own words: they keep their name and get an `explain` only (no `retired`).
- Menu items may carry a `hint` (rendered as a second line, not only a tooltip — touch has no hover).
- A toast that reports an exception goes through `toastReason(err)` (`src/view/ToastReason.js`): it drops ADR citations, and replaces a message whose own words are in the developer's script with a plain fallback that works on a phone (try again / report), logging the error. Quoted spans are set aside first — a Japanese name the message quotes is the user's word, not developer prose.

**Asked at:** `src/GlossaryCensus.test.js` — every UI-facing string in `src/**` (comments, throw arguments and `why:` removed by `census/uiText.js`) is scanned for the retired phrases and ADR numbers; files whose text never reaches the screen are declared with a reason (`NOT_SCREEN_TEXT`; `ContextValidator`'s `summary:` lines are still scanned because Questions rows draw them). The same file fails on `showToast(… err.message …)`.

## The Bottom Edge Is Read From One Hook (ADR-200)

**具体的な規則:**

1. 下端に住む React の部品は `bottomEdgeOffset({ ...useBottomEdge(), tier })` で位置を取る。ツールバーの出方・
   要件パネルの出方 (`floorStance`)・窓の高さを部品ごとに組み立てない — 1 つでも欠けると、パネルを大きくした日に
   その部品だけが古い高さで立つ。React の外 (`AppController._updateLinkNetworkEdges`) は同じ関数を直に呼ぶ。
2. 要件パネルの高さを変える操作は `contextSetFloorSize` だけを書く。引き出しが開いたから畳む、は書かずに導く。
3. 要件パネルへ連れて行く動詞は、最後に `ContextController._showFloor()` を呼ぶ。スマホでは畳まれているか引き出しの
   下に居るので、タブを切り替えるだけでは見出しの行に着く (原則 #34)。
4. スマホの下端には要件パネルと文書入力の 2 枚が立てる (ADR-202)。手前の 1 枚は `sheetInFront` に問い、後ろは
   `display: none` で隠す — 外すと打ちかけの値が消える。文書入力へ連れて行く動詞は `_showDocIntake()` を通る
   (`setDocIntake` を直に呼ぶと、開いた引き出しの下に見出しだけで立つ)。

問い所: `src/view/FloorSheet.test.js`、`src/view/EdgeOccupancy.test.js`、`e2e/panel-sizes-phone.spec.js`、`e2e/doc-intake-phone.spec.js`。

**Sizes for a finger come from the container (#492).** A panel's contents that carry `data-touch-targets` on a
narrow layout get 44px controls and text of at least 13px from the rules at the top of `CHROME_CSS`. Write the
desktop size inline and do not branch on the width in each panel. Text inside an SVG is left alone: its size is
in the drawing's own units. Asked by `e2e/panel-sizes-phone.spec.js` and `e2e/doc-intake-phone.spec.js` (every tab, 320 and 375px).
