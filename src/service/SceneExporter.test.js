/**
 * The scene file says everything the scene says: one writer (ADR-242 D1).
 *
 * What this does not see: whether the import reads it all back. That needs the app
 * (`SceneService` does not load under `node --test`): `e2e/scene-file-copy.spec.js`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Quaternion } from 'three'
import { Vertex } from '../graph/Vertex.js'
import { Edge } from '../graph/Edge.js'
import { Solid } from '../domain/Solid.js'
import { Profile } from '../domain/Profile.js'
import { MeasureLine } from '../domain/MeasureLine.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { ImportedMesh } from '../domain/ImportedMesh.js'
import { AnnotatedLine } from '../domain/AnnotatedLine.js'
import { AnnotatedRegion } from '../domain/AnnotatedRegion.js'
import { AnnotatedPoint } from '../domain/AnnotatedPoint.js'
import { SpatialLink } from '../domain/SpatialLink.js'
import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import { SceneModel } from '../model/SceneModel.js'
import { exportScene } from './SceneExporter.js'
import { KNOWN_TYPES, parseImportJson } from './SceneImporter.js'
import { serializeScene } from './SceneSerializer.js'

const conforms = new Ajv2020({ allErrors: true, strict: false })
  .compile(JSON.parse(readFileSync(new URL('../../schema/scene-1.5.schema.json', import.meta.url), 'utf8')))

const at = (x, y, z) => new Vector3(x, y, z)
const views = /** @type {any} */ (null)
const boxCorners = [[-50, -50, 0], [50, -50, 0], [50, 50, 0], [-50, 50, 0], [-50, -50, 80], [50, -50, 80], [50, 50, 80], [-50, 50, 80]]
const turn = new Quaternion().setFromAxisAngle(at(0, 0, 1), Math.PI / 6)

/** One of every kind there is, each with every word it can say. */
function everyKind() {
  const box = Object.assign(new Solid('box', 'Bin', boxCorners.map((c, i) => new Vertex(`box_v${i}`, at(...c))), views), {
    description: 'a tray', ifcClass: 'IfcFurniture', innerDimensions: { x: 90, y: 90, z: 70 }, look: 'tray', flowNode: { kind: 'container', moving: false },
    placedOn: { frameId: 'base', position: at(1, 2, 3), rotation: turn.clone() },
  })
  box.restorePose(at(10, 20, 40), turn.clone())
  const profile = Object.assign(new Profile('profile', 'Outline', views), { description: 'drawn' })
  profile.setRect(at(0, 0, 0), at(30, 20, 0))
  const ends = [new Vertex('m_v0', at(0, 0, 0)), new Vertex('m_v1', at(3, 4, 0))]
  const base = Object.assign(new CoordinateFrame('base', 'Robot', null, null), {
    robotRole: 'base', robotModel: 'ur5e', transfers: [{ from: 'box', to: 'floor', steps: [{ kind: 'process' }] }] })
  const tcp = Object.assign(new CoordinateFrame('tcp', 'tcp', 'base', null), { robotRole: 'tcp', mountedOn: 'flange', hand: { kind: 'suction' } })
  const camera = Object.assign(new CoordinateFrame('camera', 'camera', 'box', null), {
    camera: { fovHalfAngles: { horizontal: 0.5, vertical: 0.4 } }, declaredBy: 'integrator', frameRole: 'viewer' })
  camera.translation.set(0.12345678, 0, 5)
  const mesh = Object.assign(new ImportedMesh('mesh', 'Bracket', /** @type {any} */ ({ getGeometryBuffers: () => ({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: null, indices: new Uint32Array([0, 1, 2]),
    offset: { x: 5, y: 6, z: 7 }, rotation: { x: 0, y: 0, z: 1, w: 0 } }) })), { ifcClass: 'IfcPlate', original: { up: 'y', file: 'AAAA' } })
  mesh.initCorners(boxCorners.map(c => at(...c)))
  const model = new SceneModel()
  for (const obj of [
    box, profile, new MeasureLine('m', 'Measure', ends, [new Edge('m_e0', ends[0], ends[1])], views), base, tcp, camera, mesh,
    Object.assign(AnnotatedLine.fromPoints('route', 'Aisle', [at(0, 0, 0), at(9, 0, 0)], views), {
      description: 'people walk here', placeType: 'Route', traffic: { kind: 'people' } }),
    Object.assign(AnnotatedRegion.fromPoints('floor', 'Zone', [at(0, 0, 0), at(9, 0, 0), at(9, 9, 0)], views), { description: 'store', placeType: 'Zone' }),
    Object.assign(AnnotatedPoint.fromPoint('spot', 'Hub', at(1, 1, 0), views), { description: 'a post', placeType: 'Hub' }),
  ]) model.addObject(/** @type {any} */ (obj))
  model.addLink(new SpatialLink('link', 'box', 'floor', 'fixed', 'fastened', { why: 'bolted' }))
  model.setUnclaimedRelations([{ subject: 'box', of: 'floor', cell: '_:above', was: 'above', properties: { note: 'hangs' } }])
  return model
}

const file = scene => JSON.parse(JSON.stringify(exportScene(scene, () => null)))
const said = scene => JSON.parse(JSON.stringify(serializeScene(scene)))

test('the file holds every kind of thing there is, and every word each one says', () => {
  const scene = everyKind()
  const out = file(scene)
  assert.deepEqual(new Set(out.objects.map(o => o.type)), new Set(KNOWN_TYPES), 'a new kind joins this test')
  const { objects, links, unclaimedRelations } = said(scene)
  for (const [i, dto] of objects.entries())
    assert.deepEqual(Object.fromEntries(Object.keys(dto).map(k => [k, out.objects[i][k]])), dto, `${dto.type} is written as it is`)
  assert.deepEqual([out.links, out.unclaimedRelations], [links, unclaimedRelations])
  assert.equal('transformGraph' in out, false)
})

test('opening the file loses none of it, and the numbers for a reader stay beside it', () => {
  const out = file(everyKind())
  const { objects, links } = parseImportJson(JSON.stringify(out))
  assert.deepEqual([objects, links], [out.objects, out.links])
  const of = id => objects.find(o => o.id === id)
  assert.deepEqual([of('box').vertices.length, of('box').faces.length, of('box').attachedFrames.map(f => f.id)], [8, 6, ['camera']])
  assert.equal(of('m').distance, 5)
  assert.deepEqual(of('mesh').boundingBox.max, { x: 50, y: 50, z: 80 })
  assert.equal(of('camera').translation.x, 0.12345678, 'what the import reads is not rounded')
})

/** Everything `serializeScene` writes is in the scene's schema: the writer itself is asked, not a scene made up beside it. */
test('what the writer writes is what the schema says, with every word said and with none', () => {
  const plain = new SceneModel()
  plain.addObject(/** @type {any} */ (new CoordinateFrame('f', 'Frame', null, null)))
  plain.addObject(/** @type {any} */ (new Solid('s', 'Box', boxCorners.map((c, i) => new Vertex(`s_v${i}`, at(...c))), views)))
  for (const scene of [everyKind(), plain])
    assert.equal(conforms({ version: '1.5', ...said(scene) }), true, JSON.stringify(conforms.errors?.filter(e => e.keyword !== 'const'), null, 1))
})

test('a kind nobody knows, a thing without an id and a link that says nothing are counted, not just left out', () => {
  const box = { type: 'Solid', id: 'a' }
  const read = parseImportJson(JSON.stringify({ version: '1.5', objects: [box, { type: 'Torus', id: 'b' }, { type: 'Solid' }], links: [{ id: 'l' }] }))
  assert.deepEqual([read.objects, read.links, read.unread], [[box], [], 3])
})
