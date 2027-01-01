# QC Validator — Code Quality & Standards Compliance

Perform a QC review on the files specified in `$ARGUMENTS`, or on all recently changed source files if no argument is given.

## Steps

### 1. Identify target files

- If `$ARGUMENTS` is provided, review those files.
- Otherwise, run `git diff --name-only HEAD~1 HEAD` (fallback: `git status --short`) and review modified `.js` files under `src/` and `server/src/`.

### 2. Read reference documents

Read these before evaluating:
- `docs/ARCHITECTURE.md` — layer responsibilities and ownership contracts
- `docs/CODE_CONTRACTS.md` — accumulated rules from real bugs

### 3. Read each target file in full

### 4. Evaluate against the QC checklist

#### A. Layer Responsibility (ARCHITECTURE.md §Layer Responsibilities)

- [ ] `CuboidModel.js` contains **only pure functions** — no `this`, no side effects, no Three.js imports.
- [ ] `SceneModel.js` holds state only — no DOM access, no Three.js scene manipulation.
- [ ] `SceneService.js` is the sole entry point for entity creation, CRUD, and `extrudeProfile`. Controllers do not create entities directly.
- [ ] View classes (`MeshView`, `UIView`, `SceneView`, etc.) do not mutate domain state directly.
- [ ] `AppController` handles input and view coordination only — no domain logic.

#### B. Import Conventions

- [ ] Three.js addons imported from `three/addons/...` (not `three/examples/...`).
- [ ] No circular imports between `domain/`, `model/`, `service/`, `view/`, `controller/`.
- [ ] `server/` code does not import from `src/` (browser-side code).

#### C. Naming Conventions

- [ ] Files: `PascalCase.js` for classes, `camelCase.js` for utilities.
- [ ] Private class members prefixed with `_`.
- [ ] Event names: `camelCase` strings (`objectAdded`, `objectRenamed`, etc.).
- [ ] ADR files: `ADR-NNN-kebab-case-title.md`.

#### D. DDD / Entity Contracts (CODE_CONTRACTS §1, ADR-009–012)

- [ ] Type dispatch uses `instanceof Profile` / `instanceof Solid` — not a `dimension` property.
- [ ] `Profile.extrude()` returns a new `Solid` and does not mutate `Profile` itself.
- [ ] `SceneService.extrudeProfile()` is used for the entity swap (not direct `_objects` mutation).
- [ ] `Solid` always exposes: `faces: Face[6]`, `edges: Edge[12]`, `move()`, `extrudeFace()`.
- [ ] `ImportedMesh` has no vertex/edge/face graph; its `corners` are the 8 corners of its box. Code that needs faces or edges guards with `instanceof ImportedMesh`.
- [ ] `MeasureLine` holds `p1`/`p2` (`THREE.Vector3`) + `MeasureLineView`. It has no vertex/edge/face graph and must be excluded from `collectSnapTargets` and `HitTestService.hitAnyObject()` raycasting.
- [ ] What a kind cannot do is decided by `src/view/ChromeGates.js` and said with its reason (a toast or a locked button): `ImportedMesh` can be moved and turned but not edited; a distance `MeasureLine` can be grabbed and has the 1D edit, a line measured on an edge or between faces cannot.
- [ ] Every method called via `_meshView` in `AppController` exists as a no-op on `MeasureLineView` (see CODE_CONTRACTS §1 — MeasureLineView No-Op Interface Completeness for the full required list).

#### E. Event / Observable Contracts (ADR-013)

- [ ] `SceneService` emits domain events (`objectAdded`, `objectRemoved`, `objectRenamed`, `activeChanged`) for every state change that views need to react to.
- [ ] Views subscribe via `SceneService.on(event, handler)` — not via direct polling or controller callbacks.

#### F. Visual State Ownership (CODE_CONTRACTS §1)

- [ ] `hlMesh.visible` set only inside `setFaceHighlight()`.
- [ ] `cuboid.visible` / `wireframe.visible` set only inside `setVisible()`.
- [ ] `boxHelper.visible` set only inside `setObjectSelected()`.

#### G. Mode Transition Contract (ADR-008, CODE_CONTRACTS §1)

- [ ] All mode changes go through `AppController.setMode(mode)`.
- [ ] When switching active objects from Edit Mode, `setMode('object')` is called first.

#### H. Mobile Toolbar Slots (CODE_CONTRACTS §3)

- [ ] Every state shows exactly **six equal slots**, built only through `toolbarRow({ first, tools, last })` (ADR-204).

What each state puts in them: the table in `docs/code_contracts/ui_layout.md` § Mobile Toolbar Stability.

- [ ] A slot a state leaves empty stays as an empty slot (not conditional rendering), so the row never moves.
- [ ] What a kind cannot do is locked in its place with its reason (`ChromeGates`), never left out.

#### I. Vite / Build Config

- [ ] `vite.config.js` `base` is `/easy-extrude/` — not changed to `/` or any other path.

#### J. Documentation

- [ ] New non-obvious design decisions have an ADR or reference an existing one.
- [ ] `docs/adr/README.md` index is updated when a new ADR file is added.
- [ ] `CLAUDE.md` navigation table references new docs if added.

## 報告の書き方 — 読み手のために

報告は `.claude/READABLE-OUTPUT.md` の形で出す: **要約 (3 行以内) → 直すべき指摘を重い順に →
詳細**。分類ラベル (`LAYER` `DDD` など) やチェック項目の記号は根拠の札であって説明ではないので、各指摘は
「何が起きているか」「なぜ困るか」を平易な文で書き、記号・§番号は文末の括弧に置く。

### 5. Report findings

For each issue:

```
[CATEGORY] File:line — Description
  なぜ困るか: <これを放置すると何が起きるか、1 文>
  守るべき約束: <規則の中身を平易な 1 文で> (チェック項目 <記号> / <根拠の文書 §>)
  直し方: <one-line suggestion>
```

Categories: **LAYER** · **IMPORT** · **NAMING** · **DDD** · **EVENT** · **VISUAL** · **MODE** · **BUILD** · **DOCS**

If no issues are found, output: `✓ QC: no issues found in <file list>`.

### 6. Summary

```
QC result: N issues across X files. Categories: <list of categories with counts>.
```
