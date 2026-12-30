/**
 * ContextCompiler — compile a Context DSL object into a concrete Layout DSL (layout/1.0).
 *
 * Pure computation: no I/O, no Three.js, no DOM. (PHILOSOPHY #3)
 *
 * Two-stage compile chain (ADR-046 §6):
 *
 *   compileContext(ctx) → { layoutDsl, openQuestions, blockedChecks, trace }
 *   compileLayout(layoutDsl) → SceneSerializer v1.3 JSON   (existing, ADR-045)
 *
 * Reference markers allowed inside specification.layout:
 *
 *   { "$fact":     "f_bench.attrs.height.value" }  → scalar from a Given fact
 *   { "$decision": "d_bench_distance" }            → decision.nominal, verbatim
 *   { "$decision": "d_footprint.x" }               → one axis of a decided position
 *   { "$decision": "d_cell_joint.v_robot_base_x" } → one variable of a joint decision
 *   { "$variable": "v_working_distance" }          → the value decided for a variable; until then
 *                                                    the thing it places is left out (ADR-206)
 *   { "$expr":     "f_bench.attrs.height.value / 2" } → safe arithmetic (+ - * / parens)
 *
 * Resolution rules enforce the constitutional invariants:
 *   - "$fact" hitting the literal "unknown" → throw (確定前の値は仕様に流せない)
 *   - "$fact" hitting an interval object   → throw (interval は Decision 経由でのみ確定 — invariant 2)
 *
 * @module context/ContextCompiler
 */

import { validateContext, constraintRef } from './ContextValidator.js'
import { resolverOf, drawableLayout, markerOf, decisionRefsOf, UndecidedVariable } from './LayoutReferences.js'

export { resolveNode } from './LayoutReferences.js'

/**
 * @param {ContextDoc} ctx — Context DSL object (context/0.1, 0.2, or 0.3)
 * @returns {{ layoutDsl: object, undecided: string[], openQuestions: object[], blockedChecks: object[], trace: object[],
 *             provenance: object[], conflicts: object[], negotiationClusters: object[],
 *             promoted: string[], checkResults: object[] }}
 * @throws {Error} on validation failure or unresolvable references
 */
export function compileContext(ctx) {
  const result = validateContext(ctx)
  if (!result.valid) {
    throw new Error(`Context DSL validation failed:\n  - ${result.errors.join('\n  - ')}`)
  }

  const { layout: layoutDsl, undecided } = drawableLayout(ctx.specification.layout, resolverOf(ctx))

  return {
    layoutDsl,
    undecided,
    openQuestions:       result.openQuestions,
    blockedChecks:       result.blockedChecks,
    trace:               ctx.specification.trace ?? [],
    provenance:          extractProvenance(ctx),
    conflicts:           result.conflicts,
    negotiationClusters: result.negotiationClusters,
    promoted:            result.promoted,
    checkResults:        result.checkResults,
  }
}

// ── Provenance extraction ─────────────────────────────────────────────────────

/**
 * Read-only walk of specification.layout collecting one record per reference
 * marker, so downstream consumers (e.g. uncertainty visualization) know which
 * entity property came from which fact/decision/expression — and, for
 * decisions, what the unresolved source interval was.
 *
 * Resolution must already be possible (compileContext calls this only after
 * resolveNode succeeded); calling it standalone on an unresolvable context throws.
 *
 * Record shapes:
 *   { entityRef, path, marker: 'decision', ref, nominal, status, decidedBy,
 *     rationale, resolvesFact, interval, unit }
 *   { entityRef, path, marker: 'fact', ref, value }
 *   { entityRef, path, marker: 'variable', ref, value }
 *   { entityRef, path, marker: 'expr', source, value }
 * A marker still waiting for a variable has no record: nothing was placed by it.
 *
 * entityRef is the layout entity ref, or constraintRef(c) for constraints.
 * path is dot-joined relative to the entity ("position.x", "frames.0.translation.z").
 *
 * @param {ContextDoc} ctx — Context DSL object (context/0.1)
 * @returns {object[]}
 */
export function extractProvenance(ctx) {
  const facts     = new Map((ctx.given     ?? []).map(f => [f.ref, f]))
  const decisions = new Map((ctx.decisions ?? []).map(d => [d.ref, d]))
  const resolver  = resolverOf(ctx)
  const layout    = ctx.specification?.layout ?? {}
  const records   = []

  const walk = (node, entityRef, segs) => {
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, entityRef, [...segs, String(i)]))
      return
    }
    if (node === null || typeof node !== 'object') return

    const marker = markerOf(node)
    if (marker) {
      const path = segs.join('.')
      if (marker === '$decision') {
        const decision = decisions.get(decisionRefsOf(node, decisions)[0])
        const fact     = decision ? facts.get(/** @type {string} */ (decision.resolves)) : undefined
        records.push({
          entityRef, path, marker: 'decision',
          ref:          decision?.ref ?? node.$decision,
          nominal:      resolver.decision(node.$decision),
          status:       decision?.status,
          decidedBy:    decision?.decidedBy,
          rationale:    decision?.rationale,
          resolvesFact: decision?.resolves,
          interval:     fact?.quantity?.interval ?? null,
          unit:         fact?.quantity?.unit     ?? null,
        })
      } else if (marker === '$fact') {
        records.push({ entityRef, path, marker: 'fact', ref: node.$fact, value: resolver.fact(node.$fact) })
      } else {
        try {
          records.push(marker === '$variable'
            ? { entityRef, path, marker: 'variable', ref: node.$variable, value: resolver.variable(node.$variable) }
            : { entityRef, path, marker: 'expr', source: node.$expr, value: resolver.expr(node.$expr) })
        } catch (e) {
          if (!(e instanceof UndecidedVariable)) throw e
        }
      }
      return
    }

    for (const [key, value] of Object.entries(node)) walk(value, entityRef, [...segs, key])
  }

  for (const entity of layout.entities ?? []) walk(entity, entity.ref, [])
  for (const c of layout.constraints ?? []) walk(c, constraintRef(c), [])

  return records
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
