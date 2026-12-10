# Development — easy-extrude

Process knowledge for working on this codebase: how to design, implement,
and validate changes so errors are caught at the right stage.

Distinct from `docs/CODE_CONTRACTS.md`, which records rules about the *code*.
This file records rules about the *process*.

---

## Maintenance guidelines

Add an entry when:
- A repeated workflow pattern proves reliably better than alternatives
- An agent-level mistake could be avoided with a written rule
- A tooling or command limitation affects how work is scoped

Remove an entry when superseded or no longer relevant.

---

## 1. Design–Validation Pairing

Every implementation session has two phases that must both complete:

| Phase | What | When |
|-------|------|------|
| **Design** | Read relevant docs, consult ADRs, plan the change | Before writing code |
| **Validate** | Run focused validators on the changed files | After writing code, before committing |

**Design without validation is incomplete.** Writing code that satisfies the
design intent but violates a contract in `docs/CODE_CONTRACTS.md` or an ADR is
not a finished task — it is a deferred bug.

### Which docs to read before implementing

Use the Document navigation table in `CLAUDE.md`. The trigger column maps
the kind of change to the exact documents that apply.

### Validation checklist before committing

```
1. /adr-validate <changed files>   — ADR compliance
2. /qc <changed files>             — layers, naming, imports, docs
3. /sqa <changed files>            — memory, async, security, state
4. /ux <changed files>             — UX/interaction (view/controller files only)
```

Run 1–3 in parallel (they are independent). Run `/ux` only when
`src/view/`, `src/controller/`, CSS, or HTML files were changed.

---

## 2. Focused Validation — Tool Reference

| Command | Scope | Use when |
|---------|-------|---------|
| `/adr-validate <files>` | ADR compliance | Any `src/` or `server/` change |
| `/qc <files>` | Layers, naming, imports, docs | Any `src/` or `server/` change |
| `/sqa <files>` | Memory, async, security, state | Any `src/` or `server/` change |
| `/ux <files>` | Touch, toolbar, visual feedback | View, controller, CSS changes |

Always pass explicit file paths (`src/controller/AppController.js`), not globs.
Explicit paths keep the agent's context budget focused on the changed code.

### ADR gaps vs ADR violations

- **Violations** (code contradicts an accepted ADR) → caught by `/adr-validate`.
- **Gaps** (ADR text no longer fully describes reality after a new feature) →
  require reading ADR prose carefully alongside new code. Flag for a gap when
  introducing a new domain entity, service method, or interaction pattern.
  Broad scans rarely surface gaps; focused review of the relevant ADR does.

### UX silent failures

Key shortcut consumed but nothing happens, or a toolbar button gives no
feedback — these are not caught by structural checks. After any change to
`instanceof` guards or early-return paths, run `/ux` on the controller file
even if no view files changed.

---

## 3. Scoping Agent Work

### Prefer focused agents over broad agents

For verification, give the agent a small named file list. A focused agent
reads fewer files, spends more context per file, and produces higher-confidence
findings than a glob-based broad scan.

| Focused (preferred) | Broad (avoid) |
|---------------------|---------------|
| `/sqa src/controller/AppController.js` | `/sqa` with no argument |
| `/adr-validate src/domain/Cuboid.js` | agent reading `src/**/*.js` |

### Run independent validators in parallel

Validators 1–3 (ADR, QC, SQA) are independent — launch them as concurrent
agents in a single message. Wait for all three before deciding whether to
commit. `/ux` is also independent, so include it in the same parallel batch
when view/controller files changed.

---

## 4. FSM Design First — Stateful Features

新しい「操作状態」(マルチステップフロー、中断可能な操作、排他的モード) を
実装する前に、**必ず FSM を設計してから** コードを書く:

1. `docs/STATE_TRANSITIONS.md` § Formal FSM Specification に
   新しい状態・イベント・ガード・アクションを JSON で追記する
2. `src/core/editorStates.js` に状態名定数を追加する  
   (`export const S_MY_OP = 'S_MY_OP'`)
3. `AppController._opState` の遷移テーブルに行を追加する:
   ```js
   { from: S_OBJECT_IDLE, on: 'BEGIN_MY_OP', to: S_MY_OP },
   { from: S_MY_OP,       on: 'CONFIRM',     to: S_OBJECT_IDLE },
   { from: S_MY_OP,       on: 'CANCEL',      to: S_OBJECT_IDLE },
   ```
4. 三相メソッド規約に従う (ADR-039 §Method contract):
   - `_startX()`: ドメインガード → `this._opState.send('BEGIN_X')` (mutual exclusion)
   - `_confirmX()`: `if (!this._opState.is(S_X)) return` → 処理 → `send('CONFIRM')`
   - `_cancelX()`: `if (!this._opState.is(S_X)) return` → 復元 → `send('CANCEL')`

**参考**: `src/core/StateMachine.js`, `src/core/editorStates.js`, ADR-039

---

## 5. Build lanes and the contract package (moved from CLAUDE.md — ADR-180)

- WASM build lanes are **not** needed for `pnpm build` (= `vite build` only; both lanes ship committed artifacts in `src/engine/`, and CI/deploy consume those artifacts — ADR-064 Phase 1, ADR-053 §11). To regenerate them run `pnpm setup:toolchain` once (installs wasm-pack + Emscripten SDK + inits `robotics-wasm/vendor` submodules), then `pnpm build:full` (Rust wasm regen + vite build) or the individual lanes `pnpm build:wasm` (Rust) / `pnpm build:robotics-wasm` (C++ KDL+ruckig → `src/engine/robotics-wasm/`). On a fresh clone run `git submodule update --init --recursive` before the C++ build. Editing a lane's sources without regenerating fails CI: each artifact directory carries a `SOURCE_STAMP.json` the build scripts write, and `pnpm test:wasm-freshness` compares it (never hand-edit the stamp).
- The neutral I/O contract `@easy-extrude/grasp-contract` lives **in-repo** at `packages/grasp-contract` (a pnpm-workspace package the BFF depends on as `workspace:*` — absorbed from the former git submodule, ADR-082; no submodule init needed for it anymore). The BFF only *derives* from it: `pnpm --filter easy-extrude-bff run gen:contract-types` regenerates the committed `.d.ts` from the schema, and `pnpm test:contract` runs the conformance + contractVersion-drift tests.
- Core API alone: `cd core && uv run python -m easy_extrude_core.api` (port 4001 = the BFF's default upstream).
