/** The examples keep to the schemas, and what must not pass does not. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'

const root = new URL('../', import.meta.url)
const read = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const names = dir => readdirSync(new URL(dir, root)).filter(f => f.endsWith('.json'))

const { contractVersion } = read('contract-version.json')
const ajv = new Ajv2020({ strict: true, strictRequired: false, allErrors: true, formats: { uri: true } })
const schemas = Object.fromEntries(names('schema').map(f => [f.replace('.schema.json', ''), read(`schema/${f}`)]))
const validate = Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, ajv.compile(schema)]))
const schemaOf = example => (example.startsWith('answer') ? 'answer' : example.replace('.json', ''))

test('every example keeps to its schema, and every schema has one', () => {
  for (const f of names('examples')) {
    const ok = validate[schemaOf(f)]?.(read(`examples/${f}`))
    assert.ok(ok, `${f}: ${JSON.stringify(validate[schemaOf(f)]?.errors)}`)
  }
  assert.deepEqual([...new Set(names('examples').map(schemaOf))].sort(), Object.keys(schemas).sort())
})

test('the version stands in one place', () => {
  for (const [name, schema] of Object.entries(schemas)) assert.equal(schema.properties.contractVersion.const, contractVersion, name)
})

test('an answer without who, how, or what it left out is none', () => {
  const pass = read('examples/answer-pass.json')
  for (const key of ['by', 'method', 'numbers', 'assumes', 'leavesOut', 'status']) {
    const { [key]: _, ...rest } = pass
    assert.equal(validate.answer(rest), false, key)
  }
})

test('blocked says why and gives no numbers; an answer gives no reason for not being one', () => {
  const { reason, ...silent } = read('examples/answer-blocked.json')
  assert.equal(validate.answer(silent), false)
  assert.equal(validate.answer({ ...silent, reason, numbers: read('examples/answer-pass.json').numbers }), false)
  assert.equal(validate.answer({ ...read('examples/answer-pass.json'), reason }), false)
})

test('a solid of no size, or without a place, cannot be asked about', () => {
  const question = read('examples/pose-is-clear-question.json')
  const withFirst = change => ({ ...question, moving: [{ ...question.moving[0], ...change }] })
  assert.equal(validate['pose-is-clear-question'](withFirst({ shape: { kind: 'cylinder', radius: 0, length: 1 } })), false)
  assert.equal(validate['pose-is-clear-question'](withFirst({ position: undefined })), false)
  assert.equal(validate['pose-is-clear-question'](withFirst({ shape: { kind: 'ball', radius: 1 } })), false)
})
