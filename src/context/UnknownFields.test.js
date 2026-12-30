/**
 * A name in a requirements file that the app does not know is said, with where it is.
 *
 * What this does not see: whether the person is told on the screen — `e2e/old-files.spec.js`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { notReadWhole, unknownFields } from './UnknownFields.js'

const examples = new URL('../../examples/', import.meta.url)
const read = f => JSON.parse(readFileSync(new URL(f, examples), 'utf8'))

test('the examples hold no unknown name', () => {
  for (const f of readdirSync(examples).filter(f => f.includes('context'))) assert.deepEqual(unknownFields(read(f)), [], f)
})

test('a strange name is found at every depth, and named by the `ref` it is under', () => {
  const doc = read('cell_together_context.json')
  const camera = doc.specification.layout.entities.find(e => e.camera), check = doc.acceptance.find(a => a.predicate.kind)
  doc.futureThing = [1]
  doc.requirements[0].wieght = 2
  camera.camera.zoom = 3
  check.predicate.meterColor = '#f00'
  assert.deepEqual(unknownFields(doc).sort(), [
    `acceptance.${check.ref}.predicate.meterColor`, 'futureThing', `requirements.${doc.requirements[0].ref}.wieght`,
    `specification.layout.entities.${camera.ref}.camera.zoom`].sort())
})

test('a place whose names are the writer\'s own is not asked', () => {
  assert.deepEqual(unknownFields({ version: 'context/0.7', meta: { baseline: { anything: 1 } }, given: [{ ref: 'g', attrs: { my_word: 3 } }] }), [])
})

test('an inherited name of an object is no known name', () => {
  assert.deepEqual(unknownFields(JSON.parse('{"version":"context/0.7","constructor":1}')), ['constructor'])
})

test('what is told: nothing for a file read whole; at most three names, and how many things are not shown', () => {
  assert.equal(notReadWhole({ unknown: [], skipped: 0 }), null)
  assert.match(notReadWhole({ unknown: ['a', 'b', 'c', 'd', 'e'] }), /does not know: a, b, c and 2 more\. /)
  assert.match(notReadWhole({ skipped: 1 }), /— 1 thing that could not be shown\. /)
})
