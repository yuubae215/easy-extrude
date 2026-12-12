/**
 * FlowNodeRoundTrip.test.js — a Solid's node declaration (ADR-181 S1) survives
 * every format it rides: Layout DSL → scene → Layout DSL, the document writer,
 * and the three schemas — whose word lists are pinned to the domain's one
 * vocabulary (`FLOW_NODE_KINDS` / `FLOW_NODE_ARRANGEMENTS`).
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
import { setEntityFlowNode } from '../context/DocBuilder.js'
import { FLOW_NODE_KINDS, FLOW_NODE_ARRANGEMENTS } from '../domain/flowNode.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))

// One of each "nothing": a full declaration, a node with nothing declared,
// and a Solid that is not a node at all.
function layoutWithNodes() {
  const dsl = readJson('examples/factory_layout.json')
  dsl.entities.find(e => e.ref === 'container_a').flowNode = { kind: 'container', arrangement: 'bulk', moving: false }
  dsl.entities.find(e => e.ref === 'container_b').flowNode = {}
  return dsl
}

test('layout → scene → layout: the declaration rides as declared, and the round trip is a fixpoint', () => {
  const scene1 = compileLayout(layoutWithNodes())
  const byName = (dsl, ref) => dsl.entities.find(e => e.ref === ref)
  const named = (name) => scene1.objects.find(o => o.type === 'Solid' && o.name === byName(readJson('examples/factory_layout.json'), name).name)
  assert.deepEqual(named('container_a').flowNode, { kind: 'container', arrangement: 'bulk', moving: false })
  assert.deepEqual(named('container_b').flowNode, {})
  assert.equal('flowNode' in named('workbench'), false, 'not a node: no key, never a default')

  const { dsl } = decompileLayout(scene1)
  assert.deepEqual(byName(dsl, 'container_a').flowNode, { kind: 'container', arrangement: 'bulk', moving: false })
  assert.deepEqual(byName(dsl, 'container_b').flowNode, {})
  assert.equal('flowNode' in byName(dsl, 'workbench'), false)
  assert.deepEqual(compileLayout(dsl), scene1)
  assert.equal(validateLayoutDsl(dsl).valid, true, validateLayoutDsl(dsl).errors.join('\n'))
})

test('the validator refuses an unknown word and a node that is not a Solid, with the reason', () => {
  const dsl = readJson('examples/factory_layout.json')
  dsl.entities.find(e => e.ref === 'container_a').flowNode = { kind: 'shelf' }
  dsl.entities.find(e => e.ref === 'robot_tcp').flowNode = { kind: 'pallet' }
  const { valid, errors } = validateLayoutDsl(dsl)
  assert.equal(valid, false)
  assert.ok(errors.some(e => /"shelf" is not a node kind/.test(e)), errors.join('\n'))
  assert.ok(errors.some(e => /robot_tcp.*only a Solid/.test(e)), errors.join('\n'))
})

test('the layout schema accepts the declaration and refuses a malformed one', () => {
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(readJson('schema/layout-1.1.schema.json'))
  assert.equal(validate(layoutWithNodes()), true, JSON.stringify(validate.errors, null, 2))
  for (const bad of [{ kind: 'shelf' }, { arrangement: 'random' }, { moving: 'yes' }, { task: 'palletize' }]) {
    const dsl = readJson('examples/factory_layout.json')
    dsl.entities.find(e => e.ref === 'container_a').flowNode = bad
    assert.equal(validate(dsl), false, JSON.stringify(bad))
  }
})

test('the three schemas\' node words are the domain\'s one vocabulary', () => {
  for (const file of ['schema/layout-1.1.schema.json', 'schema/scene-1.4.schema.json', 'schema/context-0.7.schema.json']) {
    const found = []
    JSON.stringify(readJson(file), (k, v) => {
      if (k === 'flowNode') found.push(v.properties)
      return v
    })
    assert.equal(found.length, 1, `${file}: exactly one flowNode declaration`)
    assert.deepEqual([...found[0].kind.enum].sort(), [...FLOW_NODE_KINDS].sort(), file)
    assert.deepEqual([...found[0].arrangement.enum].sort(), [...FLOW_NODE_ARRANGEMENTS].sort(), file)
    assert.equal(found[0].moving.type, 'boolean', file)
  }
})

test('document writer: sets, normalizes and clears; touches only a Solid; refuses an unknown word', () => {
  const doc = { specification: { layout: readJson('examples/factory_layout.json') } }
  const set = setEntityFlowNode(doc, 'container_a', { kind: 'pallet', arrangement: null })
  const a = set.specification.layout.entities.find(e => e.ref === 'container_a')
  assert.deepEqual(a.flowNode, { kind: 'pallet' })
  assert.equal('flowNode' in doc.specification.layout.entities.find(e => e.ref === 'container_a'), false, 'input untouched')
  const cleared = setEntityFlowNode(set, 'container_a', null)
  assert.equal('flowNode' in cleared.specification.layout.entities.find(e => e.ref === 'container_a'), false)
  const onFrame = setEntityFlowNode(doc, 'robot_tcp', { kind: 'pallet' })
  assert.equal('flowNode' in onFrame.specification.layout.entities.find(e => e.ref === 'robot_tcp'), false)
  assert.throws(() => setEntityFlowNode(doc, 'container_a', { kind: 'shelf' }), /not a node kind/)
})
