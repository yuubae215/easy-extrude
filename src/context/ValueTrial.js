/**
 * ValueTrial — what a value would place, before anyone decides it (ADR-206 D2).
 *
 * The trial is the document with one more decision, read by the same resolver and
 * the same layout compiler as the real one. So the thing shown while a value is
 * typed stands exactly where it will stand after `Decide`. The document itself
 * is never changed: a trial is not saved and not undone.
 *
 * Pure (PHILOSOPHY #3).
 */

import { drawableLayout, layoutForChecks, resolverOf } from './LayoutReferences.js'
import { compileLayout, buildRefMap } from '../layout/LayoutCompiler.js'
import { isLookPlace, layoutWorldPose, lookRectangle } from '../domain/lookPlace.js'
import { cameraDeclarationOf } from '../domain/visionCamera.js'

const TRIAL_REF = 'd_trial'

/** The document as if this conflict were decided with this value. */
export const withTrial = (/** @type {ContextDoc} */ doc, conflict, nominal) => (/** @type {ContextDoc} */ ({
  ...doc,
  decisions: [...(doc.decisions ?? []), {
    ref: TRIAL_REF, resolves: conflict.ref, nominal, status: 'proposed', decidedBy: [], rationale: 'trial',
  }],
}))

/** Ref → the compiled thing, for what a layout draws at the top level. */
function placed(/** @type {ContextDoc} */ doc) {
  if (!doc.specification?.layout) return { layout: { entities: [] }, undecided: [], byRef: new Map() }   // a file of requirements alone
  const { layout, undecided } = drawableLayout(doc.specification.layout, resolverOf(doc))
  if (layout.entities.length === 0) return { layout, undecided, byRef: new Map() }
  const ids = buildRefMap(layout.entities)
  const objects = new Map(compileLayout(layout).objects.map(o => [o.id, o]))
  return { layout, undecided, byRef: new Map(layout.entities.map(e => [e.ref, objects.get(ids.get(e.ref))])) }
}

/** World pose of a compiled thing the trial view can draw; null for the kinds it cannot. */
function poseOf(object) {
  if (object?.type === 'Solid') return { position: object.position, rotation: object.orientation }
  if (object?.type === 'CoordinateFrame' && object.parentId === null) return { position: object.translation, rotation: object.rotation }
  return null
}

/**
 * The places to look at that these checks judged, where they stand in the document of a
 * trial (ADR-208 D4): what has to be seen, next to the camera the value places. One row
 * per place; when several checks ask about it, one "no" is a "no". A place nothing could
 * be said about is not drawn.
 * @param {ContextDoc} doc     `withTrial(…)`
 * @param {object[]} checks  rows of `ContextService.projectChecks()` for that document
 * @returns {{ref: string, status: 'pass'|'fail', frame: object[], margin: object[]|null}[]}
 */
export function trialPlaces(doc, checks) {
  const byRef = new Map((layoutForChecks(doc)?.entities ?? []).map(e => [e.ref, e]))
  return [...byRef.values()].filter(isLookPlace).flatMap(place => {
    const judged = checks.filter(c => c.predicate?.target === place.ref && (c.status === 'pass' || c.status === 'fail'))
    if (judged.length === 0) return []
    // Judged, so it has a size and a place in the world.
    const { pose } = layoutWorldPose(byRef, place)
    const { size } = place.lookArea
    const margin = Math.max(0, ...judged.map(c => c.predicate.margin ?? 0))
    return [{
      ref: place.ref, status: judged.some(c => c.status === 'fail') ? 'fail' : 'pass',
      frame: lookRectangle(size, pose).corners, margin: margin ? lookRectangle(size, pose, margin).corners : null,
    }]
  })
}

/**
 * The things that stand elsewhere, or are another size, with these values than in the document
 * (ADR-215 D4), drawn as a trial draws them. What hangs on a moved thing moves with it and has
 * no row of its own.
 * @param {ContextDoc} doc
 * @param {object} tried  the document with other values in it
 * @returns {TrialThing[]}
 */
export function changedThings(doc, tried) {
  const now = placed(tried), before = placed(doc)
  const drawn = (side, ref) => {
    const pose = poseOf(side.byRef.get(ref)), entity = side.layout.entities.find(e => e.ref === ref)
    return pose && { ...pose, size: entity.type === 'Solid' ? entity.dimensions ?? null : null, fov: cameraDeclarationOf(entity)?.fov ?? null }
  }
  return now.layout.entities.flatMap(({ ref, name }) => {
    const shape = drawn(now, ref)
    return shape && JSON.stringify(shape) !== JSON.stringify(drawn(before, ref)) ? [{ ref, name: name ?? ref, shape, measure: null, nowhere: false }] : []
  })
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/**
 * @typedef {object} TrialThing
 * @property {string} ref
 * @property {string} name
 * @property {{position: object, rotation: object, size: object|null, fov: object|null}|null} shape
 *   null when this kind of thing is only drawn once the value is decided
 * @property {{from: object, to: object}|null} measure
 *   from where the thing would stand at 0 to where it stands now, when that length IS
 *   the value — then the line shows what the variable measures; null otherwise
 * @property {boolean} nowhere  the value gives it no position at all
 */

/**
 * The things that get a position from this value.
 * @param {ContextDoc} doc
 * @param {object} conflict  the live conflict being decided
 * @param {number|Record<string, number>} nominal
 * @returns {TrialThing[]}  empty when nothing in 3D waits for the value
 */
export function trialThings(doc, conflict, nominal) {
  if (!doc?.specification?.layout) return []
  const waiting = drawableLayout(doc.specification.layout, resolverOf(doc)).undecided
  if (waiting.length === 0) return []
  const now = placed(withTrial(doc, conflict, nominal))
  const zero = typeof nominal === 'number' ? placed(withTrial(doc, conflict, 0)) : null

  return waiting.filter(ref => !now.undecided.includes(ref)).map(ref => {
    const entity = now.layout.entities.find(e => e.ref === ref)
    const pose = poseOf(now.byRef.get(ref))
    // A layout that divides by the value has no position at 0: say so, draw nothing.
    if (pose && !['x', 'y', 'z'].every(a => Number.isFinite(pose.position[a]))) return { ref, name: entity.name ?? ref, shape: null, measure: null, nowhere: true }
    const from = pose && poseOf(zero?.byRef.get(ref))?.position
    const isTheValue = from && nominal !== 0 && Math.abs(distance(from, pose.position) - Math.abs(/** @type {number} */ (nominal))) < 1e-6
    return {
      ref,
      name: entity.name ?? ref,
      shape: pose && { ...pose, size: entity.type === 'Solid' ? entity.dimensions ?? null : null, fov: cameraDeclarationOf(entity)?.fov ?? null },
      measure: isTheValue ? { from, to: pose.position } : null,
      nowhere: false,
    }
  })
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
