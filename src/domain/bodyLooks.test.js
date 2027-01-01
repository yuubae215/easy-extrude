/** ADR-264 — a look is a picture over the box that is judged: it never says more room is taken, and a wrong size is never stretched. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { Box3, Triangle, Vector3 } from 'three'
import { BODY_LOOKS, lookFits } from './bodyLooks.js'
import { readLook } from '../view/bodyLook.js'
import { repoPath } from '../census/sources.js'
import { openCell } from '../../mcp/cell.js'
import { layoutForChecks } from '../context/LayoutReferences.js'

const fileOf = (name) => repoPath(`public/looks/${name}.glb`)
const shapeOf = (name) => { const b = readFileSync(fileOf(name)); return readLook(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
const example = (name) => JSON.parse(readFileSync(repoPath(`examples/${name}.json`), 'utf8'))
/** Every example that names a look, found in the files. */
const dressedExamples = readdirSync(repoPath('examples')).filter(f => /_context\.json$/.test(f)).map(f => f.replace(/\.json$/, ''))
  .filter(name => JSON.stringify(example(name)).includes('"look":'))

test('there is a file for every look and a look for every file, and none is heavy', () => {
  assert.deepEqual(readdirSync(repoPath('public/looks')).sort(), Object.keys(BODY_LOOKS).map(n => `${n}.glb`).sort())
  for (const name of Object.keys(BODY_LOOKS)) assert.ok(statSync(fileOf(name)).size < 200_000, name)
})

for (const [name, { size, inner }] of Object.entries(BODY_LOOKS)) {
  test(`${name}: it stays inside the box, reaches each of its sides, and has shades but no colour`, () => {
    const shape = shapeOf(name)
    shape.computeBoundingBox()
    const { min, max } = shape.boundingBox
    for (const [got, side] of [[min.x, -size.x / 2], [max.x, size.x / 2], [min.y, -size.y / 2], [max.y, size.y / 2], [min.z, 0], [max.z, size.z]]) {
      assert.ok(Math.abs(got - side) < 0.1, `${got} is not at ${side}`)
      assert.ok(Math.abs(got) <= Math.abs(side) + 1e-3, `${got} is outside ${side}`)
    }
    const { color } = shape.attributes
    for (let i = 0; i < color.count; i++) assert.ok(color.getX(i) === color.getY(i) && color.getY(i) === color.getZ(i), 'colour says a state (ADR-100)')
  })

  if (inner) test(`${name}: nothing of it is in the cavity`, () => {
    const { attributes: { position: p }, index } = shapeOf(name), t = new Triangle(), gap = 0.01, floor = size.z - inner.z
    const cavity = new Box3(new Vector3(-inner.x / 2 + gap, -inner.y / 2 + gap, floor + gap), new Vector3(inner.x / 2 - gap, inner.y / 2 - gap, size.z + 100))
    for (let i = 0; i < index.count; i += 3) {
      t.setFromAttributeAndIndices(p, index.getX(i), index.getX(i + 1), index.getX(i + 2))
      assert.equal(cavity.intersectsTriangle(t), false, JSON.stringify(t))
    }
  })
}

test('a box of another size, another cavity or an unknown look is drawn as the box', () => {
  const { size, inner } = BODY_LOOKS.tray
  assert.equal(lookFits('tray', size, inner), true)
  assert.equal(lookFits('tray', { ...size, x: size.x + 1 }, inner), false)
  assert.equal(lookFits('tray', size, { ...inner, z: inner.z - 5 }), false)
  assert.equal(lookFits('tray', size, null), false)
  assert.equal(lookFits('bench', BODY_LOOKS.bench.size, inner), false)
  for (const name of [null, 'constructor', 'from_a_newer_version']) assert.equal(lookFits(name, size, inner), false)
})

test('the two cell templates are dressed', () => assert.deepEqual([...dressedExamples].sort(), ['cell_suction_context', 'cell_together_context']))

for (const name of dressedExamples) test(`${name}: every look it names is drawn, and no answer hangs on one`, async () => {
  const doc = example(name), solids = layoutForChecks(doc).entities.filter(e => e.type === 'Solid')
  const dressed = solids.filter(e => e.look)
  assert.deepEqual(dressed.map(e => e.ref), ['robot_pedestal', 'bench', 'tray', 'conveyor', 'guide_left', 'guide_right'])
  for (const e of dressed) assert.ok(lookFits(e.look, e.dimensions, e.innerDimensions), e.ref)
  const bare = JSON.parse(JSON.stringify(doc), (key, value) => (key === 'look' ? undefined : value))
  assert.deepEqual((await openCell(doc)).answer({}), (await openCell(bare)).answer({}))
})
