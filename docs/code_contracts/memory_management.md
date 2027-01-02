# Mental Model: Memory Management (Three.js)

Detail file for `docs/CODE_CONTRACTS.md` Section 4.

---

## WsChannel Native Event Listener Cleanup

- **Principle**: Native `WebSocket.addEventListener` callbacks are not automatically removed when the socket is closed, so re-opening a channel without removing old listeners causes two handlers to fire for every server message.
- **Concrete Rule**: In `WsChannel._connect()`, save each bound handler as an instance property (`_onWsOpen`, `_onWsMessage`, `_onWsClose`, `_onWsError`). In `close()`, call `this._ws.removeEventListener(...)` for all four before calling `this._ws.close()`. Set `this._ws = null` after closing.

## Read-Only Entity Early-Return Must Show Feedback

- **Principle**: When an operation is silently blocked for a read-only entity type (`ImportedMesh`), the user sees no indication that the shortcut was consumed. This breaks the "shortcut -> visible effect" contract.
- **Concrete Rule**: Any early-return that blocks an operation on an `ImportedMesh` (Edit) must show the reason its gate in `ChromeGates.js` gives. Grab, Stack and Rotate are open (ADR-217 D9), and a gate must not lock what the operation itself allows (the phone's Grab button said "read-only" while a mouse could drag the shape). The Tab key handler must additionally guard `e.preventDefault()` so the browser's own Tab behavior is not suppressed when no mode transition occurs.

## Object Lifecycle Symmetry

- **Principle**: Every dynamic memory allocation or scene addition must have a strictly enforced, symmetrical teardown in its disposal method to prevent memory leaks and ghost objects.
- **Concrete Rule**: In `MeshView`, every `scene.add()` or `new THREE.BufferGeometry()` in the constructor MUST have a matching `scene.remove()` and `.dispose()` in `dispose()`. Missing this breaks `SceneService.deleteObject()` — if `dispose()` throws (e.g. accessing a renamed property that is now `undefined`), `removeObject()` and `emit('objectRemoved')` never run, leaving the object in the model (outliner intact, snap candidates still active) while only the main mesh is visually removed. Whenever you add a new Three.js object in the constructor, add the teardown in the same commit.

## _clearScene Must Emit objectRemoved Before Swapping Model

- **Principle**: Replacing `this._model` in `_clearScene()` without emitting `objectRemoved` for each object causes an invisible split-brain state: the new model is empty, but the OutlinerView retains stale DOM rows and `AppController._activeObj` may hold references to disposed objects.
- **Concrete Rule**: `_clearScene()` must iterate `this._model.objects` **before** the swap, call `obj.meshView.dispose(threeScene)` and `this.emit('objectRemoved', id)` for every entry, then clear `_worldPoseCache`, and only then replace `this._model = new SceneModel()`. Failure to emit causes the Outliner to show deleted objects after a scene load (the "default Cube stays visible" bug).

```js
// CORRECT
_clearScene() {
  for (const [id, obj] of this._model.objects) {
    obj.meshView.dispose(this._threeScene)
    this.emit('objectRemoved', id)
  }
  this._worldPoseCache.clear()
  this._model = new SceneModel()
}
```

## SceneSerializer Must Handle Every Entity Type Explicitly

- **Principle**: Silently skipping an entity type in `serializeScene()` causes that type to disappear on the next load with no error. This is a silent data-loss bug — the save succeeds, the load succeeds, but objects are gone.
- **Concrete Rule**: Every domain entity class added to `SceneModel` (e.g. `Solid`, `Profile`, `MeasureLine`, `CoordinateFrame`, `ImportedMesh`) must be explicitly handled in `serializeScene()` — either serialized with a matching `_deserializeEntities` branch, or skipped with a comment explaining why. Verify that new entity types are covered in SceneSerializer in the same commit they are added to the domain layer.

## One Writer of a Scene

- **Principle**: Two functions that each write a scene drift apart, and nothing reports what the second one leaves out. The exported file lost annotations, orientation, tags and link properties while the undo snapshot kept them (ADR-242).
- **Concrete Rule**: `serializeScene()` is the only writer. `exportScene()` spreads its DTOs over derived, read-only numbers (`readableOf`); the import must never need one of those. A new field goes into `serializeScene()` and both readers (`_deserializeEntities`, `_reconstructEntity`).
- **Concrete Rule**: A scene file that replaces everything is opened through `ContextService.replaceWithScene()`, never `importFromJson({clear: true})` from a controller: the open document would set its things among the new ones at its next regeneration.
- **Test**: `src/service/SceneExporter.test.js` (every kind in `KNOWN_TYPES`), `e2e/scene-file-copy.spec.js`.

## A File Is Asked of Its Real Writer, Old Files Are Kept, and What Is Not Read Is Told

- **Principle**: A schema checked against a scene made up in the test agrees with the test, not with the app. `scene-1.6` refused every coordinate frame (`transfers: null`) and every tray (`innerDimensions`) that `serializeScene()` wrote, and no test failed.
- **Concrete Rule**: The scene schema is held to the output of `serializeScene()` itself, with every word said and with none.
- **Concrete Rule**: Every older version in `SUPPORTED_VERSIONS` (scene and context) has a file its own code wrote, in `fixtures/old-files/`. Raising a version writes one with the last commit of the old version. These files are not edited afterwards.
- **Concrete Rule**: Opening a requirements file tells the names the schema does not have (`UnknownFields`) and the things that could not be shown; it does not refuse them, for the file may come from a newer version. The table of names is made from the schema by `pnpm gen:types`.
- **Test**: `src/service/SceneExporter.test.js`, `src/OldFiles.test.js`, `src/context/UnknownFields.test.js`, `e2e/old-files.spec.js`.

## SceneImporter KNOWN_TYPES Must Mirror Every Serializable Entity Type

- **Principle**: `SceneImporter.parseImportJson()` leaves out any object whose `type` field is not in `KNOWN_TYPES`, and counts it (`unread`, told as skipped). If a new entity type is added to the serializer but not to `KNOWN_TYPES`, exported files containing that type will lose those objects on import.
- **Concrete Rule**: Whenever a new domain entity type is added to `SceneSerializer` (export) and `SceneService._deserializeEntities` (import), add its type string to the `KNOWN_TYPES` set in `SceneImporter.parseImportJson()` in the same commit. The three sets must stay in sync: `serializeScene()` branches, `_deserializeEntities` branches, and `KNOWN_TYPES`.
- **Root bug**: `AnnotatedLine`, `AnnotatedRegion`, `AnnotatedPoint` were added to the serializer and deserializer but never added to `KNOWN_TYPES`, causing them to be silently filtered out on every import.

## THREE.Mesh Requires Valid Geometry — Never Pass null

- **Principle**: `THREE.Mesh(null, material)` throws `TypeError: Cannot read properties of null (reading 'morphAttributes')` in Three.js r172 because the constructor calls `updateMorphTargets()` which accesses `this.geometry.morphAttributes` unconditionally.
- **Concrete Rule**: Never pass `null` as the geometry argument to `new THREE.Mesh(...)`. When the real geometry will be set later (e.g. in `_setPoints()`), use `new THREE.BufferGeometry()` as a valid empty placeholder. Store the placeholder in the same instance field that tracks the geometry (e.g. `this._fillGeo`) so that `_setPoints` can dispose it correctly with `if (this._fillGeo) { this._fillGeo.dispose() }` before assigning the real geometry.
- **Root bug**: `AnnotatedRegionView` used `new THREE.Mesh(null, mat)` for both `_fillMesh` and the rim ring, causing `createAnnotatedRegion()` to throw on every call, silently swallowed by the try-catch in the drawing's confirm (now `PlaceToolController._createAnnotation()`), so Zone was never created.

## Zone Rim Ring Must Use Polygon ShapeGeometry, Not RingGeometry

- **Principle**: `THREE.RingGeometry` always produces a circular ring regardless of the polygon's actual shape. When this is used for an animation that is meant to "pulse outward from the boundary", rectangular or irregular Zones get a visually mismatched circular pulse.
- **Concrete Rule**: In `AnnotatedRegionView._setPoints()`, build the rim ring as a `THREE.ShapeGeometry` with a polygonal hole: outer boundary = polygon vertices in local space (centroid at origin); inner boundary = vertices scaled 92% toward centroid. Position the rim rings (`_rims`) at the centroid in world space. `scale.setScalar()` in `tick()` then expands the ring outward along the real polygon shape.

## BoxHelper Must Not Be Used for World-Space Baked Geometry

- **Principle**: `THREE.BoxHelper` computes an **axis-aligned bounding box (AABB)** from the mesh's geometry vertices. In `MeshView`, corner positions are baked directly into geometry as world-space vertices (no Three.js mesh transform is applied). After an R-key rotation, the AABB is axis-aligned and larger than the actual solid — it does not follow the solid's orientation.
- **Concrete Rule**: In `MeshView`, the selection highlight (`boxHelper`) must be a `THREE.LineSegments` with `THREE.EdgesGeometry` built from the actual corner positions, not a `THREE.BoxHelper`. Update `boxHelper.geometry` in `updateGeometry()` and `rebuildGeometry()` (both geometry-update paths; their faces are in `FACES` order, which the face pick reads — Issue 607). `updateBoxHelper()` is a no-op; `setObjectSelected()` only toggles `visible`. Dispose `boxHelper.geometry` in `dispose()`.
- **Root bug**: After confirming rotation (`RotationHandler.confirm` → `setObjectSelected(true)` → `boxHelper.update()`), the AABB of the rotated geometry was displayed — axis-aligned, larger than the solid, and visually rotating independently from it.

## Annotation View Materials Must Use depthTest: true

- **Principle**: Annotation views (AnnotatedLineView, AnnotatedRegionView, AnnotatedPointView) are scene-space 3D objects, not HUD overlays. Setting `depthTest: false` on their materials makes them render in front of all other scene geometry regardless of actual spatial depth — Zones and Routes appear pasted on top of Solid objects (Cubes) that should occlude them.
- **Concrete Rule**: All materials in annotation views must use `depthTest: true`. Transparent materials (fill, rim rings, particles, sonar ring, outline rings, crosshair lines) must also set `depthWrite: false` to prevent writing incorrect depth values for semi-transparent surfaces. Flat polygon meshes on the ground plane (Z=0) — fill geometry, rim rings, marker disc, outline ring, sonar ring — must also set `polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4` to prevent Z-fighting with the ground grid.
- **Root bug**: All annotation view materials were created with `depthTest: false` so annotations were always drawn on top of Solid objects regardless of spatial position.

## Ground Markers Must Not Straddle Z=0; Layering Over Region Fills Uses the Transparent Queue

- **Principle**: A 3D marker standing on the ground plane interacts with two rendering traps. (1) **Straddling**: a z-centered body is half-buried; at glancing camera angles its top face, side wall, and any z=0 overlay parts visually separate into misregistered shapes ("two overlapping discs"). (2) **Queue + polygonOffset**: Three.js draws all opaque meshes before all transparent ones, and `polygonOffsetFactor` scales with the polygon's *screen-space depth slope* — for a near-edge-on ground fill the offset can reach tens of mm, pulling a region fill (transparent, drawn later) in front of an opaque marker standing many mm above the plane. The fill's color then blends OVER the marker (green Zone × purple Anchor → blue-grey ghost).
- **Concrete Rule** (`AnnotatedPointView`): the disc geometry is translated so its bottom rests at z=0 (`_geo.translate(0, MARKER_HEIGHT/2, 0)` before the X-rotation). Flat overlay parts (ring, sonar, crosshairs) are lifted to the disc's top face by `_applyLift()` — called from the constructor, `_setPoint()`, and `updateScale()` because the lift scales with `_viewScale`. The disc material sets `transparent: true, opacity: 1` deliberately: it joins the transparent queue where `renderOrder` (disc 2 > zone fill 1) — not the opaque/transparent split — decides compositing against region fills.
- **Root bug** (2026-06-12, Context DSL demo): the floor-outlet Anchor marker appeared as "blue and purple meshes overlapping" — the cell-area Zone fill rendered over the marker disc's top face (slope-scaled polygonOffset beat the disc's true depth), while the half-buried cylinder and z=0 ring added parallax misregistration. The Anchor crosshairs were also invisible (coplanar with the fill).

## Looping Animation Phase Must Come From Entity Identity (ADR-093)

- **Principle**: A looping animation whose phase comes from the raw loop clock is
  correct for ONE entity and wrong for N — every instance moves on the same frame.
  The population reads as a machine, and **the defect is invisible while testing
  with a single entity** (PHILOSOPHY #31: cardinality is a state that does not look
  like one). This is not a polish issue; it is a modelling one.
- **Concrete Rule**: any per-frame loop (ping, breathe, pulse, flow, drift) takes a
  per-entity `phase ∈ [0,1)` from `MapVisualMath.phaseFor(entityId)`. Seed it from
  the entity **id** only: geometry-seeded phases jump on every drag frame and
  name-seeded phases jump on rename. Views never mint an id — `SceneService` owns
  it and passes it to the view constructor.
- **Also**: variance that must not accumulate belongs on POSITION, not on speed.
  Per-item speed offsets integrate, so an evenly spaced convoy bunches into one
  clump after ~30 s (Route beads did exactly this); a bounded positional wobble
  keeps the average spacing even forever.
- **Root bug** (2026-07-25): four Hubs pinged in perfect unison, every Zone breathed
  in the same direction, and both linear ramps (`1 + phase*3`, `1 - phase`) came
  straight from ADR-031 §8 — the map looked three implementation generations behind
  the rest of the app, which is exactly what it was.

## Animated Views Must Consult the One Reduced-Motion Boundary

- **Principle**: `src/theme/motion.test.js` pins `matchMedia` to a single file, so a
  view that simply never asks about the preference passes every check while ignoring
  it — the grep guard catches a second READER, not a missing one. Three annotation
  views animated unconditionally for three months for this reason.
- **Concrete Rule**: a view with a `tick(t)` that changes appearance over time reads
  `prefersReducedMotion()` at construction AND subscribes with
  `onReducedMotionChange` (a mid-session OS toggle must land without a reload), then
  passes `reduced` into its pure math module. Unsubscribe in `dispose()` (#9).
  Reduced motion renders a HELD frame, never a blank one — parked ring, frozen
  hatch, mid-band fill (#11/#30).
- **Where it is asked**: pure frame functions take `reduced` as a parameter, and the
  module's test enumerates its own exports against a registration table — a new
  frame function without a static branch fails the suite (`MapVisualMath.test.js`).

## Module-Owned Decal Textures Are Deliberately Not Disposed

- **Principle**: canvas-generated sprite textures (radial glow, hatch) are program
  constants, like a font. Caching them per colour and letting several views share
  one instance is correct; disposing one from a view's `dispose()` then blanks
  another live view's glow.
- **Concrete Rule** (`src/view/DecalTextures.js`): `radialSprite(hex)` is
  module-owned and cached — callers must NOT dispose it (the cache is bounded by the
  number of distinct colours drawn). `hatchTexture()` returns a caller-owned clone
  (its own `repeat`/`offset`, sharing the base's GPU upload via `Texture.source`) and
  MUST be disposed by its owner. A texture with per-entity `repeat`/`offset` can
  never be shared; one without per-entity state should never be cloned — the two
  function names encode that split so a call site cannot pick the wrong lifetime.

## ImportedMesh Serialization: Base64 Typed Arrays + Position Offset

- **Principle**: Raw Float32/Uint32 buffers cannot be stored directly in JSON. Base64 encoding is used so geometry survives round-trip through the BFF DB without loss.
- **Concrete Rule**: `serializeScene()` encodes the three buffers via `f32ToBase64` / `u32ToBase64` (helpers in `SceneSerializer.js`) and stores `offset: {x,y,z}` for the current `cuboid.position`. On deserialization, `base64ToF32` / `base64ToU32` reconstruct the typed arrays, `updateGeometryBuffers()` re-creates the `BufferGeometry`, then `meshView.place(offset, rotation)` and `entity.orientation` are set **before** calling `initCorners(getInitialCorners8())`. This order matters: `getInitialCorners8()` reads where `cuboid` is, and `initCorners` reads `orientation`. `rotation` is in the file only when the shape is turned (ADR-217 D9).
