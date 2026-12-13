/**
 * TransferRoundTrip.test.js — a robot's transfers (ADR-178 S2) survive every
 * format they ride: Layout DSL (refs) → scene (ids) → Layout DSL (refs), the
 * document writer, and the three schemas — whose step words are pinned to the
 * domain's one vocabulary (`TRANSFER_STEPS`). Since ADR-181 S4 a `task` field
 * is refused everywhere a transfer is read, with what to declare instead.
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
import { TRANSFER_STEPS } from '../domain/transfer.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))

const TRANSFERS = [
  { from: 'container_a', to: 'container_b' },            // steps undeclared
  { from: 'container_b', to: 'workbench', steps: [] },   // nothing between (ADR-181 S2)
  { from: 'workbench', to: 'container_a', steps: [{ kind: 'inspect' }, { kind: 'process' }, { kind: 'inspect' }] },
  { from: 'ghost', to: 'container_b', steps: [] },      // an end nothing names: broken, kept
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
  assert.equal(base.transfers.length, 4)
  assert.equal(base.transfers[0].from, idOf('container_a'))
  assert.equal(base.transfers[0].to, idOf('container_b'))
  assert.equal('steps' in base.transfers[0], false)
  assert.deepEqual(base.transfers[2].steps.map(s => s.kind), ['inspect', 'process', 'inspect'])
  assert.equal(base.transfers[3].from, 'ghost')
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
    [{ from: 'container_a', to: 'container_b', task: 'palletize' }],  // retired (ADR-181 S4)
    [{ from: 'container_a', to: 'container_b', pick: 'x' }],      // pick is not a field
    [{ from: 'container_a', to: 'container_b', steps: [{ kind: 'weld' }] }],  // unknown step
    [{ from: 'container_a', to: 'container_b', steps: ['inspect'] }],          // a step is { kind }
  ]) {
    const dsl = readJson('examples/factory_layout.json')
    dsl.entities.find(e => e.ref === 'robot_base').transfers = bad
    assert.equal(validate(dsl), false, JSON.stringify(bad))
  }
})

test('ADR-181 S4 Q1 (a): a transfer with a "task" is refused on the ways in — schemas, validator, document writer (the scene writers share `normalizeTransfers`)', () => {
  for (const file of ['schema/layout-1.1.schema.json', 'schema/scene-1.4.schema.json', 'schema/context-0.7.schema.json']) {
    const found = []
    JSON.stringify(readJson(file), (k, v) => { if (k === 'transfers') found.push(v.items); return v })
    assert.equal(found.length, 1, file)
    assert.equal('task' in found[0].properties, false, `${file}: task is retired`)
    assert.equal(found[0].additionalProperties, false, `${file}: an unknown field is refused, so a task is`)
  }
  const dsl = readJson('examples/factory_layout.json')
  dsl.entities.find(e => e.ref === 'robot_base').transfers = [{ from: 'container_a', to: 'container_b', task: 'palletize' }]
  const v = validateLayoutDsl(dsl)
  assert.equal(v.valid, false)
  assert.match(v.errors.join('\n'), /"task" is retired \(ADR-181 S4\).*for palletize, declare flowNode on the from node as conveyor or fixture \(arranged\)/)
  const doc = { specification: { layout: readJson('examples/factory_layout.json') } }
  assert.throws(() => setEntityTransfers(doc, 'robot_base', [{ from: 'container_a', to: 'container_b', task: 'palletize' }]), /"task" is retired/)
})

test('the shipped palletizing example declares its nodes and its steps — no task (ADR-181 S4)', () => {
  const dsl = readJson('examples/layout_palletizing.json')
  assert.equal(validateLayoutDsl(dsl).valid, true, validateLayoutDsl(dsl).errors.join('\n'))
  const byRef = new Map(dsl.entities.map(e => [e.ref, e]))
  assert.deepEqual(byRef.get('robot_base').transfers, [{ from: 'infeed_conveyor', to: 'pallet', steps: [] }])
  assert.deepEqual(byRef.get('infeed_conveyor').flowNode, { kind: 'conveyor', arrangement: 'arranged', moving: false })
  assert.deepEqual(byRef.get('pallet').flowNode, { kind: 'pallet', arrangement: 'stacked', moving: false })
  const { dsl: back } = decompileLayout(compileLayout(dsl))
  assert.deepEqual(back.entities.find(e => e.ref === 'robot_base').transfers, byRef.get('robot_base').transfers)
})

test('document writer: sets, normalizes and clears the transfers; refuses a malformed list', () => {
  const doc = { specification: { layout: readJson('examples/factory_layout.json') } }
  const set = setEntityTransfers(doc, 'robot_base', [{ from: 'container_a', to: 'container_b', steps: null }])
  const base = set.specification.layout.entities.find(e => e.ref === 'robot_base')
  assert.deepEqual(base.transfers, [{ from: 'container_a', to: 'container_b' }])
  assert.equal('transfers' in doc.specification.layout.entities.find(e => e.ref === 'robot_base'), false, 'input untouched')
  const cleared = setEntityTransfers(set, 'robot_base', [])
  assert.equal('transfers' in cleared.specification.layout.entities.find(e => e.ref === 'robot_base'), false)
  assert.throws(() => setEntityTransfers(doc, 'robot_base', [{ from: 'a', to: 'a' }]), /the same/)
})

test('the three schemas\' step words are the domain\'s one vocabulary (ADR-181 S2)', () => {
  for (const file of ['schema/layout-1.1.schema.json', 'schema/scene-1.4.schema.json', 'schema/context-0.7.schema.json']) {
    const found = []
    JSON.stringify(readJson(file), (k, v) => {
      if (k === 'transfers') found.push(v.items.properties.steps.items.properties.kind.enum)
      return v
    })
    assert.equal(found.length, 1, file)
    assert.deepEqual([...found[0]].sort(), [...TRANSFER_STEPS].sort(), file)
  }
})

test('document writer keeps the steps, in order, and [] as declared', () => {
  const doc = { specification: { layout: readJson('examples/factory_layout.json') } }
  const set = setEntityTransfers(doc, 'robot_base', [
    { from: 'container_a', to: 'container_b', steps: [{ kind: 'process' }, { kind: 'inspect' }] },
    { from: 'container_b', to: 'workbench', steps: [] },
  ])
  const base = set.specification.layout.entities.find(e => e.ref === 'robot_base')
  assert.deepEqual(base.transfers[0].steps, [{ kind: 'process' }, { kind: 'inspect' }])
  assert.deepEqual(base.transfers[1].steps, [])
})
