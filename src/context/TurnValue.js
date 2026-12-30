/**
 * TurnValue — which way a thing faces becomes a value to decide (ADR-241): an angle about one of
 * its own axes, counted from how it stands on the day it is tied.
 *
 * Pure: every writer returns a new document.
 */
import { markerOf, valuesForChecks } from './LayoutReferences.js'
import { NUMBER_UNIT, dropStoodProposals, numberOf, readsValue, takeValue, tidy, whyNotLink } from './NumberValue.js'
import { AXES, entityOf, keepsSide } from './PositionValue.js'
import { readSizes } from './SizeValue.js'
import { keepFastened, whyNotMoved } from './FastenedWith.js'
import { isTurned, quatOfTurns } from '../domain/turnedRotation.js'

/** @typedef {import('./PositionValue.js').Axis} Axis */
const KIND = Object.freeze({ unit: NUMBER_UNIT.ANGLE })
const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })

/**
 * The turns of a thing that a value decides.
 * @param {ContextDoc|null} doc @param {string|null} ref
 * @returns {{index: number, axis: Axis, variables: string[], says: string, degrees: number|null}[]}  `degrees` null = not decided
 */
export function readTurns(doc, ref) {
  const rotation = entityOf(doc, ref)?.rotation
  return !isTurned(rotation) ? [] : rotation.turns.flatMap(({ about, by }, index) => {
    const read = readsValue(doc, by), degrees = valuesForChecks(by, doc)
    return read ? [{ index, axis: about, ...read, degrees: typeof degrees === 'number' ? tidy(degrees) : null }] : []
  })
}

/**
 * What stands in the way of turning it by this value, in words, or null.
 * @param {ContextDoc|null} doc @param {string|null} ref @param {Axis} axis  its own, as it stands
 * @param {import('./NumberValue.js').Link} link  `zeroAt` — how far it is turned from today where the value is 0
 */
export function whyNotTurn(doc, ref, axis, link) {
  const rotation = entityOf(doc, ref)?.rotation
  if (!isTurned(rotation) && AXES.some(a => markerOf(rotation?.[a]))) return 'Its rotation reads a value already.'
  const sized = readSizes(doc, ref).find(s => s.axis !== axis && keepsSide(entityOf(doc, ref), s.axis))
  if (sized) return `A side of it stays where it is while ${sized.says} changes its size. Let go of the size first.`
  return whyNotMoved(doc, ref) ?? whyNotLink(doc, 0, link, KIND)
}

/**
 * Turn a thing about one of its own axes by a value. It faces the way it does.
 * @param {ContextDoc} doc @param {string} ref @param {Axis} axis @param {import('./NumberValue.js').Link} link
 * @throws {Error} what `whyNotTurn` says
 */
export function linkTurn(doc, ref, axis, link) {
  if (!entityOf(doc, ref)) throw new Error(`"${ref}" is not in the document`)
  const refusal = whyNotTurn(doc, ref, axis, link)
  if (refusal) throw new Error(refusal)
  const clone = structuredClone(doc), entity = entityOf(clone, ref), was = entity.rotation ?? { ...IDENTITY }
  const by = takeValue(clone, 0, link, KIND)
  entity.rotation = isTurned(was) ? { ...was, turns: [...was.turns, { about: axis, by }] } : { from: was, turns: [{ about: axis, by }] }
  return keepFastened(clone)
}

/**
 * Write how far it is turned as a number again; with no value left, the way it faces.
 * @param {ContextDoc} doc @param {string} ref @param {number} index  among its turns
 */
export function unlinkTurn(doc, ref, index) {
  const clone = structuredClone(doc), entity = entityOf(clone, ref), turn = isTurned(entity?.rotation) ? entity.rotation.turns[index] : null
  const read = readsValue(doc, turn?.by)
  if (!read) return clone
  turn.by = numberOf(turn.by, doc)
  if (entity.rotation.turns.every(t => typeof t.by === 'number')) entity.rotation = quatOfTurns(entity.rotation)
  dropStoodProposals(clone, read.variables)
  return clone
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
