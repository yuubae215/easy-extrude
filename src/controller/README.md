# Controller Layer — Input Handling & MVC Coordination

**Responsibility**: Translate raw input events (pointer, keyboard, touch) into
`SceneService` / `SceneModel` calls and `View` updates. The Controller is
intentionally thin — business logic must not live here.

Files: `AppController.js` (3D editor), `ContextController.js` (requirement
context — ADR-050), `GraspController.js` (grasp search FSM — ADR-057),
`ContextDemoController.js` (demo layer — ADR-047), `place/PlaceToolController.js`
(the tool that draws routes, zones and points — ADR-103), `handler/`
(per-operation handlers, e.g. `GrabOperationHandler`), `snap/` (snap logic),
`HitTestService.js`, `SelectionManager.js`, `UIStateManager.js`

One controller per concern, each the one writer of its slice of `uiStore`:
`ArrangementController` (relations), `ZoneOwnershipController`,
`LookPlaceController`, `OfferBannerController`, `ManyTrialController` and
`CyclePlayer` (values tried together, ADR-215/221), `KpiPictureController`,
`EquipmentController` (ADR-258), `OutcomeController` (ADR-254),
`StepImportController` (ADR-217), `ReplaceSceneGate` (ADR-134)

---

## Meta Model: Thin Coordinator

The Controller is the only layer that is permitted to depend on both the
Service layer and the View layer at the same time. It must not contain business
logic, domain calculations, or rendering code.

| Permitted | Prohibited |
|-----------|------------|
| Reading `SceneModel` state | Geometry computation (belongs in `CuboidModel`) |
| Calling `SceneService` factory/CRUD methods | `new Solid()` / `new Profile()` directly |
| Calling `View` render/update methods | `THREE.*` object creation or manipulation |
| Subscribing to `SceneService` events | Duplicating domain logic from entities |

## Mode Transition Contract (ADR-008, `docs/code_contracts/architecture.md`)

`AppController.setMode(mode)` is the **single entry point** for all mode
transitions, and it cleans up all in-progress operations and visual states.

```js
// Selecting normalises the mode itself (ADR-099) — the caller does NOT
// pre-switch. `_switchActiveObject` is retired: its `select` flag meant one
// window could switch the active entity without selecting it.
this._selMgr.selectOnly(newId)
```

## Selection Contract (ADR-099, `src/SelectionOwnership.test.js`)

`SelectionManager` is the **single entry point** for selection. Five verbs
(`selectOnly` / `selectMany` / `clearSelection` / `activateWithinSelection` /
`forget`) all funnel into one transition that writes the selection set, the
visible highlight, the contextual visibility claim and the link highlight
**together** — a window cannot write a subset. `_objSelected`
and `_selectedIds` on the controller are read-only getters over that one set;
assigning to them throws, and the census test counts the write sites.

## Event Routing Pattern

The Controller subscribes to `SceneService` events and delegates to View:

```js
this._service.on('objectAdded',   obj        => outlinerView?.addObject(obj.id, obj.name, type, …))
this._service.on('objectRemoved', id         => outlinerView?.removeObject(id))
this._service.on('objectRenamed', (id, name) => outlinerView?.setObjectName(id, name))
this._service.on('activeChanged', id         => …)
```

The Controller must never call `SceneService` from inside View callbacks, or
call View methods from inside Service methods — these would create circular
dependencies.

## Entity Type Guards

Before invoking Edit Mode, Grab, Rotate or drag operations, the Controller must
check entity type and show user feedback for unsupported types. An `ImportedMesh`
can be grabbed and turned; only Edit Mode is refused:

```js
if (obj instanceof ImportedMesh) {
  this._uiView.showToast('...')
  return
}
```

See `docs/code_contracts/architecture.md` for the full list of read-only
entity types and required feedback messages.

## References

- ADR-008 — Mode transition state machine
- ADR-011 — Service as entity factory (Controller must not call `new` on entities)
- ADR-013 — Observable pattern (Controller↔Service event wiring)
- `docs/ARCHITECTURE.md` — Layer dependency diagram
- `docs/STATE_TRANSITIONS.md` — Mode transition diagram (+ operation FSM, ADR-039)
- `docs/code_contracts/architecture.md` / `interaction.md` — Mode transition and interaction rules
