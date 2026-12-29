import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relationsOfNode, linkWords, looseThings, parentCanChange } from './GraphRelations.js'
import { NO_RELATIONS } from './RowRelations.js'
import { ORIGIN_FRAME_NAME } from '../domain/originFrame.js'

/** What the Graph says about a pressed thing: every relation, whichever half of the node holds it (ADR-207). */

const item = (id, name, type, parentId = null, more = {}) => ({ id, name, type, parentId, linked: { poseFrom: [] }, ...more })
const items = [
  item('bin', 'Bin', 'cuboid'), item('bin.o', ORIGIN_FRAME_NAME, 'frame', 'bin'),
  item('part', 'Part', 'cuboid'), item('part.o', ORIGIN_FRAME_NAME, 'frame', 'part'),
  item('face', 'Face', 'frame', 'part.o'),
  item('zone', 'Zone', 'region'),
]
const byId = new Map(items.map(i => [i.id, i]))
const relations = {
  links: [
    { id: 'l1', sourceId: 'part.o', targetId: 'bin.o', semanticType: 'fastened', jointType: 'fixed', posed: true },
    { id: 'l2', sourceId: 'zone', targetId: 'part', semanticType: 'contains', jointType: null, posed: false },
    { id: 'gone', sourceId: 'part', targetId: 'deleted', semanticType: 'references', jointType: null, posed: false },
  ],
  supports: [{ subject: 'part', of: 'bin' }],
  unmet: [{ subject: 'part', of: 'zone' }],
  contested: [{ a: 'bin', b: 'zone' }],
}

test('a node lists the links of its object and of its Origin, a consumed fixed link included', () => {
  assert.deepEqual(relationsOfNode(byId, relations, 'part').map(r => [r.text, r.linkId]), [
    ['fastened → Bin', 'l1'], ['contains ← Zone', 'l2'], ['on Bin', null], ['said to be on Zone, but is not', null],
  ])
  assert.deepEqual(relationsOfNode(byId, relations, 'bin').map(r => r.text), ['fastened ← Part', 'disputed: what rests on what, with Zone'])
})

test('nothing declared is no line, and a link that is gone has no words', () => {
  assert.deepEqual(relationsOfNode(byId, NO_RELATIONS, 'part'), [])
  assert.equal(linkWords(byId, relations, 'l1'), 'Part: fastened → Bin')
  for (const id of ['gone', 'never', null]) assert.equal(linkWords(byId, relations, id), null)
})

test('what the tree does not draw is named once, an Origin never, a frame with its object', () => {
  assert.deepEqual(looseThings(items, byId, new Map()).map(l => l.label), ['Bin', 'Part', 'Face (Part)', 'Zone'])
  assert.deepEqual(looseThings(items, byId, new Map(items.map(i => [i.id, i.id]))), [])
})

test('only a frame that is free to move under another is offered a parent', () => {
  assert.equal(parentCanChange(byId.get('face')), true)
  for (const no of [byId.get('part'), byId.get('part.o'), item('t', 'tcp', 'frame', 'b', { robotRole: 'tcp' }),
    item('f', 'F', 'frame', 'b', { linked: { poseFrom: ['bin.o'] } }), item('k', 'K', 'frame', 'b', { locked: true })]) {
    assert.equal(parentCanChange(no), false, no.name)
  }
})
