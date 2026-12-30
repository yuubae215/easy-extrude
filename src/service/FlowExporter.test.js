/**
 * The flow file says what was declared, in BPMN another program reads (ADR-247).
 *
 * What this does not see: how an editor draws it. `bpmn-moddle` is what bpmn.io reads with.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BpmnModdle } from 'bpmn-moddle'
import { flowBpmn, flowOf } from './FlowExporter.js'

const robot = (id, name, transfers, robotModel = 'ur5e') => ({ id, name, robotRole: 'base', parentId: null, robotModel, transfers })
const place = (id, name, flowNode = null) => ({ id, name, flowNode })
const steps = (...kinds) => kinds.map(kind => ({ kind }))

async function read(objects) {
  const flow = flowOf(objects), { rootElement, warnings } = await new BpmnModdle().fromXML(flowBpmn('組立セル', flow))
  assert.deepEqual(warnings.map(w => w.message), [], 'every name in the file is of something in the file')
  const process = rootElement.rootElements.find(e => e.$type === 'bpmn:Process'), of = type => process.flowElements.filter(e => e.$type === `bpmn:${type}`)
  /** The names along each row, from its start. */
  const rows = of('StartEvent').map(start => {
    const names = []
    for (let at = start.outgoing[0].targetRef; at.$type === 'bpmn:Task'; at = at.outgoing[0].targetRef) names.push(at.name)
    return names
  })
  return { flow, rows, of, process, plane: rootElement.diagrams[0].plane.planeElement, notes: (process.artifacts ?? []).filter(a => a.text).map(a => a.text) }
}

const CONVEYOR = place('conv', '供給 <1> & "2"', { kind: 'conveyor', arrangement: 'arranged' })

test('robots that share a place are joined through it, in the order things pass', async () => {
  const { rows, of, process, notes } = await read([
    robot('r2', 'Packer', [{ from: 'buffer', to: 'pallet', steps: [] }]),
    robot('r1', 'Feeder', [{ from: 'conv', to: 'buffer', steps: steps('inspect', 'process') }]),
    CONVEYOR, place('buffer', 'Buffer'), place('pallet', 'Pallet'),
  ])
  assert.deepEqual(process.laneSets[0].lanes.map(l => l.name), ['Feeder · UR5e (6-axis)', 'Packer · UR5e (6-axis)'])
  assert.deepEqual(rows, [['Pick', 'Inspect', 'Process', 'Place'], ['Pick', 'Place']])
  assert.deepEqual(of('DataStoreReference').map(s => s.name), ['供給 <1> & "2"\n(conveyor, arranged)', 'Buffer\n(kind not declared)', 'Pallet\n(kind not declared)'])
  const tasks = of('Task'), put = tasks.find(t => t.name === 'Place'), pick = tasks.filter(t => t.name === 'Pick')[1]
  assert.equal(put.dataOutputAssociations[0].targetRef, pick.dataInputAssociations[0].sourceRef[0], 'the same buffer')
  assert.deepEqual(notes, [])
})

test('what nobody declared is said, never filled in', async () => {
  const { rows, notes, flow } = await read([
    robot('r', 'R', [{ from: 'conv', to: 'gone' }], null), robot('idle', 'Idle', []), CONVEYOR,
  ])
  assert.deepEqual(rows, [['Pick', 'Place']])
  assert.deepEqual(notes, ['What happens between Pick and Place is not declared', 'The place it puts to is not on the screen'])
  assert.deepEqual(flow.left, ['robot "Idle": nothing says what it moves'])
  assert.equal(flow.lanes[0].label, 'R')
  assert.equal(flowBpmn('x', flowOf([robot('idle', 'Idle', []), CONVEYOR])), null)
})

test('a place that comes round again ends, and everything drawn is inside the frame, no two tasks on one spot', async () => {
  const { plane, of } = await read([
    robot('a', 'A', [{ from: 'conv', to: 'buffer' }, { from: 'conv', to: 'pallet' }]), robot('b', 'B', [{ from: 'buffer', to: 'conv' }]),
    CONVEYOR, place('buffer', 'Buffer'), place('pallet', 'Pallet'),
  ])
  const boxes = plane.filter(p => p.bounds), frame = boxes.find(p => p.bpmnElement.$type === 'bpmn:Participant').bounds
  for (const { bounds: b, bpmnElement } of boxes) {
    assert.ok(b.x >= frame.x && b.y >= frame.y && b.x + b.width <= frame.x + frame.width && b.y + b.height <= frame.y + frame.height, `${bpmnElement.id} is inside`)
  }
  const spots = boxes.filter(p => p.bpmnElement.$type === 'bpmn:Task').map(p => `${p.bounds.x},${p.bounds.y}`)
  assert.equal(new Set(spots).size, of('Task').length)
  assert.equal(plane.length, new Set(plane.map(p => p.bpmnElement.id)).size, 'each thing is drawn once')
})
