/**
 * The declared flow as one graph, and where its picture stands (ADR-248).
 * What this does not see: how it looks on a screen (`e2e/flow-picture-phone.spec.js`).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flowGraph, carriesThings } from './flowGraph.js'
import { flowPicture } from '../view/FlowPicture.js'
import { transferEndpointRefusal } from './transfer.js'
import { nextPersonName } from './viewerFrame.js'

const robot = (id, transfers) => ({ id, name: id, robotRole: 'base', parentId: null, robotModel: 'ur5e', transfers })
const person = (id, transfers) => ({ id, name: id, type: 'CoordinateFrame', frameRole: 'viewer', parentId: null, transfers })
const things = (...ids) => ids.map(id => ({ id, name: id.toUpperCase() }))
const move = (from, to) => ({ from, to })

test('two carriers that name one place are joined through it; a person is one of them', () => {
  const g = flowGraph([person('p', [move('b', 'c')]), robot('r', [move('a', 'b')]), robot('idle', null), ...things('a', 'b', 'c', 'unused')])
  assert.deepEqual(g.lanes.map(l => [l.id, l.kind]), [['r', 'robot'], ['p', 'person'], ['idle', 'robot']], 'in the order things pass, who moves nothing last')
  assert.deepEqual(g.places.map(p => [p.id, p.rank, p.lane]), [['a', 0, 0], ['b', 1, 0], ['c', 2, 1]])
  assert.deepEqual(g.moves.map(m => [m.lane, m.rank, m.from, m.to]), [[0, 0, 'a', 'b'], [1, 1, 'b', 'c']])
})

test('a ring is drawn, and what is gone from the screen is kept and said', () => {
  const ring = flowGraph([robot('r', [move('a', 'b'), move('b', 'a')]), ...things('a', 'b')])
  assert.deepEqual(ring.places.map(p => p.rank), [0, 1])
  assert.deepEqual(flowPicture(ring, { width: 260, touch: true }).lines.map(l => l.back), [false, false, false, true])
  assert.equal(flowGraph([robot('r', [move('a', 'gone')]), ...things('a')]).places[1].missing, true)
})

test('a move keeps its number in what its carrier declared, however it is drawn', () => {
  const g = flowGraph([robot('r', [move('b', 'c'), move('a', 'b')]), ...things('a', 'b', 'c')])
  assert.deepEqual(g.moves.map(m => [m.from, m.order]), [['a', 1], ['b', 0]])
})

test('nothing in the picture lies on anything else, and all of it can be pressed with a finger', () => {
  const g = flowGraph([robot('r', [move('a', 'b'), move('a', 'c'), move('d', 'c')]), person('p', [move('b', 'e'), move('c', 'e')]), ...things('a', 'b', 'c', 'd', 'e')])
  const pic = flowPicture(g, { width: 260, touch: true }), boxes = [...pic.places.values(), ...pic.moves.values()]
  assert.equal(boxes.length, 10)
  for (const [i, a] of boxes.entries()) {
    assert.ok(a.h >= 44 && a.w >= 44 && a.x >= 0 && a.x + a.w <= pic.width && a.y >= pic.head && a.y + a.h <= pic.height)
    for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, 'apart')
  }
})

test('two moves from one place do not read as one after the other: no line runs through a box', () => {
  const g = flowGraph([robot('r', [move('a', 'b'), move('a', 'c')]), person('p', [move('c', 'd'), move('b', 'd')]), ...things('a', 'b', 'c', 'd')])
  const pic = flowPicture(g, { width: 260, touch: true }), boxes = [...pic.places.values(), ...pic.moves.values()]
  for (const { key, path } of pic.lines) {
    let [x, y] = [0, 0]
    for (const [, op, one, two] of path.matchAll(/([MHV])([\d.]+)(?: ([\d.]+))?/g)) {
      const [px, py] = [x, y]
      if (op === 'M') { x = +one; y = +two; continue }
      if (op === 'H') x = +one; else y = +one
      const crossed = boxes.filter(b => Math.max(px, x) > b.x + 0.5 && Math.min(px, x) < b.x + b.w - 0.5 && Math.max(py, y) > b.y + 0.5 && Math.min(py, y) < b.y + b.h - 0.5)
      assert.deepEqual(crossed, [], key)
    }
  }
})

test('a person carries, and is not a place', () => {
  const p = person('p', null)
  assert.equal(carriesThings(p), true)
  assert.equal(carriesThings({ id: 'x', type: 'CoordinateFrame' }), false)
  assert.match(transferEndpointRefusal(p, { baseFrame: { id: 'r' } }, [p]), /a person is not a place/)
  assert.equal(nextPersonName([{ name: 'person' }]), 'person_2')
})
