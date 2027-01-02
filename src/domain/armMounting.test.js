/**
 * What a robot carries hangs from its flange (ADR-275): the flange is added where a file has
 * none, and the hand and the camera stay where they were.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { poseOnFlange, robotHolding, seatOnFlanges, tcpOfRobot } from './armMounting.js'
import { openedDoc, openedLayout } from '../layout/OpenedLayout.js'

const read = path => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'))
const at = (x, y, z) => ({ x, y, z })
const frame = (ref, parentRef, more = {}) => ({ ref, type: 'CoordinateFrame', name: ref, ...(parentRef ? { parentRef } : {}), ...more })
const OLD = [
  frame('b', null, { robotRole: 'base', position: at(0, 0, 400) }),
  frame('t', 'b', { robotRole: 'tcp', mountedOn: 'flange', position: at(0, 0, 200) }),
  frame('c', 't', { position: at(0, 75, -160), camera: {} }),
]

test('a robot with no flange gets one, the hand hangs from it, and what it carries stays where it was', () => {
  const before = { c: poseOnFlange(OLD, OLD[2]), t: poseOnFlange(OLD, OLD[1]) }
  const { layout, added } = seatOnFlanges({ entities: OLD }), by = new Map(layout.entities.map(e => [e.ref, e]))
  assert.deepEqual(added, [{ ref: 'b_flange', robot: 'b' }])
  assert.deepEqual([by.get('b_flange').parentRef, by.get('t').parentRef, by.get('c').parentRef], ['b', 'b_flange', 't'])
  assert.equal('mountedOn' in by.get('t'), false)
  assert.deepEqual({ c: poseOnFlange(layout.entities, by.get('c')), t: poseOnFlange(layout.entities, by.get('t')) }, before)
  assert.equal(seatOnFlanges(layout).added.length, 0, 'once')
  assert.deepEqual(OLD[1].parentRef, 'b', 'the file is not touched')
})

test('each robot gets its own; a name that is taken is not used again; no robot, no flange', () => {
  const second = [frame('b2', null, { robotRole: 'base' }), frame('b_flange', null)]
  const { layout, added } = seatOnFlanges({ entities: [...OLD, ...second] })
  assert.deepEqual(added.map(a => a.robot), ['b', 'b2'])
  const refs = layout.entities.map(e => e.ref)
  assert.equal(new Set(refs).size, refs.length)
  assert.equal(seatOnFlanges({ entities: [frame('f')] }).added.length, 0)
})

test('held by the arm: the hand, a camera on the flange and one on the hand; not what stands on the base', () => {
  const entities = [...seatOnFlanges({ entities: OLD }).layout.entities, frame('beside', 'b_flange', { position: at(0, 75, 40) }), frame('foot', 'b', { position: at(300, 0, 0) })]
  const of = ref => entities.find(e => e.ref === ref)
  assert.deepEqual(['t', 'c', 'beside', 'foot'].map(r => !!robotHolding(entities, of(r))), [true, true, true, false])
  assert.deepEqual(poseOnFlange(entities, of('beside')), poseOnFlange(entities, of('c')), 'the same place, said from the hand or from the flange')
  assert.equal(poseOnFlange(entities, of('foot')), null)
  assert.equal(tcpOfRobot(entities, 'b').ref, 't')
  assert.equal(tcpOfRobot(entities, 'nobody'), null)
})

test('a file from before the flange is opened once: what is opened already comes back as it is', () => {
  const doc = openedDoc(read('fixtures/old-files/context-0.7.ctx.json'))
  assert.deepEqual(openedDoc(doc), doc)
  for (const f of ['cell_together_context.json', 'cell_suction_context.json']) {
    const now = read(`examples/${f}`)
    assert.deepEqual(openedLayout(now.specification.layout), now.specification.layout, f)
  }
})
