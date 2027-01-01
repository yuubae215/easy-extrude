# Domain Layer — Pure Entities

**Responsibility**: Represent business logic and domain entities.

Entities: `Solid.js`, `Profile.js`, `ImportedMesh.js`, `MeasureLine.js`,
`CoordinateFrame.js`, `AnnotatedLine.js`, `AnnotatedRegion.js`,
`AnnotatedPoint.js`, `SpatialLink.js`

Registries: `IFCClassRegistry.js`, `IFCNameWords.js`, `PlaceTypeRegistry.js`

Everything else is a pure module for one rule about them, and its head comment
says which: relations (`arrangement*`, `relation*`, `linkOptions`), placement
(`placement`, `placedOnFrame`, `support`, `freePlace`), grasp (`grasp*`,
`target*`, `putPlace`), robots (`robot*`), what is moved (`transfer*`, `flow*`,
`traffic`, `throughputEstimate`), zones, cameras (`visionCamera`, `lookPlace`),
measurement (`measure*`, `meshElements`), selection (`selection*`, `clickTarget`).

---

## Meta Model: Complete Purity

Code in this layer **must have no side effects**.

| Prohibited | Reason |
|------------|--------|
| Rendering with `three` (scenes, meshes, materials) | Three.js rendering is a side effect — belongs in View. Its math (`Vector3`, `Quaternion`, `Sphere`) may be imported. |
| References to `window` / `document` | DOM is a side effect — belongs in Controller/View. |
| `fetch`, WebSocket, DB | I/O is a side effect — belongs in Service. |
| Direct mutation of external state | Creates unpredictable side effects — go through Service. |

## Dependency Direction

```
Domain ← Model ← Service ← Controller ← View
```

Domain depends on no layer that has side effects. It does import other pure
modules: `src/graph/`, `src/model/CuboidModel.js`, and a few from `src/context/`,
`src/robotics/` and `src/layout/`.

## Entity Taxonomy (ADR-020, ADR-021)

```
SceneObject (union)
  ├─ Geometry        — occupies 3D space; user-visible shape
  │   ├─ Solid         (deformable 3D solid; editable; LocalGeometry; ADR-040 data model)
  │   └─ ImportedMesh  (a shape made elsewhere: STEP read on the device, or streamed; moved and turned, not edited)
  ├─ Frame           — SE(3) reference frame; no intrinsic shape
  │   └─ CoordinateFrame  (body frames auto-created with Solids — ADR-037)
  ├─ Annotation      — overlay entities; LocalGeometry
  │   ├─ MeasureLine     (1D measurement)
  │   ├─ AnnotatedLine   (map route/boundary — ADR-029)
  │   ├─ AnnotatedRegion (map zone — ADR-029)
  │   └─ AnnotatedPoint  (map hub/anchor — ADR-029)
  └─ Draft           — transient 2D cross-section; LocalGeometry
      └─ Profile

Not a SceneObject:
  SpatialLink — directed semantic edge between entities (jointType +
  semanticType — ADR-030/038/043); lives in SceneModel._links.
```

Registries: `IFCClassRegistry` (IFC4 classes — ADR-025/070) and
`PlaceTypeRegistry` (map place types — ADR-029) are pure lookup tables.

## Entity Capability Contracts (ADR-009, ADR-010, ADR-012, ADR-020)

- `instanceof Profile` = 2D, not yet extruded. Operations: `setRect(p1,p2)`, `extrude(height)`, `rename(name)`
- `instanceof Solid` = 3D solid. Operations: `move()`, `rotate()`, `extrudeFace(face, ...)`, `rename(name)`
- `instanceof ImportedMesh` = arbitrary triangle mesh; its triangles are never rewritten. Operations: `move()`, `rotate()`, `rename(name)`; `elements` lists the corners, edges and faces a measurement can take (ADR-220)
- `instanceof MeasureLine` = a measurement: a distance, a length or a gap (`measures`, ADR-213). LocalGeometry: `vertices[2]`, `edges[1]`. Operations: `move()`, `rename(name)`
- `instanceof CoordinateFrame` = SE(3) named reference frame. Operations: `move()`, `rename(name)`. World pose managed by `SceneService._worldPoseCache`.
- `Profile.extrude()` must **not** mutate the Profile — it returns a new `Solid`
- Use `instanceof` for entity type dispatch; never use a `dimension` scalar

## LocalGeometry Interface (ADR-021)

`Solid`, `Profile`, `MeasureLine` and the `Annotated*` entities implement the LocalGeometry interface:

```js
interface LocalGeometry {
  vertices: Vertex[]
  edges:    Edge[]
  faces:    Face[]   // empty for 1D and 2D entities
  get corners(): Vector3[]
  rename(name: string): void
  move(startCorners: Vector3[], delta: Vector3): void
}
```

## Concurrency Note

Entities hold no lock flags. If an operation ever needs a lock, it is the
Service layer's. See `docs/CONCURRENCY.md` §4.
