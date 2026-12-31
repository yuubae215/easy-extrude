/** ADR-220 — the corners, edges and faces of an imported shape are read back from its triangles. Read by the real STEP reader. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { Vector3 } from 'three'
import { mergedMesh, readStep } from './stepImport.js'
import { meshElements, revivedElements } from './meshElements.js'
import { ImportedMesh } from './ImportedMesh.js'
import { MEASURE_KIND, READING, SIZE, pointOf, readMeasurement } from './measurement.js'

const require = createRequire(import.meta.url)
const occt = await require('occt-import-js')({ print: () => {}, printErr: () => {} })
const bytes = (url) => new Uint8Array(readFileSync(url))
const bracket = () => readStep(occt, bytes(new URL('../../fixtures/step/bracket-mm.step', import.meta.url))).mesh
/** The reader's own samples: made by CAD programs, with holes, shafts and rounded corners. */
const sample = (name) => bytes(require.resolve(`occt-import-js/test/testfiles/${name}`))

const kindOf = (e) => e.straight ? 'line' : !e.round ? 'curve' : `${e.round.full ? '⌀' : 'R'}${(e.round.radius * (e.round.full ? 2 : 1)).toFixed(3)}`
const tally = (list) => list.reduce((sum, k) => ({ ...sum, [k]: (sum[k] ?? 0) + 1 }), {})

/** A closed prism whose sides have vertices of their own, as the reader gives them. `round`: the sides are one face. */
function prism(n, radius, { round = false } = {}) {
  const positions = [], indices = []
  const at = (i, z) => [radius * Math.cos(2 * Math.PI * i / n), radius * Math.sin(2 * Math.PI * i / n), z]
  const add = (...ps) => { const first = positions.length / 3; positions.push(...ps.flat()); return first }
  for (const z of [0, 10]) {
    const first = add(...Array.from({ length: n }, (_, i) => at(i, z)))
    for (let i = 1; i < n - 1; i++) indices.push(first, first + i, first + i + 1)
  }
  const wall = round ? add(...Array.from({ length: n + 1 }, (_, i) => [at(i % n, 0), at(i % n, 10)]).flat()) : 0
  for (let i = 0; i < n; i++) {
    const a = round ? wall + 2 * i : add(at(i, 0), at(i, 10), at(i + 1, 0), at(i + 1, 10))
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
  return meshElements(positions, indices)
}

test('a bracket has the corners, edges and faces of its drawing', () => {
  const { positions, indices } = bracket()
  const { vertices, edges, faces, faceOfTriangle } = meshElements(positions, indices)
  assert.deepEqual([vertices.length, edges.length, faces.length], [14, 21, 9])
  assert.equal(vertices.length - edges.length + faces.length, 2, 'Euler: nothing is missing and nothing is told twice')
  assert.ok(edges.every(e => e.straight) && faces.every(f => f.corners))
  assert.equal(faceOfTriangle.length, indices.length / 3)
})

test('the faces are those of the CAD model, and a hole is one circle even when its wall is two halves', () => {
  for (const [name, round] of [
    ['cax-if/as1-oc-214.stp', { '⌀10.000': 58, '⌀15.000': 12 }],
    ['cax-if/dm1-oc-214.stp', { '⌀10.000': 20, '⌀15.000': 6 }],
    ['rounded-cube/rounded-cube.step', { 'R5.000': 2 }],
  ]) {
    const { meshes } = occt.ReadStepFile(sample(name), { linearUnit: 'millimeter' })
    const { positions, indices } = mergedMesh(meshes)
    const { edges, faces } = meshElements(positions, indices)
    assert.equal(faces.length, meshes.reduce((n, m) => n + m.brep_faces.length, 0), name)
    const { line, ...others } = tally(edges.map(kindOf))
    assert.ok(line > 0)
    assert.deepEqual(others, round, name)
  }
})

/** Changing this breaks the measurements saved on imported shapes: they name an element by its place. */
const ORDER = [[[0,25,10],[0,40,10]],[[60,0,0],[0,0,0]]]

test('the same triangles give the same order, which is what a saved measurement names', () => {
  const { positions, indices } = bracket()
  const told = () => JSON.stringify(meshElements(new Float32Array(positions), new Uint32Array(indices)).edges.map(e => e.points))
  assert.equal(told(), told())
  const [first, last] = [0, 20].map(i => meshElements(positions, indices).edges[i].points.map(p => p.toArray().map(c => Math.round(c * 100) / 100)))
  assert.deepEqual([first, last], ORDER)
})

test('a prism with many sides is not round; a cylinder is, and its seam is no edge', () => {
  for (const n of [4, 6, 8, 12]) {
    const { edges, faces, vertices } = prism(n, 20)
    assert.deepEqual([tally(edges.map(kindOf)), faces.length, vertices.length], [{ line: 3 * n }, n + 2, 2 * n], `${n} sides`)
  }
  const { edges, faces } = prism(24, 20, { round: true })
  assert.deepEqual(tally(edges.map(kindOf)), { '⌀40.000': 2 })
  assert.deepEqual(faces.map(f => !!f.corners), [true, true, false])
})

test('a measurement on an imported shape reads the size of an edge and the gap of two faces, and follows a move', () => {
  const { positions, indices } = mergedMesh(occt.ReadStepFile(sample('cax-if/dm1-oc-214.stp'), { linearUnit: 'millimeter' }).meshes)
  const shape = new ImportedMesh('part', 'part', null)
  const low = new Vector3(Infinity, Infinity, Infinity)
  for (let i = 0; i < positions.length; i += 3) low.min(new Vector3(...positions.slice(i, i + 3)))
  shape.initCorners([low, low.clone().addScalar(1)])
  shape.setMesh(positions, indices)
  const objectOf = (id) => id === 'part' ? shape : null
  const ref = (type, index) => ({ objectId: 'part', type, index })
  const read = (measures) => readMeasurement({ measures, p1: new Vector3(), p2: new Vector3() }, objectOf)

  const holes = shape.elements.edges.flatMap((e, i) => e.round?.full && Math.abs(e.round.radius - 5) < 1e-3 ? [i] : [])
  const size = read({ kind: MEASURE_KIND.EDGE_LENGTH, edge: ref('edge', holes[0]) })
  assert.deepEqual([size.state, size.size, size.value.toFixed(3)], [READING.VALUE, SIZE.DIAMETER, '10.000'])
  assert.ok(Math.abs(size.p1.distanceTo(size.p2) - 10) < 1e-3, 'the line that is drawn goes right across')

  const centre = pointOf(ref('edge', holes[0]), objectOf)
  const gapOf = () => {
    for (const [i, a] of shape.elements.faces.entries()) for (const [j, b] of shape.elements.faces.entries()) {
      if (j <= i || !a.corners || !b.corners) continue
      const r = read({ kind: MEASURE_KIND.FACE_GAP, from: ref('face', i), to: ref('face', j) })
      if (r.state === READING.VALUE && r.value > 1 && !r.reach) return r
    }
  }
  const before = gapOf()
  shape.move(shape.corners.map(c => c.clone()), new Vector3(10, 20, 30))
  const after = gapOf()
  assert.ok(Math.abs(before.value - after.value) < 1e-9)
  assert.ok(after.p1.clone().sub(before.p1).distanceTo(new Vector3(10, 20, 30)) < 1e-6)
  assert.ok(pointOf(ref('edge', holes[0]), objectOf).sub(centre).distanceTo(new Vector3(10, 20, 30)) < 1e-9)

  const curved = shape.elements.faces.findIndex(f => !f.corners)
  assert.equal(read({ kind: MEASURE_KIND.FACE_GAP, from: ref('face', curved), to: ref('face', curved) }).state, READING.GONE)
  assert.equal(read({ kind: MEASURE_KIND.EDGE_LENGTH, edge: ref('edge', 9999) }).state, READING.GONE)
})

test('where two halves of a round wall meet is no corner: it is told apart, and the order stays', () => {
  const { positions, indices } = mergedMesh(occt.ReadStepFile(sample('cax-if/dm1-oc-214.stp'), { linearUnit: 'millimeter' }).meshes)
  const { vertices, seamEnds, edges } = meshElements(positions, indices)
  const circles = edges.flatMap(e => e.round?.full ? [e.round] : [])
  const onCircle = (p) => circles.some(c => Math.abs(p.distanceTo(c.center) - c.radius) < 2e-3)
  assert.equal(vertices.length, 82, 'none is taken out of the list a saved measurement counts in')
  assert.equal(seamEnds.size, 46)
  for (const i of seamEnds) assert.ok(onCircle(vertices[i]))
  assert.equal(meshElements(bracket().positions, bracket().indices).seamEnds.size, 0)
})

test('what a worker read is the same after the trip, and an old reading is not taken over (#624)', () => {
  const { positions, indices } = bracket()
  const read = meshElements(positions, indices)
  const back = revivedElements(structuredClone(read))
  assert.deepEqual(back, read)
  const shape = new ImportedMesh('a', 'a', null)
  shape.setMesh(positions, indices)
  const asked = shape.unreadMesh
  shape.elementsOnTheWay = true
  shape.adoptElements(asked, back)
  assert.equal(shape.elementsOnTheWay, false)
  assert.equal(shape.elements, back)
  assert.equal(shape.unreadMesh, null)
  shape.setMesh(positions, indices)
  shape.adoptElements(asked, back)
  assert.notEqual(shape.elements, back)
})
