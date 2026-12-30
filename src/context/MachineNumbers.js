/**
 * MachineNumbers: what only the real machine or its data sheet can tell (ADR-228 D4). They are the
 * facts of the document (`given[]`) that a thing or a check reads as a number: how heavy the part
 * is, the friction, the time constant of the air behind the fingers. Nobody decides them, so they
 * have no slider and no proposal moves them.
 *
 * A fact that is only `assumed` counts, and every answer that reads it says that it stands on a
 * number nobody has measured. A check that must not be answered so names the fact in its
 * `requires`: then it stays blocked, as before (ADR-046 invariant 3).
 *
 * Pure: a new document each time.
 */

import { factPathsIn, layoutForChecks, navigate } from './LayoutReferences.js'
import { carryUnder } from './LayoutReferences.js'
import { cycleAsked, isCycleTime } from './CycleTrial.js'
import { holderOf } from './LyingPlaces.js'
import { FLOW_NODE_ARRANGEMENT } from '../domain/flowNode.js'
import { JAW_DRIVES } from '../domain/robotHand.js'
import { readsByQuestion } from './ManyTrial.js'

/** These may be nothing at all; every other number is more than zero. */
/** A share: no more than all of it. */
const SHARES = Object.freeze(['minVisible'])
const MAY_BE_ZERO = Object.freeze(['delay', 'pictureTime', 'spread'])

/** Stands beside the refs in `MachineNumber.of`: the overview of the places a part may lie at (ADR-229), which is no check. */
export const FOR_SUPPLY = 'supply:places'

/**
 * @typedef {{path: string, name: string, value: number, unit: string|null, note: string|null, provisional: boolean, mayBeZero: boolean, whole: boolean, isShare: boolean, isFriction: boolean, pair: string|null, of: string[]}} MachineNumber
 *   `path`: as a `$fact` marker names it; `provisional`: nobody has measured it; `isFriction`: of two faces, so that a table or a slope can give it; `pair`: of `FRICTION_PAIRS`, the row it was taken from; `of`: the requirements and checks whose answer reads it
 */

/** @param {ContextDoc} doc @returns {MachineNumber[]}  in the order of the document's facts */
export function machineNumbers(doc) {
  const reads = [...readsByQuestion(doc)].map(([id, nodes]) => ({ id, paths: factPathsIn(nodes) }))
  reads.push(...readsOfSupply(doc, reads))
  const zero = new Set(MAY_BE_ZERO.flatMap(key => factPathsIn(namedIn(doc.specification?.layout, key))))
  const whole = new Set(factPathsIn(namedIn(doc.specification?.layout, 'count')))
  const shares = new Set(SHARES.flatMap(key => factPathsIn(namedIn(doc.specification?.layout, key))))
  const differs = new Set(factPathsIn(namedIn(doc.specification?.layout, 'spread'))), rubs = new Set(factPathsIn(namedIn(doc.specification?.layout, 'friction')).filter(path => !differs.has(path)))
  const facts = doc.given ?? []
  return [...new Set(reads.flatMap(r => r.paths))].flatMap(path => {
    const [ref, ...rest] = path.split('.'), fact = facts.find(f => f.ref === ref), value = fact && navigate(fact, rest)
    if (typeof value !== 'number') return []
    const unit = navigate(fact, [...rest.slice(0, -1), 'unit'])
    return [{ path, name: fact.subject ?? ref, value, unit: typeof unit === 'string' ? unit : null, note: fact.note ?? null,
      provisional: fact.status === 'assumed', mayBeZero: zero.has(path), whole: whole.has(path), isShare: shares.has(path), isFriction: rubs.has(path), pair: navigate(fact, [...rest.slice(0, -1), 'pair']) ?? null, of: reads.filter(r => r.paths.includes(path)).map(r => r.id) }]
  }).sort((a, b) => orderOf(facts, a) - orderOf(facts, b))
}

/** What the overview of the places reads: all that the carrying, the holding and its time do, how far apart the parts in rows lie or how many lie loose, their friction on the tray, and what differs from pick to pick. */
function readsOfSupply(/** @type {ContextDoc} */ doc, reads) {
  const carry = cycleAsked(doc)?.carry, holder = carry && holderOf(layoutForChecks(doc), carry.predicate.target)
  if (!holder?.flowNode) return []
  const about = new Set([carry.ref, ...(doc.acceptance ?? []).filter(c => carryUnder(c.predicate, doc) === carry.predicate).map(c => c.ref), ...(doc.requirements ?? []).filter(isCycleTime).map(r => r.ref)])
  const { gap, count, friction } = doc.specification.layout.entities.find(e => e.ref === holder.ref).flowNode, { arrangement } = holder.flowNode
  const lies = factPathsIn([arrangement === FLOW_NODE_ARRANGEMENT.ARRANGED ? gap : arrangement === FLOW_NODE_ARRANGEMENT.SCATTERED || arrangement === FLOW_NODE_ARRANGEMENT.BULK ? count : null, arrangement === FLOW_NODE_ARRANGEMENT.BULK ? null : friction, ...doc.specification.layout.entities.filter(e => e.parentRef === carry.predicate.robot).map(e => e.hand?.spread)])
  const sees = factPathsIn(doc.specification.layout.entities.map(e => e.camera?.minVisible))
  return [{ id: FOR_SUPPLY, paths: [...sees, ...reads.filter(r => about.has(r.id)).flatMap(r => r.paths), ...lies] }]
}
const orderOf = (facts, { path }) => facts.findIndex(f => f.ref === path.split('.')[0])

/** Every value written under this key, however deep. */
function namedIn(node, key) {
  if (node === null || typeof node !== 'object') return []
  return Object.entries(node).flatMap(([k, below]) => (k === key ? [below] : namedIn(below, key)))
}

/** Can this number stand there? @param {MachineNumber} number @param {number} value */
export const canStand = ({ mayBeZero, whole, isShare }, value) => Number.isFinite(value) && (!isShare || value <= 1) && (!whole || Number.isInteger(value)) && (value > 0 || (mayBeZero && value === 0))

/**
 * The document with this number in it. A number that is only tried stays `assumed`, so that
 * going down with the friction claims nothing; to say that it is the real one is a step of its own.
 * A friction may be taken from a table: the row, `pair`, stays beside the number until another is typed or measured.
 * @param {ContextDoc} doc @param {string} path @param {number} value @param {boolean} measured @param {string|null} [pair]
 */
export function withNumber(doc, path, value, measured, pair = null) {
  const [ref, ...rest] = path.split('.')
  const set = (/** @type {any} */ node, /** @type {string[]} */ [key, ...more]) => {
    if (more.length) return { ...node, [key]: set(node[key], more) }
    const { pair: _before, ...as } = node
    return { ...as, [key]: value, ...(pair === null ? {} : { pair }) }
  }
  return { ...doc, given: doc.given.map(f => (f.ref === ref ? { ...set(f, rest), status: measured ? 'measured' : 'assumed' } : f)) }
}

/**
 * What closes each jaw of the document: air or a motor. A thing one knows, not a number, so it is chosen.
 * @typedef {{ref: string, name: string, kind: string}} JawDrive
 * @param {ContextDoc} doc @returns {JawDrive[]}
 */
export function jawDrives(doc) {
  return (doc.specification?.layout?.entities ?? []).filter(e => JAW_DRIVES.includes(e.hand?.drive?.kind))
    .map(({ ref, name, hand }) => ({ ref, name: name ?? ref, kind: hand.drive.kind }))
}

/**
 * The document with this jaw closed by the other kind of drive. What was measured on the one says
 * nothing of the other, so every number the drive reads is provisional again until it is.
 * @param {ContextDoc} doc @param {string} ref @param {string} kind  one of `DRIVE`
 */
export function withDriveKind(doc, ref, kind) {
  const { layout } = doc.specification
  const reads = new Set(factPathsIn(layout.entities.find(e => e.ref === ref).hand.drive).map(path => path.split('.')[0]))
  const entities = layout.entities.map(e => (e.ref === ref ? { ...e, hand: { ...e.hand, drive: { ...e.hand.drive, kind } } } : e))
  return { ...doc, specification: { ...doc.specification, layout: { ...layout, entities } },
    given: doc.given.map(f => (reads.has(f.ref) ? { ...f, status: 'assumed' } : f)) }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
