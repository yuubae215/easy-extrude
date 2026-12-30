import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FIELDS, GENERATED, fieldsOf, typesOf } from '../../scripts/gen-types.mjs'

/** The types the code is checked against say what the schemas say (ADR-245). */
for (const [schema, out] of Object.entries(GENERATED)) {
  test(`${out} is made from ${schema}`, async () => {
    assert.equal(readFileSync(new URL(`../../${out}`, import.meta.url), 'utf8'), await typesOf(schema), 'the schema has changed — run `pnpm gen:types`')
  })
}

test(`${FIELDS.out} is made from ${FIELDS.schema}`, () => {
  assert.equal(readFileSync(new URL(`../../${FIELDS.out}`, import.meta.url), 'utf8'), fieldsOf(FIELDS.schema), 'the schema has changed — run `pnpm gen:types`')
})
