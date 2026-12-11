/**
 * TransferRoundTrip.test.js — a robot's transfers (ADR-178 S2) survive every
 * format they ride: Layout DSL (refs) → scene (ids) → Layout DSL (refs), the
 * document writer, and the three schemas — whose task enums are pinned to the
 * domain's one vocabulary (`TRANSFER_TASKS`).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'

import { compileLayout } from './LayoutCompiler.js'
import { decompileLayout } from './LayoutDecompiler.js'
import { validateLayoutDsl } from './LayoutValidator.js'
import { setEntityTransfers } from '../context/DocBuilder.js'
import { TRANSFER_TASKS } from '../domain/transfer.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))

const TRANSFERS = [
  { from: 'container_a', to: 'container_b', task: 'palletize' },
  { from: 'container_b', to: 'workbench' },              // task undeclared
  { from: 'ghost', to: 'container_b', task: 'depalletize' }, // an end nothing names: broken, kept
]

function layoutWithTransfers() {
  const dsl = readJson('examples/factory_layout.json')
  dsl.entities.find(e => e.ref === 'robot_base').transfers = TRANSFERS.map(t => ({ ...t }))
  return dsl
}

test('layout → scene: refs become scene ids; an unresolved ref is kept, so the transfer stays broken', () => {
  const { objects } = compileLayout(layoutWithTransfers())
  const byName = new Map(objects.map(o => [o.name, o]))
  const base = objects.find(o => o.robotRole === 'base')
  const idOf = ref => objects.find(o => o.id && readJson('examples/factory_layout.json').entities
    .find(e => e.ref === ref)?.name === o.name)?.id
  assert.equal(base.transfers.length, 3)
  assert.equal(base.transfers[0].from, idOf('container_a'))
  assert.equal(base.transfers[0].to, idOf('container_b'))
  assert.equal(base.transfers[0].task, 'palletize')
  assert.equal(base.transfers[2].from, 'ghost')
  assert.ok(!byName.has('ghost'))
})

test('scene → layout: ids map back to refs; the round trip is a fixpoint', () => {
  const scene1 = compileLayout(layoutWithTransfers())
  const { dsl } = decompileLayout(scene1)
  const base = dsl.entities.find(e => e.robotRole === 'base')
  assert.deepEqual(base.transfers, TRANSFERS)
  assert.deepEqual(compileLayout(dsl), scene1)
  assert.equal(validateLayoutDsl(dsl).valid, true, validateLayoutDsl(dsl).errors.join('\n'))
})

test('a robot with no transfer writes no key (absent = none declared)', () => {
  const { dsl } = decompileLayout(compileLayout(readJson('examples/factory_layout.json')))
  assert.equal('transfers' in dsl.entities.find(e => e.robotRole === 'base'), false)
})

test('the layout schema accepts transfers and refuses a malformed one', () => {
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(readJson('schema/layout-1.1.schema.json'))
  assert.equal(validate(layoutWithTransfers()), true, JSON.stringify(validate.errors, null, 2))
  for (const bad of [
    [{ from: 'container_a' }],                                   // no `to`
    [{ from: 'container_a', to: 'container_b', task: 'stack' }],  // unknown task
    [{ from: 'container_a', to: 'container_b', pick: 'x' }],      // pick is not a field
  ]) {
    const dsl = readJson('examples/factory_layout.json')
    dsl.entities.find(e => e.ref === 'robot_base').transfers = bad
    assert.equal(validate(dsl), false, JSON.stringify(bad))
  }
})

test('the three schemas\' task words are the domain\'s one vocabulary', () => {
  const taskEnum = (s) => {
    const found = []
    JSON.stringify(s, (k, v) => {
      if (k === 'transfers') found.push(v.items.properties.task.enum)
      return v
    })
    return found
  }
  for (const file of ['schema/layout-1.1.schema.json', 'schema/scene-1.4.schema.json', 'schema/context-0.7.schema.json']) {
    const enums = taskEnum(readJson(file))
    assert.equal(enums.length, 1, `${file}: exactly one transfers declaration`)
    assert.deepEqual([...enums[0]].sort(), [...TRANSFER_TASKS].sort(), file)
  }
})

test('document writer: sets, normalizes and clears the transfers; refuses a malformed list', () => {
  const doc = { specification: { layout: readJson('examples/factory_layout.json') } }
  const set = setEntityTransfers(doc, 'robot_base', [{ from: 'container_a', to: 'container_b', task: null }])
  const base = set.specification.layout.entities.find(e => e.ref === 'robot_base')
  assert.deepEqual(base.transfers, [{ from: 'container_a', to: 'container_b' }])
  assert.equal('transfers' in doc.specification.layout.entities.find(e => e.ref === 'robot_base'), false, 'input untouched')
  const cleared = setEntityTransfers(set, 'robot_base', [])
  assert.equal('transfers' in cleared.specification.layout.entities.find(e => e.ref === 'robot_base'), false)
  assert.throws(() => setEntityTransfers(doc, 'robot_base', [{ from: 'a', to: 'a' }]), /the same/)
})
