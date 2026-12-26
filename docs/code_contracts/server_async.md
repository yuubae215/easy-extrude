# Mental Model: Server-Side Async (Node.js BFF)

Detail file for `docs/CODE_CONTRACTS.md` Section 3.5.
See also: ADR-015 (BFF Microservices Architecture), ADR-017 (WebSocket Session Geometry Service).

---

## All DB calls must be awaited

- **Principle**: Async DB operations that are called without `await` silently return a Promise, not the data. The caller then operates on a Promise object, causing crashes (JSON.parse of an object) or silent data loss.
- **Concrete Rule**: Every call to `sceneStore.getScene()`, `sceneStore.updateScene()`, `sceneStore.createScene()`, and `sceneStore.deleteScene()` **must** be `await`ed. Functions that call these must themselves be declared `async`. Fire-and-forget wrappers (like `_autosave`) must be `async` and must wrap all `await` calls in `try/catch` so that the caller's promise chain is never rejected unexpectedly.

```js
// WRONG — row is a Promise object, not scene data
const row = getScene(sceneId)
JSON.parse(row.data)  // throws — row.data is undefined

// CORRECT
const row = await getScene(sceneId)
```

## PRAGMA journal_mode Must Not Run Inside a Transaction

- **Principle**: `@libsql/client`'s `db.batch()` wraps all statements in a transaction. SQLite forbids switching journal mode (`PRAGMA journal_mode = WAL`) from within a transaction, so including the PRAGMA in `batch()` causes a `LibsqlBatchError` at startup.
- **Concrete Rule**: Always `await db.execute('PRAGMA journal_mode = WAL')` as a standalone call *before* any `db.batch()`. Schema-creation DDL (`CREATE TABLE IF NOT EXISTS`) is safe inside `batch()`.

```js
// WRONG — throws LibsqlBatchError on startup
await db.batch(['PRAGMA journal_mode = WAL', 'CREATE TABLE IF NOT EXISTS ...'], 'write')

// CORRECT
await db.execute('PRAGMA journal_mode = WAL')
await db.batch(['CREATE TABLE IF NOT EXISTS ...'], 'write')
```

## Unguarded JSON.parse in DB layer

- **Principle**: A single malformed row in the database causes an unhandled rejection that crashes the current WebSocket handler or request — with no error returned to the client.
- **Concrete Rule**: Any `JSON.parse(row.data)` call in `sceneStore.js` must be wrapped in `try/catch` and re-throw a structured error so callers receive a meaningful error object instead of a generic `SyntaxError`.

## occt-import-js Geometry Structure

- **Principle**: `mesh.faces` in the occt-import-js result is **face-group metadata** (index ranges + per-face colour), not per-face geometry buffers. Accessing `face.position?.array` on these entries always returns `undefined`, silently producing zero vertices while the mesh count appears non-zero.
- **Concrete Rule**: Extract geometry at the **mesh level**, not the face level. The one place that does is `mergedMesh` in `src/domain/stepImport.js` (ADR-217); the BFF reads no STEP:
  ```js
  const pos = mesh.attributes?.position?.array ?? []  // Float32Array
  const nrm = mesh.attributes?.normal?.array   ?? []  // Float32Array
  const idx = mesh.index?.array                ?? []  // Uint32Array
  ```
  Use `mesh.faces` only for per-face colour/material lookups. Never use `push(...typedArray)` for large arrays — iterate with a `for` loop to avoid "Maximum call stack size exceeded".

## setIndex Requires BufferAttribute, Not Raw TypedArray

- **Principle**: `BufferGeometry.setIndex()` in Three.js only auto-wraps plain JS `Array`s into a `BufferAttribute`. If a raw `TypedArray` (e.g., `Uint32Array` from `base64ToU32`) is passed, the `else` branch stores it verbatim as `geometry.index`. The WebGL renderer then reads `geometry.index.array.byteLength` and crashes with "Cannot read properties of undefined (reading 'byteLength')" because a TypedArray has no `.array` property.
- **Concrete Rule**: In `ImportedMeshView.updateGeometryBuffers`, always wrap indices in a `THREE.BufferAttribute` before passing to `setIndex`:
  ```js
  this._geo.setIndex(
    Array.isArray(indices)
      ? indices  // Three.js wraps plain arrays automatically
      : new THREE.BufferAttribute(indices instanceof Uint32Array ? indices : new Uint32Array(indices), 1)
  )
  ```
  The base64 decode path (`base64ToU32`) returns a `Uint32Array`, so this wrapping is mandatory for all geometry received via WebSocket.

## Grasp Contract Is Derived, Never Defined; the BFF Is a Validating Delegator

- **Principle**: The I/O contract between the BFF and the grasp-search core API is owned by the neutral JSON Schema package `@easy-extrude/grasp-contract` (in-repo at `packages/grasp-contract` since ADR-082, consumed as a `workspace:*` dependency). The BFF **derives** types and runtime validators from the schema; it never **defines or extends** the contract. Constraint solving (IK / collision / reach / ranking) is the backend layer's (`core/`) responsibility, never the BFF's. To change the contract, edit the schema together with a `contractVersion` bump in the same PR (CI contract-wall enforces the pairing).
- **Concrete Rule**:
  - `server/src/grasp/contract.js` reads `contract-version.json` and compiles ajv validators **from the package's schema files** — `CONTRACT_VERSION` is read from the package, never hardcoded. Types are generated by `pnpm --filter easy-extrude-bff run gen:contract-types` (`json-schema-to-typescript` → committed `contract.request.d.ts` / `contract.response.d.ts`); do not hand-edit the generated `.d.ts`.
  - `POST /api/grasp/search` (`server/src/routes/grasp.js`) enforces drift at **both ends**: a present-but-mismatched inbound `contractVersion` → **400**; a non-conforming inbound request → **400**; the BFF then stamps the canonical `CONTRACT_VERSION` on the outbound request and delegates via `graspClient.callGraspSearch` (`GRASP_SEARCH_URL`, default `localhost:4001`); a mismatched upstream `contractVersion` or non-conforming upstream response → **502**; an unreachable/timed-out upstream → **503**. A response that violates the contract is never silently passed through (PHILOSOPHY #11).
  - `graspClient.js` only forwards the wire request/response — it implements no solving logic.
  - Conformance + version-drift are guarded by `server/test/grasp.contract.test.js` (`pnpm test:contract`): it asserts the BFF's `CONTRACT_VERSION` equals `contract-version.json` (code-vs-contract drift) and validates real request/response instances against the same schema the external service uses (instance-vs-contract drift).

**Consolidated update (2026-07-02, migrated from the CODE_CONTRACTS.md index row — where this overlaps the text above, this is newer):**

`@easy-extrude/grasp-contract` (in-repo `packages/grasp-contract`, `workspace:*` — ADR-082) is the contract's source of truth; the BFF derives types/validators (`server/src/grasp/contract.js`, generated `.d.ts`) and never defines/extends it. `POST /api/grasp/search` validates + version-checks both ends (inbound mismatch → 400, upstream mismatch/non-conforming → 502, unreachable → 503) and delegates solving to the grasp-search core API. `pnpm test:contract` detects code-vs-contract and instance-vs-contract drift.

## Camera Far Clip and Fit for Imported Geometry

- **Principle**: The default camera `far = 100` is sized for hand-built voxel scenes. STEP files from real CAD tools routinely have bounding sphere radii in the hundreds or thousands of units (mm-scale parts). Geometry beyond `far` is clipped and invisible with no error.
- **Concrete Rule**: After any `updateGeometryBuffers` call for an `ImportedMesh`, call `SceneView.fitCameraToSphere(sphere.center, sphere.radius)` to reposition the camera and dynamically expand `camera.far` to `max(current far, dist*2 + radius*4)`. The trigger is the `geometryApplied` event emitted by `SceneService`. Never hard-code `camera.far` — let `fitCameraToSphere` expand it on demand.

---

## BffClient Grasp/Layout Walkthrough Surfaces the Contract-Error Envelope (ADR-054)

> Migrated verbatim from the CODE_CONTRACTS.md index row (2026-07-02); the index now carries a summary.

`BffClient.compileLayout(dsl)` (`POST /layout/compile`) and `BffClient.graspSearch(request)` (`POST /grasp/search`) both go through the private `_postContract(path, body)`, which **surfaces the BFF's `{error, details}` envelope and HTTP status** instead of collapsing every 5xx into an opaque `BffUnavailableError`. The walkthrough must show *why* it failed — 400 (contract mismatch / non-conformance), 502 (upstream drift / non-conformance), 503 (upstream unreachable) — never a silent hang (PHILOSOPHY #11). Only a genuine BFF network failure (the BFF process itself down) throws `BffUnavailableError`. The caller assembles a contract-valid request (`{layoutVersion, graspSearch:{objectiveWeights, topN}}`) and **must not set `contractVersion`** — the BFF stamps the canonical value (a present mismatch from the UI is a 400). The contract submodule is read-only here; change it upstream and bump `contractVersion`.
