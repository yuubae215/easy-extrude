/**
 * OpenedLayout — a layout, or a requirements document, from any version the app reads, in the
 * words of this one. Every door goes through here, so a reader behind it meets one form.
 *
 *   1. a retired relation word becomes an unclaimed relation (ADR-168 S2-2, `LegacyRelations`)
 *   2. a robot without a flange gets one, and its hand hangs there (ADR-275, `seatOnFlanges`)
 *
 * The same object comes back when there is nothing to do.
 *
 * Pure. @module layout/OpenedLayout
 */
import { migrateDocRelations, migrateLayoutRelations } from './LegacyRelations.js'
import { LAYOUT_DSL_VERSION } from './LayoutDslSchema.js'
import { seatOnFlanges } from '../domain/armMounting.js'
import { CONTEXT_DSL_VERSION } from '../context/ContextDslSchema.js'
import { writesLegacyStanceRole } from '../context/ActorStance.js'

/** @param {any} source  a Layout DSL @returns {any} */
export function openedLayout(source) {
  const { dsl } = migrateLayoutRelations(source, LAYOUT_DSL_VERSION)
  const { layout, added } = seatOnFlanges(/** @type {any} */ (dsl))
  return added.length === 0 ? dsl : { ...layout, version: LAYOUT_DSL_VERSION }
}

/**
 * A flange that is added is there for what its robot is there for, so it takes the robot's
 * traces. The version goes up with it, for an older app would find no hand; a document that
 * still says a stance as a job (before 0.6) keeps its own, which is what lets it say so.
 * @param {import('../types/context-file').ContextDoc} source
 * @returns {import('../types/context-file').ContextDoc}
 */
export function openedDoc(source) {
  const doc = /** @type {any} */ (migrateDocRelations(source, LAYOUT_DSL_VERSION).doc)
  const { layout, added } = seatOnFlanges(doc?.specification?.layout)
  if (added.length === 0) return doc
  const said = doc.specification.trace ?? []
  const trace = [...said, ...added.flatMap(({ ref, robot }) => said.filter((/** @type {any} */ t) => t.to === robot).map((/** @type {any} */ t) => ({ ...t, to: ref })))]
  return {
    ...doc,
    version: (doc.actors ?? []).some(writesLegacyStanceRole) ? doc.version : CONTEXT_DSL_VERSION,
    specification: { ...doc.specification, layout: { ...layout, version: LAYOUT_DSL_VERSION }, ...(doc.specification.trace !== undefined ? { trace } : {}) },
  }
}
