# Service Layer — Side Effects, Coordination & Lock Management

**Responsibility**: Entity persistence (CRUD), cross-domain coordination,
BFF communication, workers, and files in and out.

| Service | Responsibility |
|---------|---------------|
| `SceneService` | Entity factories + CRUD, observable domain events (ADR-013), world-pose cache, link views |
| `SceneSerializer` / `Exporter` / `Importer` | Scene ⇄ JSON v1.5 round-trip (schema `schema/scene-1.6.schema.json`) |
| `CommandStack` | Undo/redo stack (ADR-022) + landing listener (ADR-065) |
| `BffClient` | REST + WebSocket client for the BFF (incl. grasp search — ADR-054) |
| `ContextService` | Canonical context doc lifecycle; scene as derived projection (ADR-050/052) |
| `RoboticsService` | Measurement orchestration: FK reach / collision bake → doc facts (ADR-053) |
| `GeometryEngine` | Rust-wasm geometry engine binding, in a worker (ADR-027) |
| `ConstraintSolver` | The same wasm on the main thread, for per-frame constraint math (ADR-027) |
| `SemanticInferencer` / `OfferChoice` | What to offer after a move, and which offer is chosen; pure (ADR-041/182/183) |
| `RoleService` | Who is speaking (ADR-034 §8) |
| `StepReader` / `StepExporter` | A STEP file read in a worker (ADR-217); the layout written as STEP (ADR-246) |
| `MeshElementsReader` | Corners, edges and faces of a big imported shape, read in a worker (#624) |
| `FlowExporter` | What is moved, as a BPMN file (ADR-247/248) |
| `ManyTrialClient` / `ProofClient` | The page's end of the worker that tries values, and of the added proof functions (ADR-215/259) |
| `EquipmentShelf` / `ResultsShelf` | The equipment list and the results this browser keeps (ADR-258/254) |
| `BrowserDownload` / `DownloadName` | The one place a file is handed to the browser, and its name (#496) |

---

## Meta Model: The Permitted Side-Effect Boundary

The Service layer is the only internal layer that may produce side effects.
Three.js rendering, however, remains the View layer's responsibility.

| Permitted | Prohibited |
|-----------|------------|
| Read/write `SceneModel` | Direct `THREE.Mesh` creation |
| `fetch` / WebSocket | `document.querySelector` |
| `EventEmitter.emit()` | Business logic duplicated outside Domain |
| `localStorage` | Lock flags on entities |

## Observable Pattern (ADR-013)

`SceneService` emits events:
- `objectAdded`, `objectRemoved`, `objectRenamed`, `activeChanged`, and more:
  the whole list, with payloads, is in `docs/EVENTS.md`

The Controller subscribes and updates the View only in response to these
events. The Service must never call View methods directly.

## Lock Ownership

### Optimistic lock (high-frequency operations)
Grab / selection updates are lock-free. The Service commits to `SceneModel`
immediately, without waiting.

### Pessimistic lock (consistency-critical operations)
No operation takes one today: heavy work runs in a worker. This is the form to
use if one cannot be moved out of the way.
```js
async heavyServiceOperation(id) {
  this._isProcessing = true
  try {
    // ... atomic work spanning multiple entities
  } finally {
    this._isProcessing = false
    this.emit('processingDone')
  }
}
```
Such a flag is owned by the Service and observed by the View to disable UI.
See `docs/CONCURRENCY.md` §3–4.

## Entity Factory Ownership (ADR-011)

`new Solid()` / `new Profile()` / `new ImportedMesh()` etc. must always go
through factory methods in `SceneService` (`createSolid`, `createProfile`,
`createImportedMesh`, `addImportedShape`, `createMeasureLine`,
`createCoordinateFrame`, `createWorldFrame`, `addRobot`, `addCamera`, `addHub`,
`addPerson`, `createAnnotatedLine/Region/Point`, `createSpatialLink`). Controllers and Views must never call `new` directly on
domain entities.
