import { test } from 'node:test'
import assert from 'node:assert/strict'
import { StepImportController } from './StepImportController.js'
import { STEP_FAILURE } from '../domain/stepImport.js'
import { failureWords, sizeWords } from '../view/StepImportWords.js'

const MESH = { positions: new Float32Array([0, 0, 0, 60, 40, 30, 0, 40, 0]), normals: null, indices: new Uint32Array([0, 1, 2]) }
const FILE = (name = 'part.step') => ({ name, arrayBuffer: async () => new ArrayBuffer(8) })
const settle = () => new Promise(resolve => setImmediate(resolve))

function setup({ inside = false } = {}) {
  const log = [], reads = []
  let state = null, framed = null
  const ctrl = new StepImportController({
    pickFile: onFile => { log.push('pick'); ctrl.picked = onFile },
    read: () => {
      const read = { stopped: false }
      read.answer = new Promise(resolve => { read.give = resolve })
      reads.push(read)
      return { answer: read.answer, stop: () => { read.stopped = true } }
    },
    publish: s => { state = s },
    makeRoom: () => log.push('room'),
    showBar: () => log.push('show bar'),
    say: words => log.push(['said', words]),
    placeFor: b => (inside && b.min[0] < 50 ? { dx: 70, name: 'Cube' } : null),
    createPreview: () => { log.push('preview'); return { show: (m, dx) => log.push(['shown', [...m.positions].slice(3, 6), ...(dx ? [dx] : [])]), dispose: () => log.push('preview gone') } },
    frame: b => { framed = b },
    currentView: () => 'the old view',
    returnToView: view => log.push(['view', view]),
    add: (name, mesh, _original, dx) => log.push(['add', name, [...mesh.positions].slice(3, 6), ...(dx ? [dx] : [])]),
    now: () => 1000,
  })
  return { ctrl, log, reads, state: () => state, framed: () => framed }
}

async function checking(scene) {
  const t = setup(scene)
  t.ctrl.open(FILE())
  await settle()
  assert.deepEqual(t.state(), { phase: 'reading', filename: 'part.step', startedAt: 1000 })
  t.reads[0].give({ mesh: MESH })
  await settle()
  return t
}

test('the shape goes in only when Import is pressed, the way up it was shown', async () => {
  const t = await checking()
  assert.deepEqual(t.state(), { phase: 'checking', filename: 'part.step', up: 'z', missing: null, beside: null, size: [60, 40, 30] })
  assert.ok(!t.log.some(l => l[0] === 'add'))
  t.ctrl.chooseUp('y')
  assert.deepEqual(t.state().size, [60, 30, 40])
  assert.deepEqual(t.log.at(-1), ['shown', [60, -30, 40]])
  t.ctrl.chooseUp('z'); t.ctrl.chooseUp('y')   // back and forth does not add up
  t.ctrl.accept()
  assert.deepEqual(t.log.at(-1), ['add', 'part', [60, -30, 40]])
  assert.equal(t.log.at(-2), 'preview gone')
  assert.equal(t.state(), null)
  t.ctrl.accept()
  assert.equal(t.log.filter(l => l[0] === 'add').length, 1, 'a second press adds nothing')
})

test('Cancel while checking leaves the scene and the view as they were', async () => {
  const t = await checking()
  t.ctrl.close()
  assert.deepEqual(t.log.slice(-2), ['preview gone', ['view', 'the old view']])
  assert.equal(t.state(), null)
})

test('Cancel while reading stops the reader, and a late answer changes nothing', async () => {
  const t = setup()
  t.ctrl.open(FILE())
  await settle()
  t.ctrl.close()
  assert.equal(t.reads[0].stopped, true)
  t.reads[0].give({ mesh: MESH })
  await settle()
  assert.equal(t.state(), null)
  assert.ok(!t.log.includes('preview'))
})

test('Cancel before the file is even in memory starts no reader', async () => {
  const t = setup()
  t.ctrl.open(FILE())
  t.ctrl.close()
  await settle()
  assert.equal(t.reads.length, 0)
})

test('one file at a time: pressing Import STEP again shows the bar and keeps the first', async () => {
  const t = await checking()
  t.ctrl.start()
  assert.deepEqual(t.log.slice(-2), ['show bar', ['said', 'part.step waits below: import it or cancel it first.']])
  assert.equal(t.state().phase, 'checking')
})

test('a failure says why and lets another file be chosen', async () => {
  const t = setup()
  t.ctrl.open(FILE('notes.stp'))
  await settle()
  t.reads[0].give({ failure: STEP_FAILURE.UNREADABLE })
  await settle()
  assert.deepEqual(t.state(), { phase: 'failed', filename: 'notes.stp', failure: 'unreadable' })
  t.ctrl.start()
  assert.equal(t.log.at(-1), 'pick')
  t.ctrl.picked(FILE('good.stp'))
  await settle()
  assert.equal(t.state().filename, 'good.stp')
})

test('a file the device cannot hand over says so, and no reader starts', async () => {
  const t = setup()
  t.ctrl.open({ name: 'cloud.stp', arrayBuffer: async () => { throw new Error('NotReadableError') } })
  await settle()
  assert.equal(t.state().failure, STEP_FAILURE.FILE)
  assert.equal(t.reads.length, 0)
})

test('every failure has words, and the size reads as height first', () => {
  for (const failure of Object.values(STEP_FAILURE)) assert.ok(failureWords(failure).length > 20)
  assert.throws(() => failureWords('nope'), /undeclared failure/)
  assert.equal(sizeWords([200, 150, 84.2]), '84 mm high, 200 × 150 mm across')
  assert.equal(sizeWords([2.54, 0.5, 9.96]), '10 mm high, 2.5 × 0.5 mm across')
})

test('a shape that would start inside a box is shown, framed and put in beside it, and that is said (#620)', async () => {
  const t = await checking({ inside: true })
  assert.equal(t.state().beside, 'Cube')
  assert.deepEqual(t.log.at(-1), ['shown', [60, 40, 30], 70])
  assert.deepEqual([t.framed().min[0], t.framed().max[0]], [70, 130])
  t.ctrl.accept()
  assert.deepEqual(t.log.at(-1), ['add', 'part', [60, 40, 30], 70], 'its triangles stay those of the file')
})

test('Import STEP pressed while a file is being read says that it is (#624)', async () => {
  const t = setup()
  t.ctrl.open(FILE())
  await settle()
  t.ctrl.start()
  assert.match(t.log.at(-1)[1], /^Still reading part\.step\./)
  assert.ok(!t.log.includes('pick'))
})
