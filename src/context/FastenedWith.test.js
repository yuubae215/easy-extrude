import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { linkPosition } from './PositionValue.js'
import { linkTurn } from './TurnValue.js'
import { linkSize, setPulledSize, unlinkSize } from './SizeValue.js'
import { addConstraint, removeConstraint, setEntityPose } from './DocBuilder.js'
import { drawableLayout, entitiesUsingVariable, layoutForChecks, resolverOf } from './LayoutReferences.js'
import { withValues } from './ManyTrial.js'
import { changedThings } from './ValueTrial.js'
import { validateContext } from './ContextValidator.js'
import { compileLayout } from '../layout/LayoutCompiler.js'

const near = (a, b) => assert.ok(['x', 'y', 'z'].every(k => Math.abs(a[k] - b[k]) < 1e-3), `${JSON.stringify(a)} is not ${JSON.stringify(b)}`)
const box = (ref, position, more = {}) => ({ ref, type: 'Solid', name: ref, position, dimensions: { x: 100, y: 100, z: 100 }, ...more })
/** A stand, a bin fastened to it by its floor, and a part fastened to the bin. */
function cell() {
  const doc = JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
  const { layout, trace } = doc.specification, { from } = trace[0]
  const more = [box('stand', { x: 1500, y: 0, z: 50 }, { frames: [{ ref: 'stand_top', name: 'top', translation: { x: 0, y: 0, z: 50 } }] }),
    box('bin', { x: 1500, y: 0, z: 150 }, { frames: [{ ref: 'bin_under', name: 'under', translation: { x: 0, y: 0, z: -50 } }] }), box('piece', { x: 1530, y: 0, z: 210 })]
  layout.entities.push(...more)
  trace.push(...more.map(e => ({ from, to: e.ref, kind: 'derives' })))
  const fixed = (doc, source, target) => addConstraint(doc, { source, target, jointType: 'fixed', semanticType: 'fastened', properties: {} })
  return fixed(fixed(doc, 'bin_under', 'stand_top'), 'piece_origin', 'bin_origin')
}
const height = { variable: 'v_up', isNew: true, zeroAt: 0, domain: [40, 400] }
const at = (doc, ref) => layoutForChecks(doc).entities.find(e => e.ref === ref)

test('what is fastened goes where the value takes the thing, through every joint, in the checks and on the screen', () => {
  const doc = cell()
  assert.ok(doc.specification.layout.constraints.every(c => c.at === undefined), 'nothing is said while people move things')
  const tied = linkPosition(doc, 'stand', 'z', height)
  assert.deepEqual(validateContext(tied).errors, [])
  for (const ref of ['stand', 'bin', 'piece']) near(at(tied, ref).position, at(doc, ref).position)
  const tried = withValues(tied, { v_up: 90 })
  for (const [ref, z] of [['stand', 90], ['bin', 190], ['piece', 250]]) near(at(tried, ref).position, { ...at(doc, ref).position, z })
  assert.deepEqual(changedThings(tied, tried).map(t => [t.ref, Math.round(t.shape.position.z)]), [['stand', 90], ['bin', 190], ['piece', 250]])
  assert.deepEqual(entitiesUsingVariable(tied, 'v_up').map(e => e.ref), ['stand', 'bin', 'piece'])
  const { objects } = compileLayout(drawableLayout(tried.specification.layout, resolverOf(tried)).layout)
  assert.equal(Math.round(objects.find(o => o.name === 'piece').position.z), 250)
})

test('it turns with the thing, and rises with the side it is on', () => {
  const doc = cell()
  const turned = withValues(linkTurn(doc, 'stand', 'z', { variable: 'v_turn', isNew: true, zeroAt: 0, domain: [-90, 90] }), { v_turn: 90 })
  near(at(turned, 'piece').position, { x: 1500, y: 30, z: 210 })
  const higher = withValues(linkSize(doc, 'stand', 'z', { ...height, stays: 'low' }), { v_up: 160 })
  near(at(higher, 'stand').position, { x: 1500, y: 0, z: 80 })
  near(at(higher, 'piece').position, { x: 1530, y: 0, z: 270 })
})

test('fastened later, it goes along too; taken off, it stays where it stands', () => {
  const doc = cell(), { constraints } = doc.specification.layout
  const alone = linkPosition(removeConstraint(removeConstraint(doc, 1), 0), 'stand', 'z', height)
  const later = addConstraint(alone, constraints[0]), tried = withValues(later, { v_up: 90 })
  near(at(tried, 'bin').position, { x: 1500, y: 0, z: 190 })
  const off = removeConstraint(tried, 0)
  near(off.specification.layout.entities.find(e => e.ref === 'bin').position, { x: 1500, y: 0, z: 190 })
  near(at(withValues(off, { v_up: 200 }), 'bin').position, { x: 1500, y: 0, z: 190 })
})

test('a drag of the thing takes them along; two values for one place are refused', () => {
  const tied = linkPosition(cell(), 'stand', 'z', height)
  near(at(setEntityPose(tied, 'stand', { position: { x: 1600, y: 10, z: 50 } }), 'piece').position, { x: 1630, y: 10, z: 210 })
  assert.throws(() => linkPosition(tied, 'bin', 'x', { ...height, domain: [0, 2000], variable: 'v_x' }), /fastened to "stand", which a value moves/)
  const own = linkPosition(cell(), 'bin', 'x', { ...height, domain: [0, 2000], variable: 'v_x' })
  assert.throws(() => linkPosition(own, 'stand', 'z', height), /"bin" is fastened to it and has a value of its own/)
})

test('a stand that waits for its value leaves out what is fastened to it', () => {
  const tied = linkPosition(cell(), 'stand', 'z', height), waiting = { ...tied, decisions: tied.decisions.slice(0, -1) }
  const { undecided } = drawableLayout(waiting.specification.layout, resolverOf(waiting))
  assert.deepEqual(undecided.filter(ref => ['stand', 'bin', 'piece'].includes(ref)).sort(), ['bin', 'piece', 'stand'])
  assert.deepEqual(at(waiting, 'bin').position.z, { $undecided: 'v_up' })
})

test('fastened by their middles, what is on top rises by all the stand grows, and grows itself from where it rests', () => {
  const base = cell(), { layout } = base.specification
  const doc = { ...base, specification: { ...base.specification, layout: { ...layout, constraints: [{ ...layout.constraints[0], source: 'bin_origin', target: 'stand_origin' }, layout.constraints[1]] } } }
  const tied = linkSize(doc, 'stand', 'z', { ...height, stays: 'low' })
  assert.deepEqual(validateContext({ ...tied, specification: { ...tied.specification, trace: [...tied.specification.trace, { from: tied.specification.trace[0].from, to: 'constraint:bin_origin→stand_origin', kind: 'derives' }] } }).errors, [])
  const tried = withValues(tied, { v_up: 160 })
  for (const [ref, z] of [['stand', 80], ['bin', 210], ['piece', 270]]) near(at(tried, ref).position, { ...at(doc, ref).position, z })
  const both = withValues(linkSize(tied, 'bin', 'z', { ...height, variable: 'v_bin', stays: 'low' }), { v_up: 160, v_bin: 140 })
  for (const [ref, z] of [['bin', 230], ['piece', 310]]) near(at(both, ref).position, { ...at(doc, ref).position, z })
  near(at(unlinkSize(tried, 'stand', 'z'), 'bin').position, { x: 1500, y: 0, z: 210 })
})

test('a side pulled by hand moves nothing that is on the body or fastened to it', () => {
  for (const doc of [cell(), linkPosition(cell(), 'stand', 'z', height)]) {
    const pulled = setPulledSize(doc, 'stand', { size: { x: 100, y: 100, z: 140 }, middle: { x: 0, y: 0, z: 20 } })
    near(at(pulled, 'stand').position, { x: 1500, y: 0, z: 70 })
    for (const ref of ['bin', 'piece']) near(at(pulled, ref).position, at(doc, ref).position)
    const bin = setPulledSize(doc, 'bin', { size: { x: 100, y: 100, z: 140 }, middle: { x: 0, y: 0, z: 20 } })
    near(at(bin, 'bin').position, { x: 1500, y: 0, z: 170 })
    near(at(bin, 'piece').position, at(doc, 'piece').position)
  }
  const sized = linkSize(cell(), 'stand', 'z', { ...height, stays: 'low' })
  assert.deepEqual(setPulledSize(sized, 'stand', { size: { x: 100, y: 100, z: 140 }, middle: { x: 0, y: 0, z: 20 } }), sized)
})
