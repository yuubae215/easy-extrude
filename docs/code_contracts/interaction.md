# Mental Model: Events & Interaction (Touch/Pointer)

Detail file for `docs/CODE_CONTRACTS.md` Section 2.

---

## Touch vs. Pointer Event Asymmetry

- **Principle**: Do not rely on `pointermove` firing before `pointerdown` for hover states or hit-testing, as touch devices combine these into a single tap interaction.
- **Concrete Rule**: In `_onPointerDown`, you must manually re-run hit tests (e.g. `_hitTest.hitFace()`) before calling `_editSelHandler.handleEditClick`. Otherwise, touch taps will never successfully select sub-elements like faces or vertices.

```js
// Required pattern at the bottom of _onPointerDown (edit mode path)
if (this._scene.editSubstate === '3d') {
  if (this._editSelectMode === 'face') {
    const hit = this._hitTest.hitFace()
    this._hoveredFace = hit?.face ?? null
    this._meshView.setFaceHighlight(this._hoveredFace?.index ?? null, this._corners)
  } // likewise for vertex / edge
}
this._editSelHandler.handleEditClick(e.shiftKey)
```

## Gesture-Based Interaction Priority (Mobile)

- **Principle**: Mobile interactions should prioritize combined gesture flows (tap + drag) over multi-step button clicks for primary spatial actions.
- **Concrete Rule**: On touch devices (`matchMedia('(pointer: coarse)')`), tapping a face in Edit 3D auto-starts extrude. In `_onPointerDown`, after `_editSelHandler.handleEditClick`, call `_faceExtrudeHandler.start(face)` and set `_activeDragPointerId`. The auto-start fires only when: `editSubstate === '3d'`, `_editSelectMode === 'face'`, `!e.shiftKey`, and at least one Face is in `editSelection` after the click. Face extrude is a gesture-only operation — there is no Extrude toolbar button in Edit 3D.

## Interaction Confirmation Lifecycle

- **Principle**: Continuous drag interactions must lock in their final value on release (`pointerup`), not on initial touch (`pointerdown`), to correctly capture the movement delta.
- **Concrete Rule**: `_faceExtrudeHandler.confirm()` belongs in `_onPointerUp` (confirmed on finger-lift). **`GrabOperationHandler.confirm()` on touch is toolbar-only** — `_onPointerUp` does NOT call it; grab stays active across multiple drag segments until the user presses Confirm. Do **not** move `_faceExtrudeHandler.confirm()` to `_onPointerDown`.

  For **Grab on touch**: each `_onPointerDown` with `e.pointerType === 'touch'` re-snapshots `_grabHandler.state.segmentStartCorners` / `startPoint` / `dragPlane` from the current object position and camera, then sets `_activeDragPointerId`. `_onPointerUp` does nothing — grab stays active. The toolbar Confirm button calls `GrabOperationHandler.confirm()` directly; no double-confirm risk because `_activeDragPointerId` is never set for toolbar taps (canvas guard).

  For **sketch extrude (`2d-extrude`)**: each `_onPointerDown` calls `_anchorExtrudeDrag()`, which takes the pointer's position and the height drawn now as the drag's start. Do not reuse the position held when the Extrude button was pressed: on touch that is where the finger left the rectangle, and the height jumps on the next touch (`e2e/sketch-extrude-phone.spec.js`).

  For **FaceExtrude on touch**: `_onPointerDown` sets `_activeDragPointerId`; `_onPointerUp` calls `_faceExtrudeHandler.confirm()` when `wasDragging`.

```js
// _onPointerDown — touch grab path (re-snapshot segment start)
if (this._opState.is(S_GRAB_ACTIVE) && e.button === 0 && e.pointerType === 'touch') {
  this._grabHandler.state.segmentStartCorners = new Map(/* current corners of all selected */)
  // also update startPoint, dragPlane, startMouse from current state
  this._activeDragPointerId = e.pointerId
  return  // confirm via Confirm button only
}

// _onPointerUp — grab stays active
if (this._opState.is(S_GRAB_ACTIVE)) {
  return  // do NOT call GrabOperationHandler.confirm() here
}
```

## Mobile Rotate Interaction Lifecycle

- **Principle**: On mobile, the rotate operation follows the same multi-segment drag pattern as Grab: each new canvas touch re-anchors the drag reference so subsequent drags accumulate naturally.
- **Concrete Rule**: Tapping the Rotate button calls `RotationHandler.start(true)` (deferStartAngle = true). In `_onPointerDown` during rotate, touch events: (1) re-snapshot `segStartOrientation` / `segStartPos` / `segStartPivot` (a body) or `segmentStartRot` (CF) from the current object state; (2) set `needsStartAngle = true`; (3) set `_activeDragPointerId`. In `RotationHandler.apply`, when `needsStartAngle` is true, capture `prevCurrentAngle = currentAngle` and return without applying rotation. Subsequent pointer moves add their change to `accumulatedAngle` and apply it from the segment's start pose. (Positive angle = screen-CCW rotation, which is the intuitive direction: screen-CCW swipe → object rotates CCW on screen.) In `_onPointerUp` during rotate, return immediately — rotate stays active until the Confirm/Cancel toolbar button fires.

  `startOrientation` / `startPos` / `startRot` remain unchanged throughout (undo anchor). `segmentStart*` fields are re-initialized on each touch re-down.

  Left-click on canvas still confirms on PC; right-click cancels. Touch `pointerdown` during rotate must NOT confirm — add `if (e.pointerType === 'touch') { ... return }` before the `e.button === 0` confirm check.

## Rotate Segment Re-snapshot on Axis Change

- **Principle**: Switching axis constraints during Rotate (X→Y, Y→Z, etc.) must re-snapshot the current rotation state as the new segment baseline — identical to how `GrabOperationHandler.setAxis()` re-snapshots `segmentStartPositions` for Grab. Without re-snapshotting, the accumulated rotation from the previous axis is discarded and a spurious angle jump occurs.
- **Concrete Rule**: In `RotationHandler.setAxis()`, after updating `this._rotateHandler.state.axis` and before re-computing `startAngle`:
  1. Re-snapshot orientation: `segmentStartRot.copy(obj.rotation)` (CoordinateFrame) or `segStartOrientation = obj.orientation.clone()` (Solid).
  2. Re-snapshot position: `segStartPos = obj._position.clone()` and `segStartPivot = obj._position.clone()` (Solid only; CF pivot is derived from `worldPoseOf()`).
  3. After computing the new `startAngle`, reset: `accumulatedAngle = 0`, `prevCurrentAngle = startAngle`, `segmentStartAngle = startAngle`.

  Without step 1: `applyPreviewRotation` starts from the original orientation, discarding the X-axis rotation result.
  Without step 3: the first `RotationHandler.apply()` delta is `currentAngle(new axis) − prevCurrentAngle(old axis)` — an arbitrary large jump.

**Consolidated update (2026-07-02, migrated from the CODE_CONTRACTS.md index row — where this overlaps the text above, this is newer):**

`RotationHandler.setAxis()` must mirror `GrabOperationHandler.setAxis()`: when the axis constraint changes, re-snapshot `segStartOrientation` / `segmentStartRot` from the current object orientation, update `segStartPos` / `segStartPivot` from `obj._position`, then reset `accumulatedAngle = 0`, `prevCurrentAngle = startAngle`, and `segmentStartAngle = startAngle`. Without the re-snapshot, the next `RotationHandler.apply()` call applies `deltaQ` starting from the original orientation (discarding accumulated X rotation) and the first angle delta is computed against a stale `prevCurrentAngle` (causing a jump).

## Grab State: allStartCorners vs segmentStartCorners

- **Principle**: A multi-drag grab (multiple finger-lift + re-touch cycles before confirming) needs two distinct corner snapshots: one for undo/cancel anchoring, and one for per-segment drag delta calculation.
- **Concrete Rule**:
  - `_grabHandler.state.allStartCorners` — snapshot taken once in `GrabOperationHandler.start()`. Used by `GrabOperationHandler.cancel()` (restore to original) and `GrabOperationHandler.confirm()` (undo command "before" state). **Never updated mid-grab.**
  - `_grabHandler.state.segmentStartCorners` — snapshot taken in `GrabOperationHandler.start()` (initially = `allStartCorners`) **and re-taken on every touch re-down** during grab AND on every axis-constraint switch in `GrabOperationHandler.setAxis()`. Used by `_applyDeltaToAll()` so the drag delta is measured from the current position, not the original. Updating only `segmentStartCorners` (not `allStartCorners`) ensures cancel/undo always revert to the pre-grab origin.
  - `_applyDeltaToAll(delta)` must iterate `segmentStartCorners`, not `allStartCorners`.
  - After re-snapshotting `segmentStartPositions` in `GrabOperationHandler.setAxis()`, **`_grabHandler.state.centroid` and `_grabHandler.state.pivot` must also be updated** to the current object position (average of `segmentStartPositions` for Solids; `worldPoseOf()` for CoordinateFrame). Without this update the axis guide line and the screen-space axis-projection pivot remain at the original grab-start position while the object has already moved — the line appears "left behind" (置いてきぼり).

## Long-Press Context Menu for Non-Draggable Entities (Mobile)

- **Principle**: Entity types that block pointer drag (CoordinateFrame, MeasureLine, Annotated*) must still receive the long-press context menu on touch so mobile users can access "Link to..." and other context actions.
- **Concrete Rule**: In `_onPointerDown`, the early-return guard that blocks drag for non-draggable entity types must set up the long-press timer for touch events **before** returning. Without this, CoordinateFrames are never accessible from the long-press context menu on mobile — the user is forced to long-press the parent Solid, which sets `sourceId` to the Solid's ID instead of the CF's ID, causing `fastenFrame()` to fail with a type-mismatch that shows as "frame pose unknown".

```js
if (obj instanceof MeasureLine || obj instanceof CoordinateFrame || ...) {
  // Set up long-press BEFORE returning so touch context menu still works
  if (e.pointerType === 'touch' && this._objSelected && this._selectedIds.has(obj.id)) {
    this._longPress.pointerId = e.pointerId
    this._longPress.startX    = e.clientX
    this._longPress.startY    = e.clientY
    this._longPress.timer = setTimeout(() => { ... }, 400)
  }
  return  // still no drag
}
```

## LinkCreationHandler.confirmFasten Type Guard

- **Principle**: Before delegating to `fastenFrame()`, verify that both source and target are CoordinateFrames. `fastenFrame()` returning null is overloaded — it covers both type mismatch and missing world pose; the caller must distinguish these cases to show a meaningful error.
- **Concrete Rule**: `LinkCreationHandler.confirmFasten()` must check `instanceof CoordinateFrame` for both IDs and show "Select a coordinate frame as source and target" before calling `fastenFrame()`. It must also call `this._service._updateWorldPoses()` immediately before `fastenFrame()` to refresh the cache (the pose cache may be one frame old).

## Global Event vs. UI Event Delegation

- **Principle**: Global `window` listeners must explicitly ignore pointer events originating from UI overlays to avoid intercepting and canceling clicks meant for buttons.
- **Concrete Rule**: In `_onPointerDown`, immediately check `if (e.target !== this._sceneView.renderer.domElement) return` before processing grabs or extrudes. This guard goes **before** the grab/faceExtrude active checks so that toolbar button taps fall through to their own `click` listeners. Without this, `_editSelHandler.handleEditClick` fires on every toolbar tap and clears face/vertex/edge selection before the button's `click` handler runs.

```js
if (e.target !== this._sceneView.renderer.domElement) return
```

## Input Method Mutually Exclusive States

- **Principle**: Only disable global camera controls when a specific operation fully consumes the same input gesture (e.g. single-finger drag).
- **Concrete Rule**: Do **not** set `_controls.enabled = false` for rect selection. Rect selection uses 1-finger/left-click; Orbit uses 2-finger/right-click — they are mutually exclusive inputs. Cancel rect selection only if a second touch arrives, then clear `_activeDragPointerId` so OrbitControls can take over the two-finger gesture. Operations that **do** need `_controls.enabled = false` (single-finger/mouse drag conflicts): the mouse drag of an object (`S_QUICK_DRAG`), sketch drawing (`EO_2D_SKETCH_DRAW`), **a finger held still while measuring** (`MeasurePlacementHandler._holdCamera`), **2D extrude height drag** (`editSubstate === '2d-extrude'`), **Grab** (`S_GRAB_ACTIVE`), and **Rotate** (`S_ROTATE_ACTIVE`). Each operation must disable in its `start()` / `enter()` and re-enable in both its `confirm()` and `cancel()`. `_enterExtrudePhase()` disables controls when `window.matchMedia('(pointer: coarse)').matches`; `_confirmExtrudePhase()` and `_cancelExtrudePhase()` re-enable unconditionally. `_onPointerDown` for `2d-extrude` sets `_activeDragPointerId` and returns early to prevent sub-element selection logic from running. **Do NOT use `window.innerWidth < 768` for any OrbitControls check** — iPads report `innerWidth = 768` in portrait (not `< 768`), and large phones in landscape may exceed 768 px, leaving OrbitControls erroneously active on those devices.

## Registered Window Handlers Must Stay Defined

- **Principle**: `_bindEvents()` registers `this._handlers.X = e => this._onX(e)` on `window`. The arrow wrapper survives any refactor, so a deleted `_onX` method does not fail at startup — it throws `TypeError: this._onX is not a function` once per event, and window listeners swallow that silently. The feature simply stops working (PHILOSOPHY #11).
- **Bug history (2026-06-12)**: the GrabOperationHandler extraction (Phase 1-C) deleted `_onWheel` together with the grab code it contained, but left the `wheel` registration in place. Every wheel event threw; Map-mode zoom, Ctrl+Wheel grid-size cycling (grab) and Ctrl+Wheel angle-step cycling (rotate) all died unnoticed.
- **Concrete Rule**: when extracting logic out of AppController, keep a thin `_onX` dispatcher on AppController and move only the body into the handler class. `_onWheel` dispatch order: (1) `RotationHandler.cycleStepSize` when `S_ROTATE_ACTIVE && _ctrlHeld`, (2) `GrabOperationHandler.cycleGridSize` when `S_GRAB_ACTIVE && _ctrlHeld`, (3) fall through to OrbitControls wheel zoom — in BOTH projections and while a place tool is armed (ADR-103 removed the ortho-zoom branch: the wheel belongs to OrbitControls again). The step constants live on the handlers (`RotationHandler.ANGLE_STEPS`, `GrabOperationHandler.GRID_SIZES`).

**Consolidated update (2026-07-02, migrated from the CODE_CONTRACTS.md index row — where this overlaps the text above, this is newer):**

Every `this._handlers.X = e => this._onX(e)` registration in `_bindEvents()` must have a defined `_onX` method. When extracting logic into handler classes, keep the thin `_onX` dispatcher on AppController — deleting it leaves the registration throwing a `TypeError` per event, which a window listener swallows silently (Map zoom + Ctrl+Wheel cycling died this way in the GrabOperationHandler extraction). `_onWheel` dispatch order: rotate `cycleStepSize` (Ctrl) → grab `cycleGridSize` (Ctrl) → fall through to OrbitControls

## Context Region Authoring Pointer Delegation (ADR-049 Phase 3)

> The demo's own authoring (`_demoCtrl.isAuthoring`) described below was removed when ADR-050 Phase 5 moved
> authoring to `ContextController`; `AppController` still asks it first, and it always answers no. What is said
> of the production side is current.

- **Principle**: the bidirectional region-authoring widget (`RegionAuthoringWidget`) is a 3D input device. Its drag must coexist with normal camera orbit and not shadow scene selection (PHILOSOPHY #22b — tool gizmo drag and selection are independent).
- **Concrete Rules**:
  - `AppController._onPointerDown/Move/Up` delegate to `_demoCtrl.onAuthorPointerDown/Move/Up(e)` **after** `_hitTest.updateMouse(e)` (so `_mouse` is current — touch has no preceding move) and **before** the op-state / selection branches. Each `onAuthor*` returns `true` **only** when it consumed the event (a handle was hit / a drag is in progress); a miss returns `false` so OrbitControls still orbits.
  - The handler owns the drag lifecycle: `onAuthorPointerDown` raycasts `widget.handleMeshes`, intersects the Z=0 ground plane for the world point, calls `widget.startDrag`, sets `_controls.enabled = false` and `_activeDragPointerId`. `onAuthorPointerUp` calls `widget.endDrag` and restores both.
  - Each move re-runs `applyAdmissibleEdit(_editCtx, reqRef, {region}) → validateContext` on a **cloned** `_editCtx` (never the loaded JSON — PHILOSOPHY #6) and repaints conflict state from R6 + pushes `demoSetConflicts`.
  - `RegionAuthoringWidget` is solely owned by `ContextDemoController`: created in `_startAuthoring`, disposed in `exit()` (PHILOSOPHY #4/#9). `setStep()` short-circuits in authoring mode (no `_refToId`/entity staging exists).

**Consolidated update (2026-07-02, migrated from the CODE_CONTRACTS.md index row — where this overlaps the text above, this is newer):**

`_onPointerDown/Move/Up` delegate to `onAuthor*(e)` **after** `_hitTest.updateMouse(e)` (so `_mouse` is fresh) and **before** the normal selection/op-state branches, for **both** the demo (`_demoCtrl.isAuthoring`) and production (`_ctxCtrl.isAuthoring`) controllers — two sibling guard lines, the second never fires while the first is active (only one overlay is live). Each `onAuthor*` returns `true` only when it consumed the event (a handle was hit/dragged), so non-handle clicks fall through to OrbitControls — drag-a-handle and orbit-the-camera stay independent (PHILOSOPHY #22b). The widget owns its drag: `onAuthorPointerDown` sets `_controls.enabled = false` + `_activeDragPointerId`; `onAuthorPointerUp` restores both. `RegionAuthoringWidget` is solely owned by its controller, created in `_startAuthoring`, disposed in `exit()` (PHILOSOPHY #4/#9). Each live drag re-runs `applyAdmissibleEdit → validateContext` on a cloned `_editCtx` (never the loaded JSON — PHILOSOPHY #6) and recolours by R6 output. **Demo**: edits the throwaway `_editCtx` only; `setStep()` short-circuits in authoring mode. **Production**: pointer-up additionally commits the finished edit once via `createEditAdmissibleCommand` (undoable doc mutation + regen — see the ContextController Authoring/Ghost row in §1).
