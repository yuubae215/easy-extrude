# State Transitions

Records the state machines of easy-extrude — both **UI mode transitions** and
**internal component state machines**.

UI state machines (modes, substates, input gestures) are covered in the sections below.
Internal component state machines (caches, async flags, lifecycle objects) are covered
in the final section.  **Both must be designed here before implementation.**
See ADR-008 for UI mode implementation details.

---

## Top-level Modes

**2 値。** ADR-103 が Map をモードから降ろしたので、トップレベルの選択肢は
OBJECT / EDIT だけになった。視点 (向き・投影) と配置ツールは**直交する別の軸**で、
モードの値ではない — だから `edit` かつ真上から正射で見る、が正当な組み合わせとして
表現できる (旧 MAP モードでは表現不能だった)。

```
                    Tab
  ┌─────────────────────────────────────────────────┐
  |                                                 |
  v                                                 |
OBJECT MODE  ──────────────────────────────> EDIT MODE
  |                                                 | (dispatches on active object dimension)
  | Shift+A → Add Box                               |
  |   → _addObject('box') → OBJECT MODE             |
  |                                                 |
  | Shift+A → Add Sketch                            |
  |   → _addProfileObject() → EDIT MODE · 2D        |
  |                                                 |
  | X / Delete (selected)                           |
  |   → _deleteObject() → OBJECT MODE               |
  └─────────────────────────────────────────────────┘

  直交する軸 (モードの値ではない — どのモードでも独立に動く)

    投影      perspective / orthographic   ← SceneView.setProjection()
    向き      任意 (Z 軸スナップを含む)      ← 軸ギズモ / OrbitControls
    配置ツール null / route|boundary|zone|hub|anchor  ← PlaceToolController
```

### Place tool — 配置ツール (ADR-103 · 旧 Map Mode の描画部分)

`PlaceToolController.state.tool` — 描いている place type (`route` / `boundary` /
`zone` / `hub` / `anchor`)、または `null` (基数 `0..1`、**0 が既定かつ頻出**)。
`state.drawState` — 内側の 2 値 FSM: `idle` / `drawing` (ADR-073 が旧 `pending`
の命名 + 確認ゲートを廃止 — 幾何の完成が即座に自動名で実体を作る)。

**モードではない。** 武装しても `selectionMode` は動かず、カメラも動かず、
キーボードも奪わない。奪うのは *その入力ジェスチャを完全に消費する* 2 つだけ
(RMB = 折れ線の確定 / 一本指ドラッグ = 描画) で、これは原則 #14 の条件を満たす
唯一の場合。ホイール・中ドラッグ・二本指は OrbitControls に残る。

```
tool = null  (何も横取りしない — 通常の選択・編集・orbit)
    │
    │ + Add ▸ Place ▸ <type>  → setTool(type)
    │     SceneView.setDrawGestureActive(true)   ← RMB と 1 本指だけ抑制
    ▼
tool = <type>, drawState = "drawing"
    │
    │   ┌─ PC ───────────────────────────────────────────────────────────┐
    │   │  Route / Boundary   click で頂点追加 → Enter / RMB (≥2) で生成 │
    │   │  Zone               pointerdown → pointerup で矩形生成          │
    │   │  Hub / Anchor       click で即生成                              │
    │   └─────────────────────────────────────────────────────────────────┘
    │   ┌─ Mobile ───────────────────────────────────────────────────────┐
    │   │  全種: 一本指ドラッグ 1 回 (down → move で preview → up で生成) │
    │   └─────────────────────────────────────────────────────────────────┘
    │
    │   _createAnnotation()  (幾何が完成 — 命名フォーム無し, ADR-073)
    │       → 自動名 "<Type> N" (種ごとのカウンタ)
    │       → 実体生成 (AnnotatedLine / AnnotatedRegion / AnnotatedPoint)
    │       → AddAnnotationCommand を push (undo 可)
    │       → drawState = "drawing" のまま (連続配置)
    │
    └─ ESC / RMB (頂点 <2) → cancel() → tool = null
           setDrawGestureActive(false) で orbit が戻る
```

- **禁止**: ツール選択がカメラを倒すこと。描きやすさのために視点を自動で真上へ
  倒すと、それは裏口から復活したモードになる (ADR-103 §未解決)。ユーザーが
  ギズモの Z 軸を押す。
- **`_pickPoint` は `activeCamera` を使う**ので、透視でも正射でも地面 (Z=0) を
  正しく拾う。描画は正射を*要求*しない — 読みやすいだけである。

### Projection — 投影方式 (ADR-103)

`SceneView._projection` — `perspective` / `orthographic`、基数ちょうど 1。
書き手は `setProjection()` ただ 1 箇所で、未知の値は throw する (原則 #31)。

**正射カメラは状態を持たない。** 位置・向き・frustum 高は毎フレーム透視カメラと
`controls.target` から導出される (`_syncOrthoCamera`) ので、保存された姿勢も
独立したズームもパンオフセットも存在しない = ドリフトする対象が無い
(原則 #24 — 逆向きの書き込みは 1 つも無いので閉路にならない)。帰結:

- 投影を切り替えてもカメラは 1 mm も動かない (往復して同じ姿勢に戻る)。
- orbit / dolly / pan / ピンチはどちらの投影でも OrbitControls がそのまま担当する
  (dolly が距離を変え、距離が frustum 高を決めるので「ズーム」として効く)。
- fog を退避する必要が無い (旧 Map の ortho カメラは固定 ~100 units 上空に居たので
  退避が要った — `SceneStage.setFogSuspended()` は同じ ADR で削除した)。

## Edit Mode Substates

State machine held in `SceneModel.editSubstate`.
The initial substate when entering EDIT MODE is determined by the active object's runtime type
(`instanceof Solid` → 3D, `instanceof Profile` → 2D, `instanceof MeasureLine` → 1D).
There is no `dimension` field (removed in ADR-012).

```
Enter EDIT MODE
    |
    v
instanceof Solid ?───> EDIT · 3D ('3d')
    |                       |
    | No                    | Tab / setMode('object')
    |                       v
instanceof Profile ?──> OBJECT MODE
    |
    v
EDIT · 2D-SKETCH ('2d-sketch')
    |
    | Rectangle drag complete → sketchRect saved
    | Enter (area > 0.01)
    v
EDIT · 2D-EXTRUDE ('2d-extrude')
    |                |
    | Enter          | Escape
    | (height > 0)   |
    v                v
EDIT · 3D      EDIT · 2D-SKETCH (back)
    |
    | Tab
    v
OBJECT MODE

instanceof MeasureLine ?──> EDIT · 1D ('1d')
                                |
                                | Tab / Esc / setMode('object')
                                v
                           OBJECT MODE
```

### Substate Details

| substate | Meaning | Transition trigger |
|---------|---------|--------------------|
| `null` | Outside Edit Mode (Object Mode) | After `setMode('object')` call |
| `'2d-sketch'` | Drawing a rectangle on the ground plane | `_enterEditMode2D()` |
| `'2d-extrude'` | Extruding sketch in the height direction | `_enterExtrudePhase()` (Enter key) |
| `'3d'` | Face selection and extrusion on a 3D cuboid | `_enterEditMode3D()` |
| `'1d'` | Endpoint drag on a MeasureLine | `_enterEditMode1D()` |

---

## setMode() Execution Order (ADR-008 contract)

```
setMode(mode) called
    |
    0. Refuse 'edit' with a toast, before anything changes
    |    - nothing active / ImportedMesh / CoordinateFrame / Annotated* / SpatialLink
    |    - a length that measures a gap, a container
    |
    1. Cancel the operation in progress (`_opState`)
    |    - grab, rotate, face extrude, frame placement, look-area draw, measure,
    |      mount picking, quick drag, rectangle select → each handler's own cancel()
    |
    2. Clear active object visual state
    |    - setFaceHighlight(null)
    |    - clearExtrusionDisplay()
    |    - clearSketchRect(), vertex / edge hover, edit selection
    |    - uiView.clearExtrusionLabel()
    |
    3. Reset controller internal state
    |    - _hoveredFace / _hoveredVertex / _hoveredEdge = null
    |    - _cleanupEditSubstate() → SceneModel.setEditSubstate(null), cancels `_editOpState`
    |
    4. SceneModel.setSelectionMode(mode), orbit back on
    |    - a sketch nobody drew on is taken back, with the step that made it
    |
    5. Dispatch to new mode
         mode === 'object' → the active object is selected again (`_selMgr.selectOnly`)
         mode === 'edit'   → dispatch on active object runtime type (instanceof)
                             instanceof MeasureLine → _enterEditMode1D()
                             instanceof Profile     → _enterEditMode2D()
                             instanceof Solid       → _enterEditMode3D()
```

**Important**: The active object is switched only through `SelectionManager.selectOnly()`, which leaves
Edit Mode by itself first (ADR-099). A switch that skips it leaves the previous object's visual state dirty.

---

## State Transitions on Object Add / Delete

```
_addObject(type) / _addProfileObject()
    |
    if selectionMode === 'edit'
        → setMode('object')  ← required: clean up Edit Mode
    |
    → SceneService.createSolid() / createProfile()  → SceneModel.addObject(obj)
    → CommandStack.push(Add…Command)
    → _selMgr.selectOnly(id)
    |
    only when type === 'sketch'
        → setMode('edit')  ← enter Edit Mode · 2D immediately

_deleteObject(id)
    |
    refused with a toast: an Origin frame, a frame another role declared
    asked first: a robot's base frame, a frame that links refer to
    |
    v
_execDeleteObject(id)
    |
    if id === activeId && selectionMode === 'edit'
        → setMode('object')  ← required: clear visual state before it leaves
    |
    → child frames, then the object: SceneService.detachObject()
    → meshView.setVisible(false)   ← a soft delete: nothing is disposed, so undo can bring it back
    → CommandStack.push(DeleteCommand)
    → _selMgr.selectOnly(another object), when one is left (an empty scene is allowed)
```

---

## Grab State Machine

Blender-style grab operation started with G key in Object Mode.

```
OBJECT MODE (selected)
    |
    G key → _grabHandler.start()
    |
    v
GRAB ACTIVE (grab.active = true)
    |
    |── mouse move → _grabHandler.apply()
    |── X/Y/Z key → _grabHandler.setAxis(axis)  (axis lock)
    |       re-snapshots segmentStartCorners/segmentStartPositions to current positions
    |       and resets startMouse — preserves accumulated offset from previous constraint
    |       (e.g. X→Y keeps the X movement; switching back to free grab also resets startPoint)
    |── V key → PIVOT SELECT MODE (grab.pivotSelectMode = true)
    |       |── mouse move → updatePivotHover()
    |       |── left click → _confirmPivotSelect() → GRAB ACTIVE
    |       └── Escape    → cancelPivotSelect()  → GRAB ACTIVE
    |── 0-9/. key (while axis locked) → numeric input → apply() takes the typed distance
    |── Ctrl held → grid steps (Ctrl + wheel changes the step)
    |── S key → stack on what is below: on / off (on at the start of each grab — ADR-071)
    |── Alt held → no face snap (ADR-185)
    |── Enter / left click → _grabHandler.confirm() → OBJECT MODE
    └── Escape / right click → _grabHandler.cancel() → restore corner positions → OBJECT MODE
```

---

## Face Extrude State Machine

Face extrusion operation in Edit Mode · 3D.

```
EDIT MODE · 3D (face mode)
    |
    mouse move → _hitTest.hitFace() → setFaceHighlight(fi)
    |
    left click → _editSelHandler.handleEditClick() → add Face to editSelection
    |
    E key (at least one face selected) → _faceExtrudeHandler.start(face)
    |
    v
FACE EXTRUDE ACTIVE (faceExtrude.active = true)
    |
    |── mouse move → compute distance + applyPreview() + setExtrusionLabel()
    |── Ctrl held → trySnap() for geometry snap
    |── numeric keys → applyFromInput() (numeric input mode)
    |── Enter / left click → confirm() → EDIT MODE · 3D
    └── Escape / right click → cancel() → restore corners → EDIT MODE · 3D
```

---

## Mobile Input State Machine

Touch and mouse input are unified via the **Pointer Events API** (`pointerdown` / `pointermove` / `pointerup`).
`_activeDragPointerId` tracks which pointer owns the current edit drag.

### Primary pointer (first finger / mouse)

```
IDLE (_activeDragPointerId = null)
    |
    pointerdown (canvas target) ─────────────────────────────────────────────┐
    |                                                                         |
    ├─ S_GRAB_ACTIVE ────────────────────────────────────────────────────────>│
    │   mouse button=0 → _grabHandler.confirm() (IDLE)                        |
    │   finger         → starts the next drag segment; Confirm button ends it |
    │   button=2       → _grabHandler.cancel()  (IDLE)                        |
    │                                                                         |
    ├─ S_FACE_EXTRUDE ───────────────────────────────────────────────────────>│
    │   button=0 → set _activeDragPointerId ← do NOT confirm yet             |
    │              (wait for pointermove to set distance, confirm on up)      |
    │   button=2 → _faceExtrudeHandler.cancel() (IDLE)                        |
    │                                                                         |
    ├─ editSubstate === '2d-sketch' ─────────────────────────────────────────>│
    │   ray hits ground plane → EO_2D_SKETCH_DRAW                             |
    │   _controls.enabled = false   ← orbit must not interfere with draw      |
    │   set _activeDragPointerId                                               |
    │                                                                         |
    ├─ selectionMode === 'object' ───────────────────────────────────────────>│
    │   hit object → selected; mouse only: S_QUICK_DRAG                       |
    │                (a finger orbits, and a long press opens the menu)       |
    │                _controls.enabled = false                                |
    │                set _activeDragPointerId                                  |
    │   no hit     → mouse only: S_RECT_SELECT (a finger deselects)           |
    │                set _activeDragPointerId                                  |
    │                (_controls stays ENABLED — orbit must remain usable)     |
    │                                                                         |
    └─ editSubstate === '3d' ────────────────────────────────────────────────>│
        re-run hit test (touch has no prior pointermove)                      |
        → _hoveredFace / _hoveredVertex / _hoveredEdge refreshed              |
        → _editSelHandler.handleEditClick()                                   |
        → a finger on a face: _faceExtrudeHandler.start() (S_FACE_EXTRUDE)    |
                                                                              ▼
                                              DRAG (_activeDragPointerId set)
                                                  |
                                                  | pointermove (same pointerId)
                                                  |── S_RECT_SELECT: update overlay rect
                                                  |── S_QUICK_DRAG: move object(s)
                                                  |── EO_2D_SKETCH_DRAW: update rect p2
                                                  |── S_FACE_EXTRUDE: update distance
                                                  |── S_GRAB_ACTIVE: apply grab
                                                  |
                                                  | pointerup (same pointerId)
                                                  │   wasDragging = true
                                                  │   _activeDragPointerId = null
                                                  │──  S_FACE_EXTRUDE → confirm (a finger's tap: stays held)
                                                  │──  EO_2D_SKETCH_DRAW → _sketchDrawHandler.confirm()
                                                  │──  S_RECT_SELECT → _rectSelHandler.confirm()
                                                  │──  S_QUICK_DRAG → _confirmQuickDrag()
                                                  v
                                              IDLE
```

### Secondary touch (second finger)

```
DRAG (_activeDragPointerId set) + second touch arrives
    |
    pointerdown (e.pointerType === 'touch', different pointerId)
    |
    ├─ S_RECT_SELECT
    │   → cancel rect selection
    │   → _activeDragPointerId = null   ← release ownership
    │   → return                        ← OrbitControls takes two-finger gesture
    │
    └─ any other drag state
        → return (secondary touch ignored; primary drag continues)
```

### Canvas target guard

`pointerdown` is registered on `window` (to support drag-outside-canvas).
This means it fires for toolbar button taps, overlay menus, etc.

```
pointerdown fired
    |
    if e.target !== canvas → return immediately
    (toolbar click listeners handle these via the 'click' event instead)
```

Without this guard, a toolbar tap fires `handleEditClick` (clears face/vertex/edge
selection) **before** the button's own `click` handler fires — because `pointerdown`
precedes `click`. The classic failure, when Edit · 3D still had an "Extrude" button: tapping it
cleared the face selection.

### Face extrude confirm flow (touch vs. desktop)

```
Desktop:
  left-click (pointerdown+pointerup without move) → confirm immediately on pointerup

Touch:
  touch a face → _faceExtrudeHandler.start(), _activeDragPointerId set (pointerdown)
      |
      Drag finger → pointermove updates distance
      |
      Lift finger → pointerup: wasDragging=true → confirm()

  tap a face without dragging → the face stays held, for a typed number or the next drag,
      until Confirm or Cancel (#621)

  tap "Confirm" toolbar button → fires both pointerup AND click
      pointerup: wasDragging=false (no canvas drag started) → skip confirm
      click:     → confirm()   ← only this path fires
```

The `wasDragging` guard prevents double-confirm when the toolbar button is tapped.

---

## Mobile Toolbar State Machine

On narrow screens and on every touch screen (`toolbarPresence`), a floating toolbar replaces keyboard shortcuts.
Every state shows the same six slots; what a state cannot do is locked or left as an empty place,
never removed (ADR-204). The buttons of each state: `docs/code_contracts/ui_layout.md` § Mobile Toolbar
Stability (the one table).

A face tapped with a finger stays held (`S_FACE_EXTRUDE`) until Confirm or Cancel, so that the distance can be
typed; a face dragged confirms when the finger lifts (#621).

Toolbar button taps use `click` events, not pointer events, so they are
unaffected by the canvas target guard above.

---

## Internal Component State Machines

### Design workflow (required before implementation)

Whenever you introduce a stateful component — a cache, an async flag, a lifecycle
object — draw its state machine here **before writing the implementation**.
The critical question that must be answered for every accessor method:

> **"What does this method return / do in each state?"**

This question, asked at design time, prevents an entire class of bug where callers
receive `null` or stale data and silently fall back to a wrong value.

The checklist:

```
1. Name every possible state the component can be in.
2. Draw all transitions (what event causes each transition).
3. For each public accessor / method:
      - specify its behaviour in every state
      - choose one of: (a) compute on demand (self-healing)
                       (b) throw / assert (precondition violated)
                       (c) eager init (UNINIT state impossible by construction)
      - "return null" is NOT an acceptable answer — it transfers the problem
        to every caller and will be mishandled by N−1 of them.
4. Document the chosen strategy here and in CODE_CONTRACTS.
```

---

### `_worldPoseCache` (SceneService)

**Why this exists here**: 11 of 14 `worldPoseOf()` call sites were missing a
freshness guard because the cache's lifecycle states were never formally designed.
Every accessor silently fell back to `(0,0,0)` before the animation loop had run.
(See PHILOSOPHY #23.)

**States**

```
UNINIT ──[_updateWorldPoses() first call]──→ VALID
VALID  ──[invalidateWorldPose(frameId)]────→ STALE  (entry removed from Map)
STALE  ──[_updateWorldPoses()]─────────────→ VALID
```

`UNINIT` = `_worldPoseCache` is empty (app start, or after `_worldPoseCache.clear()`).
`STALE`  = one or more entries have been removed by `invalidateWorldPose()` but
           `_updateWorldPoses()` has not yet rerun (e.g. during undo/redo, between frames).

**Accessor contract**

| Accessor | UNINIT | VALID | STALE |
|----------|--------|-------|-------|
| `worldPoseOf(id)` | auto-heal: calls `_updateWorldPoses()`, then returns entry | return cached entry | auto-heal: calls `_updateWorldPoses()`, then returns entry |

Strategy chosen: **(a) compute on demand** — `worldPoseOf()` calls `_updateWorldPoses()`
on cache miss so every caller always receives a current pose regardless of when it is
called relative to the animation loop.

```javascript
// SceneService.js
worldPoseOf(frameId) {
  if (!this._worldPoseCache.has(frameId)) this._updateWorldPoses()
  return this._worldPoseCache.get(frameId) ?? null
}
```

**Transition triggers**

| Transition | Trigger | Called by |
|------------|---------|-----------|
| → VALID | `_updateWorldPoses()` | animation loop (every frame) + `worldPoseOf()` on cache miss |
| → STALE | `invalidateWorldPose(id)` | `MoveCommand.apply()` during undo/redo |
| → UNINIT | `_worldPoseCache.clear()` | `_clearScene()` |

---

### `context.wizard` — Guided-intake wizard FSM (ADR-063 Phase 3)

**Why this exists here**: the wizard has 3+ states and its illegal transitions
(advancing past an unsatisfied step, a bulk confirm that bypasses review) are doc
quality accidents — 核 §1.4 requires the machine before the components. The state
was designed in ADR-063 §4 before `WizardPanel` was written.

**States** (stored in `uiStore.context.wizard`, replaced wholesale — a
discriminated union like `context.grasp`, illegal shapes unrepresentable)

```
null (inactive)
  ──[startWizard() — onWizardStart]──────────────→ { defId, status:'step', index:0 }
step(k)
  ──[next, wizardStepGaps === []]────────────────→ step(k+1)   (k < last)
  ──[next, wizardStepGaps === [] , k === last]───→ review
  ──[next, wizardStepGaps ≠ []]──────────────────→ step(k)     (SAME state returned — blocked with printable reasons, never silent)
  ──[back, k > 0]────────────────────────────────→ step(k−1)
  ──[back, k === 0]──────────────────────────────→ step(0)     (stays; no underflow)
  ──[exit — onWizardExit]────────────────────────→ null        (committed steps stay in the doc)
review
  ──[back]───────────────────────────────────────→ step(last)
  ──[finish — onWizardFinish]────────────────────→ null        (+ contextSetTab('matrix'); a view transition, NOT a commit)
any
  ──[contextStart / contextEnd]──────────────────→ null
```

**Guards / invariants**

- `next` is gated by the pure `wizardStepGaps(def, state, doc)` — it counts only
  **committed** doc entries (step-local form drafts are transient and never a
  second source, §1.1). The controller enforces the gate against the
  authoritative `ContextService.getDoc()`; the panel derives the same list from
  the projected slice for display (one predicate, two projections — no silent
  disabled, PHILOSOPHY #11).
- Every step confirm is an immediate CommandStack doc commit (the existing
  `onAddDocEntry` path) — exiting mid-wizard always leaves a valid, undoable
  working doc. There is no all-or-nothing modal commit (ADR-063 §4).
- Sole writer: `ContextController` via the pure `WizardCatalog` transition
  functions (`startWizard` / `nextWizardState` / `prevWizardState`). The panel
  only reads and fires `onWizard*` callbacks (same discipline as the grasp FSM,
  ADR-057 / PHILOSOPHY #5).

---

### `tour` — Onboarding tour FSM (ADR-065 Phase 6)

**Why this exists here**: the tour has 3+ states and a wrong hint is an
experience accident (核 §1.4 trigger — designed in ADR-065 §2 before the
components). It is user-visible APP state (which quest is open), NOT
presentation history — the deliberate ADR-065 §2 carve-out from ADR-062's
"no presentation state in the uiStore".

**States** (stored in top-level `uiStore.tour`, replaced wholesale — a
discriminated union like `context.grasp`/`context.wizard`)

```
null (not shown: not started on touch, or persisted ee_tour flag)
  ──[boot, fine pointer, no ee_tour — startTour(facts)]→ { status:'active', step:firstOpen }
  ──[onTourRestart — Start menu / empty scene, any input]→ { status:'active', step:firstOpen }
active(step)
  ──[fact source fires, step.done(facts)]──────────────→ active(next open step)   (satisfied steps SKIPPED)
  ──[fact source fires, last step done]────────────────→ { status:'done', trail } (+ persist ee_tour='done')
  ──[fact source fires, step still open]───────────────→ active(step)             (SAME reference — no store write)
  ──[malformed facts]──────────────────────────────────→ active(step)             (held, never advanced on garbage)
  ──[corrupt state (unknown step id)]──────────────────→ null                     (no hint beats a wrong hint #11)
  ──[✕ Skip — onTourDismiss]───────────────────────────→ null                     (+ persist ee_tour='dismissed')
done
  ──[✕ Close — onTourDismiss]──────────────────────────→ null
```

**Guards / invariants**

- Two trails (pure `TOUR_TRAILS` in `src/view/TourMath.js`), which share add → select. In a
  scene **without a robot**: grab → edit → extrude (`shape`). **With one whose arm is chosen**
  (Issue #617): far (out of its reach) → ask (`Can … reach it?` exists) → near (the answer is
  yes) → pose (`Show this pose`) (`reach`). `trailOf` reads the scene only while a shared step
  is open; after it the step itself says the trail, so opening a layout later changes nothing.
  `done` carries the trail, for its last words. Every `done` predicate reads only **committed** facts:
  Solid count, the committed selection **by kind** (`TOUR_SELECTION`:
  `none` / `box` / `other` — decided by `instanceof Solid`), `selectionMode`, and
  the last CommandStack landing `{label, phase}` (a landing is a committed
  operation — optimistic previews never land).
- `add` is completed by the user's own add **of a box** — a push landing whose
  command's `addedEntity` is a `Solid` (by type; the `Add "…"` label is shared by
  annotations and sketches — PR #507 review), **not** by
  the Solid count: the boot Cube and a loaded layout's boxes were not added by
  anyone (Issue #482 / #479 — a layout used to open at "2/5 Select it").
  `select` / `grab` / `edit` act on a **box**; a selected robot satisfies none.
- **The words follow the scene; progress does not.** Each step declares its
  `mode` and whether it `needsBox`. When the current facts break either, the
  card shows `tourDetour(step, facts)` in place of the step's instruction (e.g.
  "You are in Edit Mode. Go back to Object Mode first — press Tab"), and the
  anchor pulse is suppressed (`tourAnchor` → `null`). The open step itself does
  not change. The facts the card reads are `uiStore.tourFacts`, a display copy
  written by the same writer in the same call (`_updateTour()` writes it on every
  fact event, even when the state does not move).
- The words have a second version for touch (`touch`, Issue #490), which names no
  key. In Edit Mode the box being edited counts as the selected box: entering the
  mode drops the selection, and `edit` could not be completed while it did not.
- Progress only moves FORWARD (`nextTourState` never regresses — undoing the
  added box does not resurrect the add quest; the affordance was demonstrated).
- Fact sources → `AppController._updateTour()`: CommandStack landing listener,
  `objectAdded`, `objectRemoved`, `activeChanged`, every selection transition
  (`SelectionManager._apply`), `setMode()`, and the store's `context.checks` / `context.armCheck`
  (an answer comes after the edit that asked for it). Sole writer: AppController
  (PHILOSOPHY #5); `TourCard` and the Outliner anchor pulse only read.
- An active overlay (Context / demo / template gallery), or a drawer open on the
  narrow layout, suppresses rendering
  via the shared `tourVisible` predicate WITHOUT mutating the FSM — the quest
  resumes when the overlay closes.
- Persistence is a display **setting** (ADR-065 Widening 3): only the
  done/dismissed flag (`localStorage.ee_tour`) survives the session; the
  progression itself persists nowhere.

---

### `stage` — the screen claim (ADR-113, absorbing ADR-089's `home`)

**Why this exists here**: taking the whole screen touches the **boot flow** (a
hard-to-reverse app entry) and decides what the user is looking at. Until
ADR-113 the launch Home screen (`home`, ADR-089) and the New Project gallery
(`templateGalleryOpen`, ADR-051) were **two independent fields at the same
z-index 300**, so "how many full-screen claims are up" had no field at all and
the winner of a tie was `UIShell.jsx`'s mount order — 原則 #31's "cardinality is
a state that does not look like one". They are now **one slot**, which makes
two-at-once unrepresentable rather than merely discouraged.

The **skip preference** remains a persisted display setting
(`localStorage.ee_home`), NOT part of the state (§1.1 — settings/derived never
smuggled into the state).

**States** (stored in top-level `uiStore.stage`; claims declared in
`src/view/ScreenClaim.js`)

```
null (nothing claims the screen — the editor is visible)
  ──[boot, no ee_home flag — claimStage(LAUNCH_HOME)]──────────→ { claim:'launch-home' }
  ──[Start ▾ → From a layout template — onOpenHome()]──────────→ { claim:'launch-home' }   (reopen after skip)
  ──[Unexamined / Start ▾ → New Project — openTemplateGallery()]→ { claim:'context-template-gallery' }
{ claim:'launch-home' }
  ──[select layout card — onSelectLayoutTemplate(id)]──────────→ null   (+ compileLayout → importFromJson(clear) → land S-01)
  ──[Empty Project — onStartEmptyProject()]────────────────────→ null   (close onto default boot scene → S-01)
  ──[✕ close — onCloseHome()]──────────────────────────────────→ null   (close onto whatever scene is loaded)
  ──[openTemplateGallery()]────────────────────────────────────→ { claim:'context-template-gallery' }   (swap, never stack)
{ claim:'context-template-gallery' }
  ──[select / fork template — onSelectTemplate(id)]────────────→ null
  ──[✕ or backdrop — onCloseTemplateGallery()]─────────────────→ null
  ──[onOpenHome()]─────────────────────────────────────────────→ { claim:'launch-home' }   (swap, never stack)
any
  ──[toggle "起動時に表示しない" — onToggleHomeSkip(b)]────────→ (same state)   (persists ee_home; NOT a transition)
```

The other two tiers are **not** in this slot and do not transition with it:
`coach` (the mobile gesture hint, auto-dismissing) rides above the stage, and
`dialog` (`uiStore.modal`) rides above both because it asks *about* whatever
holds the stage. Each tier is 0..1 on its own; z-order between tiers is declared
once in `tierZIndex()`, never chosen by a component.

**Guards / invariants**

- Two writers, one each: `AppController` claims/releases `launch-home`,
  `ContextController` claims/releases `context-template-gallery` — both through
  the single pair `claimStage` / `releaseStage` (原則 #1 / #9).
- **Release names its claim.** `releaseStage(LAUNCH_HOME)` is a no-op when the
  gallery holds the stage, so a late close cannot clear a claim someone else has
  taken since.
- Components read `stageIs(stage, CLAIM)` and never their own boolean;
  `HomeScreen` fires `onSelectLayoutTemplate` / `onStartEmptyProject` /
  `onToggleHomeSkip` / `onCloseHome` (same discipline as the tour / wizard panels).
- Layout load rides the **single authoritative path** `compileLayout` →
  `SceneService.importFromJson(scene, {clear:true})` (PHILOSOPHY #1) — Home adds no
  new load logic. Empty Project performs no scene replacement (keeps the default
  boot scene).
- Persistence is a display **setting** (ADR-065 Widening 3, ADR-089 §3): only the
  skip flag (`localStorage.ee_home`) survives the session; the open/null state
  persists nowhere. Boot reads the flag once to decide the initial state.
- Reopen affordance lives in a **fixed** header slot / ⋯ MoreMenu item so a skipped
  Home is never a dead end (PHILOSOPHY #15 / #11).
- A claim that opens behind another is the silent no-op #11 forbids — which is
  exactly what "open the gallery while Home is up" did before ADR-113.
- The ADR-086 deterministic boot slice (no startup ReferenceError) holds on the Home
  path as well.

---

### GSN goal support — 未探索 / 探索中 / 支えあり (PHILOSOPHY #31)

**Why this exists here**: the ledger crossed the 3-state threshold for a `.gsn`
goal's *support* on 2026-07-25 (核 §1.4). This is not a runtime entity, but it is
a state set with an illegal region that used to be reachable in silence: a goal
with **zero** support (0 strategy, 0 solution, 0 sub-goal) rendered identically to
a fully evidenced one, because absence has no node to inspect. The state is now
declared rather than inferred, and the guards are executable
(`gsn_tool.py lint`, CI `pnpm test:gsn`) — the transitions below are enforced, not
described.

**States** (support is structural + a reserved `labels` value; `state` stays the
extension's *freshness* axis and is deliberately orthogonal)

```
unexplored  (labels support-unexplored — nothing named yet, not falsifiable)
  ──[write an assumption naming the check that would settle it]──→ exploring
exploring   (labels support-exploring + ≥1 assumption child — "証拠予定: …")
  ──[run the check; assumption → solution, drop the label]───────→ supported
  ──[decompose instead; add a strategy, drop the label]──────────→ supported
supported   (≥1 strategy / solution / sub-goal, no support label)
  ──[evidence goes stale]───────────────────────────────────────→ (state ToBeReviewed; still supported)
```

**Guards / invariants** — each one is a lint error, not a convention:

- **No undeclared zero.** A goal with no support and no `support-*` label is an
  error. This is the whole point: the empty branch can no longer pass silently.
- **Exactly one declaration.** Two `support-*` labels on one goal is an error.
- **`support-exploring` requires an assumption child.** Without a named check it is
  `support-unexplored` wearing a costume — the label would claim in-flight work
  that does not exist.
- **A declaration of absence dies when support arrives.** A `support-*` label on a
  goal that has gained a strategy/solution/sub-goal is an error, so the forward
  transitions cannot be taken half-way.
- **Support labels are goal-only.** The same label on a strategy or solution is an error.
- Backward transitions (supported → exploring) are not modelled: evidence that goes
  stale moves on the freshness axis (`state ToBeReviewed`), and deleting a branch to
  tidy the tree is forbidden by `/gsn-maintain`'s guardrails — a removed zero is an
  invisible zero again.

---

## CoordinateFrame Body Frame Lifecycle (ADR-037)

### Origin CF is created atomically with every Solid

```
Shift+A → Add Box  /  Extrude Profile  /  Duplicate Solid
    |
    createSolid() / extrudeProfile() / duplicateSolid()
    |   → Solid added to model, objectAdded emitted
    |   → createCoordinateFrame(solid.id, 'Origin', null)
    |       translation=(0,0,0), rotation=identity
    |
    v
OBJECT MODE — Solid selected
    Outliner: Solid
               └── Origin (CF, locked icon, at centroid)
```

### User CF creation — parent is always Origin CF

```
OBJECT MODE (Solid selected)
    |
    Right-click / long-press → "Add interface frame" (named by itself)   OR
    Add menu → "Frame" → S_FRAME_PLACEMENT → click
    |
    Solid already has Origin CF (guaranteed since Solid creation)
    effectiveParentId = Origin CF id
    createCoordinateFrame(originId, name, [worldPos])
    push CreateCoordinateFrameCommand(userFrame)
    |
    v
OBJECT MODE — user CF selected
    Outliner: Solid
               └── Origin (locked)
                   └── Frame.001 (user CF)
```

### Undo Solid creation (AddSolidCommand.undo)

```
Undo AddSolidCommand
    |
    childrenRefs (collected by _selMgr.collectAllDescendantFrames) includes Origin CF
    |
    for each child (reverse order): hide + detach
    detach Solid
    |
    → OBJECT MODE (next object selected or deselected)
```

### Undo / redo of Extrude (ExtrudeSketchCommand)

```
Undo ExtrudeSketchCommand
    |
    find Origin CF via scene.getChildren(solidId)
    deleteObject(Origin CF)   ← disposes meshView
    detachObject(solid)
    reattachObject(profile)   ← Profile survives with its MeshView
    |
    → OBJECT MODE — Profile selected

Redo ExtrudeSketchCommand
    |
    extrudeProfile() → new Solid + new Origin CF (both created fresh)
    |
    → OBJECT MODE — Solid selected
```

### Origin CF lifecycle states

```
ABSENT  ── (before Solid creation)
           Solid created ────────────────────────────────→ PRESENT
PRESENT ── AddSolidCommand.undo() ──────────────────────→ ABSENT
PRESENT ── ExtrudeSketchCommand.undo() ─────────────────→ ABSENT (deleteObject disposes it)
PRESENT ── explicit delete attempt ──────────────────────→ PRESENT (blocked with toast)
PRESENT ── cascade delete (parent Solid deleted) ────────→ ABSENT (detached; undo brings it back)
```

### Origin CF invariants

- `translation = (0,0,0)` in parent-local → worldPos = Solid centroid
- `rotation = identity` in parent-local → worldQuat = `Solid.orientation`
- `name === 'Origin'`
- Always a direct child of a Solid (`parentId = solid.id`)

Protected operations (toast shown, operation blocked):

| Operation | Guard location |
|-----------|---------------|
| Grab / drag | `GrabOperationHandler.start()` |
| N-panel translation | `onFramePositionChange` (no toast: the fields are not offered) |
| N-panel rotation | `onFrameRotationChange` (no toast: the fields are not offered) |
| Rename | `_renameObject()` |
| Delete | `_deleteObject()` |
| Reparent | `_reparentFrame()` — asks `reparentBlockedReason()` |

### TC proxy orientation for Solid (ADR-037 §3) — retired

The TransformControls gizmo is gone from the code; `_attachMobileTransform` no longer exists. On touch a
grab or a rotate shows the axis guide (`_showAxisGuide`) and the toolbar's axis buttons. The diagram below is
kept as the record of what ADR-037 §3 decided.

```
Solid selected → _attachMobileTransform(solid)
    |
    look up Origin CF (direct child with name === 'Origin')
    |
    ├── found:
    │     tcProxy.position   = worldPoseOf(origin).position   (= centroid)
    │     tcProxy.quaternion = worldPoseOf(origin).quaternion (= bodyRotation)
    │
    └── not found (legacy scene, pre-ADR-037):
          tcProxy.position   = getCentroid(solid.corners)
          tcProxy.quaternion = identity   ← world-aligned fallback
```

---

## CoordinateFrame Role under Fixed-Joint SpatialLink (ADR-038)

A CF's **kinematic role** in the constraint graph determines which user operations are
permitted on it every animation frame. The role is derived from `_fixedJointTransforms`
(keyed by SpatialLink.id where `jointType === 'fixed' && semanticType !== 'mounts'`).

### CF kinematic role states

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ State          │ Definition                           │ Managed by           │
├─────────────────────────────────────────────────────────────────────────────┤
│ FREE           │ Not in any fixed-joint chain         │ default              │
│ JOINT_SOURCE   │ _fixedJointTransforms[link.id]       │ fastenFrame()        │
│                │   .sourceId === this.id              │ unfastenFrame()      │
│ SOURCE_ANCESTOR│ parentId chain of JOINT_SOURCE       │ derived (no field)   │
│                │ includes this CF                     │                      │
│ JOINT_TARGET   │ link.targetId === this.id            │ fastenFrame()        │
│                │ (reference/driver frame)             │ unfastenFrame()      │
└─────────────────────────────────────────────────────────────────────────────┘
```

State is **not stored** on the entity — it is queried each operation via:
- `isFastenedSource(cfId)` → JOINT_SOURCE
- `isInFixedJointSourceChain(cfId)` → JOINT_SOURCE **or** SOURCE_ANCESTOR

### State transitions

```
FREE ──── fastenFrame(thisId, targetId) ────────────────────────→ JOINT_SOURCE
FREE ──── fastenFrame(sourceId, thisId) ────────────────────────→ JOINT_TARGET
FREE ──── parentId-chain of a JOINT_SOURCE CF ──────────────────→ SOURCE_ANCESTOR
                                                                   (implicit; no event)

JOINT_SOURCE ──── unfastenFrame(link) ─────────────────────────→ FREE
JOINT_TARGET ──── unfastenFrame(link) ─────────────────────────→ FREE
SOURCE_ANCESTOR ── all JOINT_SOURCE CFs in chain unfastened ───→ FREE
                                                                   (implicit)
```

### Permitted operations per role

| Operation | FREE | JOINT_SOURCE | SOURCE_ANCESTOR | JOINT_TARGET |
|-----------|------|--------------|-----------------|--------------|
| Grab (translate) | ✓ | ✗ toast | ✓ (the body it belongs to: ✗ toast) | ✗ toast while fastened |
| R-key rotate | ✓ | ✗ toast | ✗ toast | ✓ |
| N-panel translate | ✓ | ✓ (the joint still holds: its body moves instead) | ✓ | ✓ |
| N-panel rotate | ✓ | ✗ toast | ✗ toast | ✓ |
| Delete | ✓ | ✓ (link removed too) | ✓ | ✓ |
| Rename | ✓ | ✓ | ✓ | ✓ |

A grab is allowed again when both ends of the fastened link are selected (`checkMoveGuardrail`).

**R-key on SOURCE_ANCESTOR** was previously unguarded (bug #GxGK6; the names are the ones of that time):
- `_applyRotate()` wrote `Origin CF.rotation` using the LIVE `Solid.bodyRotation`
- `_updateFastenedFrames()` corrected `Solid.bodyRotation` each frame
- Each frame `_applyRotate()` read the corrected bodyRot → produced a different
  CF rotation → different constraint delta → bodyRot accumulated unboundedly
- Fix: `RotationHandler.start()` CF branch calls `isInFixedJointSourceChain(obj.id)`,
  which checks both JOINT_SOURCE and SOURCE_ANCESTOR states.

### `_updateFixedJointFrames()` per-frame writes (constraint active)

Every animation frame while `_fixedJointTransforms` is non-empty:

```
JOINT_SOURCE CF:
  ├── source.translation / rotation
  │     under a Solid     ← NOT written: the whole body moves, so they stay what they were
  │     under frames only ← overwritten (world→local back-conversion)
  │     under nothing     ← the world pose itself (a robot base on its stand)
  ├── _worldPoseCache[sourceId] ← overwritten with solver result
  └── source.meshView     ← updatePosition, updateRotation, updateConnectionLine

SOURCE_ANCESTOR CFs (chain between JOINT_SOURCE and rootSolid):
  ├── _worldPoseCache[cf.id]  ← re-propagated from new Solid kinematics
  └── cf.meshView             ← updatePosition, updateRotation, updateConnectionLine

rootSolid (Solid in JOINT_SOURCE's ancestor chain):
  ├── position / orientation ← `restorePose()`, computed from the source's world pose
  │                            and the unchanged local chain (corners follow)
  ├── meshView.updateGeometry
  └── meshView.updateBoxHelper
```

JOINT_TARGET CF is **read-only** for the constraint: only `_worldPoseCache[targetId]`
is consumed; target entity fields are never written by `_updateFixedJointFrames()`.

---

## Robot roster — 0 / 1 / N robots (ADR-090)

**基数そのものが状態である**実体 (原則 #31)。`mode` や `status` と違って欄が無いため
状態に見えないが、遷移を誤ると事故になる (0 台のまま grasp を解く = 原点に立つ
無限リーチの幽霊ロボットで「候補が出た」と表示する) ので、クラスより先に確定した。

### 状態集合と遷移

```
                    ┌──── seed (新規 boot シーンのみ ─ ensureRobotFrames({seed:true})) ────┐
                    ▼                                                                      │
              ┌──────────┐   addRobot()      ┌────────────┐   addRobot()    ┌───────────┐
              │  none    │ ───────────────▶  │   single   │ ──────────────▶ │   multi   │
              │  (0 台)  │ ◀───────────────  │   (1 台)   │ ◀────────────── │  (N 台)   │
              └──────────┘  delete (要確認)  └────────────┘  delete (要確認) └───────────┘
                    │                              │                              │
   grasp: no-robot (理由つきで停止)      grasp: 暗黙に 1 台を選択     grasp: 明示選択が無ければ no-robot
```

- **権威**: scene (`objects` 内の base/tcp CoordinateFrame 対)。解決は
  `domain/robotFrames.js: resolveRobots()` の 1 箇所 (§1.1)。同一性は base フレームの
  **entity id** — 名前ではない (rename は label 変更にすぎない)。
- **禁止遷移**: **入口通過による none → single** (`importFromJson` / `loadScene` は
  upgrade のみ)。これを許すと台数の真実の源が scene から seed 規則へ戻り、
  ユーザーが削除した 0 台がテンプレ読込で復活する (ADR-090 §力学(4))。
  機械側の問い所は `src/RobotRosterAuthority.test.js` (seed 呼び出しの個数を数える)。
- **guard**: 各遷移の前提は名前付き述語に集約 (原則 #25) —
  `selectRobot(robots, selectedId)` が「どれのことか」を、
  `robotCardinality(robots)` が 0/1/N を返す。呼び出し側で数を数え直さない。
- **削除**: 0 台への遷移を含むため `Origin` のような無条件禁止ではなく **確認**
  (`showConfirmDialog` — 「無言で消える」だけを潰す)。undo は base・flange・tcp とその先を一緒に復元
  (`AddRobotCommand` / `DeleteCommand`)。

### 各ロボットの TF ロール (`CoordinateFrame.robotRole`)

```
world ──▶ base (robotRole:'base') ──▶ flange (robotRole:'flange') ─┬▶ tcp (robotRole:'tcp') = ハンド
                                                                   └▶ ハンドカメラ (camera を持つ座標系)
          保存する辺: world → base (据付け)、flange → tcp、flange → カメラ (それぞれの取付け)
          導出する辺: base → flange = FLANGE_REST_POSE (URDF FK)。腕が言うので保存しない (ADR-151 / ADR-275)
```

- 1 台につき base ちょうど 1、flange ちょうど 1、tcp は `0..1`。flange は base と一緒に生まれて
  一緒に消え、単独では動かせず、消せない。flange の無いロボットは前のファイルの中だけに在り、
  入口で足される。アタッチメントやブラケットの実体は無い (当事者 2027-01-02、ADR-275 D3): 厚みは
  ハンドやカメラの、フランジからの位置に入る。
- tcp 0 個は正当で、意味は ADR-151 で
  「ロボットとグリッパの接点 (取付け) が未宣言」に確定した — 把持探索は理由つきで
  止まり (既定のツール長で埋めない)、腕はツールも印も描かない。
- **tcp の取付けの形**: いまの形は 1 つ (flange の子)。前のファイルには、base の子で `mountedOn:'flange'` と
  言う形 (ADR-151) と、何も言わない形 (それより前、base 相対) が在る。シーン入口の
  `_upgradeLegacyRobotFrames` だけが、どちらも flange の子へ直す (前者は値のまま、後者は既定の取付けへ置換し
  件数を `robotTcpMountReset` で警告)。一方向なので図は起こさない (台帳の行 `tcp の取付けの形` が累積器)。
- 書き手は `SceneService._setRobotRole()` の 1 箇所で、`robotRoleChanged` を発行する
  (Outliner のロボットの行と grasp パネルの roster は購読側 — 原則 #5/#18)。
- レガシー経路: role 欄を持たない scene / DSL は名前 (`robot_base` + `parentId===null`)
  で 1 台だけ解決し、シーン入口で role を刻む (`_upgradeLegacyRobotFrames`) ので
  名前解決は移行ランプに留まる。

### grasp-search FSM への影響

`context.grasp` の判別 union に `no-robot` が加わった (7 状態)。`no-layout` の直後に
評価され、**BFF へは何も送らない**: 理由つき toast + パネルの gap 表示で止まる
(原則 #11 — 入力が消費されて何も起きない状態を作らない)。ワイヤ形状は ADR-084 の
単数 `robot { base, tcpOrientation }` のまま — 同一性はフロント側の関心なので
契約 (`packages/grasp-contract`) と `core/` は本 ADR で一切変わらない (原則 #29)。

---

## Vision camera roster — 0 / 1 / N cameras (ADR-164 D3)

ロボットの名簿の**双子**だが、**0 の意味が違う**: ロボット 0 台は探索を止める (前提が無い)、
カメラ 0 台は止めない (見えるかを**問わない** — 可視性の段がすべてを通す)。基数そのものが
状態なのでクラスより先に起こす (累積 3 状態 — 核 §1.4)。

```
              ┌──────────┐  Add ▸ Camera /     ┌────────────┐  Add ▸ Camera /   ┌───────────┐
              │  none    │  「カメラにする」 ▶  │   single   │  「カメラにする」▶│   multi   │
              │  (0 台)  │ ◀──────────────────  │   (1 台)   │ ◀──────────────── │  (N 台)   │
              └──────────┘  削除 / 「カメラに    └────────────┘  削除 / 解除       └───────────┘
                    │        しない」 (undo 可)          │                              │
   grasp: camera を載せない (問わない)   grasp: 暗黙に 1 台から問う    grasp: 明示選択が無ければ no-camera
```

- **権威**: scene (`camera` 宣言を持つ CoordinateFrame)。解決は `domain/visionCamera.js:
  resolveCameras()` の 1 箇所、同一性は `isCameraFrame()` (`IDENTITY_RULES`)。選択の所有者は
  `GraspController._selectedCameraId`、投影は `context.cameras` (読み取り専用)。
- **guard**: `selectCamera(cameras, selectedId)` — 0 → null (問わない)、1 → その 1 台、N → 明示選択か null
  (「先頭が勝つ」は無い)。選ばれたカメラが消えると選択は `refreshCameras` で落ちる。
- **禁止遷移**: 入口通過による none → single (読み込み・テンプレがカメラを足すことは無い —
  カメラはユーザーが置くか、文書が宣言したものだけ)。
- **宣言の状態** (`cameraDeclarationOf`): `declared` (画角あり / なし) / `malformed` の 2 — 未宣言のカメラは
  存在しない (宣言が無ければカメラではない)。`malformed` は Run を `no-camera` で理由つきで止める。

### grasp-search FSM への影響

`context.grasp` の判別 union に `no-camera` が加わった (9 状態)。N 台で未選択、または選ばれた
カメラが読めないときだけ。**0 台では入らない** (その場合は `camera` キーを載せずに進む)。
ワイヤの `camera` は 1 個のまま — どのカメラかはフロントの関心で、契約と `core/` は変わらない (原則 #29)。

---

## Commit observation metadata — 未刻印 / 刻印済 / 空洞 / 刻印不能 (ADR-092 → ADR-116)

コミット 1 個が持つ観測トレーラ (`Model-Effort` / `Task-Class`) の有無と中身。
第 3・第 4 の状態は**不在の終端**と**在るのに何も言っていない状態**なので、
どちらも状態に見えない (原則 #31) — 明示的に置く。

**ADR-116 で主経路が変わった。** 刻印はコミット生成の**後** (PostToolUse の amend) から
**前** (`prepare-commit-msg`) へ移り、「刻印不能」へ落ちる辺は主経路から消えた。

```
   PreToolUse ── .git/claude-commit-context を置く (根拠。マーカーの存在 = 帰属)
        │
        ▼
   git commit ──▶ prepare-commit-msg ──▶ ┌──────────┐
   (Claude)       主経路・SHA 不動        │  刻印済   │
        │         連鎖しても刻める         └──────────┘
        │                                      ▲
        │  マーカー無し / 古い / hook 未配線        │ PostToolUse (amend --only)
        ▼                                      │ 予備経路・冪等
   ┌──────────┐ ───────────────────────────────┘
   │  未刻印   │
   └──────────┘ ───▶ ┌────────────┐
        │  予備経路でも  │  刻印不能   │ ← test:trailers が個数で数える
        │  push 済み     └────────────┘   (baseline 14 — 主経路の配線前に出たもの)
        ▼
   ┌──────────┐
   │   空洞    │  トレーラは在るが transcript が読めず unknown/unknown
   └──────────┘  被覆率の分子に入るので刻印済と分けて数える (baseline 0)
```

- **権威**: 主経路 `.githooks/prepare-commit-msg`、予備経路
  `.claude/hooks/commit-trailers.sh` (PostToolUse)。**両方とも導出はしない** —
  規則は `scripts/commit-meta.mjs` の純粋関数 1 箇所を参照する (§1.1)。二重実装
  すると遡及分類と新規分類が静かにズレる。予備経路は冪等 (同じ値なら no-op) なので
  二重刻印にはならない。
- **帰属の判別はマーカーの鮮度ただ 1 つ。** 人が自分の端末で打った commit には
  マーカーが無いので、主経路は何もしない。マーカーは使い切り (刻んだら消す) で、
  鮮度は 300 秒。窓を広げると人のコミットを巻き込み、狭めると刻み漏れが増える —
  どちらの側に倒れても `pnpm test:trailers` が個数で見せる。
- **禁止遷移**: **公開済みコミットの刻印** (予備経路のみ)。`git branch -r --contains
  HEAD` が非空なら何もしない — amend は SHA を変えるので、push 済みを書き換えると
  履歴が分岐する。主経路はコミット生成前なのでこの遷移自体が存在しない。
- **guard**: 主経路は merge / squash のメッセージ源で素通り。予備経路は rebase /
  merge 進行中・detached HEAD・マージコミット・直近 300 秒に新しいコミットが無い
  (= コマンド失敗) のいずれかで素通り。判定のどこかが失敗しても fail-open
  (統治の hook がユーザーの作業を壊さない)。
- **副作用の告知**: 予備経路の刻印は SHA を変えるため、`additionalContext` と
  `systemMessage` で `before → after` を告げる (原則 #11 — 黙って変えない)。
  主経路は SHA を動かさないので告知が要らない。
- **残る欠測** (数える対象): 1 つの Bash 呼び出しで 2 つ以上 commit すると、
  マーカーは使い切りなので 2 本目以降は主経路で刻まれない (予備経路が HEAD だけ
  拾う)。`core.hooksPath` が張られていない clone も同様に予備経路だけになる。

---

## Map annotation motion — entering / idle / exiting / hidden × urgent × reduced (ADR-093 · ADR-166 M3b)

Map 注釈ビュー (`AnnotatedPointView` / `AnnotatedLineView` / `AnnotatedRegionView`) の
**運動**の状態。台帳の閾値 (3 状態以上) を跨いだので図を起こす。重要なのは
**1 本の軸に潰さないこと**: ライフサイクル軸 × 直交する修飾子であり、平坦な集合ではない
(平坦化すると `entering` かつ `urgent` のような正当な組み合わせが表現不能になる —
不正状態ではなく*正当*状態を消してしまう)。

**ADR-166 M3b でライフサイクル軸が 2 → 4 相になった。** それまで `mesh.visible` 1 欄が
「ユーザーにとってまだ在る (選べる・数えられる)」と「描かれている」の 2 事実を兼ねていたので、
soft delete は光を瞬時に消すことしかできず、退場 (P9 — 出現の対) を描ける相が無かった。
欄を 2 つに割った: **`present`** (論理 — view の `visible` getter、hit-test が読む) と
**drawn** (描画 — 相から導出し `_setDrawn` だけが mesh に書く)。

```mermaid
stateDiagram-v2
    [*] --> entering : construct (present, bornAt 未刻)
    entering --> idle : t − bornAt ≥ ENTRY_POP (0.28 s)
    entering --> exiting : setVisible(false) [刻印済 = 見られた]
    idle --> exiting : setVisible(false)
    exiting --> hidden : t − exitAt ≥ EXIT_FADE (0.22 s)
    exiting --> entering : setVisible(true) (退場中の undo — 入場をやり直す)
    hidden --> entering : setVisible(true) (soft delete の undo)
    entering --> hidden : setVisible(false) [bornAt 未刻 = 一度も描かれていない]
```

| 相 | `present` (pickable) | drawn | 包絡 (`lifecycleEnvelope`) |
|---|---|---|---|
| `entering` | ✅ | ✅ | 入場の pop (outBack の scale × outCubic の opacity) |
| `idle` | ✅ | ✅ | 恒等 (1, 1) |
| `exiting` | ❌ | ✅ | 光が消える — `exit` 曲線 (inCubic) で opacity 1→0、scale 1→`EXIT_SHRINK` (0.85) |
| `hidden` | ❌ | ❌ | (描かない) |

- **不変条件**: `present ⇔ 相 ∈ {entering, idle}`。`PHASE_TRAITS` が相ごとに宣言し、
  未宣言の相は throw (原則 #31)。`exiting` は**描かれているが選べない**唯一の相。
- **禁止遷移**: `exiting → idle` (退場中の注釈が show なしに戻る)、表示中の注釈への
  `setVisible(true)` による再入場 (在るものを再表示するのは境界の瞬間ではない — 文脈オーバーレイは
  全実体に setVisible(true) を呼ぶ)。
- **時計**: setter は時計を持たないので、hide は退場を**武装** (`exitPending`) するだけで、次の
  tick が `exitAt` を刻む (`lifecycleStamp`)。入場の `bornAt` と同じ「最初の tick が刻む」形。
- **reduced**: 中間相を持たない — `entering` は即 `idle`、`exiting` は即 `hidden`
  (在る/無いという情報は残り、間の動きだけが落ちる — 原則 #30)。
- **誰が退場を tick するか**: soft delete は `detachObject` で実体を `_scene.objects` から外す。
  描画ループはそこしか歩かないので、外された view は誰にも tick されず、光が凍る。
  AppController の `_exitingAnnotations` が受け持つ — **`objectRemoved` で入れ** (義務を発火する
  事象の側に書く — 原則 #32)、`objectAdded` (undo) と `drawn === false` (退場完了・dispose) で出す。
  MotionGovernor には預けない (予算超過で間引かれると、描かれたまま止まる)。
- **基数**: 退場中も `0..N`。複数選択の削除は N 個が同時に退場する — 1 つの削除は 1 つの事実なので
  スタッガーしない (振付の「触った点からの距離順」は、削除には触った点が無い)。

```
  直交する修飾子 (どちらもライフサイクル軸と独立に立つ)

     urgent   ← ドメインの違反アラーム (setTactTimeViolated / setToleranceViolated /
                setTactViolated / setContainsViolated) — 周期を詰め、色を danger に
     reduced  ← OS 設定 (単一境界 src/theme/motion.js の購読)
     selected ← setObjectSelected。ADR-166 M3b で 0↔1 の**途中を持つ**ようになった:
                選択の度合い `selectionLevel` が `land` 曲線 (outExpo, SELECT_LAND 0.24 s) で
                動き、光の強さ (×1.4) と床の光の大きさ (×1.15) と線幅を運ぶ。区間 =
                {要求が変わった時点の度合い, 時刻, 目標} の写しなので、途中で反転しても画面上の
                光から続き跳ねない (原則 #24 — 区間の始点は変化の時点の写しで、出した
                フレームから読み戻さない)。同じ要求 2 回では区間を作り直さない。
                白い BoxHelper は退役 (選択を言う第二の表現だった)。名札の強調は
                setObjectSelected が唯一の書き手。urgent は全ての度合いより上。

  状態ではない入力 (ADR-166 M3a)

     elevation ← AppController が毎フレーム viewElevation(camera) で導出し tick に渡す
                 (床の光と光の幕の受け渡し。記憶しないので閉路は無い — 原則 #24)
```

- **権威**: 各 view の `tick(t)` が**唯一の書き手**。位相・曲線は純粋
  `MapVisualMath` が返し、view はそれを scale/opacity へ適用するだけ (原則 #3)。
  `updateScale()` は基準スケールだけを記録し、アニメーション値は書かない — 書くと
  同じチャンネルに 2 人の書き手が生まれる (原則 #4)。
- **基数が本体の状態**: 実体は `0..N`。0 = 空のマップ (tick される view が無い) は
  正当。**N が問題の所在**で、位相が全個体で同一だと「全部が同時に動く」
  = lockstep になる。これは 1 個で試すと**絶対に見えない** (原則 #31)。位相は
  `phaseFor(entityId)` で同一性から導くので、実体が増えるほど散る。
- **禁止**: 幾何 (位置) や名前から位相を導くこと。ドラッグ中/リネーム時に位相が
  飛び、アイドルが痙攣する。id だけが安定同一性であり所有者は `SceneService`。
- **`reduced` は情報を落とさない**: パークしたリング・凍結ハッチ・中間帯の fill・
  停止した bead が残る (原則 #11/#30)。「動きを止める」が「見えなくする」に
  退化しないことは `MapVisualMath.test.js` が全 export について機械で検査する。

---

## 提案 (proposal) — 提案 / 承認 / 取り下げ / 却下 (ADR-104 D3 · 却下は ADR-165 PR2)

実装は `src/context/Proposal.js` (純粋な遷移表 + guard) と `ContextService` の
`proposeChange` / `approveProposal` / `withdrawProposal` / `rejectProposal` (+ 各 undo)。台帳側の行は
`docs/STATE_LEDGER.md` の本表。**この図が先に在り、コードが後から来た** —
核 §1.4 の「クラスを書く前に状態を論理設計する」の実例なので、順序を残しておく。

鍵を持たない実体・変数を動かそうとしたときに生まれる差分。**「動かそうとすること
はできる」= 提案**であり、これは repo が既に統治している decide / propose の動詞境界
(ADR-056/077) を幾何の編集へ適用したものである。

```
                   鍵を持たない対象へ編集ジェスチャ
                              │
                              ▼
                   ┌─────────────────────┐
      提案者が撤回  │        提案         │  所有者が承認 (guard: G1 ∧ G2)
    ┌──────────────│  from → to + 理由   │──────────────┐
    │              └─────────────────────┘              │
    ▼                        ▲                          ▼
┌──────────┐                 │                    ┌──────────┐
│ 取り下げ │                 │ (guard 失敗は      │  承認    │
│ (終端)   │                 │  ここへ戻る —      │ (終端)   │
└──────────┘                 │  状態は変えない)   └──────────┘
                             └────────────────────────┘
                   提案 ──── 承認できる者が「いいえ」────► 却下 (終端)
```

- **却下 (ADR-165 §PR2 の俯瞰 C / D)**: 承認できる者 (所有者の鍵 / 線の提案なら他のエンドユーザの誰か) が
  終わらせる終端。主張は動かず、証憑も書かない (証憑は合意したことの記録)。`rejectedBy` を残す。
- **線の提案 (ADR-165 D5)**: 対象が合意で凍った線の欄なら、G1 は「所有者の鍵」ではなく
  「**他のエンドユーザ全員**の承認」になる。承認は集合 `approvals[]` に 1 人ずつ積み上がり (同じ鍵は 1 度)、
  揃えた 1 回が上の U1 と同じく主張・状態・証憑を 1 変換で動かす。揃うまで状態は `提案` のまま —
  「一部承認」を状態にしない (集合の大きさで言える)。

- **guard G1 (権限)**: 承認できるのは**対象の所有者の鍵を持つ人だけ** (D5)。
  無効時は理由を同じ述語の返り値から出す (disabled-as-quest / 原則 #11)。
- **guard G2 (楽観ロック)**: `proposal.from === 現在値`。不一致 =
  「提案が書かれた後に誰かが主張を動かした」で、承認は**拒否して理由を出す**
  (ADR-104 U2)。原則 #7 の locking 戦略はここで **optimistic** と決めてある —
  提案を書く側はブロックしない。
- **`stale` という 4 つ目の状態は作らない。** 古びているかは毎回 G2 で**導出**する。
  保存すると導出できる事実の第二の源になる (§1.1 / D4)。
- **承認は 1 コマンド** (ADR-104 U1): 主張を `to` へ書き換える遷移と `Decision` の
  追記は同じ undoable command。「証憑だけ残して主張を戻す」は書けない。
- **差分のない提案は作れない** (D3): `from`・`to`・理由が揃わなければ提案にならない。
  理由はそのまま `Decision.rationale` へ。
- **基数 `0..N`**: 同一変数に複数の提案が**併存する** (後勝ちで上書きしない — U2)。
  0 = 誰も他人のものを触っていない。放置しても現状のまま進むので、衝突とは
  性質が逆 (D4 のカウンタが 3 本に割れている理由)。
- **禁止遷移**: `承認 → 提案` / `取り下げ → 提案` / `却下 → 提案` (終端からの復帰)。再度動かしたい
  ときは**新しい提案**を起こす — 履歴を書き換えず追記だけで進む (U3 と同じ規律)。

## 議題 (agenda item) — 議題 / 決着 / 未決のまま閉会 (ADR-104 D4)

場 (合意する場所) に上がったもの。**議題 = 議題化された衝突 ∪ 提案**。

```
   衝突 (文書から毎回導出・揮発)            提案 (上の図)
          │                                    │
          │ 人が「場に上げる」                  │ 提案は生まれた時点で議題
          ▼                                    ▼
        ┌────────────────────────────────────────┐
        │                 議題                    │
        └────────────────────────────────────────┘
             │                          │
   関与者全員の鍵で解決        │        閉会 (結論が出なかった)
             ▼                          ▼
        ┌──────────┐              ┌──────────────────┐
        │  決着    │              │ 未決のまま閉会    │
        │ (証憑)   │              │ (これも証憑)      │
        └──────────┘              └──────────────────┘
             │                          │
             └──── 再燃は「新しい議題」(supersedes: 前回 id) ────┘
```

- **記録の開始点は人の行為** (D4 の 1 行規則): *導出値は保存しない。人の行為は保存する。*
  衝突そのものは文書から毎回導出できるので**保存しない** — 「場を開いて見ているだけ」
  では何も残らない。議題化・承認・閉会は人の行為で再計算できないので残す。
- **「未決のまま閉会」も証憑**: 結論が出なかったことも結論の一種。議題化が歴史なら、
  一方通行に消すのは筋が通らない。
- **再燃は新しい議題** (ADR-104 U3): `supersedes` 参照を持つ**新規行**として起こし、
  証憑の列は追記のみの線形列に保つ。枝分かれ履歴にすると「どれが今の結論か」の
  権威が枝の数だけ生まれる (§1.1)。来歴は Why タブ (ADR-052) が参照を辿って再構成する。
- **議題化の guard** (#483): 衝突が今も導出され、未解決で、その衝突の決定待ちの議題が無いこと
  (`Agenda.raiseGuards()`)。決定待ちは 1 つの衝突につき `0..1`。`supersedes` は記録 (その衝突の最後の終端の議題)
  から導き、呼び出し側は渡さない。載せた人・閉じた人は必ず名指しされ、画面は誰も仮定しない
  (承認権を 1 つだけ持つときだけその役割が初めから入る)。
- **決着は衝突を解決済みにする** (ADR-199): `Decide` は、その衝突を解く決定を同じ変換で承認する。決定が無ければ、値と理由から
  承認済みの決定を書く (揃わない決着は構築できない — `Agenda.outcomeProblems()`)。議題は `decision` でそれを指す。取り消しは両方を
  戻す。`decision` の無い決着は ADR-199 より前の記録で、衝突は未解決のまま — Floor の行がそう言い、載せ直して決める。
- **決着の guard**: 衝突の解消には**関与する全員の鍵**が要る (既存の n-ary 合同確定と
  同形)。提案の承認は所有者ひとりの鍵 (上の G1)。
- **`decidedBy` は決定時点の鍵集合の部分集合** (ADR-104 U4)。コマンドの引数を
  鍵集合から選ぶ形にして、「持っていない鍵で決めた」を表現不能にする。
  決定時点の鍵集合の基数も焼き込む — 遡って無効化はせず、**当事者が 1 人だった時期の
  決定の個数を数えて出す** (ADR-100 の ratchet と同形)。
- **基数 `0..N`**: 0 = 場に何も上がっていない (正当・頻出)。実装は
  `src/context/Agenda.js` (遷移表 + `settlementGuards`) と `ContextService` の
  `tableConflict` / `settleAgendaItem` / `closeAgendaItemUndecided` (+ undo)。

---

## 解消の段の読み — unresolved / proposed / resolved (#483)

場で解く 1 段 (R6 衝突 1 件、または R7 クラスタ 1 件) が「済んだか」。**保存しない** — 検証器が付ける
`resolvedBy` (どの決定が参照しているか) と、文書の決定の status から毎回導く。

```mermaid
stateDiagram-v2
    [*] --> unresolved
    unresolved --> proposed: 決定が段を参照する (resolvedBy が付く)
    proposed --> resolved: 参照する決定が承認される (agreed / signed)
    resolved --> proposed: 承認の undo
    proposed --> unresolved: 決定の削除 / 参照を外す
```

- **済んだ = `resolved` だけ。** 述語は `isSettled` (`src/context/PersonaProjection.js`) ただ 1 つで、
  場のヘッダー・Cluster のバッジ・祝いの演出・author の衝突行はすべてこれを数えた `settlementCensus` を読む。
  `resolvedBy` の有無を「済んだ」に読む 2 つ目の読みが #483 の欠陥だった (提案しただけで ✓ と祝いが出た)。
- **ヘッダーの数も同じ述語で数える** (#483): 承認済みの衝突は R6 が導出し続けるが、ヘッダーは未解決の衝突だけを数える
  (`agendaCounters` の `openConflicts` は必須 — 欠けたら throw)。全段が承認されたら、場のヘッダーは次の一手を 1 つ出す
  (`nextStepAfterApproval`: 質問 → 通っていない検査 → 保存)。
- **禁止**: `proposed` を済んだと数えること (ヘッダーの ✓ / `conflicts-cleared` の祝い)。
- **基数**: 段は `0..N`。0 は「解く物が無い」と宣言して言う (「✓ No conflicts」)。

---

## 判定基準の線 — 聞き取り中 / 合意済み vN / 変更提案中 (ADR-165 D5)

実装は `src/context/CriteriaLine.js` (PR2 — 状態・版・drift・履歴はすべて導出、保存するのは人の行為だけ:
`criteriaAgreement {agreed, pending}` と提案の `approvals[]`)。guard (合意) の前半 = 未聴取の個数は
`CriteriaElicitation.countUnheard` (PR1)。核 §1.4 の閾値 (3 状態) を跨いだので、クラスを書く前に
ここへ起こした。線 = エンドユーザ全員 × (比重 + 全要素の `{期待値, 重み}`) — census と同じ母集団
(PR2 の俯瞰 B)。合意後の変更は上の **提案** (ADR-104 D3) をそのまま使い、新しい状態機械を足さない —
増えたのは「線の版」と、提案の終端 `却下`。

```
                 エンドユーザ 1..N を宣言
                          │
                          ▼
   ┌──────────────► 聞き取り中 ◄─── 期待値・重みを答える / 見た後の変更 (履歴に追記)
   │                      │
   │                      │ guard: 未聴取 = 0 ∧ 全員が「合意する」
   │                      ▼
   │               合意済み v1 ─────────────┐
   │                      ▲                 │ 誰かが線を動かす (緩め・締めとも)
   │  承認 (他の全員)      │                 ▼
   │  → 版 +1 ────────────┤          変更提案中 (= 提案 · ADR-104)
   │                      │                 │
   │  却下 / 取り下げ ─────┘◄────────────────┘
   │  (版そのまま)
   ├─ (合意を取り消す遷移は無い — 線は提案で動かす)
   │
   └─ 基数の変化: エンドユーザが増えた (agreed.by ⊉ エンドユーザ) → 聞き取り中 (再聴取)。
      版は保ち、合意済みの行は凍ったまま。新しい人の欄が空欄として数えられ、全員が合意し直す (PR2 の俯瞰 A)
```

- **guard (合意):** 未聴取 = Σ_u (比重の空欄 + 要素の期待値・重みの空欄) = 0、かつ全エンドユーザが合意を押した。
- **guard (承認):** 提案者以外の**全**エンドユーザが承認した。マージン外の提案は、承認者ごとに
  「差し出すもの」を読んだ記録が要る (重さは同じ — ADR-165 D5)。マージンの内外は提案に焼き込まれた
  core/ の評価 `proposal.margin` から導く (PR4): **「evaluated で何も差し出さない」だけがマージン内**で、
  `unsatisfiable` / `noBaseline` / ソルバに届かなかった `unassessed` はすべて読むことを要する —
  わからないマージンを内として扱わない (`marginNeedsReading`)。エンドユーザが 1 人なら承認者 0 人で
  そのまま通り、「承認者なし — 記録のみ」と残る。
- **マージンは 1 つの版の線についての評価** (2026-11-10、DEF-068 決着): 別の提案が承認されて版が
  上がると、開いている提案のマージンは**古い**になる (`marginIsStale` — 評価時の版と今の版から導出、
  フラグを保存しない)。古いマージンは内容に依らず読むことを要し、文言は「v1 に対する評価、今は v2」と
  言う。線が動く前の「読んだ」は数えない。誰でも (鍵なしで) 今の線に対して評価し直せ、記録は置き換わり、
  全承認者が読み直す。再評価の最中に線が動いたら、その答えは書かずに捨てて言う。

  ```mermaid
  stateDiagram-v2
    [*] --> 今の線の評価: 提案を出す (版を刻む)
    今の線の評価 --> 古い: 別の提案の承認で版が上がる (導出)
    古い --> 今の線の評価: 再評価 (読んだ記録を消す)
    今の線の評価 --> 今の線の評価: 再評価 (unassessed のときだけ)
    今の線の評価 --> [*]: 承認 / 却下 / 取り下げ
    古い --> [*]: 承認 (読んだうえで) / 却下 / 取り下げ
  ```
- **禁止遷移:** 聞き取り中 → 変更提案中 (合意前に提案は無い) / 合意済みの線を提案を経ずに書き換える /
  承認者の欠けた承認・読まずに押した承認で版を上げる。
- **基数:** エンドユーザ `1..N` (0 では聞き取りが始まらない)、同時に開いている提案 `0..N`
  (ADR-104 U2 のとおり併存 + 楽観ロック。起票時の「新しい提案が古い提案を置き換える」は採らなかった —
  置き換えは別経路からの暗黙の取り下げで、提案の書き手が 2 つになる)、承認者 `N − 1`。
- **合意の途中で線が変わったら:** それまでの合意 (`pending`) は古い線への合意で、数えない (導出 —
  `pending.line ≠ 現在の線`)。次に合意した人から集め直す。
- **履歴:** 見た後の変更 (D4) と、版を上げた承認・却下は追記のみ。人の行為は再計算できない。
  合意前の半分 (PR3) で保存するのは**やってみた回** (`criteriaHearing.trials[] {actor, line, seen}` —
  「やってみる」を開いた瞬間のその人の線の写し) だけで、「回 n の後に緩めた / 締めた / 安全を削った」は
  回 n と回 n+1 (最後の回は今の線、合意が覆った人は合意の写し) の差から導く (`hearingHistory`)。
  最初の回より前の答えは初回の回答で、履歴にしない。聞き取り中のループ (上の図の自己辺) を逐次の
  フローに並べたのが聞き取り wizard (`CRITERIA_HEARING_WIZARD`) で、新しい状態は足さない — 段は §context.wizard の
  `step(k)`、gate は回答者の空欄。

## 場の器 — 閉 / 開 (ADR-106 D1/D4)

閾値未満 (2 状態・不正遷移なし) だが**記録する** — 記録しなければ累積せず、判定が
プロンプト単位に退化して閾値が永遠に跨がれない (核 §1.4)。

```mermaid
stateDiagram-v2
    [*] --> 閉
    閉 --> 開 : contextStart(mode) — Negotiate / Author / Region Ghosts
    開 --> 閉 : contextEnd() — ✕ / onContextExit
```

要点は**遷移ではなく直交性**である。ADR-106 以前、`context.active` の隣には
`context.loaded` (「文書が採られたか」) が並んでおり、2 つは常に一緒に動いていた —
にもかかわらず読み手はすべて `ContextService.loaded` という別の権威を見ていた。
書き手 1 / 読み手 0 の写しは「まだ使われていない第二の源」であり、使われた瞬間に
ドリフトする。**消せるうちに消した**。

- `context.active` = **下部の場が開いているか**。それだけを意味する。
- 文書の有無 = `ContextService.loaded`。**権威はここだけ**。
- 「文書は在るが場は閉じている」は**正当かつ既定**。ADR-105 以降は通常状態である
  (発見の集約は場の外に住むので、場に入る必要があるかは場に入らずに分かる)。

器が他パネルの可視性を書く辺は **0 本**。かつての 7 本は住所の衝突を回避するために
書かれたもので方針ではなく、住所を下端へ移した結果 **書く理由を失った**
(`src/FloorContainerCensus.test.js` が呼び出し閉包で数える)。

---

## 腕の初見 — 待機 / 表示済み (ADR-150 D2)

stage 1 個ぶん、2 状態・一方向。閾値未満だが**記録する**。

```mermaid
stateDiagram-v2
    [*] --> 待機 : 宣言スタイル ≠ skeleton
    [*] --> 表示済み : 宣言スタイル = skeleton
    待機 --> 表示済み : 宣言スタイル着地 / 描けない (skeleton を見せて reject)
```

`待機` の間も skeleton は**構築済み・非表示**で、アクセサ (`previewState` /
`worldSpan`) は初フレームから動く。可視性の書き手は 2 つの**別の**ノードに分かれる:
group = Outliner の目 (`setVisible`)、robot ノード = この初見 (`_endFirstLook`)。

見た目は同梱なので (ADR-261)、`待機` は次のマイクロタスクまでで、フレームには現れない。問い所は
`src/view/RobotStageFirstLook.test.js`。共有アセットの状態機械 (idle / loading / ready / failed) は、
実体ごと ADR-261 で退役した。

### Pick motion phases — 相の列と携行物 (ADR-157 D1)

候補 1 つのピック動作。分岐の無い 6 相の列で、干渉は相ごとに問い、棄却は最初に
当たった相へ帰属する。**携行物の基数が close → lift で 0 → 1 に遷移する**のが要点。

```mermaid
stateDiagram-v2
    [*] --> transit
    transit --> approach
    approach --> close
    close --> lift : 携行物 0 → 1
    lift --> transport
    transport --> place
    place --> [*] : 携行物 1 → 0
    approach --> rejected : collides (最初の当たり)
    close --> rejected : collides
    lift --> rejected : collides
```

- 判定される相は宣言だけで決まる (`phase_unevaluated_reason`)。今日は transit /
  transport / place が `notYetDecided` (DEF-057)、close は手の形と対象 box、lift は
  `lift` の宣言と対象 box が要る。
- `rejected` は終端。全相分析 (D6) では `rejected` の後も判定を続けて**数える**が、
  帰属 (どの相の棄却として数えるか) は変わらない。

### Grasp interference analysis — 全相分析の実行 (ADR-157 D6)

`context.graspAnalysis`。探索 (`context.grasp`) とは別のスロットで、書き手は
`GraspController.runInterferenceAnalysis()` ただ 1 つ。

```mermaid
stateDiagram-v2
    [*] --> 不在
    不在 --> running : 分析を実行 [analysisAvailability が enabled]
    done --> running : もう一度
    failed --> running : もう一度
    running --> done : allPhases の応答
    running --> failed : 通信失敗 / 分析を返さない応答
```

- **禁止遷移**: `running → running` (実行中は述語が disabled を返す)、スタブ・未接続・
  探索結果なしからの `→ running` (同じ述語)。
- 鮮度 `fresh` / `stale` は状態ではなく**導出** — `analysisFreshness()` が分析した
  リクエストと今の `grasp.request` の同一性から毎回求める (原則 #23)。探索をやり直すと
  保存された何も書き換えずに `stale` になる。
- シーンが空になると探索が `no-layout` に戻るので (ADR-189 D6)、述語は「探索結果なし」で
  disabled を返す — 空のシーンを解析しない。分析のスロットは書き換えない (鮮度と同じく導出で止まる)。

### Grasp replay subject — 何を再生しているか (ADR-158 R3)

`context.graspReplay = {subject, at, playing}`。`subject` は閉じた kind:
`returned {rank}` (返した候補) / `rejected {phase, obstacleIndex}` (棄却の組の代表)。
書き手は `GraspController._writeReplay` ただ 1 つ、対象を決めるのは `_replaySubject` ただ 1 つ。

```mermaid
stateDiagram-v2
    [*] --> 閉
    閉 --> 返した候補 : ▶ / コマ送り [候補を選んでいる・分析が fresh]
    閉 --> 棄却の代表 : 一覧の行を押す [分析が fresh・その組が返っている]
    返した候補 --> 棄却の代表 : 一覧の行を押す
    棄却の代表 --> 棄却の代表 : 別の行を押す
    返した候補 --> 閉 : ✕ / 別の候補を選ぶ / 分析が stale
    棄却の代表 --> 閉 : ✕ / 候補を選ぶ / 分析が stale
```

- **禁止遷移**: 棄却の代表 → 返した候補 (候補を選ぶと閉じる — 選んだ候補の再生は ▶ で開く)。
  一覧に無い組を開く (`replayFor` が理由つきで拒む)。
- 棄却の代表は**順位を持たない** — 対象の同一性は `sameSubject` が kind ごとに判定し、
  rank を比べる経路は無い (原則 #2)。姿勢も対象と一緒に `replayFor` が返す。

---

## 把持の関係 — ok / hand-undeclared / broken-object / broken-tcp (ADR-164 D2)

台帳 (`STATE_LEDGER` 「把持の関係」) で状態が 4 に累積したので節を起こす。ただし**遷移は無い**:
状態は保存されず、文書の把持宣言 (`graspFeature` と、それが名指す `graspFeature.tcp`) と
いまのシーンから**毎回導出する**。したがって描くのは状態機械ではなく**導出の全域表**であり、
不正遷移は「存在しない」(遷移が無い) — 不正**状態**は導出の全域性 (すべての入力の組合せに
ちょうど 1 つの状態) で表現不能にする。導出の唯一の点は `graspRelationsOf` (`src/domain/graspRelation.js`)。

母集団は**文書の宣言**であってシーンの実体ではない — シーンを辿ると消えたワークの宣言は
原理的に出てこない (原則 #31 / DEF-035)。ADR-164 D4 以降、宣言とは `graspFeature` (where の
`kind` は省略可 — 手か引き上げだけを言う関係もある) か、**旧位置の `lift`** (読み込み時に関係へ
読み替える) を持つことで、判定の唯一の点は `declaresGraspRelation`。引き上げは状態を動かさない
(関係の欄であって、行の 4 状態の入力ではない)。

| ワークがシーンに在る | `tcp` を名指している | 名指した ref がシーンのロボット tcp | 状態 | 壊れているか |
|---|---|---|---|---|
| no | (問わない) | (問わない) | `broken-object` | yes — 関係はワークに住むので、ワーク側の欠落が勝つ |
| yes | no | — | `hand-undeclared` | no — 探索は主語のロボットの手で解く (旧文書すべて)。**既定で埋めない** |
| yes | yes | no | `broken-tcp` | yes — 消えた / 改名された / tcp でない実体を指す |
| yes | yes | yes | `ok` | no |

```mermaid
flowchart LR
  D[文書の把持宣言 1 個<br/>graspFeature か旧 lift] --> O{ワークはシーンに在るか}
  O -- no --> BO[broken-object ⚠]
  O -- yes --> T{tcp を名指しているか}
  T -- no --> HU[hand-undeclared]
  T -- yes --> R{名指した ref はシーンのロボット tcp か}
  R -- no --> BT[broken-tcp ⚠]
  R -- yes --> OK[ok]
```

**入力を動かす事象 (= 再導出の発火点 — 原則 #32):** 文書の編集 (`contextChanged` — 宣言・
手の名指し・付け替え・宣言の削除・undo/redo)、シーンの実体の増減 (`objectAdded` /
`objectRemoved` — マイクロタスクで 1 回に畳む)。探索の主語の変更 (`selectRobot`) は状態を
動かさないが、Run の gap (`relationHandGap` — 宣言した手 ≠ 主語の手) を動かすので同じ投影を
再発行する。

**基数:** 全体 `0..N`、ワークごとに `0..1` (宣言した上限 — `graspFeature` が Solid に 0..1)。

## ゾーンへの所属 — 所属なし / 所属 (中) / 所属 (外) (ADR-170 S1)

実装は `src/domain/zone.js` (保存するのは人の宣言 `ゾーン —contains→ 物` だけで、中か外かは足元から**導出**)。
核 §1.4 の閾値 (3 状態) を跨いだので、クラスを書く前にここへ起こした。中 ↔ 外は物の移動から導く値で、
遷移として書く入口は無い (外にいる間は既存の `contains` の判定が「Belongs to "…", but is outside it」を出す — 止めない。S3 で所属の語に言い直した)。

```
              所属なし ◄──────────── contains を消す (undo を含む)
                 │
                 │ contains を宣言 — guard: D5 (containsRefusal)
                 ▼
     ┌──── 所属 (中) ◄────┐
     │                    │   物を動かす (導出 — 遷移の入口は無い)
     └───► 所属 (外) ─────┘
```

- **guard (宣言):** その物がすでに属しているゾーンと**同じ高さ**のゾーンであること (D5 —
  `containsRefusal`)。ゾーンでない Region からの `contains` は所属ではなく、この機械の外。
- **D5 が破れる他の入口 (遷移ではないが同じ guard を持つ):** ゾーンの高さを変える
  (`elevationChangeRefusal` — 並進の入口 `_policyDelta`) / Region をゾーンにする
  (`placeTypeRefusal` — N パネル) / ファイルを読む (`zoneElevationConflicts` — `LayoutValidator`、
  報告して読み込まない)。呼び手の個数は `src/ZoneElevationOwnership.test.js` が数える。
- **禁止:** 高さの違う 2 つのゾーンに属する (同じ物が 2 つの階に在る)。
- **ゾーンを動かす (S5):** 属する物も同じだけ動くので、中 / 外は変わらない。
- **基数:** 所属先 `0..N`、ただし高さは `0..1`。**0 は正当** (S2 から: 床を持たない — D4)。
- **undo / redo:** 宣言・高さ・種類の復元は guard を通さない (すでに guard を通った状態へ戻るだけ —
  通すと undo が非対称になる。ADR-097 の MoveCommand と同じ理由)。

## 地区の所有者 — 未宣言 / actor / none (ADR-170 O2 / S3)

実装は `src/context/Ownership.js` (`zoneOwnerOf` / `declareZoneOwner`)。保存は Context 文書の `owners[]` の 1 行で、
**行が無いことが未宣言** (数える 0)。描いた人・所属を主張した人から推し量らない — 埋めるのは人の宣言だけ。

```
   未宣言 ──「Own as 〈話している人〉」──► actor
     │  ▲
     │  └──────── undo (どちらからでも)
     └───「No owner」──────────────────► none (宣言された 0)
```

- **guard:** 文書が在る・地区に文書の ref が在る・話している人が居る (ADR-168 S2-1)。満たさないときは N パネルが理由を言う。
- **禁止 (S3):** actor ↔ actor、actor ↔ none の書き換え — 他人の所有を黙って上書きしないため。変更の入口と鍵による
  板の編集の制止は **DEF-077** が持つ (`declareZoneOwner` が理由つきで throw する)。
- **基数:** 地区ごとに `0..1` (2 行は R16 のエラー)。文書が無いシーンでは全地区が未宣言。
- **重なりの読み (導出 — 状態ではない):** 同じ高さで面積をもって重なる 2 地区を、所有者の組で
  同じ / 衝突 / 片方 none / 片方未宣言 / 判定できない (凹) の 5 つに読む (`zoneOverlaps`)。衝突の 2 枚だけ板が琥珀に灯る
  (書き手は `ZoneOwnershipController` ただ 1 つ — 原則 #4)。読みは画面の板から取る — 文書のレイアウトはドラッグに追従しない。

## ADR の木の折り合い — 残し / 判断待ち / 実利用待ち / 受け入れた崩れ (ADR-177 D4・ADR-187 D3)

`schema-adr` の木の G3 (`pillar-tradeoff`) に並ぶ goal の状態。正本の型は
`.claude/skills/gsn-meta-framework/references/adr-tree-schema.md`、検査は `gsn_tool.py lint` の `check_schema`。
核 §1.4 の閾値 (3 状態) を跨いだので、ここへ起こした。残しの開閉の権威は登録簿 (`docs/DEFERRAL_LEDGER.md`) で、
木の `def-NNN` はそれと照合される導出である (ADR-177 D3)。

```mermaid
stateDiagram-v2
    [*] --> 判断待ち: 崩れを名指しした (from-Dn + owner-decision)
    [*] --> 残し: 登録簿に行を足した (def-NNN)
    判断待ち --> 残し: 当事者が戻すと決め、登録簿に行を足す
    判断待ち --> 受け入れた崩れ: 当事者が戻さないと決め、反証の形を assumption に書く
    残し --> [*]: 登録簿の行を消した (崩れでない残し — goal を消す)
    残し --> 受け入れた崩れ: 登録簿の行を消したが崩れは残る (from-Dn のまま)
    受け入れた崩れ --> 残し: 仮説が反証された — 登録簿に行を足して開け直す
    [*] --> 実利用待ち: 崩れを名指し、使ってみないと決まらない (from-Dn + owner-trial、満期=DATE)
    実利用待ち --> 受け入れた崩れ: 使って困らなかった — 結果を solution に、反証の形を assumption に書く
    実利用待ち --> 残し: 使って困った — 登録簿に行を足す
```

- **guard (残し):** `def-NNN` の NNN が登録簿の開いている行で、ticket がこの ADR。
- **guard (受け入れた崩れ):** `from-Dn` を持ち、Dn は `not-homomorphic` の決定。反証の形を書いた `assumption` を持つ。
- **guard (判断待ち / 実利用待ち):** 判断待ちは当事者がまだ答えていない問いだけ。答えた折り合いは答えた場所を書いて
  残しか受け入れた崩れへ。答えが「使ってみないと分からない」なら実利用待ち (`from-Dn` と `満期=DATE` の子を持つ —
  受け入れた崩れには満期も一覧も無いので、確かめる項目が知らされずに閉じる。PR #522)。
- **禁止:** 2 つの状態を同時に持つこと / 決着した (登録簿に無い) `def-NNN` が木に残ること /
  開いている登録簿の行が木に無いこと / `from-Dn` の無い崩れ。どれも lint の error。
- **発火 (原則 #32):** 「残し → 消える / 受け入れた崩れ」は登録簿の行を消す commit で起きる。その commit で lint が
  落ちるので、木の直しは同じ commit に入る。木を開いて思い出す人を当てにしない。
- **木の開閉は導出:** 残しも判断待ちも実利用待ちも 0 個なら「閉じている」。`review` は見出しの行にそれを出し、3 欄は空でも「なし」を出す。

## ADR の木の最上位の state — 導出 (ADR-187 D1)

ADR の木 (`docs/gsn/adr-*.gsn`) の top goal の `state`。**保存せず導く**: 正本は ADR の Status と木の
未決の枝 (`def-NNN` / `owner-decision` / `owner-trial` / `support-*` の goal) の個数で、木に書いた値は
`pnpm test:gsn-debt` G8 が照合する写し。導き方の表は `scripts/gsn-tree.mjs` `TOP_STATE_BY_STATUS` ただ 1 つ。

```mermaid
stateDiagram-v2
    [*] --> UnderReview: ADR を Proposed で起票
    UnderReview --> ToBeDeveloped: Accepted (未決の枝が残る)
    UnderReview --> Approved: Accepted (未決 0)
    UnderReview --> Disapproved: Rejected
    ToBeDeveloped --> Approved: 最後の未決の枝が閉じた (残しが決着・判断が出た・実利用の結果を書いた)
    Approved --> ToBeDeveloped: 未決の枝が増えた (残し・判断待ち・実利用待ちを足した)
    ToBeDeveloped --> ToBeReviewed: Superseded / Deprecated
    Approved --> ToBeReviewed: Superseded / Deprecated
```

- **guard:** 遷移の条件は Status と未決の枝の個数だけ。証拠の鮮度は state に載せない — CI が毎回走らせる (D2)。
- **禁止:** 導いた値と違う state を書くこと / Status の写しをラベルに置くこと (`proposed` など — lint のエラー) /
  表に無い Status (throw)。
- **発火 (原則 #32):** 遷移は Status を書き換える commit か、未決の枝のラベルを足し外しする commit で起きる。
  その commit で G8 が落ちるので、`--fix-state` の書き換えは同じ commit に入る。

## 起動の結末 — STARTED / NO_3D / EDITOR_ERROR (Issue #482)

実装は `src/main.js` の起動ゲート (唯一の書き手) と純粋な `src/view/BootFailure.js` (`BOOT_OUTCOME` と文言)。
台帳に 3 状態が積もったので、ここへ起こした (核 §1.4)。結末は**保存しない** — 起動の同期区間で 1 度だけ
決まり、どの React の根を描くかとして現れるだけ。

```mermaid
stateDiagram-v2
    [*] --> booting
    booting --> STARTED: new SceneView() と startEditor() が投げない
    booting --> NO_3D: 投げた ∧ ¬canCreateWebGL2Context()
    booting --> EDITOR_ERROR: 投げた ∧ canCreateWebGL2Context()
    STARTED --> [*]
    NO_3D --> [*]: Reload (ページの読み直し)
    EDITOR_ERROR --> [*]: Reload / Report a problem
```

| 結末 | 画面 | 後始末 |
|------|------|--------|
| `STARTED` | editor shell (`UIShell`) | — |
| `NO_3D` | `BootFailureNotice` (S-22, 環境の案内。タッチ端末とデスクトップで行動を分ける) | `console.error` に元の例外 |
| `EDITOR_ERROR` | `BootFailureNotice` (S-22, アプリの不具合の案内。ブラウザのせいにしない) | 元の例外を**再 throw** (コンソール・エラー収集へは従来どおり届く) |

**guard の決め手はエラー文ではない。** three の例外文で分岐すると、文言の変更で静かに分類が変わる
(原則 #2 — タグで分岐しない)。ブラウザに WebGL 2 の文脈を実際に問う。

**禁止遷移:** 結末どうしの遷移は無い (`NO_3D → STARTED` は再読み込みでしか起きない)。
editor shell と案内が同じ画面に並ぶ状態は表現できない — 同じ React の根に `render` するので、後の
`render` が前の木を置き換える。

**範囲外:** 非同期の失敗 (`controller.start()` の後に起きる例外、Wasm の初期化失敗) はこのゲートを
通らない。起動の同期区間だけが対象。

## 提案の帯 — hidden / ready / needs-speaker (ADR-183)

実装は `src/controller/OfferBannerController.js` (唯一の書き手) と純粋な `src/service/OfferChoice.js`。
台帳に 3 状態が積もったので、クラスより先にここへ起こした (核 §1.4)。**段階は保存しない** — 帯が持つのは
選択 (`{offers, selected, pinned}`) と移動の記録だけで、段階は選択と話し手から `offerPhase` が導く。
だから「話し手が変わったのに段階が古い」状態は表現できない。

```
                 落とす (提案 ≥1)
   hidden ─────────────────────────┬──────────────────────────┐
     ▲                             ▼                          ▼
     │                 ┌──────── ready ◄──── 話し手を選ぶ ─── needs-speaker
     │                 │           │  ────  選択を関係へ ──►   (選択が関係で、誰も話していない)
     │  Enter・ボタン   │           │        (話し手なし)          │
     ├─────────────────┘           │                             │ Enter: 受けない (禁止)
     │  Esc・× (覚える) ◄───────────┴─────────────────────────────┤
     └─ 掴む・モード・選択・undo/redo (覚えない) ◄────────────────┘
```

- **入口:** `open(offers, moveRecord, subject)` — 掴みの確定とマウスドラッグの確定の 2 つだけ (`_showOffer`)。
  提案 0 件なら hidden のまま。
- **選択の動詞:** `pick(i)` (1/2/3) / `step(±1)` (←/→、端で回る) — 段階は選択に従って ready ⇄ needs-speaker を
  行き来する (リンクの提案は話し手が要らない)。
- **guard (受ける):** `takeOffer` が ready のときだけ受け、主張の名義を**受けた瞬間の話し手**にする。
  needs-speaker では `{ok: false, reason: 'needs-speaker'}` を返し、帯は開いたまま (禁止遷移 — ADR-168 D5)。
- **話し手を選ぶ:** `chooseSpeaker(ref)` → `ArrangementController.setSpeaker` (その場の話し手になる)。その人が
  すでに主張している対は帯から外れ、0 件になれば hidden。
- **閉じる 2 種:** `dismiss` (Esc・×) は出ていた関係の提案を「閉じた提案」へ覚える。`close` は覚えない —
  次に掴む (`GrabOperationHandler.start` / `QuickDragState.enter`)・`setMode`・選択の変更
  (`_syncArrangementFocus` が layout ref で比べる — 文書の書き込みが同じ物を選び直しても閉じない)・undo / redo
  (landing listener の `undo` / `redo`)。移動の記録の `push` では閉じない。
- **時間では閉じない** (ADR-041 の 6 秒を外した)。
- **基数:** 帯は `0..1`、開いた帯の提案は `1..3`、選択はちょうど 1 つ。

### 閉じた提案 — 覚えている / 忘れた (ADR-183 D5)

```
  (なし) ── Esc・× で帯を閉じる ──► 覚えている ── 二つが接していないと見えた ──► (なし)
                                      (推論のたび・undo/redo のたびに問う)
```

- 同一性は (主語, 相手, セル) (`dismissalKey`)。所属 (リンク) の提案は覚えない。
- 覚えている提案は `inferSuggestions` の後で外す (`DismissalMemory.filter`) — 推論そのものは変えない。

## 要件パネルの高さ — folded / half / large (ADR-200)

実装は純粋な `src/view/FloorSheet.js`。書き手は `uiStore.contextSetFloorSize` と、開くときの `contextStart`。

```mermaid
stateDiagram-v2
    [*] --> half: 開く (contextStart)
    folded --> half: ▴ / 上へドラッグ / 見出しをタップ / 連れて行く押し先
    half --> large: ▴ / 上へドラッグ
    large --> half: ▾ / 下へドラッグ
    half --> folded: ▾ / 下へドラッグ / 見出しをタップ
    large --> folded: 見出しをタップ
    folded --> [*]: ✕
    half --> [*]: ✕
    large --> [*]: ✕
```

- **画面の姿は別** (`floorStance`): 狭いレイアウトで引き出しが開いているあいだは、選んだ高さによらず `folded` に見える。
  そのとき見出しの行の操作はどれも引き出しを閉じる — 高さは変えない (変えても見えず、無反応に読める)。
- **引いているあいだ** (ADR-200 D5): 上端は指に付いて動くが、選んだ高さは書かない。離したとき `sizeOnRelease` が一番近い
  高さ (はじいたら指の向きへ 1 段) を 1 回だけ書く。端から端まで引けば `folded ↔ large` も 1 回で起きる。
- **禁止遷移:** ボタンとはじく操作では、`folded → large` は 1 回で起きない (1 段ずつ)。広いレイアウトでは高さを変える入口を描かない。

## スマホの下端のシート — 要件パネルと文書入力 (ADR-202)

狭いレイアウトの下端には 2 枚が立てて、見えるのは手前の 1 枚。実装は純粋な `sheetInFront` (`src/view/FloorSheet.js`)。

```mermaid
stateDiagram-v2
    [*] --> requirements: 要件パネルを開く
    [*] --> intake: 文書入力を開く
    requirements --> intake: 文書入力へ連れて行く押し先
    intake --> requirements: 要件パネルへ連れて行く押し先 (文書入力は後ろに残る) / 文書入力を ✕
    requirements --> intake: 要件パネルを ✕ (文書入力が後ろに在るとき)
    requirements --> [*]: ✕ (後ろが無いとき)
    intake --> [*]: ✕ (後ろが無いとき)
```

- 高さは 1 枚ずつが持ち、上の節と同じ 3 段階で変わる。入れ替わっても互いの高さは書き換えない。
- **禁止:** 後ろの 1 枚を外すこと (打ちかけの値が消える)。広いレイアウトでは 2 つは別の場所に立ち、この機械は働かない。

## Related ADRs

- **ADR-002**: Two-step Sketch → Extrude workflow
- **ADR-004**: Edit Mode auto-dispatches on active object `instanceof` (dimension field removed in ADR-012)
- **ADR-008**: `setMode()` is the sole mode transition entry point
- **ADR-023**: Mobile input model — Pointer Events API, `_activeDragPointerId`, OrbitControls disable strategy
- **ADR-024**: Mobile toolbar architecture — fixed slot counts, `disabled` vs hidden, `{spacer: true}`
- **ADR-029**: Spatial annotation system — `AnnotatedLine/Region/Point`, `PlaceTypeRegistry`
- **ADR-030**: SpatialLink — typed semantic edges; `L` key two-phase creation flow
- **ADR-031**: Map Mode interaction model — `drawState`, PC vs Mobile platform split (ADR-073 collapsed the FSM to two states: immediate creation, no name form; **ADR-103 took the mode away and kept the tool**)
- **ADR-037**: Body Frame Architecture — Origin CF created atomically with Solid; the TC proxy it describes is retired
- **ADR-093**: Map annotation motion — per-entity animation phase from the entity id (population lockstep is a cardinality defect, #31); ADR-031 §8 replaced
- **ADR-090**: Robot roster — identity moved from the magic name to the entity (`robotRole`), 0/1/N cardinality as an explicit state, grasp gated on a resolved robot
- **ADR-103**: Map is a viewpoint, not a mode — top-level modes back to 2, projection and place tool as orthogonal axes
- **ADR-104**: Ownership / proposal / receipt — the 提案 and 議題 sections above (implemented: the proposal commands in `src/command/`, asked by `src/OwnershipProposalCensus.test.js`)

---

## The bar under the 3D view (ADR-209 / ADR-211 / ADR-215)

`ContextController._valueBar`, one of four. It never stands with the requirements panel.

```mermaid
stateDiagram-v2
  [*] --> Closed
  Closed --> Try: Try a distance
  Closed --> Approve: awaiting approval / Review and approve
  Closed --> Many: Try values together / the Decide Together template
  Many --> Many: a value moved / Try these / a kept set / Decide / Start again / the document changed
  Many --> Closed: Close / requirements panel, Document intake, another file
  Many --> Approve: awaiting approval
  Try --> Many: Try values together
  Try --> Approve: awaiting approval
  Approve --> Try: Try a distance
  Approve --> Approve: approved, a step is left / Undo
  Approve --> Closed: the last step approved / Close / All steps
  Try --> Closed: Close / Ask for a decision / value decided
  Try --> Closed: requirements panel, Document intake, another file
  Approve --> Closed: requirements panel, Document intake, another file
```

## The box a thing may stand in (ADR-270)

`DrawnBoxController._on`, at most one, only while values are tried together.

```mermaid
stateDiagram-v2
  [*] --> Asking: the bar opens, or a box is drawn
  Asking --> Asking: another value moved (from the start)
  Asking --> Asked: every place has an answer
  Asked --> Asking: another value moved
  Asking --> Pulled: an arrow taken
  Asked --> Pulled: an arrow taken
  Pulled --> Asking: let go, written / let go, not written and not asked to the end
  Pulled --> Asked: let go, not written
  Asked --> Asking: Shrink
  Asking --> [*]: bar closed / no thing has a box
  Asked --> [*]: bar closed / no thing has a box
```

## What another tool says about the pose of an answer (ADR-259)

`valueBar.evidence`, at most one, only while an answer is read about. No evidence = nobody has asked, and nothing is said.

```mermaid
stateDiagram-v2
  [*] --> asking: Check pose
  asking --> agrees: an answer, the same as the claim
  asking --> disagrees: an answer, not the same
  asking --> cannot_tell: blocked / not an answer of the contract / it fell over / not loaded / 30 s
  agrees --> asking: Check pose
  disagrees --> asking: Check pose
  cannot_tell --> asking: Check pose
  asking --> [*]: a value moved / new answers / another thing read about / the bar closed
  agrees --> [*]: the same
  disagrees --> [*]: the same
  cannot_tell --> [*]: the same
```

A reply to a question that is no longer there is dropped. No state changes the answer, the count or the proposal.

## Plans that pass (ADR-273)

`valueBar.plans`, at most one list, in the bar only. No list = nobody has asked. `shown` turns on and off in every state.

```mermaid
stateDiagram-v2
  [*] --> looking: Plans
  looking --> looking: a plan was found / one of them is tried / another order
  looking --> told: no more come, or the time was up
  looking --> [*]: a value moved by hand / fixed or let go / the document asks something else / the bar closed
  told --> [*]: the same
```

Trying a plan or a kept set, and `Start again`, keep the list. `told` never goes back to `looking`: a new search is a new list.

## An added proof function (ADR-262)

`ProofFunctions`, one per function that a document names; the page and each worker have their own.

```mermaid
stateDiagram-v2
  [*] --> not_here: a document names one that is not in the list
  [*] --> not_yet: it is in the list
  not_yet --> loading: a document with such a check is opened or changed
  loading --> usable: it came
  loading --> unusable: it did not / 60 s
  unusable --> loading: the document is opened or changed again
```

Only `usable` answers. In the other four the check cannot tell and says why, and every other check is answered as before. When `loading` ends, whoever asked reads the document once more.

## Playing one cycle (ADR-221)

`CyclePlayer._shown`, at most one, only while the bar that tries values together is open.

```mermaid
stateDiagram-v2
  [*] --> asking: Cycle
  asking --> playing: a way is known
  asking --> held: a way is known, it was held before / reduced motion
  asking --> none: no way, or an answer says no
  playing --> held: Pause / the line is pulled / something is touched
  held --> playing: Go on
  held --> held: the line is pulled / next step (reduced motion)
  playing --> asking: a value moved
  held --> asking: a value moved
  none --> asking: a value moved
  asking --> [*]: Stop / an answer pressed / the bar closes
  none --> [*]: Stop / an answer pressed / the bar closes
  playing --> [*]: Stop / an answer pressed / the bar closes
  held --> [*]: Stop / an answer pressed / the bar closes
```

A plan is used only while `asking`, and only when it carries the run of the values in the bar.

## STEP import (ADR-217)

`StepImportController._job`, at most one. The scene changes on one arrow only: `Import`.

```mermaid
stateDiagram-v2
  [*] --> Reading: a file is picked
  Reading --> Checking: a shape was read
  Reading --> Failed: not STEP / empty / memory / reader missing / file
  Reading --> [*]: Cancel (the worker is ended)
  Checking --> Checking: Z is up / Y is up
  Checking --> [*]: Import (one thing in the scene, one Undo)
  Checking --> [*]: Cancel (the view goes back)
  Failed --> Reading: Choose another file
  Failed --> [*]: Close
```

`Import STEP` pressed while reading or checking opens nothing new: it shows the bar that stands, and says so in a toast (#624).
A shape that would stand inside or behind something goes in beside it: `besideWhatHidesIt` gives the
shift once, when `Checking` begins, and `Import` uses the shift that was drawn (#620).

## Drawing a place to look at (ADR-210)

`LookAreaDrawHandler`, inside `S_LOOK_AREA_DRAW`. Where a thing may stand is drawn in the same state (ADR-270); who asked writes what was drawn.

```mermaid
stateDiagram-v2
  [*] --> Waiting: One place / Draw again / + Add a place to look at
  Waiting --> Stroke: one finger down on the part
  Waiting --> Waiting: beside the part (says so)
  Stroke --> Waiting: second finger (it turns the view)
  Stroke --> Waiting: lifted without a rectangle, where a size is needed (says so)
  Stroke --> [*]: lifted, place handed to the caller
  Waiting --> [*]: Cancel / Esc / bar closed / another file
```

## § Formal FSM Specification (Moore-Mealy Hybrid)

Runtime implementation of the app's Object Mode operation state machine.
**Status**: Implemented — `src/core/StateMachine.js` + `src/core/editorStates.js` (ADR-039).
**Runtime instance**: `AppController._opState` (`new StateMachine(S_OBJECT_IDLE, [...])`)
**State constants**: exported from `src/core/editorStates.js`

To add a new operation state:
1. Add state constant to `src/core/editorStates.js`
2. Add transitions `{ from: S_OBJECT_IDLE, on: 'BEGIN_X', to: S_X }` + CONFIRM/CANCEL rows to `_opState`
3. Follow the three-phase method contract (see ADR-039 §Method contract)
4. Document the new state in this section below

### Convention

- **Moore output**: always active while in that state (set on entry, held until exit).
- **Mealy action**: executed exactly once on a specific transition edge.
- **Guard format**: 2D array — outer array = OR (any row satisfies), inner array = AND (all conditions in the row must hold).
- Transition precedence: guards evaluated top-to-bottom; first matching transition fires.

### Object Mode — Primary Operations

```json
{
  "states": {
    "S_OBJECT_IDLE": {
      "outputs": {
        "selectionMode": "object",
        "orbitEnabled": true,
        "mobileToolbarSlots": "object-idle"
      }
    },
    "S_GRAB_ACTIVE": {
      "outputs": {
        "orbitEnabled": false,
        "grab.active": true,
        "mobileToolbarSlots": "grab"
      }
    },
    "S_ROTATE_ACTIVE": {
      "outputs": {
        "orbitEnabled": false,
        "rotate.active": true,
        "mobileToolbarSlots": "rotate"
      }
    },
    "S_FACE_EXTRUDE": {
      "outputs": {
        "orbitEnabled": false,
        "faceExtrude.active": true,
        "mobileToolbarSlots": "face-extrude"
      }
    },
    "S_MEASURE_PLACING": {
      "outputs": {
        "orbitEnabled": true,
        "measure.active": true,
        "mobileToolbarSlots": "measure"
      }
    },
    "S_LINK_MODE": {
      "outputs": {
        "spatialLinkMode.sourceId": "captured",
        "statusBar": "Click source CF, then target CF"
      }
    },
    "S_FRAME_PLACEMENT": {
      "outputs": {
        "cursor": "crosshair",
        "framePlacementState.parentId": "captured",
        "parentAxesOverlay.visible": true,
        "mobileToolbarSlots": "frame-placement"
      }
    },
    "S_LOOK_AREA_DRAW": {
      "outputs": {
        "cursor": "crosshair",
        "context.lookDrawing": true,
        "touches": "ONE = draw, TWO = turn + zoom",
        "mobileToolbarSlots": "cancel"
      }
    },
    "S_MOUNT_PICKING": {
      "outputs": {
        "cursor": "crosshair",
        "mountPicking.sourceId": "captured",
        "statusBar": "Tap target frame (or empty space to cancel)"
      }
    }
  },
  "transitions": [
    {
      "from": "S_OBJECT_IDLE",
      "to": "S_GRAB_ACTIVE",
      "event": "keyG",
      "guard": [
        ["selected", "activeObj NOT SpatialLink / Origin / another role's frame", "NOT checkMoveGuardrail(selection).blocked"]
      ],
      "actions": {
        "grab.allStartCorners": "snapshot(_grabHandlesOf(activeObj))",
        "grab.segmentStartCorners": "snapshot(_grabHandlesOf(activeObj))",
        "grab.axis": "null",
        "grab.pivotSelectMode": "false",
        "grab.groundWarned": "false  // ADR-071: below-grade warning re-arms per gesture; stackMode NOT reset here (mobile Stack/Free toggles before start)"
      }
    },
    {
      "from": "S_GRAB_ACTIVE",
      "to": "S_OBJECT_IDLE",
      "event": "confirmGrab",
      "guard": [],
      "actions": {
        "commandStack.push": "createMoveCommand(allStartCorners, currentCorners)",
        "grab.stackMode": "true  // ADR-071: gesture end restores the assistive default (stack ON; ground plane = implicit landing surface)"
      }
    },
    {
      "from": "S_GRAB_ACTIVE",
      "to": "S_OBJECT_IDLE",
      "event": "keyEscape",
      "guard": [],
      "actions": {
        "activeObj.corners": "restore(grab.allStartCorners)"
      }
    },
    {
      "from": "S_OBJECT_IDLE",
      "to": "S_ROTATE_ACTIVE",
      "event": "keyR",
      "guard": [
        ["isTurnable(activeObj)", "NOT hasFastenedChild(activeObj.id)"],
        ["activeObj instanceof CoordinateFrame", "RoleService.canEdit(activeObj)", "NOT mounted on a flange", "NOT isInFixedJointSourceChain(activeObj.id)"]
      ],
      "actions": {
        "rotate.startOrientation / startPos": "snapshot(orientation, position)  // a frame: startRot",
        "rotate.segStartPivot": "activeObj position",
        "rotate.axis": "'z' for a body, null (= the view direction) for a frame"
      }
    },
    {
      "from": "S_ROTATE_ACTIVE",
      "to": "S_OBJECT_IDLE",
      "event": "confirmRotate",
      "guard": [],
      "actions": {
        "commandStack.push": "createSolidRotateCommand(…) | createFrameRotateCommand(…)  // a declared pose goes to the document instead (ADR-129)"
      }
    },
    {
      "from": "S_ROTATE_ACTIVE",
      "to": "S_OBJECT_IDLE",
      "event": "keyEscape",
      "guard": [],
      "actions": {
        "activeObj": "restorePose(rotate.startPos, rotate.startOrientation)  // a frame: rotation = startRot"
      }
    },
    {
      "from": "S_OBJECT_IDLE",
      "to": "S_LINK_MODE",
      "event": "keyL",
      "guard": [["activeObj !== null"]],
      "actions": {
        "spatialLinkMode.sourceId": "activeObj.id"
      }
    },
    {
      "from": "S_LINK_MODE",
      "to": "S_OBJECT_IDLE",
      "event": "targetSelected",
      "guard": [["sourceId !== targetId"]],
      "actions": {
        "showLinkTypePicker": "_linkHandler.showTypePicker(…)  // options: src/domain/linkOptions.js"
      }
    },
    {
      "from": "S_LINK_MODE",
      "to": "S_OBJECT_IDLE",
      "event": "keyEscape",
      "guard": [],
      "actions": {}
    },
    {
      "from": "S_OBJECT_IDLE",
      "to": "S_MEASURE_PLACING",
      "event": "keyM",
      "guard": [["selectionMode === 'object'"]],
      "actions": {
        "measure.active": "true",
        "measure.picks": "[]",
        "measure.filter": "null"
      }
    },
    {
      "from": "S_MEASURE_PLACING",
      "to": "S_MEASURE_PLACING",
      "event": "pointerUp_picked",
      "guard": [["picked an edge"], ["measure.first === null"], ["measure.first !== null", "picked the same kind"]],
      "actions": {
        "measure.picks": "[picked] | [first, picked]"
      }
    },
    {
      "from": "S_MEASURE_PLACING",
      "to": "S_MEASURE_PLACING",
      "event": "pointerUp_nothingThere",
      "guard": [["measure.picks.length > 0"]],
      "actions": {
        "measure.picks": "[]"
      }
    },
    {
      "from": "S_MEASURE_PLACING",
      "to": "S_MEASURE_PLACING",
      "event": "keyEnter_or_Keep",
      "guard": [["measure.measured !== null"]],
      "actions": {
        "sceneModel.add": "createMeasureLine(p1, p2, measures)",
        "measure.picks": "[]"
      }
    },
    {
      "from": "S_MEASURE_PLACING",
      "to": "S_OBJECT_IDLE",
      "event": "keyEscape_or_rightClick_or_Done",
      "guard": [],
      "actions": {
        "measure.active": "false"
      }
    },
    {
      "from": "S_OBJECT_IDLE",
      "to": "S_FRAME_PLACEMENT",
      "event": "_addCoordinateFrame",
      "guard": [["activeObj !== null"]],
      "actions": {
        "framePlacementState.parentId": "activeObj.id",
        "parentAxesOverlay": "show(geometryAncestorCentroid)",
        "cursor": "crosshair"
      }
    },
    {
      "from": "S_FRAME_PLACEMENT",
      "to": "S_OBJECT_IDLE",
      "event": "pointerDown_left",
      "guard": [["_framePlacementHandler.pickPoint() !== null"]],
      "actions": {
        "commandStack.push": "createCreateCoordinateFrameCommand(placedFrame)",
        "parentAxesOverlay.visible": false,
        "frameCursorGhost.visible": false,
        "cursor": "default"
      }
    },
    {
      "from": "S_FRAME_PLACEMENT",
      "to": "S_OBJECT_IDLE",
      "event": "keyEscape",
      "guard": [],
      "actions": {
        "parentAxesOverlay.visible": false,
        "frameCursorGhost.visible": false,
        "cursor": "default"
      }
    },
    {
      "from": "S_OBJECT_IDLE",
      "to": "S_LOOK_AREA_DRAW",
      "event": "ContextController._drawOnPart",
      "guard": [],
      "actions": { "view": "square to the face", "_cameFrom": "the view before" }
    },
    {
      "from": "S_LOOK_AREA_DRAW",
      "to": "S_OBJECT_IDLE",
      "event": "pointerUp",
      "guard": [["the stroke is a rectangle"], ["a tap, and the caller can use a place without a size"]],
      "actions": { "onDrawn": "{pose, size}" }
    },
    {
      "from": "S_LOOK_AREA_DRAW",
      "to": "S_OBJECT_IDLE",
      "event": "cancel (Cancel / Esc / the bar closes / setMode / another file)",
      "guard": [],
      "actions": { "view": "_cameFrom, unless another file takes it" }
    },
    {
      "from": "S_OBJECT_IDLE",
      "to": "S_MOUNT_PICKING",
      "event": "longPressContextMenu_mountOnFrame",
      "guard": [["activeObj instanceof AnnotatedLine|AnnotatedRegion|AnnotatedPoint"]],
      "actions": {
        "mountPicking.sourceId": "activeObj.id",
        "cursor": "crosshair"
      }
    },
    {
      "from": "S_MOUNT_PICKING",
      "to": "S_OBJECT_IDLE",
      "event": "pointerDown_hitCoordinateFrame",
      "guard": [["hit.obj instanceof CoordinateFrame"]],
      "actions": {
        "commandStack.push": "createMountAnnotationCommand(sourceId, targetId)",
        "cursor": "default"
      }
    },
    {
      "from": "S_MOUNT_PICKING",
      "to": "S_OBJECT_IDLE",
      "event": "keyEscape",
      "guard": [],
      "actions": {
        "cursor": "default"
      }
    }
  ]
}
```

### Notes on Guard Syntax

Guards use a 2-D array encoding:
- `[[A, B], [C]]` means `(A AND B) OR (C)`.
- `[]` means unconditional (always fires, subject to event match).

This mirrors IEC 61499-style state machine notation and the PLC structured text
convention used in the project's robotics integration context.

---

### Edit Mode — Operation States (`_editOpState`)

**Status**: Implemented — `AppController._editOpState` (`new StateMachine(EO_IDLE, [...])`)
**Handler classes**: `src/core/states/EndpointDragState.js`, `src/core/states/SketchDrawState.js`
**State constants**: `EO_IDLE`, `EO_1D_DRAG`, `EO_2D_SKETCH_DRAW` in `src/core/editorStates.js`

Parallel FSM to `_opState`, scoped to operations within Edit Mode.

```json
{
  "states": {
    "EO_IDLE": {
      "outputs": { "editDragActive": false }
    },
    "EO_1D_DRAG": {
      "outputs": {
        "editDragActive": true,
        "orbitEnabled": false,
        "cursor": "grabbing",
        "handler": "EndpointDragState"
      }
    },
    "EO_2D_SKETCH_DRAW": {
      "outputs": {
        "editDragActive": true,
        "orbitEnabled": false,
        "cursor": "crosshair",
        "handler": "SketchDrawState"
      }
    }
  },
  "transitions": [
    {
      "from": "EO_IDLE",
      "to": "EO_1D_DRAG",
      "event": "pointerDown_nearEndpoint",
      "guard": [["editSubstate === '1d'", "findNearestVertex() !== null"]],
      "actions": {
        "EndpointDragState.enter": "call(vertex, endpointIndex)",
        "controls.enabled": false,
        "cursor": "grabbing"
      }
    },
    {
      "from": "EO_1D_DRAG",
      "to": "EO_IDLE",
      "event": "pointerUp",
      "guard": [["activeDragPointerId === e.pointerId"]],
      "actions": {
        "EndpointDragState.confirm": "call() → push MoveCommand if moved",
        "controls.enabled": true,
        "cursor": "default"
      }
    },
    {
      "from": "EO_1D_DRAG",
      "to": "EO_IDLE",
      "event": "cancelEditMode",
      "guard": [],
      "actions": {
        "EndpointDragState.cancel": "call() → restore original corners",
        "controls.enabled": true
      }
    },
    {
      "from": "EO_IDLE",
      "to": "EO_2D_SKETCH_DRAW",
      "event": "pointerDown_onGroundPlane",
      "guard": [["editSubstate === '2d-sketch'", "groundPlane ray-hit succeeded"]],
      "actions": {
        "SketchDrawState.enter": "call() → sets sketch.p1/p2, disables controls",
        "controls.enabled": false
      }
    },
    {
      "from": "EO_2D_SKETCH_DRAW",
      "to": "EO_IDLE",
      "event": "pointerUp",
      "guard": [["activeDragPointerId === e.pointerId"]],
      "actions": {
        "SketchDrawState.confirm": "call() → obj.setRect() if rect large enough",
        "controls.enabled": true
      }
    },
    {
      "from": "EO_2D_SKETCH_DRAW",
      "to": "EO_IDLE",
      "event": "cancelEditMode",
      "guard": [],
      "actions": {
        "SketchDrawState.cancel": "call() → clears sketch.p1/p2",
        "controls.enabled": true
      }
    }
  ]
}
```

### Object Mode — Quick Drag and Rectangle Selection (`_opState` extensions)

`S_QUICK_DRAG` and `S_RECT_SELECT` are appended to the same `_opState` machine (source of truth: `AppController._opState`).

| State | Entry event | Confirm event | Cancel event | Handler class |
|---|---|---|---|---|
| `S_QUICK_DRAG` | `BEGIN_QUICK_DRAG` on pointerdown hitting an object (mouse only) | `CONFIRM` on pointerup **or** Enter key while SUGGESTING | `CANCEL` on mode exit | `QuickDragState` |
| `S_RECT_SELECT` | `BEGIN_RECT_SELECT` on pointerdown on empty space (mouse only) | `CONFIRM` on pointerup | `CANCEL` on second touch / mode exit | `RectSelectState` |

**Handler files**: `src/core/states/QuickDragState.js`, `src/core/states/RectSelectState.js`

**`QuickDragState` internal sub-states** (not tracked by `_opState`):

| Sub-state | Entry condition | Exit condition |
|-----------|----------------|----------------|
| DRAGGING | `enter()` | inference found → SUGGESTING |
| SUGGESTING | the inference returns ≥1 offer (`_choice` — at most 3, ADR-183) | inference lost → DRAGGING; Tab → next offer (stays SUGGESTING); Enter → confirm + take the selected offer (refused for a relation with nobody speaking — ADR-183 D3); pointerup → confirm (the banner — §提案の帯) |

Ghost `SpatialLinkView` + tooltip are shown in SUGGESTING and disposed on any exit (confirm, cancel, inference lost).
See ADR-041 for the full two-tier suggestion system.
