/**
 * DocBuilder — pure functions for constructing Context DSL documents (ADR-051 Phase 1).
 *
 * All functions are input-immutable: they deep-clone the input doc and return a
 * new one, never mutating the source (PHILOSOPHY #6). No I/O, no THREE/DOM —
 * load under bare `node --test` (PHILOSOPHY #3).
 *
 * All entry-point functions follow the same pattern as FormApplication:
 *   fn(doc, entry) → newDoc   (returns new doc, never mutates)
 */
import { withoutVariable } from './ValueSets.js'
import { CONTEXT_DSL_VERSION } from './ContextDslSchema.js'
import { LAYOUT_DSL_VERSION } from '../layout/LayoutDslSchema.js'
import { unclaimedKey, unclaimedRef } from '../layout/LegacyRelations.js'
import { sideOfCell } from '../domain/relationCells.js'
import { constraintRef } from './ContextValidator.js'
import { WHERE_KEYS, RELATION_KEYS } from '../domain/graspFeature.js'
import { declaresGraspRelation } from '../domain/graspRelation.js'
import { normalizeTransfers } from '../domain/transfer.js'
import { normalizeFlowNode } from '../domain/flowNode.js'
import { normalizeTraffic } from '../domain/traffic.js'
import { keepRead, mayFace } from './PositionValue.js'
import { keepFastened, letStand } from './FastenedWith.js'

/**
 * Create a minimal valid blank context document.
 *
 * The blank doc has no `specification.layout` — the service adopts it via
 * `adoptDoc()` which clears the scene without a compile/layout step.
 * All arrays are empty; the validator emits OpenQuestions as actors / variables /
 * requirements are added through the intake UI (ADR-051 §3 Entry A).
 *
 * @param {string} [name]
 * @returns {object} canonical Context DSL doc (context/0.3)
 */
export function createBlankDoc(name = 'New Project') {
  return {
    version:      CONTEXT_DSL_VERSION,
    meta:         { name, baseline: null },
    actors:       [],
    sources:      [],
    given:        [],
    variables:    [],
    requirements: [],
    obligations:  [],
    decisions:    [],
  }
}

/**
 * Add an actor to the doc (input-immutable).
 *
 * @param {ContextDoc} doc
 * @param {import('../types/context-doc').Actor} actor
 * @returns {ContextDoc} new doc
 */
export function addActor(doc, actor) {
  const clone = _clone(doc)
  clone.actors = [...(clone.actors ?? []), actor]
  return clone
}

/**
 * Add a given fact to the doc (input-immutable).
 *
 * @param {ContextDoc} doc
 * @param {import('../types/context-doc').Fact} fact
 * @returns {ContextDoc} new doc
 */
export function addFact(doc, fact) {
  const clone = _clone(doc)
  clone.given = [...(clone.given ?? []), fact]
  return clone
}

/**
 * Add a shared design variable to the doc (input-immutable).
 *
 * @param {ContextDoc} doc
 * @param {import('../types/context-doc').Variable} variable
 * @returns {ContextDoc} new doc
 */
export function addVariable(doc, variable) {
  const clone = _clone(doc)
  clone.variables = [...(clone.variables ?? []), variable]
  return clone
}

/**
 * Add a requirement to the doc (input-immutable).
 * Admissible interval `[lo, hi)` is `stated`; the validator promotes it to
 * `derived` once the KPI backing is satisfiable (ADR-049 §2.2 / R9).
 *
 * @param {ContextDoc} doc
 * @param {import('../types/context-doc').Requirement} requirement
 * @returns {ContextDoc} new doc
 */
export function addRequirement(doc, requirement) {
  const clone = _clone(doc)
  clone.requirements = [...(clone.requirements ?? []), requirement]
  return clone
}

// ── In-place editing (ADR-058 Phase 2 — fork & tweak, per-field edit) ────────────
//
// The add-* functions above append a new entry; the update-* functions below
// REPLACE the entry sharing the same `ref` (identity), so an existing actor /
// variable / requirement can be tweaked in place without deleting and re-adding.
// They are the pure complement of the intake edit forms: the form rebuilds the
// full entry object, the update fn swaps it in by ref. Input-immutable
// (PHILOSOPHY #6); ref is the identity key, so renaming is not an edit but a
// remove + add (which the validator would anyway force, since a rename orphans
// referencing `by`/`constrains`). Upsert semantics: if no entry matches the ref
// the entry is appended, so a stale ref never silently drops data (PHILOSOPHY #11).

/**
 * Replace the actor sharing `actor.ref` with `actor` (input-immutable).
 * @param {ContextDoc} doc
 * @param {import('../types/context-doc').Actor} actor
 * @returns {ContextDoc} new doc
 */
export function updateActor(doc, actor) {
  const clone = _clone(doc)
  clone.actors = _upsertByRef(clone.actors, actor)
  return clone
}

/**
 * Replace the variable sharing `variable.ref` with `variable` (input-immutable).
 * @param {ContextDoc} doc
 * @param {import('../types/context-doc').Variable} variable
 * @returns {ContextDoc} new doc
 */
export function updateVariable(doc, variable) {
  const clone = _clone(doc)
  clone.variables = _upsertByRef(clone.variables, variable)
  return clone
}

/**
 * Replace the requirement sharing `requirement.ref` with `requirement`
 * (input-immutable).
 * @param {ContextDoc} doc
 * @param {object} requirement — full requirement entry (same shape as addRequirement)
 * @returns {ContextDoc} new doc
 */
export function updateRequirement(doc, requirement) {
  const clone = _clone(doc)
  clone.requirements = _upsertByRef(clone.requirements, requirement)
  return clone
}

/**
 * Write a CONFIRMED pose onto a layout entity (ADR-129 D1) — where the user put
 * it, and how they aimed it.
 *
 * The only writer of `specification.layout.entities[].position` / `.rotation`
 * from a gesture. It lives here, beside `setEntityGraspFeature`, because a
 * placement is the same kind of fact as a grasp location: **a statement the user
 * made about an entity**, whose lifetime must be the entity's own. Until this
 * existed, G / R wrote to the SceneModel instance and the declaration died with
 * the session — the scene said one thing and the exported document another, and
 * a grasp search run afterwards answered correctly about the OLD position
 * (ADR-129 §なぜ黙って壊れるか).
 *
 * A gesture is an ACT, and the act is the claim (ADR-129 D0′). This records the
 * act; it never infers one from the rendered mesh — that would be the scene
 * reverse-compile ADR-054/055 forbid. The boundary is act-vs-inference, not
 * whether a field happened to exist.
 *
 * `position` / `rotation` are written only when GIVEN: a Grab confirms a
 * position and says nothing about orientation, and writing an identity rotation
 * there would turn "I did not aim it" into "I aimed it at zero" (原則 #31).
 *
 * A number that a value decides stays with its value (ADR-238), and so does the way a value turns
 * the thing (ADR-241): a drag is not a decision.
 *
 * A ref with no matching entity is a no-op clone — never an append. Inventing a
 * carrier entity for a pose would fabricate geometry (原則 #11), the same reason
 * `setEntityGraspFeature` refuses to.
 *
 * @param {ContextDoc} doc
 * @param {string} ref  Layout DSL entity ref
 * @param {{position?: {x:number,y:number,z:number},
 *          rotation?: {x:number,y:number,z:number,w:number},
 *          vertices?: Array<{x:number,y:number,z:number}>}} pose  `vertices` = a line's or a region's
 * @returns {ContextDoc} new doc
 */
export function setEntityPose(doc, ref, pose) {
  const clone    = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  if (pose?.position) {
    const p = pose.position
    entities[i].position = keepRead(entities[i].position ?? /** @type {any} */ (entities[i]).translation, p)
  }
  if (pose?.rotation && mayFace(entities[i], pose.rotation)) {
    const q = pose.rotation
    entities[i].rotation = { x: q.x, y: q.y, z: q.z, w: q.w }
  }
  if (pose?.vertices) entities[i].vertices = pose.vertices.map(v => ({ x: v.x, y: v.y, z: v.z }))
  return clone
}

/**
 * Write a link between two things the document holds (ADR-207), input-immutable. It is
 * traced to what the source rests on (validator R3 — nothing unrequested).
 *
 * @param {ContextDoc} doc
 * @param {{source: string, target: string, jointType: string|null, semanticType: string, properties?: object}} link
 * @returns {ContextDoc} new doc
 */
export function addConstraint(doc, link) {
  const clone = _clone(doc)
  const layout = clone.specification.layout
  layout.constraints = [...(layout.constraints ?? []), _clone(link)]
  _traceLike(clone.specification, link.source, constraintRef(link))
  return keepFastened(clone)
}

/**
 * Take the link at `index` of `layout.constraints` out of the document (ADR-207),
 * input-immutable. Its trace goes with it unless another link joins the same two things
 * (`constraintRef` names the pair).
 * @param {ContextDoc} doc
 * @param {number} index
 * @returns {ContextDoc} new doc
 */
export function removeConstraint(doc, index) {
  const clone = _clone(doc)
  const { specification: spec } = clone
  const [gone] = spec.layout.constraints.splice(index, 1)
  const ref = constraintRef(gone)
  letStand(clone, doc, [gone])
  if (!spec.layout.constraints.some(c => constraintRef(c) === ref)) spec.trace = (spec.trace ?? []).filter(t => t.to !== ref)
  return clone
}

/**
 * Put a frame the document holds under another of its entities (ADR-207), input-immutable.
 * It becomes a frame of its own with a `parentRef`, wherever it was written before.
 * @param {ContextDoc} doc
 * @param {string} ref  the frame's
 * @param {{parentRef: string, position: {x: number, y: number, z: number}, rotation: {x: number, y: number, z: number, w: number}}} place
 *        `position` / `rotation` are local to the parent
 * @returns {ContextDoc} new doc
 */
export function setFrameParent(doc, ref, { parentRef, position, rotation }) {
  const clone = _clone(doc)
  const { layout } = clone.specification
  const own = layout.entities.find(e => e.ref === ref)
  if (own) { Object.assign(own, { parentRef, position, rotation }); delete /** @type {any} */ (own).translation; return keepFastened(clone) }
  const holder = layout.entities.find(e => e.frames?.some(f => f.ref === ref))
  if (!holder) return clone
  const { translation: _was, ...frame } = holder.frames.find(f => f.ref === ref)
  holder.frames = holder.frames.filter(f => f.ref !== ref)
  layout.entities.push({ ...frame, ref, name: frame.name ?? ref, type: 'CoordinateFrame', parentRef, position, rotation })
  _traceLike(clone.specification, holder.ref, ref)
  return clone
}

/**
 * Place a body the document holds from a frame of its layout, or from the world (ADR-231), input-immutable.
 * @param {ContextDoc} doc
 * @param {string} ref  the body's
 * @param {{parentRef: string|null, position: object, rotation: object}} place  `position` / `rotation` from that frame; `parentRef` null = from the world
 * @returns {ContextDoc} new doc
 */
export function setPlacedOn(doc, ref, { parentRef, position, rotation }) {
  const clone = _clone(doc), body = clone.specification?.layout?.entities?.find(e => e.ref === ref && e.type === 'Solid')
  if (!body) return clone
  Object.assign(body, { parentRef, position, rotation })
  if (parentRef === null) delete body.parentRef
  return keepFastened(clone)
}

/** Trace `to` to what the entity holding `like` (a ref, a frame's, or an `_origin`) is traced to. */
function _traceLike(spec, like, to) {
  const trace = spec.trace = spec.trace ?? []
  if (trace.some(t => t.to === to)) return
  const entity = spec.layout.entities.find(e => e.ref === like || `${e.ref}_origin` === like || e.frames?.some(f => f.ref === like))
  for (const from of new Set(trace.filter(t => t.to === entity?.ref).map(t => t.from))) trace.push({ from, to, kind: 'derives' })
}

/**
 * Set (or clear) WHERE a layout Solid should be grasped (ADR-119 D2 / ADR-128),
 * input-immutable like every builder here.
 *
 * This is the only writer of the WHERE half of `specification.layout.entities[].graspFeature`
 * (`WHERE_KEYS` — ADR-164 D4 split the declaration: which hand and how it lifts
 * are the relation's own fields, with their own writers, and ride through here). It
 * lives in the doc builder rather than in the grasp panel because the declaration
 * belongs to the DOCUMENT, not to a run: the same statement must survive a reload,
 * an export, and an undo, which a controller-held run parameter would not.
 *
 * `feature === null` CLEARS the where — and clearing is not the same as
 * declaring `anywhere` (原則 #31). Removing it restores the "nobody said where"
 * state, which the panel then reports honestly instead of showing a phantom
 * choice the user never made. The relation survives when it still names a hand
 * or a lift; when nothing is left, the key goes (`removeEntityGraspRelation`
 * removes the whole relation on purpose). A field outside `WHERE_KEYS` throws.
 *
 * A ref with no matching entity is a no-op clone, never a throw and never an
 * append: unlike an actor, a grasp feature has no meaning without the solid it
 * sits on, so inventing a carrier entity would fabricate geometry (PHILOSOPHY #11).
 *
 * @param {ContextDoc} doc
 * @param {string} ref  Layout DSL entity ref of the Solid
 * @param {object|null} feature  `{kind:'anywhere'}` | `{kind:'specs', specs:[…], strategy?}` | null to clear
 *   (ADR-152 D1: the writer never writes the legacy `faces` kind — it is read and
 *   migrated by `resolveGraspFeature`, and the panel writes specs back)
 * @returns {ContextDoc} new doc
 */
export function setEntityGraspFeature(doc, ref, feature) {
  if (feature != null) {
    const foreign = Object.keys(feature).filter(k => !WHERE_KEYS.includes(k))
    if (foreign.length) {
      throw new Error(`DocBuilder.setEntityGraspFeature: "${foreign[0]}" は where の欄ではない — RELATION_KEYS の書き手 (setEntityGraspTcp / setEntityGraspLift) を使うこと`)
    }
  }
  const clone   = _clone(doc)
  const layout  = clone.specification?.layout
  const entities = layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  // The relation's own half (which hand, how it lifts — ADR-164 D4) is not this
  // writer's: it rides through, so clearing the where never un-names the hand.
  const kept = _relationHalf(entities[i].graspFeature)
  _putGraspFeature(entities[i], feature == null ? kept : { ...feature, ...kept })
  return clone
}

/** The RELATION_KEYS half of a stored graspFeature (empty when there is none). */
function _relationHalf(feature) {
  const out = {}
  if (!feature || typeof feature !== 'object' || Array.isArray(feature)) return out
  for (const k of RELATION_KEYS) if (feature[k] !== undefined) out[k] = feature[k]
  return out
}

/**
 * Store a graspFeature, or delete the key when nothing is left in it — an empty
 * object says nothing (the schema's `minProperties: 1`), and writing one would
 * make "a relation that says nothing" a thing the document can hold.
 */
function _putGraspFeature(entity, feature) {
  if (!feature || Object.keys(feature).length === 0) delete entity.graspFeature
  else entity.graspFeature = feature
}

/**
 * Set (or clear) how a grasped object is LIFTED OUT — the lift of the grasp
 * RELATION (ADR-157 D5, moved onto the relation by ADR-164 D4), input-immutable.
 *
 * The only writer of `graspFeature.lift`, and the place the pre-D4 address
 * (`entity.lift`, still read and migrated by `resolveDeclaredLift`) is retired:
 * every write deletes the old key, so the first edit moves a legacy lift instead
 * of leaving the document with two addresses.
 *
 * Unlike `setEntityGraspTcp`, declaring a lift on an object with NO grasp
 * declaration creates the relation (`graspFeature: {lift}`): since D4 `kind` is
 * optional, so this says exactly what the user said — how it lifts — and
 * nothing about where (原則 #11: no invented `anywhere`). Clearing the last field
 * of a relation removes the declaration.
 *
 * @param {ContextDoc} doc
 * @param {string} ref   Layout DSL entity ref of the Solid
 * @param {{along: 'reverseApproach'|'worldUp', distance: number}|null} lift  null to clear
 * @returns {ContextDoc} new doc
 */
export function setEntityGraspLift(doc, ref, lift) {
  const clone    = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  const e = entities[i]
  const feature = (e.graspFeature && typeof e.graspFeature === 'object') ? { ...e.graspFeature } : {}
  if (lift == null) delete feature.lift
  else feature.lift = { along: lift.along, distance: lift.distance }
  delete e.lift
  _putGraspFeature(e, feature)
  return clone
}

/**
 * Remove a grasp RELATION from the document — the whole declaration (where, which
 * hand, how it lifts) and the pre-D4 lift that would otherwise resurrect it as a
 * relation on the next read (ADR-164 D4). The exit of a broken relation whose
 * object is gone. A ref with no entity is a no-op clone.
 *
 * @param {ContextDoc} doc
 * @param {string} ref  Layout DSL entity ref of the Solid
 * @returns {ContextDoc} new doc
 */
export function removeEntityGraspRelation(doc, ref) {
  const clone    = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  delete entities[i].graspFeature
  delete entities[i].lift
  return clone
}

/**
 * Name (or un-name) WHICH robot tcp a Solid's grasp declaration is for — the
 * right-hand side of the grasp RELATION (ADR-164 D2), input-immutable.
 *
 * The only writer of `graspFeature.tcp`. Separate from `setEntityGraspFeature`
 * because the two are different facts said from different places: the specs say
 * HOW to grasp (the relation's panel), this says WITH WHAT (the relation's row,
 * including a broken one being re-pointed). The relation is derived from the
 * declaration, so naming the hand on an object with NO grasp declaration is a
 * no-op clone — there is no relation to name a hand for, and inventing an empty
 * declaration would fabricate a statement the user never made (原則 #11).
 *
 * `tcpRef === null` deletes the key — back to "the hand is not declared", never
 * a default (ADR-164 §俯瞰: not even when the scene has one tcp).
 *
 * @param {ContextDoc} doc
 * @param {string} ref     Layout DSL entity ref of the Solid
 * @param {string|null} tcpRef  Layout DSL ref of a robot tcp, or null
 * @returns {ContextDoc} new doc
 */
export function setEntityGraspTcp(doc, ref, tcpRef) {
  const clone    = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  // A relation exists when the object declares a grasp — including a lift still
  // at its pre-D4 address (ADR-164 D4), which has no graspFeature to hold the tcp
  // yet; the object without either has no relation to name a hand for.
  if (!declaresGraspRelation(entities[i])) return clone
  const stored  = entities[i].graspFeature
  const feature = (stored && typeof stored === 'object' && !Array.isArray(stored)) ? { ...stored } : {}
  if (tcpRef == null) delete feature.tcp
  else feature.tcp = tcpRef
  _putGraspFeature(entities[i], feature)
  return clone
}

/** The mass declarations of a Solid (ADR-121 / ADR-156) — the keys this writer owns. */
export const MASS_DECLARATION_KEYS = Object.freeze(['mass', 'centerOfMass'])

/**
 * Set (or clear) what a layout Solid WEIGHS (`mass`, kg) or WHERE that weight
 * sits (`centerOfMass`) — ADR-121 / ADR-156, input-immutable. The only writer of
 * these two keys, beside `setEntityGraspFeature` for the same reason: they are
 * declarations about the object that must survive a reload, an export and an undo.
 *
 * `value === null` DELETES the key — undeclared, never a default (ADR-121 D2: an
 * absent centre of mass is not the centroid). A ref with no entity is a no-op
 * clone. An unknown key throws — a new declaration is added here on purpose.
 *
 * @param {ContextDoc} doc
 * @param {string} ref  Layout DSL entity ref of the Solid
 * @param {'mass'|'centerOfMass'} key
 * @param {number|object|null} value
 * @returns {ContextDoc} new doc
 */
export function setEntityMassDeclaration(doc, ref, key, value) {
  if (!MASS_DECLARATION_KEYS.includes(key)) {
    throw new Error(`DocBuilder: 未宣言の質量宣言 "${key}" — MASS_DECLARATION_KEYS に足すこと`)
  }
  const clone   = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  if (value == null) delete entities[i][key]
  else entities[i][key] = JSON.parse(JSON.stringify(value))
  return clone
}

/**
 * Set (or clear) WHAT a robot grasps with — the `hand` of a tcp entity in the
 * document's layout (ADR-152 D3), input-immutable. The document-side writer, for
 * a tcp the document KNOWS (a scene-only tcp is written by
 * `SceneService.setTcpHand` instead — the ADR-129 split, by what the entity is).
 * Without it, the next document edit recompiles the scene from a layout that has
 * no hand and the user's hand silently disappears.
 *
 * `hand === null` deletes the key (UNDECLARED — never a default). A ref with no
 * matching entity is a no-op clone.
 *
 * @param {ContextDoc} doc
 * @param {string} ref  Layout DSL entity ref of the tcp CoordinateFrame
 * @param {object|null} hand  mm
 * @returns {ContextDoc} new doc
 */
export function setEntityHand(doc, ref, hand) {
  const clone    = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  if (hand == null) delete entities[i].hand
  else entities[i].hand = JSON.parse(JSON.stringify(hand))
  return clone
}

/**
 * Set (or clear) WHICH ARM a robot is — the `robotModel` of a robot base entity
 * in the document's layout (ADR-179 D1), input-immutable. The document-side
 * writer for a base the document KNOWS (a scene-only robot is written by
 * `SceneService.setRobotModel` — the ADR-129 split, as for the hand). Without it
 * the next document edit recompiles the scene from a layout with no model and
 * the arm the user chose silently disappears.
 *
 * `modelId === null` deletes the key (UNDECLARED — never a default, D2). A ref
 * with no matching entity is a no-op clone.
 *
 * @param {ContextDoc} doc
 * @param {string} ref  Layout DSL entity ref of the robot base CoordinateFrame
 * @param {import('../types/context-doc').HydratedEntity['robotModel']|null} modelId  a `ROBOT_MODELS` id
 * @returns {ContextDoc} new doc
 */
export function setEntityRobotModel(doc, ref, modelId) {
  const clone    = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  if (modelId == null) delete entities[i].robotModel
  else entities[i].robotModel = modelId
  return clone
}

/**
 * Set a robot's transfers — what it moves, from where to where — on a robot
 * base entity in the document's layout (ADR-178 S2), input-immutable. The
 * document-side writer for a base the document KNOWS (a scene-only robot is
 * written by `SceneService.setRobotTransfers` — the ADR-129 split, as for the
 * model). Ends are layout REFS. A malformed list throws with the reason
 * (`assertTransfers`); `[]` / null deletes the key (none declared). A ref with
 * no matching entity is a no-op clone.
 *
 * @param {ContextDoc} doc
 * @param {string} ref  Layout DSL entity ref of the robot base CoordinateFrame
 * @param {Array<{from: string, to: string, task?: string|null}>|null} transfers
 * @returns {ContextDoc} new doc
 */
export function setEntityTransfers(doc, ref, transfers) {
  const next = normalizeTransfers(transfers ?? [])
  const clone    = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  if (next.length === 0) delete entities[i].transfers
  else entities[i].transfers = /** @type {any} */ (next)   // checked by `normalizeTransfers`
  return clone
}

/**
 * Set (or clear) a frame's vision-camera declaration — `camera` on a
 * CoordinateFrame entity in the document's layout (ADR-164 D3), input-immutable.
 * The document-side writer for a frame the document KNOWS (a scene-only frame is
 * written by `SceneService.setFrameCamera` — the ADR-129 split, as for the hand).
 *
 * `camera === null` deletes the key (the frame stops being a camera). `pose`,
 * when given, is written in the same edit ("copy the current view" is one act).
 *
 * @param {ContextDoc} doc
 * @param {string} ref
 * @param {object|null} camera  `{ fovHalfAngles? }`
 * @param {{position?: object, rotation?: object}} [pose]
 * @returns {ContextDoc} new doc
 */
export function setEntityCamera(doc, ref, camera, pose = null) {
  const clone    = pose ? setEntityPose(doc, ref, pose) : _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref)
  if (i === -1) return clone
  if (camera == null) {
    delete entities[i].camera
    if (!entities[i].robotRole) delete entities[i].equipment   // a frame that is no camera is no row of the equipment list (ADR-258)
  }
  else entities[i].camera = JSON.parse(JSON.stringify(camera))
  return clone
}

/**
 * Add a check — one `acceptance` entry (ADR-197 S1b), input-immutable. The ref is
 * made unique among the document's checks.
 *
 * @param {ContextDoc} doc
 * @param {{ref: string, predicate: object}} check
 * @returns {ContextDoc} new doc
 */
export function addCheck(doc, { ref, predicate }) {
  const clone = _clone(doc)
  const list = clone.acceptance ?? []
  const taken = new Set(list.map(c => c?.ref))
  let unique = ref
  for (let i = 2; taken.has(unique); i++) unique = `${ref}_${i}`
  clone.acceptance = [...list, { ref: unique, mode: 'static', predicate: _clone(predicate), requires: [] }]
  return clone
}

/**
 * Set (or, with `null`, take off) one value a check asks — `minPixels`,
 * `gripDepth` (ADR-197 S1b). A ref with no check is a no-op clone.
 *
 * @param {ContextDoc} doc
 * @param {string} ref
 * @param {string} key
 * @param {number|null} value
 * @returns {ContextDoc} new doc
 */
export function setCheckValue(doc, ref, key, value) {
  const clone = _clone(doc)
  const check = (clone.acceptance ?? []).find(c => c?.ref === ref)
  if (!check || typeof check.predicate !== 'object') return clone
  if (value == null) delete check.predicate[key]
  else check.predicate[key] = value
  return clone
}

/** A ref no entity of the layout has. */
function _freeRef(layout, stem) {
  const taken = new Set(layout.entities.flatMap(e => [e.ref, ...(e.frames ?? []).map(f => f.ref)]))
  let n = 1
  while (taken.has(`${stem}_${n}`)) n++
  return `${stem}_${n}`
}

/**
 * Ask a camera's check about another thing (ADR-210 D2), input-immutable. How many pixels are
 * enough was said of the thing it asked about (400 across a part are not 400 across a mark on
 * it), so that number is given anew or left out. A ref with no check is a no-op clone.
 *
 * @param {ContextDoc} doc
 * @param {string} ref     of the check
 * @param {string} target  ref of the part, or of a place to look at on it
 * @param {number|null} [minPixels]  needed across the new thing
 * @returns {ContextDoc} new doc
 */
export function setCheckTarget(doc, ref, target, minPixels = null) {
  const clone = _clone(doc)
  const check = (clone.acceptance ?? []).find(c => c.ref === ref)
  if (!check) return clone
  check.predicate.target = target
  if (minPixels === null) delete check.predicate.minPixels
  else check.predicate.minPixels = minPixels
  return clone
}

/**
 * Put a place to look at on a part (ADR-208), input-immutable: a frame of its own under
 * it, traced to what the part rests on. It has no size until somebody says one.
 *
 * @param {ContextDoc} doc
 * @param {string} partRef
 * @param {import('../domain/lookPlace.js').Pose} pose  local to the part
 * @param {[number, number]|null} [size]  mm, when it was drawn
 * @returns {{doc: object, ref: string}}  the new document and the place's ref
 */
export function addLookPlace(doc, partRef, { position, rotation }, size = null) {
  const clone = _clone(doc)
  const { specification: spec } = clone
  const ref = _freeRef(spec.layout, `${partRef}_place`)
  const names = new Set(spec.layout.entities.map(e => e.name))
  let n = 1
  while (names.has(`Place ${n}`)) n++
  spec.layout.entities.push({ ref, type: 'CoordinateFrame', name: `Place ${n}`, parentRef: partRef, position, rotation, lookArea: size ? { size } : {} })
  _traceLike(spec, partRef, ref)
  return { doc: clone, ref }
}

/** Does a check ask about one of these — as its part, as the place the part goes to, or as the thing it stands beside? */
const asksAbout = (check, refs) => ['target', 'place', 'other'].some(key => refs.has(check?.predicate?.[key]))

/** The checks that ask about a thing, by its ref. */
export function checksAbout(/** @type {ContextDoc} */ doc, ref) {
  return (doc?.acceptance ?? []).filter(c => asksAbout(c, new Set([ref])))
}

/** `clone` without the checks that ask about these refs; a check of a thing that is gone could not be read. */
function _dropChecksAbout(/** @type {ContextDoc} */ clone, refs) {
  for (const c of (clone.acceptance ?? []).filter(c => asksAbout(c, refs))) withoutPicturesOf(clone, c.ref)
  if (clone.acceptance) clone.acceptance = clone.acceptance.filter(c => !asksAbout(c, refs))
}

/**
 * Say that a frame is a place to look at, change its size, or (`null`) that it is a plain
 * frame again — then the checks about it go too (ADR-208). Input-immutable. A frame written
 * inside its part becomes an entity of its own, which is where the declaration lives.
 *
 * @param {ContextDoc} doc
 * @param {string} ref
 * @param {{size?: number[]}|null} area
 * @returns {ContextDoc} new doc
 */
export const setLookArea = (doc, ref, area) => setFrameDeclaration(doc, ref, 'lookArea', area)

/**
 * Say that a frame is a place to put a part down, which directions it accepts, or (`null`)
 * that it is a plain frame again — then the checks about it go too (ADR-214).
 * Input-immutable, as `setLookArea`.
 *
 * @param {ContextDoc} doc
 * @param {string} ref
 * @param {{turns?: number[]}|null} place
 * @returns {ContextDoc} new doc
 */
export const setPutPlace = (doc, ref, place) => setFrameDeclaration(doc, ref, 'putPlace', place)

function setFrameDeclaration(/** @type {ContextDoc} */ doc, ref, key, value) {
  const holder = doc.specification?.layout?.entities?.find(e => e.frames?.some(f => f.ref === ref))
  const inside = holder?.frames.find(f => f.ref === ref)
  const clone = inside
    ? setFrameParent(doc, ref, { parentRef: holder.ref, position: /** @type {any} */ (inside.translation) ?? { x: 0, y: 0, z: 0 }, rotation: /** @type {any} */ (inside).rotation ?? { x: 0, y: 0, z: 0, w: 1 } })
    : _clone(doc)
  const entity = clone.specification?.layout?.entities?.find(e => e.ref === ref)
  if (!entity) return clone
  if (value === null) { delete entity[key]; _dropChecksAbout(clone, new Set([ref])) }
  else entity[key] = _clone(value)
  return clone
}

/**
 * Take a place to look at off its part (ADR-208), input-immutable: the frame, what hangs
 * from it, their traces and links, and the checks about them.
 * @param {ContextDoc} doc
 * @param {string} ref
 * @returns {ContextDoc} new doc
 */
export function removeLookPlace(doc, ref) {
  const clone = _clone(doc)
  const { specification: spec } = clone
  const gone = new Set([ref])
  const hangs = e => gone.has(e.parentRef) && !gone.has(e.ref)
  for (let e = spec.layout.entities.find(hangs); e; e = spec.layout.entities.find(hangs)) gone.add(e.ref)
  spec.layout.entities = spec.layout.entities.filter(e => !gone.has(e.ref))
  const cut = (spec.layout.constraints ?? []).filter(c => gone.has(c.source) || gone.has(c.target))
  if (cut.length) spec.layout.constraints = spec.layout.constraints.filter(c => !cut.includes(c))
  letStand(clone, doc, cut)
  const untraced = new Set([...gone, ...cut.map(constraintRef)])
  if (spec.trace) spec.trace = spec.trace.filter(t => !untraced.has(t.to))
  _dropChecksAbout(clone, gone)
  return clone
}

/** Name an entity of the layout, input-immutable. A ref with no entity is a no-op clone. */
export function setEntityName(/** @type {ContextDoc} */ doc, ref, name) {
  const clone = _clone(doc)
  const entity = clone.specification?.layout?.entities?.find(e => e.ref === ref)
  if (entity) entity.name = name
  return clone
}

/** Entity kinds → their doc array key (mirrors SeedAnchor's map). */
const KIND_ARRAY = {
  actor:       'actors',
  variable:    'variables',
  requirement: 'requirements',
  fact:        'given',
  check:       'acceptance',
}

/**
 * The given fact every screen-adopted entity derives from (ADR-159 D2). ADR-046
 * invariant 1 forbids a specification nobody requested; this says who did — the
 * user, by declaring something about an object they placed on the screen.
 */
export const ON_SCREEN_FACT_REF = 'f_on_screen'

/**
 * True when the document carries a layout entity with this ref — i.e. a
 * declaration about it has somewhere to be written. The one reading of "is this
 * object in the document" for the declaring path (ADR-159).
 * @param {ContextDoc|null} doc
 * @param {string} ref
 * @returns {boolean}
 */
export function docDeclaresEntity(doc, ref) {
  const entities = doc?.specification?.layout?.entities
  return Array.isArray(entities) && entities.some(e => e?.ref === ref)
}

/**
 * Bring objects that are on the screen into the document (ADR-159 D1/D2), with
 * the relations between them and to the document's own objects (ADR-163 D2/D3),
 * input-immutable. `doc === null` starts a blank document first — the press that
 * declares is the request, so there is no separate "create a document" step.
 *
 * Unlike `setEntityGraspFeature`'s refusal to append, this DOES append — but it
 * fabricates nothing: every entity and constraint is the decompiler's reading of
 * what the scene already has (`planSceneAdoption`), traced to `ON_SCREEN_FACT_REF`
 * so the validator can still say who asked for it. Existing entities are never
 * touched (their `$fact` / `$decision` stay — ADR-163).
 *
 * A ref the document already has is a contradiction in the inputs (the plan only
 * cuts objects outside the footprint), so it throws rather than writing a twin.
 *
 * @param {ContextDoc|null} doc
 * @param {{entities: object[], constraints?: object[]}} adopted  from `planSceneAdoption`
 * @param {string} [name]  name of a newly started document
 * @returns {ContextDoc} new doc
 */
export function adoptSceneEntities(doc, { entities, constraints = [] }, name = 'Scene on screen') {
  const clone = doc ? _clone(doc) : createBlankDoc(name)
  for (const e of entities) {
    if (docDeclaresEntity(clone, e.ref)) {
      throw new Error(`adoptSceneEntities: "${e.ref}" is already in the document`)
    }
  }
  clone.given = clone.given ?? []
  if (!clone.given.some(f => f?.ref === ON_SCREEN_FACT_REF)) {
    clone.given.push({
      ref:     ON_SCREEN_FACT_REF,
      subject: 'objects placed on the screen',
      status:  'asserted',
      // ADR-159: objects enter the document when something is declared about them.
      note:    'Brought into this document from the screen when something was declared about them.',
    })
  }
  const spec = clone.specification = clone.specification ?? /** @type {import('../types/context-doc').Specification} */ ({})
  spec.layout = spec.layout ?? { version: LAYOUT_DSL_VERSION, strategy: 'manual', entities: [] }
  spec.layout.entities = [...(spec.layout.entities ?? []), ...entities.map(_clone)]
  if (constraints.length > 0) {
    spec.layout.constraints = [...(spec.layout.constraints ?? []), ...constraints.map(_clone)]
  }
  spec.trace = [
    ...(spec.trace ?? []),
    ...entities.map(e => ({ from: ON_SCREEN_FACT_REF, to: e.ref, kind: 'derives' })),
    ...constraints.map(c => ({ from: ON_SCREEN_FACT_REF, to: constraintRef(c), kind: 'derives' })),
  ]
  return keepFastened(clone)
}

/**
 * The given fact every entity of a Home template derives from (ADR-162 D1). The
 * template is what asked for the layout — ADR-046 invariant 1 needs that said.
 */
export const TEMPLATE_FACT_REF = 'f_layout_template'

/**
 * A Context document that HOLDS a Layout DSL as its specification (ADR-162 D1) —
 * so a scene compiled from a template keeps its source. Before ADR-162 the Home
 * load compiled the DSL and dropped it: the scene became the only holder, and a
 * declaration (mass, grasp spec) had to be re-derived from the screen one object
 * at a time (ADR-159), which cannot carry relations — every template workpiece
 * fastened to a bin was refused (DEF-060).
 *
 * The layout is cloned verbatim, so `compileContext(doc).layoutDsl` compiles to
 * the same scene as the DSL itself. Every entity and constraint is traced to
 * `TEMPLATE_FACT_REF` (ADR-046 invariant 1 — nothing unrequested).
 *
 * @param {object} layoutDsl  layout/1.0 DSL
 * @param {string} [name]  document name (falls back to the DSL's `meta.name`)
 * @returns {object} new Context DSL doc
 */
export function docFromLayout(layoutDsl, name) {
  const layout = _clone(layoutDsl)
  const doc = createBlankDoc(name ?? layout.meta?.name ?? 'Layout template')
  doc.given.push({
    ref:     TEMPLATE_FACT_REF,
    subject: 'the layout template this project was started from',
    status:  'asserted',
    // ADR-162: the template is the given every derived object rests on.
    note:    'Every object and constraint of the template derives from it.',
  })
  const targets = [
    ...(layout.entities ?? []).map(e => e.ref),
    ...(layout.constraints ?? []).map(constraintRef),
  ]
  doc.specification = {
    layout,
    trace: targets.map(to => ({ from: TEMPLATE_FACT_REF, to, kind: 'derives' })),
  }
  return doc
}

/**
 * Remove the entry of `kind` matching `ref` (input-immutable). A ref with no
 * match is a no-op clone (never throws — the caller may have stale UI state).
 * @param {ContextDoc} doc
 * @param {'actor'|'variable'|'requirement'|'fact'|'check'} kind
 * @param {string} ref
 * @returns {ContextDoc} new doc
 */
export function removeDocEntry(doc, kind, ref) {
  const arrKey = KIND_ARRAY[kind]
  if (!arrKey) return _clone(doc)
  const clone = _clone(doc)
  clone[arrKey] = (clone[arrKey] ?? []).filter(e => e?.ref !== ref)
  if (kind === 'check') withoutPicturesOf(clone, ref)
  return arrKey === 'variables' ? withoutVariable(clone, ref) : clone
}

/** The KPIs shown through a check that is gone lose their picture, not their number (ADR-226). Writes to the clone it is given. */
function withoutPicturesOf(/** @type {ContextDoc} */ clone, checkRef) {
  for (const { kpi } of clone.requirements ?? []) if (kpi?.shows?.check === checkRef) delete kpi.shows
}

/**
 * Record a claim about two things (ADR-168 — an Arrangement with one side), in
 * the claimant's name (input-immutable). The ref is minted from the pair and
 * made unique among the document's arrangements. Throws when the claimant
 * already claims this pair (in either order) — one claim per person per pair
 * (ADR-168 D5); a second would overwrite the first in the reader's head.
 *
 * @param {ContextDoc} doc
 * @param {{by: string, subject: string, side: import('../types/context-doc').ArrangementSide}} claim
 * @returns {ContextDoc} new doc
 */
export function claimArrangement(doc, { by, subject, side }) {
  const existing = doc.arrangements ?? []
  const claims = (a, b) => existing.some(arr => arr.by === by && arr.subject === a && (arr.sides ?? []).some(s => s.of === b))
  if (claims(subject, side.of) || claims(side.of, subject)) {
    throw new Error(`"${by}" already claims the relation of "${subject}" and "${side.of}"`)
  }
  const taken = new Set(existing.map(a => a.ref))
  const stem = `${subject}_${side.of}`
  let ref = stem
  for (let n = 2; taken.has(ref); n++) ref = `${stem}_${n}`
  const clone = _clone(doc)
  clone.arrangements = [...existing.map(a => _clone(a)), { ref, by, subject, sides: [_clone(side)] }]
  return clone
}

/**
 * Claim an unclaimed relation in someone's name (ADR-168 S2-2,
 * input-immutable): the relation a retired word said (`above` / `adjacent`)
 * becomes an Arrangement whose one side says exactly its cell, and leaves
 * `specification.layout.unclaimedRelations`. A trace that named the unclaimed
 * relation now names the claim — it still traces to where it came from.
 *
 * Throws when no such unclaimed relation exists, or when the claimant already
 * claims the pair (`claimArrangement` — one claim per person per pair).
 * The relation's `properties` (e.g. an old `note`) do not travel: an
 * Arrangement has no field for them.
 *
 * @param {ContextDoc} doc
 * @param {{by: string, key: string}} claim  `key` = `unclaimedKey` of the relation
 * @returns {ContextDoc} new doc
 */
export function claimUnclaimed(doc, { by, key }) {
  const layout = doc.specification?.layout
  const list = layout?.unclaimedRelations ?? []
  const i = list.findIndex(u => unclaimedKey(u) === key)
  if (i === -1) throw new Error(`No unclaimed relation "${key}" in the document`)
  const u = list[i]
  const side = { of: u.of, ...sideOfCell(u.cell) }
  const claimed = claimArrangement(doc, { by, subject: u.subject, side: /** @type {any} */ (side) })
  const ref = claimed.arrangements[claimed.arrangements.length - 1].ref
  const rest = list.filter((_, j) => j !== i)
  const nextLayout = { ...claimed.specification.layout }
  if (rest.length > 0) nextLayout.unclaimedRelations = rest
  else delete nextLayout.unclaimedRelations
  const named = unclaimedRef(u)
  // Another unclaimed relation of the same pair keeps the trace.
  const stillNamed = rest.some(r => unclaimedRef(r) === named)
  const specification = { ...claimed.specification, layout: nextLayout }
  if (claimed.specification.trace !== undefined && !stillNamed) {
    specification.trace = claimed.specification.trace.map(t => t?.to === named ? { ...t, to: ref } : t)
  }
  return { ...claimed, specification }
}

/** Replace the array element sharing `entry.ref`, or append if none matches. */
function _upsertByRef(arr, entry) {
  const list = arr ?? []
  const i = list.findIndex(e => e?.ref === entry.ref)
  if (i === -1) return [...list, entry]
  const next = list.slice()
  next[i] = entry
  return next
}

/**
 * Deep clone via JSON round-trip (Context DSL docs are JSON-serializable).
 * @template T @param {T} value @returns {T}
 */
function _clone(value) {
  return JSON.parse(JSON.stringify(value))
}

/**
 * Say what passes along a Route (ADR-197 D11), or its place type, on the line's entity
 * in the document's layout; `null` takes the field off. A ref that names no line is a
 * no-op clone.
 *
 * @param {ContextDoc} doc
 * @param {string} ref
 * @param {{traffic?: object|null, placeType?: string|null}} fields  only the given ones are written
 * @returns {ContextDoc} new doc
 */
export function setLineFields(doc, ref, fields) {
  const clone = _clone(doc)
  const line = clone.specification?.layout?.entities?.find?.(e => e?.ref === ref && e?.type === 'AnnotatedLine')
  if (!line) return clone
  const next = { ...fields, ...('traffic' in fields ? { traffic: normalizeTraffic(fields.traffic) } : {}) }
  for (const [key, value] of Object.entries(next)) {
    if (value == null) delete line[key]
    else line[key] = value
  }
  return clone
}

/**
 * Declare (or clear) a Solid as a node of the material flow (ADR-181 S1) on its
 * entity in the document's layout, input-immutable. The document-side writer for
 * a Solid the document KNOWS (a scene-only Solid is written by
 * `SceneService.setFlowNode` — the ADR-129 split). A malformed value throws with
 * the reason; null deletes the key (not a node). A ref that names no Solid is a
 * no-op clone.
 *
 * @param {ContextDoc} doc
 * @param {string} ref  Layout DSL entity ref of the Solid
 * @param {{kind?: string, arrangement?: string, moving?: boolean}|null} flowNode
 * @returns {ContextDoc} new doc
 */
export function setEntityFlowNode(doc, ref, flowNode) {
  const next = normalizeFlowNode(flowNode)
  const clone    = _clone(doc)
  const entities = clone.specification?.layout?.entities
  if (!Array.isArray(entities)) return clone
  const i = entities.findIndex(e => e?.ref === ref && e?.type === 'Solid')
  if (i === -1) return clone
  if (next == null) delete entities[i].flowNode
  else entities[i].flowNode = /** @type {any} */ ({ ...next })   // checked by `normalizeFlowNode`
  return clone
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
