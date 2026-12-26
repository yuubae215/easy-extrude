/** ADR-213 — what a measurement reads, and that it survives the scene file. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import Ajv2020 from 'ajv/dist/2020.js'
import { Solid } from './Solid.js'
import { MeasureLine } from './MeasureLine.js'
import { Vertex } from '../graph/Vertex.js'
import { Edge } from '../graph/Edge.js'
import { MEASURE_KIND, PARALLEL_TOLERANCE_DEG, READING, faceGap, measuresFromDto, readMeasurement } from './measurement.js'
import { SceneModel } from '../model/SceneModel.js'
import { serializeScene } from '../service/SceneSerializer.js'
import { exportScene } from '../service/SceneExporter.js'
import { parseImportJson } from '../service/SceneImporter.js'
import { QUOTIENT_TABLE, canonicalKeyIn } from '../context/SynonymQuotient.js'
import { axisDifferenceText, readingText } from '../view/MeasureWords.js'

// FACES order: 0 +X, 1 -X, 2 top, 3 bottom, 4 +Y, 5 -Y.
const TOP = 2, BOTTOM = 3
const near = (actual, expected, eps = 1e-6) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not ${expected}`)

/** A box by its centre and size. */
function box(id, [cx, cy, cz], [sx, sy, sz]) {
  const corners = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
    .map(([x, y, z], i) => new Vertex(`${id}_v${i}`, new Vector3(cx + x * sx / 2, cy + y * sy / 2, cz + z * sz / 2)))
  return new Solid(id, id, corners, { getGeometryBuffers: () => null })
}
const turn = (solid, axis, deg) =>
  solid.restorePose(solid._position, new Quaternion().setFromAxisAngle(new Vector3(...axis).normalize(), deg * Math.PI / 180).multiply(solid.orientation))
const shift = (solid, ...d) => solid.restorePose(solid._position.clone().add(new Vector3(...d)), solid.orientation.clone())

const face = (objectId, index) => ({ objectId, type: 'face', index })
const line = (measures, p1 = [0, 0, 0], p2 = [3, 4, 0]) => {
  const v = [p1, p2].map((p, i) => new Vertex(`m_v${i}`, new Vector3(...p)))
  return new MeasureLine('m', 'Measure', v, [new Edge('m_e0', ...v)], {}, measures)
}
function scene(...objects) {
  const model = new SceneModel()
  for (const o of objects) model.addObject(o)
  return model
}
const read = (model, m) => readMeasurement(m, id => model.getObject(id))

/** A stand and a box 35 mm above it, 120 mm to the side: they face each other over part of their width. */
const stand = () => box('stand', [0, 0, 50], [150, 150, 100])
const above = () => box('box', [120, 0, 185], [200, 100, 100])
const GAP = { kind: MEASURE_KIND.FACE_GAP, from: face('stand', TOP), to: face('box', BOTTOM) }

test('the gap of two faces is square to them: sliding one sideways does not change it', () => {
  const b = above()
  const model = scene(stand(), b)
  const first = read(model, line(GAP))
  assert.equal(first.state, READING.VALUE)
  near(first.value, 35)
  // Drawn inside the strip where they face each other: x from 20 to 75.
  near(first.p1.x, 47.5); near(first.p2.x, 47.5); near(first.p1.z, 100); near(first.p2.z, 135)
  assert.equal(first.reach, null)

  shift(b, -40, 15, 0)
  near(read(model, line(GAP)).value, 35)
  shift(b, 0, 0, 20)   // a second move, read again: not one move behind
  near(read(model, line(GAP)).value, 55)
})

test('faces that do not lie across from each other still have a gap, and a line leads on to the other face', () => {
  const b = above(); shift(b, 400, 0, 0)
  const r = read(scene(stand(), b), line(GAP))
  near(r.value, 35)
  near(r.p1.x, 0)
  near(r.reach[0].x, 0); near(r.reach[1].x, 420); near(r.reach[1].z, 135)
})

test('picking the faces the other way round reads the same', () => {
  const model = scene(stand(), above())
  near(read(model, line({ ...GAP, from: GAP.to, to: GAP.from })).value, 35)
})

test('the same gap is read when both bodies are turned together, off every axis', () => {
  const turned = (s) => {
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.7)
    s.restorePose(s._position.clone().applyQuaternion(q), q)
    return s
  }
  near(read(scene(turned(stand()), turned(above())), line(GAP)).value, 35)
})

test('a turn past the tolerance leaves no number, and turning back brings it back', () => {
  const b = above()
  const model = scene(stand(), b)
  turn(b, [0, 1, 0], 3.2)
  const off = read(model, line(GAP))
  assert.equal(off.state, READING.NOT_PARALLEL)
  assert.equal(off.value, undefined)
  assert.equal(readingText(off), 'Not parallel (3.2°)')
  turn(b, [0, 1, 0], -3.2)
  near(read(model, line(GAP)).value, 35)
})

test('parallel ends at PARALLEL_TOLERANCE_DEG', () => {
  for (const [deg, state] of [[PARALLEL_TOLERANCE_DEG * 0.9, READING.VALUE], [PARALLEL_TOLERANCE_DEG * 1.1, READING.NOT_PARALLEL]]) {
    const b = above(); turn(b, [0, 1, 0], deg)
    assert.equal(read(scene(stand(), b), line(GAP)).state, state, `${deg}°`)
  }
})

test('a face pressed flat is parallel to nothing', () => {
  const flat = [0, 1, 2, 3].map(x => new Vector3(x, 0, 0))
  assert.equal(faceGap(flat, stand().faces[TOP].corners).state, READING.NOT_PARALLEL)
})

test('an edge keeps its length through a move and a turn', () => {
  const b = above()
  const m = line({ kind: MEASURE_KIND.EDGE_LENGTH, edge: { objectId: 'box', type: 'edge', index: 0 } })
  near(read(scene(b), m).value, 200)
  turn(b, [1, 1, 0], 33); shift(b, 5, 6, 7)
  const r = read(scene(b), m)
  near(r.value, 200)
  near(r.p1.distanceTo(b.vertices[0].position), 0)
})

test('when what was measured is deleted, a length and a gap say so; a distance stays where it was', () => {
  const empty = scene()
  assert.equal(readingText(read(empty, line(GAP))), 'Measured face was deleted')
  assert.equal(readingText(read(empty, line({ kind: MEASURE_KIND.EDGE_LENGTH, edge: { objectId: 'x', type: 'edge', index: 0 } }))), 'Measured edge was deleted')
  assert.equal(readingText(read(empty, line({ kind: MEASURE_KIND.DISTANCE, from: { objectId: 'x', type: 'vertex', index: 0 }, to: null }))), '5 mm')
})

test('a distance also says how far along each axis', () => {
  assert.equal(axisDifferenceText({ x: 10, y: 0, z: 5 }, { x: 0, y: 2.5, z: 5 }), 'X 10 · Y 2.5 · Z 0')
})

// ── The scene file ───────────────────────────────────────────────────────────

const KINDS = [
  GAP,
  { kind: MEASURE_KIND.EDGE_LENGTH, edge: { objectId: 'box', type: 'edge', index: 4 } },
  { kind: MEASURE_KIND.DISTANCE, from: { objectId: 'box', type: 'vertex', index: 6 }, to: null },
]
const schema = JSON.parse(readFileSync(new URL('../../schema/scene-1.5.schema.json', import.meta.url), 'utf8'))
const validate = new Ajv2020({ strict: false }).compile(schema)

test('every kind of measurement is written in the shape the server accepts', () => {
  for (const measures of KINDS) {
    const dto = { version: '1.5', ...serializeScene(scene(stand(), above(), line(measures))) }
    assert.equal(validate(dto), true, `${measures.kind}: ${JSON.stringify(validate.errors)}`)
  }
  const wrong = { version: '1.5', ...serializeScene(scene(line({ ...GAP, to: { objectId: 'box', type: 'edge', index: 0 } }))) }
  assert.equal(validate(wrong), false, 'a gap to an edge is refused')
})

test('the JSON export brings back what was measured, and it still follows', () => {
  for (const measures of KINDS) {
    const text = JSON.stringify(exportScene(scene(stand(), above(), line(measures)), () => null))
    const dto = parseImportJson(text).objects.find(o => o.type === 'MeasureLine')
    assert.deepEqual(measuresFromDto(dto), measures)
  }
})

test('the export writes no number where the measurement has no answer', () => {
  const b = above(); turn(b, [0, 1, 0], 10)
  const dto = exportScene(scene(stand(), b, line(GAP)), () => null).objects.find(o => o.type === 'MeasureLine')
  assert.equal(dto.distance, null)
})

test('a merge that renames the objects renames what is measured with them', () => {
  assert.deepEqual(measuresFromDto({ measures: GAP }, id => `imp_${id}`),
    { ...GAP, from: face('imp_stand', TOP), to: face('imp_box', BOTTOM) })
})

test('a measurement from before scene/1.5 is the distance it always was', () => {
  const free = { kind: MEASURE_KIND.DISTANCE, from: null, to: null }
  assert.deepEqual(measuresFromDto({ p1: {}, p2: {}, distance: 5 }), free)
  assert.deepEqual(measuresFromDto({ anchorRef0: 's1', anchorRef1: null }), free)
  assert.deepEqual(measuresFromDto({ anchorRef0: { objectId: 'box', type: 'face', elementId: 'box_f2' }, anchorRef1: null }),
    { ...free, from: face('box', 2) })
})

test('a measurement that names nothing usable is refused, not read as something else', () => {
  for (const measures of [null, { kind: 'angle' }, { kind: 'faceGap', from: GAP.from, to: null }, { kind: 'edgeLength', edge: face('box', 1) }]) {
    assert.throws(() => measuresFromDto({ measures }), /measurement/, JSON.stringify(measures))
  }
})

test('the dictionary has a row for every kind, and none besides', () => {
  assert.deepEqual(QUOTIENT_TABLE.filter(r => r.cat === 'measurement').map(r => r.key), Object.values(MEASURE_KIND))
  assert.equal(canonicalKeyIn('すき間', 'measurement'), 'faceGap')
})
