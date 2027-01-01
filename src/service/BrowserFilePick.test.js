/** The input of an open picker is held, let go of when the picker is done with, and made in one place. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { pickFile } from './BrowserFilePick.js'

setFlagsFromString('--expose_gc')
const gc = runInNewContext('gc')

/** Opens a picker on a stand-in for the browser. What comes back refers to the input only weakly, as the browser may. */
function opened(/** @type {string | null} */ accept, onFile = (/** @type {any} */ _file) => {}) {
  /** @type {any} */
  const input = { acts: {}, files: [], clicks: 0, click() { this.clicks++ }, addEventListener(name, act) { this.acts[name] = act } }
  globalThis.document = /** @type {any} */ ({ createElement: () => input })
  try { pickFile(accept, onFile) } finally { Reflect.deleteProperty(globalThis, 'document') }
  return new WeakRef(input)
}
/** The person chooses `files`, or closes the picker. */
function done(ref, name, files = []) {
  const input = ref.deref()
  assert.ok(input, 'the input is gone: the choice has nowhere to arrive')
  input.files = files
  input.acts[name]()
}
async function isHeld(ref) {
  // A weak reference that was read holds on until the running job has ended.
  for (let i = 0; i < 3; i++) { await new Promise(resolve => setImmediate(resolve)); gc() }
  return ref.deref() !== undefined
}

test('while the picker is open its input is held, and the file that is chosen arrives', async () => {
  const got = []
  const ref = opened('.json', file => got.push(file))
  assert.equal(await isHeld(ref), true)
  assert.deepEqual([ref.deref().type, ref.deref().accept, ref.deref().clicks], ['file', '.json', 1])
  done(ref, 'change', ['a file'])
  assert.deepEqual(got, ['a file'])
})

test('a picker that is done with is let go of: chosen, closed, or another one opened', async () => {
  const got = []
  const chosen = opened(null, file => got.push(file))
  done(chosen, 'change', ['big file'])
  assert.equal(await isHeld(chosen), false)
  const closed = opened(null, file => got.push(file))
  done(closed, 'cancel')
  assert.equal(await isHeld(closed), false)
  const left = opened(null), next = opened(null)
  assert.deepEqual([await isHeld(left), await isHeld(next)], [false, true])
  // One that was left behind does not take the open one with it.
  const first = opened(null), input = first.deref(), second = opened(null)
  input.acts.cancel()
  assert.equal(await isHeld(second), true)
  assert.deepEqual(got, ['big file'])
})

test('no other module makes a file input: a second way would be one that nothing holds', () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const makers = readdirSync(root, { recursive: true }).map(String)
    .filter(f => /\.jsx?$/.test(f) && !/\.test\./.test(f))
    .filter(f => /\.type\s*=\s*['"]file['"]|type=["'{]+file|'type',\s*'file'/.test(readFileSync(join(root, f), 'utf8')))
  assert.deepEqual(makers.map(f => relative('.', f)), ['service/BrowserFilePick.js'])
})
