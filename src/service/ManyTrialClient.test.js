import test from 'node:test'
import assert from 'node:assert/strict'
import { openManyTrial } from './ManyTrialClient.js'

/** A worker whose fate the test decides. */
class FakeWorker {
  static last = null
  sent = []
  constructor() { FakeWorker.last = this }
  postMessage(request) { this.sent.push(request) }
  terminate() {}
}

function open(t) {
  globalThis.Worker = FakeWorker
  t.after(() => { delete globalThis.Worker })
  const told = { replies: [], errors: [], inPlace: 0 }
  const client = openManyTrial(r => told.replies.push(r), e => told.errors.push(e.message), () => { told.inPlace++ })
  return { client, worker: FakeWorker.last, told }
}

const doc = {
  version: 'context/0.6', given: [], decisions: [{ ref: 'd', resolves: ['v_a', 'v_b'], nominals: { v_a: 10, v_b: 10 } }],
  variables: [{ ref: 'v_a', unit: 'mm', domain: [0, 100] }, { ref: 'v_b', unit: 'mm', domain: [0, 100] }],
  requirements: [{ ref: 'r', kpi: { name: 'sum', expr: 'v_a + v_b' }, criterion: { op: '<=', value: 100 }, constrains: ['v_a', 'v_b'] }],
}
const first = [{ kind: 'open', doc, arms: {}, waiting: [], unseen: [] }, { kind: 'try', run: 1, values: { v_a: 10, v_b: 10 }, moved: null }]

test('a worker file that is gone from the server: what was asked is answered in place, and said once', async t => {
  const { client, worker, told } = open(t)
  first.forEach(client.send)
  worker.onerror({ type: 'error' })   // a load failure carries no message
  for (let i = 0; i < 200 && !told.replies.length; i++) await new Promise(done => setTimeout(done, 10))
  client.close()
  assert.deepEqual(told.errors, [])
  assert.equal(told.replies[0].kind, 'answers')
  assert.equal(told.replies[0].run, 1)
  assert.equal(told.inPlace, 1)
})

test('a worker that threw, or stopped after it answered, is an error in words', t => {
  const threw = open(t)
  threw.worker.onerror({ message: 'boom' })
  const stopped = open(t)
  stopped.worker.onmessage({ data: { kind: 'count' } })
  stopped.worker.onerror({ type: 'error' })
  assert.deepEqual([threw.told.errors, stopped.told.errors], [['boom'], ['the worker stopped']])
  assert.equal(threw.told.inPlace + stopped.told.inPlace, 0)
})
