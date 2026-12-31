/** ADR-259: a proof function that fails, hangs or never loads leaves words behind, and the next question starts anew. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openProof } from './ProofClient.js'

const QUESTION = JSON.parse(readFileSync(new URL('../../packages/proof-contract/examples/pose-is-clear-question.json', import.meta.url), 'utf8'))
/** Workers that do what is said, and how many there were. */
function workers(onAsk) {
  const made = []
  const createWorker = () => {
    const w = { stopped: false, postMessage: data => queueMicrotask(() => onAsk(w, data, made.length)), terminate: () => { w.stopped = true } }
    made.push(w)
    return /** @type {any} */ (w)
  }
  return { made, createWorker }
}

test('without workers it is asked in place', async () => {
  const reply = await openProof().ask(QUESTION)
  assert.equal(reply.status, 'pass')
})

test('no worker before the first question, one for all of them', async () => {
  const { made, createWorker } = workers((w, { id, question }) => w.onmessage({ data: { id, reply: question } }))
  const proof = openProof({ createWorker })
  assert.equal(made.length, 0)
  assert.deepEqual([await proof.ask(1), await proof.ask(2)], [1, 2])
  assert.equal(made.length, 1)
  proof.close()
  assert.ok(made[0].stopped)
})

test('one that throws says what it said, and is asked again', async () => {
  const { made, createWorker } = workers((w, { id, question }) => w.onmessage({ data: question === 'bad' ? { id, failed: 'no such shape' } : { id, reply: 'fine' } }))
  const proof = openProof({ createWorker })
  await assert.rejects(proof.ask('bad'), /the tool stopped: no such shape/)
  assert.equal(await proof.ask('good'), 'fine')
  assert.equal(made.length, 1)
  proof.close()
})

test('one that cannot be loaded, and one that never answers, are put away; the next question gets a new one', async () => {
  const { made, createWorker } = workers((w, { id }, nth) => { if (nth === 1) w.onerror({}); if (nth === 3) w.onmessage({ data: { id, reply: 'fine' } }) })
  const proof = openProof({ createWorker, patience: 20 })
  await assert.rejects(proof.ask(1), /could not be loaded/)
  await assert.rejects(proof.ask(2), /did not answer within/)
  assert.equal(await proof.ask(3), 'fine')
  assert.deepEqual(made.map(w => w.stopped), [true, true, false])
  proof.close()
})
