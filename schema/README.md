# DSL Schemas — the shape contract for Layout DSL and Context DSL

Closed, versioned JSON Schema artifacts for the two DSLs this repository
declares as its public surface (CLAUDE.md §スコープ境界 — フロントレイヤの
「公開スキーマ」). They give the
Layout / Context DSL the same rigor grasp-contract received: a machine-checked
shape contract with `additionalProperties:false` and a version field
(ADR-064 Phase 2, PHILOSOPHY #29 — rigor is the default for every wire).

| Schema | Wire form | Source of vocabulary |
|--------|-----------|----------------------|
| `layout-1.2.schema.json`  | `layout/1.0`–`layout/1.2` (ADR-045, ADR-055, ADR-168 S2-2, ADR-258, ADR-275) | `src/layout/LayoutDslSchema.js` |
| `context-0.8.schema.json` | `context/0.1`–`context/0.8` (ADR-046, ADR-049, ADR-053, ADR-104, ADR-165, ADR-168, ADR-195, ADR-226, ADR-243, ADR-244, ADR-256, ADR-258, ADR-275) | `src/context/ContextDslSchema.js` |

## Shape vs. meaning

These schemas are the **shape** contract only: the closed set of fields and the
enum vocabularies. The **meaning** contract stays in the JS validators and is
not duplicated here:

- `LayoutValidator.js` — ref resolution, ref uniqueness, `<ref>_origin` targets.
- `ContextValidator.js` — R1–R19 (orphan-spec, conflicts, negotiation clusters,
  blocked acceptance, stated→derived promotion, role-KPI obligations, undeclared
  ownership, proposal / agenda integrity, unheard criteria, undeclared job function, line
  integrity, arrangements, zone owners, kept sets of values, approvals and outcomes, equipment rows). A schema cannot express "every spec
  element has a trace link"; that is meaning, not shape. Nor can it express
  "a proposal's `from` must still match the current value" — that one is not even
  a document property, it is derived at the moment approval is attempted
  (ADR-104 U2), which is why no `stale` field exists to validate.

Some inner nodes are **deliberately open** (`additionalProperties:true`), the
same way grasp-contract keeps `graspSearchDeclaration` open: `Fact.attrs`,
`constraint.properties`, and `meta.baseline` hold domain-extensible content.

## Single source of truth (§1.1)

The schema enums and the `*DslSchema.js` constants are two representations of
the same vocabulary. They are pinned together by the drift-binding tests in
`src/schema/LayoutSchema.test.js` and `src/schema/ContextSchema.test.js`: if a
constant gains a value the schema does not (or vice versa), CI fails. There is
no second definition that can silently drift.

## Validating an instance

```bash
node schema/tools/validate.mjs layout-1.2  examples/factory_layout.json
node schema/tools/validate.mjs context-0.8 examples/cell_robotics_context.json
cat my-doc.json | node schema/tools/validate.mjs context-0.8 -
```

`pnpm test` (the CI gate) runs the conformance + drift tests automatically —
every `examples/*.json` must conform, and a smuggled field must be rejected.

## Superseding an older schema file (§1.1)

Each `context/0.x` is a strict additive superset of the prior, so **one** file
covers the whole range and the older file is deleted in the same commit that
adds the newer one (`context-0.4.schema.json` → `context-0.5.schema.json`,
ADR-104 → `context-0.6.schema.json`, ADR-165 → `context-0.7.schema.json`,
ADR-168 → `context-0.8.schema.json`, ADR-275). Keeping both would leave two artifacts answering the same question
for the same document — and the older one would keep passing, quietly, for
documents it no longer describes fully.

`layout-1.0.schema.json` → `layout-1.1.schema.json` (ADR-168 S2-2) is the one
step that is **not** additive: layout/1.1 retires the semanticTypes `above` /
`adjacent` and adds `unclaimedRelations`. The schema still accepts
`version: "layout/1.0"`, because a 1.0 document whose retired words have been
moved (`LegacyRelations.migrateLayoutRelations`, run by every loader) says
nothing 1.1 cannot; a 1.0 document that still says `above` does not conform —
it has to pass through the loader first. The scene JSON took the same step
(`scene-1.3.schema.json` → `scene-1.4.schema.json`), and one more for measurements:
1.5 says what a `MeasureLine` measures (ADR-213). An older one without it is
read as the distance of two points. An `ImportedMesh` may also say `rotation`
(ADR-217 D9); without it the shape is not turned, so the version stays.

layout/1.2, context/0.8 and scene 1.6 put a robot's hand under its flange, a frame of its own
(ADR-275). The schemas still accept the older form, a tcp under the base with `mountedOn: "flange"`;
every loader seats it on a flange (`OpenedLayout`, and for a scene the scene-entry upgrade).

## Files of older versions

`fixtures/old-files/` keeps a file of each older version, written by the code of its time.
`src/OldFiles.test.js` fails when a version the app says it reads has none, so raising a version
starts with writing one.
