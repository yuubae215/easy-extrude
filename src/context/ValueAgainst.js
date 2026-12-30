/**
 * ValueAgainst — which 3D thing an unknown size is read against (ADR-195 D1).
 *
 * A fact may declare, per attribute, the layout thing its value is compared with
 * and the axis of that thing it is compared along:
 *
 *   { "ref": "f_gripper", "attrs": { "stroke": "unknown" },
 *     "against": { "stroke": { "ref": "workpiece", "axis": "y" } } }
 *
 * The parallel gripper's opening is read against the workpiece across its y side.
 * Nothing is guessed: with no `against` row the question keeps only its number
 * box (Issue #518 — the person chose "write it in the file" over the app guessing
 * from names or distances). Both the thing and the axis are written, because a
 * parallel gripper may close across any side and only the person knows which.
 *
 * Pure: no DOM, no THREE. The validator asks `againstErrors`; the form projection
 * asks `againstOf`.
 *
 * @module context/ValueAgainst
 */

import { buildRefMap } from '../layout/LayoutCompiler.js'

/** The axes a value can be read along — the keys of a Solid's `dimensions`. */
export const AGAINST_AXES = Object.freeze(['x', 'y', 'z'])

/** Layout entities in the document's specification (the 3D things). */
function layoutEntities(/** @type {ContextDoc} */ doc) {
  return doc?.specification?.layout?.entities ?? []
}

/**
 * The declared comparison for one question target, or null when none is declared.
 * @param {ContextDoc} doc — a Context DSL document
 * @param {string} about — the OpenQuestion's `about`, `"<factRef>.attrs.<key>"`
 * `objectId` is the id the layout compiler gives that thing in the scene, so the
 * card can ask whether it is in 3D now (it may be deleted — ADR-189) before it
 * offers a slider that would draw jaws beside it.
 * @returns {{ref: string, axis: string, name: string, size: {x:number,y:number,z:number}, objectId: string}|null}
 */
export function againstOf(doc, about) {
  const [factRef, seg, key] = String(about ?? '').split('.')
  if (seg !== 'attrs' || !key) return null
  const fact = (doc?.given ?? []).find(f => f.ref === factRef)
  const row  = fact?.against?.[key]
  if (!row) return null
  const entity = layoutEntities(doc).find(e => e.ref === row.ref)
  if (!entity?.dimensions || !AGAINST_AXES.includes(row.axis)) return null   // the validator reports it
  return { ref: row.ref, axis: row.axis, name: entity.name ?? row.ref, size: /** @type {{x: number, y: number, z: number}} */ ({ ...entity.dimensions }),
    objectId: buildRefMap([entity]).get(row.ref) }
}

/**
 * Meaning errors of every `against` row (shape is the schema's job).
 * @param {ContextDoc} doc
 * @returns {string[]}
 */
export function againstErrors(doc) {
  const errors = []
  const entities = new Map(layoutEntities(doc).map(e => [e.ref, e]))
  for (const fact of doc?.given ?? []) {
    for (const [key, row] of Object.entries(fact.against ?? {})) {
      const where = `given "${fact.ref}": against.${key}`
      if (!Object.hasOwn(fact.attrs ?? {}, key)) {
        errors.push(`${where} names an attribute the fact does not have (attrs: ${Object.keys(fact.attrs ?? {}).join(', ') || 'none'})`)
      }
      if (!AGAINST_AXES.includes(row?.axis)) {
        errors.push(`${where}: axis "${row?.axis}" is not valid. Use one of: ${AGAINST_AXES.join(', ')}`)
      }
      const entity = entities.get(row?.ref)
      if (!entity) {
        errors.push(`${where}: "${row?.ref}" is not a thing in specification.layout`)
      } else if (!entity.dimensions) {
        errors.push(`${where}: "${row.ref}" has no dimensions to compare with (a ${entity.type ?? 'thing'} without size)`)
      }
    }
  }
  return errors
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
