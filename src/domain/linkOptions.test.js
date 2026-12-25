import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkOptions, nodeLinkOptions } from './linkOptions.js'
import { Solid } from './Solid.js'
import { CoordinateFrame } from './CoordinateFrame.js'
import { AnnotatedRegion } from './AnnotatedRegion.js'
import { ORIGIN_FRAME_NAME } from './originFrame.js'

/** What two nodes of the Graph can be linked by (ADR-207): never a link no pose can satisfy. */

const make = (Type, id, name, parentId = null) => Object.assign(Object.create(Type.prototype), { id, name, parentId })
const solid = (id, name) => [make(Solid, id, name), make(CoordinateFrame, `${id}.o`, ORIGIN_FRAME_NAME, id)]
const scene = () => new Map([
  ...solid('a', 'A'), ...solid('b', 'B'), ...solid('c', 'C'),
  make(CoordinateFrame, 'face', 'Face', 'a.o'), make(AnnotatedRegion, 'zone', 'Zone'),
].map(o => [o.id, o]))
const fixed = (id, sourceId, targetId) => ({ id, sourceId, targetId, jointType: 'fixed', semanticType: 'fastened' })
const kinds = (r) => r.options.map(o => o.semanticType)

test('two objects can be fixed, between their Origins, and a kind is offered once', () => {
  const { options, note } = nodeLinkOptions(scene(), [], 'a', 'b')
  assert.deepEqual(options.map(o => [o.semanticType, o.sourceId, o.targetId]), [
    ['fastened', 'a.o', 'b.o'], ['aligned', 'a.o', 'b.o'], ['references', 'a', 'b'], ['represents', 'a', 'b'],
  ])
  assert.equal(options[0].desc, 'A then moves with B')
  assert.equal(note, null)
  // The other entrances take two things as they are: an object alone cannot be fixed.
  assert.deepEqual(linkOptions(scene().get('a'), scene().get('b')).map(o => o.semanticType), ['references', 'represents'])
})

test('a place is mounted on an object through its Origin', () => {
  const { options } = nodeLinkOptions(scene(), [], 'zone', 'a')
  assert.deepEqual(options.filter(o => o.semanticType === 'mounts').map(o => [o.sourceId, o.targetId]), [['zone', 'a.o']])
})

test('what already moves with something is not fixed a second time, and the note says to what', () => {
  const r = nodeLinkOptions(scene(), [fixed('l', 'a.o', 'b.o')], 'a', 'c')
  assert.deepEqual(kinds(r), ['references', 'represents'])
  assert.match(r.note, /"A" already moves with "B"/)
})

test('a loop is refused, over one link, over two, and inside one object', () => {
  assert.match(nodeLinkOptions(scene(), [fixed('l', 'a.o', 'b.o')], 'b', 'a').note, /"A" moves with "B"/)
  const chain = [fixed('l1', 'a.o', 'b.o'), fixed('l2', 'b.o', 'c.o')]
  assert.deepEqual(kinds(nodeLinkOptions(scene(), chain, 'c', 'a')), ['references', 'represents'])
  assert.deepEqual(kinds(nodeLinkOptions(scene(), [], 'face', 'a')), ['references', 'represents'])
  // The same direction as the chain is no loop.
  assert.ok(kinds(nodeLinkOptions(scene(), [fixed('l1', 'a.o', 'b.o')], 'c', 'a')).includes('fastened'))
})
