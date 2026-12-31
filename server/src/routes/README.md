# Routes Layer — REST API Endpoints

**Responsibility**: Define Express route handlers for the BFF REST API.
Translate HTTP requests into service calls and return JSON responses.

Files: `scenes.js`, `layout.js`, `grasp.js`, `criteria.js`, `auth.js`

---

## Meta Model

| Permitted | Prohibited |
|-----------|------------|
| Parsing and validating request bodies | Direct DB queries (must go through `services/`) |
| Calling `services/` functions | Geometry computation (must go through `geometry/`) |
| Setting HTTP status codes and JSON bodies | Holding in-memory state across requests |

Route handlers are thin. Business logic belongs in `services/`; geometry in `geometry/`.

## Endpoints

### scenes.js — mounted at `/api/scenes`

| Method | Path | Description |
|--------|------|-------------|
| `GET`    | `/`      | List all scenes (id, name, timestamps) |
| `POST`   | `/`      | Create a new scene |
| `GET`    | `/:id`   | Get full scene (objects + transformGraph + operationGraph) |
| `PUT`    | `/:id`   | Update scene (name and/or data payload) |
| `DELETE` | `/:id`   | Delete scene |

Scene `data` payload always contains `objects[]` and `transformGraph` (ADR-016).
Missing fields are initialised to empty defaults on create and update.
On create and update it is validated against `schema/scene-1.5.schema.json`
(`src/scenes/sceneContract.js`, ADR-064 Phase 3).

### layout.js — mounted at `/api/layout` (ADR-045)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/compile` | Compile a Layout DSL document (`{ dsl }`) to scene JSON; stores nothing |
| `POST` | `/scenes`  | Compile and save as a scene (`{ name, dsl }`) |

### grasp.js — mounted at `/api/grasp` (ADR-074)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/search` | Validate against the contract and hand to the core API's `/grasp-search` |

### criteria.js — mounted at `/api/criteria` (ADR-165)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/trial` | Validate against the contract and hand to the core API's `/criteria-trial` |

### auth.js — mounted at `/api/auth`

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/token` | Issue a dev JWT (Phase A — no credentials required) |

`server/index.js` itself serves `GET /api/health` and the API documents at `/api/docs`.
All but `auth`, `health` and `docs` go through `middleware/auth.js`.

## Validation rules

- `name` must be a non-empty string on create; optional on update.
- `data` must be a non-null object on create; optional on update.
- `404` is returned when a scene id does not exist.
