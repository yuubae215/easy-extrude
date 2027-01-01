# Events Reference

A complete reference for all events in easy-extrude — domain events, DOM events,
and keyboard shortcuts — including their specifications.

> **When to update this document**
> - When adding or changing a domain event (`SceneService.emit(...)`)
> - When adding, changing, or removing a keyboard shortcut
> - When the pointer/touch event handling flow changes
> - When adding a new Undo/Redo command
> - When adding a click handler for a new UI button or widget

---

## Event Categories

| Category | Source | Delivery Path |
|----------|--------|---------------|
| [A] Domain events | `SceneService`, `ContextService` | `EventEmitter.emit()` → listeners |
| [B] Pointer events | Browser Pointer Events API | `AppController._bindEvents()` |
| [C] Keyboard events | Browser KeyboardEvent | `AppController._onKeyDown/Up()` |
| [D] Touch-specific events | Browser + long-press timer | `AppController` (touch paths) |
| [E] UI events | React components | callbacks registered in `uiStore` (`registerCallback`), through `UIViewBridge` / `OutlinerBridge` or by a controller itself |

---

## [A] Domain Events (SceneService.emit)

`SceneService` extends `EventEmitter` and notifies subscribers (primarily
`AppController`, which passes them to `OutlinerBridge`) of entity lifecycle changes.

### objectAdded

```
emit('objectAdded', entity)
```

| Item | Description |
|------|-------------|
| Payload | `entity: Solid | Profile | MeasureLine | CoordinateFrame | ImportedMesh | AnnotatedLine | AnnotatedRegion | AnnotatedPoint` |
| Fired when | every factory (`createSolid()`, `createProfile()`, `createImportedMesh()`, `addImportedShape()`, `createMeasureLine()`, `createCoordinateFrame()`, `createWorldFrame()`, `createAnnotated*()`), `duplicateSolid()`, `extrudeProfile()`, `reattachObject()`, and each entity of a loaded or imported scene |
| Primary receivers | `OutlinerBridge.addObject()` — adds a row to the Outliner |
| Side effects | For a CoordinateFrame, the robot roster is read again; the grasp relations are re-derived |

### objectRemoved

```
emit('objectRemoved', id, entity)
```

| Item | Description |
|------|-------------|
| Payload | `id: string`, `entity` (additive 2nd arg, ADR-065 Phase 2 volume revision — the just-removed entity, still readable thanks to soft delete; existing 1-arg subscribers are unaffected) |
| Fired when | `deleteObject()`, `detachObject()`, `extrudeProfile()` (Profile→Solid swap), `_clearScene()` |
| Primary receivers | `OutlinerBridge.removeObject()` — removes a row from the Outliner; `AppController` lifecycle-effect anchor capture (`boundsOf(entity.corners)`) |
| Note | In `_clearScene()`, `objectRemoved` must be emitted for each object BEFORE replacing `this._model` |

### objectRenamed

```
emit('objectRenamed', id, newName)
```

| Item | Description |
|------|-------------|
| Payload | `id: string`, `newName: string` |
| Fired when | `renameObject()` |
| Primary receivers | `OutlinerBridge.setObjectName()`, `AppController` (status update) |

### robotRoleChanged

```
emit('robotRoleChanged', id, role)
```

| Item | Description |
|------|-------------|
| Payload | `id: string`, `role: 'base' \| 'tcp' \| null` — the frame's declared robot TF role (ADR-090) |
| Fired when | `SceneService._setRobotRole()` — the sole writer of the field: `addRobot()` and `_upgradeLegacyRobotFrames()` (legacy scene entry). Idempotent: an unchanged role emits nothing |
| Primary receivers | `AppController` → `OutlinerBridge.setRobotRole()` (the row tooltip is role-driven, not name-driven) and `_invalidateRobotRoster()` → `GraspController.refreshRobots()` (the grasp panel's roster read-model) |
| Note | Identity itself is the base frame's entity **id**; this event announces the *declaration* that makes an entity part of a robot, so views/read-models never poll for it (原則 #5/#18) |

### robotModelChanged

```
emit('robotModelChanged', id, modelId)
```

| Item | Description |
|------|-------------|
| Payload | `id: string` (the robot base frame), `modelId: string \| null` — WHICH ARM the robot is, a `ROBOT_MODELS` id; null = undeclared (ADR-179 D1/D2) |
| Fired when | `SceneService.setRobotModel()` — the one writer after birth (the robot panel's model select via `GraspController.setRobotModel` → `SetRobotModelCommand`, and its undo/redo). `addRobot(modelId)` writes the field at birth without the event (the robot is announced by `objectAdded`). Idempotent: an unchanged model emits nothing. A base the DOCUMENT knows is written through `ContextController.declareRobotModel` (a doc-edit that recompiles the scene) instead |
| Primary receivers | `AppController` → `_invalidateRobotRoster()` (the grasp panel's roster carries each row's model) and `_updateNPanel()`. The drawn arm follows on the next `_syncRobotStage()` (the stage set rebuilds a stage whose arm changed) and the tcp's flange on the next `_updateWorldPoses()` — both derive from the field, so neither keeps a copy |

### activeChanged

```
emit('activeChanged', id)
```

| Item | Description |
|------|-------------|
| Payload | `id: string | null` |
| Fired when | `setActiveObject()`; `extrudeProfile()` when the profile was the active one |
| Primary receivers | `OutlinerBridge.setActive()` — updates Outliner highlight |

### geometryApplied

```
emit('geometryApplied', { objectId })
```

| Item | Description |
|------|-------------|
| Payload | `{ objectId: string }` |
| Fired when | After geometry from the server's Geometry Service is received and applied via WebSocket. A STEP file does not come this way: it is read on the device (ADR-217) |
| Primary receivers | `AppController` — camera fit (`fitCameraToSphere()`) |

### geometryError

```
emit('geometryError', { objectId, message })
```

| Item | Description |
|------|-------------|
| Payload | `{ objectId: string, message: string }` |
| Fired when | In the `catch` block of `_applyGeometryUpdate()` |
| Primary receivers | `AppController` — shows error Toast |

### wsConnected / wsDisconnected

```
emit('wsConnected')
emit('wsDisconnected')
```

| Item | Description |
|------|-------------|
| Fired when | `openGeometryChannel()` opened the channel / the channel closed |
| Primary receivers | `NodeEditorView` — the connection mark |

### What an entity declares, changed

Each is fired by the one setter of the field, also on undo / redo. The receiver is `AppController`, which
reads the panels and rosters that show the value again.

| Event | Payload | Fired when |
|-------|---------|------------|
| `robotTcpMountReset` | `count` | an older file's tcp frames were reset to the default tool mount (toast) |
| `robotTransfersChanged` | `robotId` (, `transfers`) | what a robot moves, from where to where (ADR-178) |
| `tcpHandChanged` | `frameId` | the hand on a tcp (ADR-152 D3) |
| `frameCameraChanged` | `frameId` | a camera was declared, moved or removed (ADR-164 D3) |
| `flowNodeChanged` | `solidId, next` | what a body is in the material flow (ADR-181) |
| `routeTrafficChanged` | `id, traffic` | who moves along a Route |
| `objectIfcClassChanged` | `id, ifcClass` | `setIfcClass()` |
| `objectPlaceTypeChanged` | `id, placeType` | `setPlaceType()` |
| `innerDimensionsRejected` | `id, reason, name` | a tray's cavity does not fit its outer size, so it stays solid (toast) |
| `explicitVisibilityChanged` | `id, visible` | the "always show this" axis was declared (ADR-096 / ADR-132) |

### Relations and constraints

| Event | Payload | Fired when |
|-------|---------|------------|
| `frameReparented` | `{ id, newParentId }` | a frame changed its parent (ADR-028) |
| `spatialLinkAdded` | `link` | a link was created, loaded or brought back |
| `spatialLinkRemoved` | `id` | a link was removed |
| `unclaimedRelationsChanged` | `relations` | the relations read from a file that nobody has claimed changed; received by `ArrangementController` |
| `constraintCycleDetected` | — | fixed joints form a cycle, so some are inactive (toast, ADR-035) |
| `anchorToleranceConflict` | `{ cfIds: Set }` | Anchors with different tolerances constrain the same frame (toast) |

### batchRebuildStart / batchRebuildProgress / batchRebuildEnd

`{ total }` / `{ done, total }` / no payload: the geometry of a long import is being built. `AppController`
shows and hides the progress.

---

## [A2] Context Document Events (ContextService.emit)

`ContextService` (ADR-050) extends `EventEmitter` and notifies subscribers of
canonical Context DSL document lifecycle changes. The document is the project
artifact; the scene is a derived projection (ADR-049 invariant 9). Side effects
live in the controller; the pure `src/context/*` layer emits nothing.

### contextLoaded

```
emit('contextLoaded', { doc, validatorResult, compiled, importResult, onScreen })
```

| Item | Description |
|------|-------------|
| Fired when | `loadContext()` / `adoptDoc()` adopts a new document (project-open boundary); `replaceWithScene()` with `doc: null` |
| Payload | `onScreen: boolean` — whether the file also held things that are only on screen (ADR-243) |
| Primary receivers | `AppController._onContextLoaded()` — clears undo history + selection, frames the camera |
| Note | Loading a context regenerates the scene through `_projectScene()` → `importFromJson()` |

### contextChanged

```
emit('contextChanged', { doc, validatorResult, regenerated })
```

| Item | Description |
|------|-------------|
| Fired when | Any document mutation (approval / admissible edit / form answer) via `applyContextDoc()` |
| Payload | `regenerated: boolean` — whether the scene was re-imported |
| Primary receivers | `ContextController._reproject()`, `AppController`, and the Arrangement, Equipment and Outcome controllers read the new doc again |

### conflictsChanged

```
emit('conflictsChanged', { conflicts })
```

| Item | Description |
|------|-------------|
| Fired when | `validatorResult.conflicts` differs after a mutation (e.g. a region edit) |
| Note | A pure status flip (decision approval) does NOT change `conflicts` — `resolvedBy` is set independent of approval — so this does not fire on approve |

### decisionApproved

```
emit('decisionApproved', { ref })
```

| Item | Description |
|------|-------------|
| Fired when | `approveDecision()` flips a Decision `status: proposed → agreed` |
| Primary receivers | none today: `contextChanged` carries the re-projection |

### projectionReplacing

`emit('projectionReplacing')` — before the scene is cleared to draw the document again. `AppController` keeps
the selection and the open rows, and gives them back after `contextChanged` (ADR-164 D1).

### Proposals and the agenda (ADR-104)

| Event | Payload |
|-------|---------|
| `proposalRaised` / `proposalApproved` / `proposalRejected` | `{ ref }` |
| `conflictTabled` | `{ ref, conflict }` |
| `agendaSettled` / `agendaClosed` | `{ ref }` |

They are announcements: the screen follows `contextChanged`, which every one of these mutations fires as well.

---

## [B] Pointer Events

Pointer events are managed uniformly via the Pointer Events API.
All of them are registered on `window` (`_bindEvents()`).

What is in progress is one state, not a set of flags: `_opState` for an operation, `_editOpState` for the drag
inside Edit Mode (`src/core/editorStates.js`, ADR-039). Each operation has a handler with `start` / `apply` /
`confirm` / `cancel` in `src/controller/handler/`; drags without a key are in `src/core/states/`.

### Canvas Target Guard

```
pointerdown fires
  ↓
if (e.target !== renderer.domElement) return  ← required guard
```

Prevents `_editSelHandler.handleEditClick()` from firing erroneously on toolbar or UI panel clicks.

### pointerdown

| Condition | Action |
|-----------|--------|
| `S_ROTATE_ACTIVE` + button=0 / button=2 | `_rotateHandler.confirm()` / `cancel()`; a finger starts the next drag segment instead |
| `S_GRAB_ACTIVE` + button=0 | `_grabHandler.confirm()` → IDLE; a finger starts the next drag segment instead |
| `S_GRAB_ACTIVE` + button=2 | `_grabHandler.cancel()` → IDLE |
| `S_FACE_EXTRUDE` + button=0 | Set `_activeDragPointerId` (confirmed on pointerup) |
| `S_FACE_EXTRUDE` + button=2 | `_faceExtrudeHandler.cancel()` |
| `S_LINK_MODE` | on an entity: `_linkHandler.showTypePicker()`; on nothing or button=2: `cancel()` |
| `S_MOUNT_PICKING` | on a frame: `_linkHandler.confirmMount()`; otherwise a hint or cancel |
| `S_FRAME_PLACEMENT` / `S_LOOK_AREA_DRAW` / `S_MEASURE_PLACING` / a place tool is armed | their own handler takes the press |
| `editSubstate === '2d-sketch'` | `_editOpState` → `EO_2D_SKETCH_DRAW` (`SketchDrawState.enter()`) |
| `editSubstate === '2d-extrude'` | `_anchorExtrudeDrag()` — the height drag starts from this point and the height drawn now |
| `selectionMode === 'object'` + object hit | Select it, then `S_QUICK_DRAG` (`QuickDragState.enter()`) — mouse only, and not for a line, a frame or an annotation; `Ctrl` turns instead of moving |
| `selectionMode === 'object'` + miss | `S_RECT_SELECT` with a mouse; a finger clears the selection |
| `editSubstate === '3d'` | Re-run hit test → `_editSelHandler.handleEditClick()`; on touch a face tap starts the extrude |
| `editSubstate === '1d'` + near endpoint | `_editOpState` → `EO_1D_DRAG` (`EndpointDragState.enter()`) |
| `editSubstate === '1d'` + miss | No-op (orbit controls remain active) |
| Second touch (during `S_RECT_SELECT`) | Cancel it, delegate to OrbitControls |

### pointermove

| Condition | Action |
|-----------|--------|
| `S_RECT_SELECT` | Update selection rectangle overlay |
| `S_QUICK_DRAG` | Move object (direct drag, not Grab) |
| `EO_2D_SKETCH_DRAW` | Update sketch rectangle p2 |
| `S_FACE_EXTRUDE` | Calculate distance + `_faceExtrudeHandler.trySnap()` / `applyPreview()` + update label |
| `S_GRAB_ACTIVE` | `_grabHandler.apply()` |
| `S_ROTATE_ACTIVE` | `_rotateHandler.apply()` |
| `EO_1D_DRAG` | Project to drag plane → update endpoint position live |
| hover (object mode, nothing active, fine pointer) | `_hitTest.resolveClickTarget()` (what a click here would select) → `_setHoveredEntity()` → `MeshView.setHovered()` warm-emissive affordance (ADR-068 Tier A; touch skipped, #13) |
| hover (edit 1d, nothing active) | `_editSelHandler.findNearestVertex()` → `setEndpointHover()` |
| hover (edit 3d, nothing active) | `_hitTest.hitFace()` / `_editSelHandler.findNearestVertex()` / `findNearestEdge()` → its highlight |
| Long-press timer active (`_longPress.timer`) | Cancel timer if movement > 8px |

### pointerup

| Condition | Action |
|-----------|--------|
| `EO_1D_DRAG` | `EndpointDragState.confirm()` → `createMoveCommand` → `_commandStack.push()` |
| `S_FACE_EXTRUDE` + `wasDragging` | `_faceExtrudeHandler.confirm()` — but a tap that pulled nothing on touch keeps the face held (#621) |
| `EO_2D_SKETCH_DRAW` + `wasDragging` | `SketchDrawState.confirm()` |
| `S_RECT_SELECT` + `wasDragging` | `RectSelectState.confirm()` → `_selMgr.finalizeRectSelection()` |
| `S_QUICK_DRAG` + `wasDragging` | `_confirmQuickDrag()` |
| `S_GRAB_ACTIVE` / `S_ROTATE_ACTIVE` | Nothing: a finger's operation ends with the Confirm button |
| Always | `_activeDragPointerId = null` |

### wheel

| Condition | Action |
|-----------|--------|
| Always (first) | `_finishBootReveal()` + `_finishCameraFlight()` — a zoom pre-empts any camera flight (ADR-067/068) |
| `Ctrl` + `S_GRAB_ACTIVE` | Cycle grid size (0.1, 0.25, 0.5, 1, 2.5, 5, 10 — `GrabOperationHandler.GRID_SIZES`) |
| `Ctrl` + `S_ROTATE_ACTIVE` | Cycle rotation step size (1°, 5°, 10°, 15°, 22.5°, 45°, 90° — `RotationHandler.ANGLE_STEPS`) |
| Otherwise | Delegate to OrbitControls zoom |

### dblclick (`_onDblClick`, ADR-068 / **ADR-114 D3**)

The browser event is a **candidate**; `TapGesture.acceptDoubleTap()` decides. Inputs come
from the two-slot tap history recorded at each canvas `pointerdown` (`_recordTap`), because
`dblclick` arrives after both taps and carries only the second one's position.

| Condition | Action |
|-----------|--------|
| Not object mode / non-canvas target | No-op |
| While measuring (`S_MEASURE_PLACING`) | **Ignored** — two quick taps are two picks (ADR-220) |
| 2 taps > 24px apart (`DOUBLE_TAP_SLOP_PX`) | **Rejected** — two separate taps the browser grouped |
| Camera pose changed between the taps | **Rejected** — an orbit drag was straddled, so this is not a double-tap |
| No hit **and** nothing selected | **Rejected** — `_focusSphere()` would fall back to the WHOLE SCENE, the largest possible jump for the least deliberate gesture |
| Accepted, hits an entity | Select it + `focusSelection()` — flies to frame it |
| Accepted, empty space with a selection | `focusSelection()` — flies back to the selection |

### Touch gestures — camera (`view/CameraGestures.js`, ADR-114 D2)

The assignment is declared per **degree of freedom**, not per gesture: a DOF with no
gesture has no line of its own, which is how `pan` stayed unreachable from the first
commit until ADR-114. `SceneView.controls.touches` is a *translation* of this table.

| Camera DOF | Touch gesture | OrbitControls |
|-----------|---------------|---------------|
| `orbit` | one-finger drag | `touches.ONE = TOUCH.ROTATE` |
| `dolly` | two-finger pinch | `touches.TWO = TOUCH.DOLLY_PAN` |
| `pan` | two-finger drag | ″ (same gesture — `DOLLY_PAN` switches continuously) |

Two-finger *rotate* was given up for pan: one finger already orbits, so what was lost is
a duplicate, and `DOLLY_ROTATE` left no fingers to assign pan to.

### contextmenu

- `e.preventDefault()` suppresses the browser default menu
- In Object Mode, on an entity, opens its menu. The right press that cancels an operation (pointerdown, button=2) opens none
- Opens no menu while an operation runs or a place tool is armed: Android sends it for any finger that stays down, also the one that opened the measuring magnifier (ADR-220 D7)

### Right-click (button === 2) — PC context menu (ADR-006)

| State | Condition | Action |
|-------|-----------|--------|
| Operation in progress | any state of `_opState` but idle, or an armed place tool | Cancel the operation; while measuring, a drag turns the view and a press without one cancels |
| Object mode, hits object | `selectionMode === 'object'` | Select object + `showContextMenu()` (what works on it — `ContextMenuHandler._itemsFor`) |
| On a left-panel row | No operation in progress | The same, under the row (`outlinerOnMenu` → `showRowMenu`); `Escape` closes the menu only |
| Object mode, hits empty | No hit result | No-op; OrbitControls handles right-drag orbit |

---

## [C] Keyboard Events

### Global (_onKeyDown)

| Key | Condition | Action |
|-----|-----------|--------|
| `Tab` | No operation in progress | Toggle mode (object ↔ edit) — while a grab or drag shows live offers, Tab steps them instead (§提案の帯) |
| `?` | Not in an operation | Open the help (ADR-249). While it is open the other keys wait; `Escape` closes it |
| `N` | Not in an operation | Open / close Properties |
| `F` / `Home` | Not in an operation | `focusSelection()` — smooth camera flight framing the selection (or whole scene), ADR-068 |
| `Escape` | During any operation | Cancel (grab, faceExtrude, rectSel, sketch, rotate, measure) |
| `Enter` | During any operation | Confirm (the handler's `confirm()`; 2d-sketch → `_enterExtrudePhase()`; 2d-extrude → `_confirmExtrudePhase()`) |
| `Ctrl+Z` | All modes | `_stepHistory('undo')` |
| `Ctrl+Y` / `Ctrl+Shift+Z` | All modes | `_stepHistory('redo')` |
| `Ctrl+E` | All modes | Export model only (ADR-244) |
| `Ctrl+I` | All modes | Import a model (ADR-244) |
| `Ctrl+S` | All modes | Save project (ADR-244) |
| `Ctrl+O` | All modes | Open project (ADR-244) |

Keys typed into a field are the field's, except `Ctrl+S` / `Ctrl+O` / `Ctrl+E` / `Ctrl+I` (`keyBelongsToField`).

### Object Mode

| Key | Action |
|-----|--------|
| `G` | `_grabHandler.start()` |
| `R` | `_rotateHandler.start()` (a CoordinateFrame, a Solid or an imported shape selected, ADR-019 / ADR-036 / ADR-217 D9) |
| `M` | `_measureHandler.start()` |
| `L` | `_linkHandler.start()` — link the selected thing to another (ADR-030) |
| `Shift+S` | Select everything joined to the selected thing by fixed joints (`_selectAssembly()`) |
| `Shift+A` | Show add menu (`AddMenu.jsx`: Measure Line, Box, Sketch, Coordinate Frame, Camera, Person, Import STEP, the **robots** (always available — ADR-090), the place tools and the parametric assets) |
| `Shift+D` | Duplicate selected object and grab the copy |
| `F2` | Rename selected object (dialog) |
| `X` / `Delete` | Delete selected object |

### Edit Mode · 3D

| Key | Action |
|-----|--------|
| `1` | Sub-element mode: Vertex |
| `2` | Sub-element mode: Edge |
| `3` | Sub-element mode: Face |
| `E` | `_faceExtrudeHandler.start()` (face selected only) |
| `Tab` | Return to Object Mode |

### Grab Active

| Key | Action |
|-----|--------|
| `X` | Lock to X axis |
| `Y` | Lock to Y axis |
| `Z` | Lock to Z axis |
| `V` | Enable Pivot selection mode (then `1` / `2` / `3` = corner / edge / face, `Escape` leaves it) |
| `Ctrl` (hold) | Move in steps of the grid (`Ctrl`+wheel changes it) |
| `S` | Toggle Stack assist (default **ON**, ADR-071 — S disables for free / below-grade placement) |
| `Alt` (hold) | No face snap while held (ADR-185 D1 — momentary, nothing stored; released on window blur) |
| `0`–`9` / `.` / `-` / `Backspace` | Numeric input mode (requires axis lock) |
| `Tab` / `Shift+Tab` | Next / previous live offer (only while one is showing — ADR-183). Never reaches the Object ⇄ Edit toggle: a grab is never in Edit Mode's key path |
| `Enter` | Confirm; if the selected live offer can be taken (a link, or a relation with someone speaking) it is taken with the move — one undo. With nobody speaking, only the move is confirmed and the banner asks (ADR-183 D3) |

### 提案の帯 — the offer banner after a drop (ADR-183)

Open only between gestures, in Object Mode, after a grab / drag that had offers. Checked before every
operation's keys in `_onKeyDown` (`OfferBannerController.onKeyDown`); keys it does not know fall through, so `G`
still starts the next grab (which closes the banner). Modifier chords (`Ctrl+Z` …) are never taken.

| Key | Action | Overlaps checked |
|-----|--------|------------------|
| `1` / `2` / `3` | Select that offer (a number past the list does nothing) | Edit Mode's `1`/`2`/`3` and grab's numeric input / pivot `1`/`2`/`3` — the banner is never open in either (a new grab or a mode change closes it first) |
| `←` / `→` | Previous / next offer, wrapping | No other Object Mode binding |
| `Enter` | Take the selected offer — refused in `needs-speaker` (the banner stays) | Grab's Enter — not open during a grab |
| `Escape` | Close, and do not offer these relations again until the two are seen apart | Operation cancel — no operation is running while the banner is open |

During a quick drag (mouse): `Tab` / `Shift+Tab` step the live offers, `Enter` takes the selected one (same refusal with nobody speaking).

### Face Extrude Active

| Key | Action |
|-----|--------|
| `0`–`9` / `.` / `-` / `Backspace` | Numeric input mode |
| `Ctrl` (hold) | Enable snap mode |

### Rotate Active (CoordinateFrame / Solid / imported shape)

| Key | Action |
|-----|--------|
| `X` | Rotate around X axis |
| `Y` | Rotate around Y axis |
| `Z` | Rotate around Z axis |
| `0`–`9` / `.` / `-` / `Backspace` | Numeric input mode (degrees) |
| `Ctrl` (hold) | Turn in steps (`Ctrl`+wheel changes the step) |

Pivot: CoordinateFrame = frame world origin. Solid / imported shape = its `_position` at rotation start (ADR-040).

---

## [D] Touch-Specific Events

### Long Press

```
pointerdown (touch, Object Mode, object already selected)
  ↓
_longPress.timer = setTimeout(callback, LONG_PRESS.ms = 400) starts
  ↓
pointermove: movement > 8px → clearTimeout (cancelled)
  ↓
400ms reached → showContextMenu() shown
  Context menu items: what works on the entity (ContextMenuHandler._itemsFor)
```

A left-panel row answers a held finger the same way (`LONG_PRESS`), selected or not.
The menu opens clear of the finger, and lifting it chooses nothing: an entry answers only a press that began in the menu.

### Grab Confirmation on Touch

```
Mobile Grab flow:
  Long press → context menu → tap "Grab", or the toolbar's Grab → S_GRAB_ACTIVE
  → a one-finger drag moves the object; it can be lifted and put down again
    (each press starts a new segment from where the object stands now)
  → tap toolbar "Confirm" button → _grabHandler.confirm()
```

### Face Extrude on Touch

```
Edit 3D + face selected → touch tap auto-starts extrude
  (Desktop uses E key; touch starts by tapping a face without E key)
  ↓
Canvas drag → pointermove updates distance
  ↓
Lift finger (pointerup, wasDragging=true) → _faceExtrudeHandler.confirm()
  A tap that pulled nothing keeps the face held, for a number or a drag, until Confirm (#621)
```

---

## [E] UI Events (click / change)

### Header

| Element | Event | Action |
|---------|-------|--------|
| Mode selector button | `click` | Toggle dropdown |
| Mode dropdown item | `click` | `setMode(value)` |
| Undo / Redo button (touch) | `click` | `_stepHistory('undo')` / `_stepHistory('redo')` |
| `Nodes` (desktop) | `click` | Open / close the Node Editor |
| `Start ▾` | `click` | The ways to begin (`START_ENTRY_BY_KIND`); `Guided story (tutorial)` → `onContextDemoClick` (ADR-047) |
| `Save ▾` | `click` | Save project / Export model only / Export as STEP / Export the flow / Scene to server |
| `Open ▾` | `click` | Open project / Import a model / Import STEP / Scene from server |
| Discovery counters | `click` | Open the floor where the counted things are (ADR-105) |
| `Context ▾` | `click` | The ways onto the floor (below) |
| Help | `click` | Open the help (ADR-249) |
| ⋯ `More` (mobile) | `click` | The same entries as `Start` / `Save` / `Open` / `Context` / Help |
| `Properties` button (mobile) | `click` | Toggle N Panel drawer via `_toggleNPanel()` — the **only** entry; the backdrop is derived from it, never written beside it (ADR-114 D4). Must be **inside the viewport at 320px** (`e2e/mobile-reach.spec.js`): it was clipped off-screen by `overflow:hidden` until ADR-114, present in the DOM and unpressable |
| Backdrop (mobile, dimmed 3-D) | `click` | Close whichever drawer is open. Derived by `_syncDrawerBackdrop()`, so a drawer opened by ANY path (header button, `N` key, outliner coordination) has a way out |
| `Scene` button, top left (mobile) | `click` | Toggle Outliner drawer |

The entries, their words and what each needs are declared in `src/view/HeaderEntrances.js`.

### Outliner

| Element | Event | Action |
|---------|-------|--------|
| Object row | `click` | `outlinerOnSelect` → `SelectionManager` |
| Visibility toggle (the eye) | `click` | `outlinerOnVisible` → `SceneService.setExplicitVisible()` (ADR-096) |
| Delete button (✕) | `click` | `_deleteObject(id)` |
| Object name | `dblclick` | Inline rename input or dialog |

### Mobile Toolbar

| State | Button | Event | Action |
|-------|--------|-------|--------|
| Grab | Confirm / Cancel | `click` | `_grabHandler.confirm()` / `cancel()` |
| Grab | Along X / Y / Z | `click` | `_grabHandler.setAxis()`; with an axis, a field above the row takes the number (#621) |
| Grab | Snap | `click` | Turn the face snap off / on for this gesture (ADR-185 D1 — touch has no Alt; the slot is a spacer when the grabbed thing is not a Solid) |
| Rotate | Turn X / Y / Z | `click` | `_rotateHandler.setAxis()` |
| Rotate, face extrude | Confirm / Cancel | `click` | the handler's `confirm()` / `cancel()`; a field above the row takes the number |
| Measuring | Vertex / Edge / Face / Keep / Done | `click` | `_measureHandler.toggleFilter()` / `keep()` / `close()` |
| A place tool is armed | Done | `click` | `_placeToolCtrl.cancel()` — discards nothing that was drawn |
| Picking a link, a mount, a frame's place, a place to look at | Cancel | `click` | the handler's `cancel()` |
| Object Mode | + Add | `click` | Show add menu (`_openAddMenu`; on touch the left panel's `+ Add` opens the same menu) |
| Object Mode | Grab / Rotate | `click` | `_grabHandler.start()` / `_rotateHandler.start(true)` |
| Object Mode | Stack / No stack | `click` | Toggle Stack assist for the next grab (default ON, ADR-071) |
| Object Mode | Edit | `click` | `setMode('edit')` |
| Object Mode | Delete | `click` | `_deleteObject(activeId)` |
| Object Mode (Frame) | + Frame (in the place of Add) | `click` | `_promptAddFrame()` |
| Edit 2D-Sketch | Back | `click` | `setMode('object')` |
| Edit 2D-Sketch | Extrude | `click` | `_enterExtrudePhase()` |
| Edit 2D-Extrude | Confirm | `click` | `_confirmExtrudePhase()` |
| Edit 2D-Extrude | Cancel | `click` | `_cancelExtrudePhase()` |
| Edit 1D / 3D | Back | `click` | `setMode('object')` |
| Edit 3D | Vertex/Edge/Face | `click` | Switch sub-element mode |

What a kind of thing cannot do is locked in its own place and says why (ADR-204); the rows are built in `UIStateManager.updateMobileToolbar()`.

> Toolbar buttons are handled on `click`, not `pointerdown`.
> The canvas target guard causes `pointerdown` to ignore anything other than the canvas.

### Context DSL Demo (ADR-047)

Registered by `ContextDemoController` in its constructor via `uiStore.actions.registerCallback`;
fired by the `ContextDemo` React components. No new domain events — step staging is
view-level visibility only.

| Callback | Fired by | Action |
|----------|----------|--------|
| `onContextDemoClick` | `Start ▾` / ⋯ → Guided story (tutorial) | `enter()` — compile + confirm + scene load |
| `onDemoStepChange(n)` | StoryBar back / next | `setStep(n)` — visibility diff + inspector tab (step ④ gated on approval) |
| `onDemoApproveDecision(ref)` | DecisionCard approve button | `approveDecision()` — ghost collapse → reveal + ripple |
| `onDemoItemSelect(ref)` | Inspector row click | `selectItem(ref)` — trace → 3D highlight / link flash / toast |
| `onDemoExit` | StoryBar ✕ | `exit()` — restore all visibility, `demoEnd()` |

The demo is the tutorial only. Its former authoring, negotiation and region-ghost modes moved to
`ContextController` (ADR-050 Phase 5) and are in the next section.

**Persona filter (ADR-049 Phase 4)**: the Matrix tab's actor column headers call
`uiStore.actions.contextSetPersonaFilter(actorRef)` directly (pure UI state — no controller
callback). Re-clicking the selected actor clears the filter. Matrix cells and Cluster steps not
involving the filtered actor are dimmed. In the **region ghost overlay** (§5.3) the same state
also drives the 3D ghosts: `ContextController` mirrors `context.personaFilter` into each
`RegionGhostView.setPersonaFilter()`, so clicking an actor column dims the other personas' 3D
footprints too.

**n-ary approval flow (ADR-049 Phase 4)**: the Cluster tab's approve buttons fire
`onApproveContextDecision(decisionRef, …)`; the doc changes, and `contextChanged` re-projects it
(matrix `proposed`◐ → `resolved`✓). A cluster's joint approval is enabled only when every
`dependsOn` step is approved (DAG order, invariant 8).

### Context-first Negotiation (ADR-050 Phase 2)

Production counterpart of the demo negotiation, registered by `ContextController`
(not `ContextDemoController`) and fired by the production `ContextLayer` /
prop-driven Matrix·Cluster components. Reads the **`context`** uiStore slice
(persistent), distinct from the tutorial `demo` slice.

| Callback | Fired by | Action |
|----------|----------|--------|
| `onContextNegotiate` | Header **Context ▾ → Negotiate** / ⋯ menu | `enterNegotiation()` — operate on the **loaded** doc; project matrix + resolution order into the `context` slice (`mode:'negotiate'`). If no doc is loaded, show a guiding **warn** toast — it never bootstraps an example or replaces the scene |
| `onAddApproval(ref, {by, condition})` | `Add an approval` in `Approvals on record` (Floor tab) | `addApproval(ref, said)` — one more row in `approvals[]`, undoable; nothing else changes (ADR-256) |
| `onApproveContextDecision(ref, {by, condition})` | Cluster tab approve button (Approve / Approve jointly), approval bar | `approveDecision(ref, said)` — refused with a toast until who approves is chosen (ADR-256); `createApproveDecisionCommand` → `cmd.execute()` + `_commandStack.push()` (undoable, ADR-050 §3.5) + nominal toast |
| `onContextAuthor` | Header **Context ▾ → Author** / ⋯ menu | **(Phase 3)** `enterAuthoring()` — operate on the **loaded** doc when it has a single-variable region requirement; hide derived meshes, spawn one `RegionAuthoringWidget` per region requirement (`mode:'author'`). Otherwise a guiding toast (load the "Robot Cell — Regions" template) — no scene replacement |
| `onContextRegionGhost` | Header **Context ▾ → Region Ghosts** / ⋯ menu | **(Phase 3)** `enterRegionGhost()` — same loaded-doc rule, overlay actor-coloured `RegionGhostView`s + the conflict matrix whose persona filter dims the ghosts (`mode:'ghost'`). Otherwise a guiding toast — no scene replacement |
| `onContextExit` | ContextLayer ✕ | `exit()` — dispose authoring widgets / region ghosts, restore derived meshes, `contextEnd()` |
| `onOpenTemplateGallery` | Header **Context ▾ → New Project** / ⋯ menu | **(Phase 2)** `openTemplateGallery()` — `setTemplateGalleryOpen(true)`; the `TemplateGallery` modal renders the static `TEMPLATE_CATALOG`. This is the single "create new" entry (the former `New Context` direct item was removed; its Empty Project card here is the blank path) |
| `onSelectTemplate(id)` | Template Gallery card click | **(Phase 2)** `selectTemplate(id)` — exit any active overlay, resolve the doc (`createBlankDoc` for `kind:'blank'`, `TEMPLATE_DOCS[file]` for `kind:'example'`), load via `adoptDoc` / `loadContext`, open the negotiate overlay. No second confirm (footer states the consequence — §7) |
| `onCloseTemplateGallery` | Template Gallery ✕ / backdrop | **(Phase 2)** `closeTemplateGallery()` — `setTemplateGalleryOpen(false)` |
| `onForkTemplate(id)` | Template Gallery example card **✎ Use as a starting point** | **(ADR-058 Phase 1)** `forkExample(id)` — deep-clone the example into the working doc, `_loadThen` (regenerate scene, clear undo), then set `context.authorSeed` (read-only mirror) + open the `'intake'` tab. Only `kind:'example'` is forkable; the seed feeds the RequirementForm's seed-anchor chips |
| `onIntakePreview(spec\|null)` | IntakePanel RequirementForm admissible-interval inputs (live) | **(Phase 3)** `previewIntake(spec)` — drive one `UncertaintyGhostView` from `{lo,hi,unit,label}`; update in place via `setIntervalPreview` (no geometry rebuild), frame the camera once; `null` disposes the ghost. Cleared on form unmount / submit |
| `onAddNlFacts(facts)` | IntakePanel NlIntakeForm "Add … Facts to document" | **(Phase 4)** `addNlFacts(facts)` — fold NL-extracted Fact fragments (`extractFacts`, pure) into the doc as one undoable `createAddDocEntryCommand`; toast counts (asserted vs unconfirmed). Preview is computed locally in the form (pure, no round-trip) |
| `onEditDocEntry(type, data)` | IntakePanel EntryCard → inline editor **Save** (actor/variable/requirement) | **(ADR-058 Phase 2)** `editDocEntry(type, data)` — snapshot before → pure `updateActor`/`updateVariable`/`updateRequirement` (replace by unchanged `ref`) → undoable `createDocEditCommand` (regenerate). A compile-orphaning edit throws → toast, no push. `ref` is locked in the editor (rename = remove + re-add) |
| `onRemoveDocEntry(type, ref)` | IntakePanel inline editor **🗑 Remove** | **(ADR-058 Phase 2)** `removeDocEntry(type, ref)` — snapshot before → pure `removeDocEntry` → undoable `createDocEditCommand`. An orphaning removal throws → toast, no push |
| `onWizardStart` | WizardPanel start screen **▶ Start guided intake** | **(ADR-063 Phase 3)** `startWizard()` — seed `context.wizard = startWizard(CELL_INTAKE_WIZARD)` (step 0) + `contextSetTab('wizard')`. Warn toast when no context is loaded. ContextController is the sole writer of `context.wizard` (pure `WizardCatalog` transitions) |
| `onWizardNext` | WizardPanel **Next → / Review →** | **(ADR-063 Phase 3)** `wizardNext()` — gate on the pure `wizardStepGaps` against the **authoritative** `getDoc()` (the panel prints the same list from the projected slice — one predicate, two projections); blocked → warn toast with the reasons, never a silent no-op. Passing → `nextWizardState` (last step → review) |
| `onWizardBack` | WizardPanel **← Back** | **(ADR-063 Phase 3)** `wizardBack()` — `prevWizardState` (review → last step; step 0 stays). Always allowed |
| `onWizardFinish` | WizardPanel review **✓ Finish** | **(ADR-063 Phase 3)** `finishWizard()` — `context.wizard = null` + `contextSetTab('matrix')` + toast. A **view transition, not a commit** — every step already committed through the CommandStack (`onAddDocEntry`), so there is no all-or-nothing modal confirm |
| `onWizardExit` | WizardPanel **Exit** (step footer) | **(ADR-063 Phase 3)** `exitWizard()` — `context.wizard = null`; the wizard tab shows its start screen again. Committed steps stay in the doc (each was undoable) — partial progress is the deliverable |
| `onAssetViewerOpen(assetId)` | ParametricAssetPanel catalog card (Assets tab / wizard variables step) | **(ADR-063 Phase 4)** `openAssetViewer(assetId)` — seed `context.assetViewer = {assetId, values: clampParams(asset, {})}` (sole writer), create/refresh the `ParametricPreviewView` ghost from `instantiateAsset(...).entities`, frame the camera **once** per open |
| `onAssetParam(key, value)` | ParametricAssetPanel slider (live) | **(ADR-063 Phase 4)** `setAssetParam(key, value)` — clamp through the pure `clampParams`, replace the slice, rebuild the ghost. **No doc mutation, no CommandStack** — a preview keystroke is not a commit (optimistic preview / pessimistic commit) |
| `onAssetViewerCommit` | ParametricAssetPanel **✓ Commit as variables + fact** | **(ADR-063 Phase 4)** `commitAsset()` — pure `applyAssetCommit` (per-param variable upsert + one asserted fact replaced by ref) → one undoable `createDocEditCommand` through the single write path. Recommit overwrites, never duplicates. Toast summarises what was written |
| `onAssetViewerClose` | ParametricAssetPanel **← catalog** | **(ADR-063 Phase 4)** `closeAssetViewer()` — `context.assetViewer = null` + dispose the ghost preview (sole owner; also disposed on overlay `exit()` and `_startNegotiation` re-entry — PHILOSOPHY #9) |
| `onOpenGrasp` | Properties of a robot, and the other places that offer the search | **(ADR-057/106/130)** `GraspController.openGrasp()` — take the selected robot as the subject, seed `context.grasp = {status:'idle', layout}` and open the Properties panel, which draws the grasp panel while `context.grasp` is set (it is no tab of the floor any more — ADR-106 D3). Warns and does not seed when the scene has nothing to search |
| `onRunGraspSearch({weights, topN, gripper?})` | GraspSearchPanel (Properties) **Run** button | **(ADR-057/081)** `GraspController.runGraspSearch(params)` — take the layout of the scene as it stands (ADR-132), ensure a JWT'd `BffClient`, then the linear FSM `compiling` (Step A `compileLayout` round-trip verify) → `solving` (Step B `graspSearch`, BFF stamps `contractVersion` + delegates) → `results` \| `error{stage}`. `gripper` is a declaration (ADR-081 Decision 5), gap-checked by `GraspDeclarationCatalog` predicates before Run enables and passed into the request's open payload **verbatim** (declaration only — solving stays in `core/`); a disabled card passes `null` and the key is omitted (that gate then passes vacuously). Replaces `context.grasp` wholesale with each discriminated-union state. A query, not a doc mutation — not on the CommandStack. 400/502/503/BFF-down surface their reason as a toast + the error state |
| `onSelectCamera(id)` / `onSetCamera(frameId, camera)` / `onCopyViewToCamera(frameId)` | the grasp panel's camera choice / a camera's own Properties | **(ADR-164 D3)** a camera is a frame that carries `camera`: the search uses the one selected, and the view on screen can be copied into it (`GraspController.selectCamera` / `setCamera` / `copyViewToCamera`). It replaced the vision card of the grasp panel |
| `onSelectGraspCandidate(rank)` | GraspSearchPanel candidate card click | **(ADR-057)** `GraspController.selectCandidate(rank)` — set `selectedRank` (results state only); a pure highlight in v1, the connection seat for the deferred spatial ghost (ADR-059). No 3-D side effect |

**ADR-052 Phase 2 — Why breadcrumb (selection → provenance)**: there is **no UI
callback** for this — the trigger is **entity selection**, not a button.
`AppController._syncContextProvenance()` is called from the one transition of
`SelectionManager` (`_apply`); it is the single reader of selection state and calls
`ContextController.showProvenance(id|null)` (no-op unless negotiate mode). The
controller climbs φ⁻¹ (`ContextService.recoverProvenance`, which joins the R6 Gap),
pushes `context.provenance`, and auto-switches to the `'why'` tab. Deselect / a
non-context entity / multi-select clears it. The Gap is re-joined for the tracked
selection inside `_reproject()` so approve / region edit / undo / redo keep the
breadcrumb fresh through the one re-projection path (PHILOSOPHY #5).

**ADR-052 Phase 3 — Why tree overview (俯瞰 tab)**: also has **no UI callback** —
it is pure projected state, not a user action. `ContextController._startNegotiation()`
pushes `ui.contextSetWhyTree(ContextService.whyTree())` on enter, and `_reproject()`
re-pushes it on every doc mutation (add / answer / region-edit / undo / redo) so the
whole-doc `WhyTreeView` overview always matches the live document through the same
re-projection path as the matrix / form / breadcrumb (PHILOSOPHY #5). `context.whyTree`
is reset by `contextEnd`.

**Phase 3 pointer delegation** (CODE_CONTRACTS «Context Authoring Pointer Delegation»): when
`_ctxCtrl.isAuthoring`, `_onPointerDown/Move/Up` delegate to
`_ctxCtrl.onAuthorPointerDown/Move/Up(e)` (after `_hitTest.updateMouse`). A live drag
**recolours only** (re-validates a cloned edit context); the finished edit is committed once on
pointer-up through `createEditAdmissibleCommand` (**undoable** doc mutation + scene regen, ADR-050
§3.5/§7). Re-projection (approve / region edit / undo / redo) flows through `ContextService`'s
`contextChanged` event into `_reproject()` (PHILOSOPHY #5).

The Matrix tab's actor column headers call `uiStore.actions.contextSetPersonaFilter`
directly (pure UI state). The tab
switch uses `contextSetTab` directly. **Approval re-projection is event-driven**:
the controller subscribes to `ContextService`'s `contextChanged` (§A2) and
re-projects from there, so approve / undo / redo all re-paint through one path.
Because approval is a geometry-invariant status flip, neither `execute()` nor
`undo()` regenerates the scene.

**Region authoring pointer flow (ADR-049 Phase 3)**: the delegation comes right after `updateMouse` and before the normal op-state branches. The handler raycasts the
widget handle meshes; on a hit it drags on the Z=0 ground plane, runs
`applyAdmissibleEdit → validateContext` live (R6), recolours widgets + the Inspector
**Conflict** tab, and consumes the event (OrbitControls disabled for the drag). A miss returns
`false` so camera orbit still works.

### Gizmo

| Element | Event | Action |
|---------|-------|--------|
| X axis | `click` | Snap camera to +X direction (front view) |
| Y axis | `click` | Snap camera to +Y direction (left side view) |
| Z axis | `click` | Snap camera to +Z direction (top view) |

---

## Event Processing Priority

When multiple events fire simultaneously:

```
1. Canvas target guard (pointerdown)
   → Return immediately for UI element clicks

2. Active operation handlers (high priority)
   the handler of the current `_opState`

3. Current mode handlers
   'object' → object select / quick drag / rect select
   'edit' (2d-sketch) → sketch drawing
   'edit' (3d) → sub-element selection

4. OrbitControls (fallthrough)
   Unconsumed pointer events → camera operation
```

---

## Undo/Redo Commands and Corresponding Events

Commands are recorded post-hoc via `push()` — never use `execute()` for pre-execution.

| Command | Recorded When | Undo Operation |
|---------|---------------|----------------|
| `MoveCommand` | At the end of `_grabHandler.confirm()`, `_confirmQuickDrag()`, `EndpointDragState.confirm()` and a typed place | Restore the places at the start |
| `AddSolidCommand` | After `_addObject()` confirmed | `detachObject()` (soft delete) |
| `DeleteCommand` | After `_deleteObject()` → `_execDeleteObject()` | `reattachObject()` + the visibility it had |
| `ExtrudeSketchCommand` | After `_confirmExtrudePhase()` | Delete Solid, restore Profile |
| `RenameCommand` | After `_renameObject()` | Restore previous name |
| `FrameRotateCommand` | After `_rotateHandler.confirm()` (CoordinateFrame) | Restore the start quaternion |
| `SolidRotateCommand` | After `_rotateHandler.confirm()` (Solid / imported shape) | Restore the start orientation and position (ADR-040) |
| `AddAnnotationCommand` | After the place tool's `_createAnnotation()` created the entity (ADR-072 / ADR-073 / ADR-103) | `detachObject()` + `setVisible(false)` (soft delete) |
| `AddRobotCommand` | After `_addRobot()` created the base + tcp pair (ADR-090) | Detach both frames, child first (the pair is one unit — a half-robot must not be reachable through undo) |

Every command is a factory in `src/command/` (`createXCommand`), and its head comment says what it takes back:
the rest add or link things (`AddProfile`, `AddImportedMesh`, `CreateCoordinateFrame`, `CreateSpatialLink`,
`DeleteSpatialLink`, `FastenFrame`, `MountAnnotation`, `ReparentFrame`), change one declaration (`Set…`), or change the
document (`DocEdit`, `AddDocEntry`, `AnswerQuestion`, `EditAdmissible`, `ApproveDecision`, `AdoptFromScene`,
`ProposeChange` / `ApproveProposal` / `RejectProposal` / `WithdrawProposal`, `TableConflict`, `CloseAgenda`).

---

## Related Documents

- `docs/STATE_TRANSITIONS.md` — state transition details for each operation
- `docs/SCREEN_DESIGN.md` — per-screen information architecture
- `docs/adr/ADR-013-domain-events-scene-service-observable.md` — domain events ADR
- `docs/adr/ADR-022-undo-redo-command-pattern.md` — Undo/Redo command pattern ADR
- `docs/adr/ADR-023-mobile-input-model.md` — mobile input model ADR
- `docs/code_contracts/interaction.md` — interaction coding rules
