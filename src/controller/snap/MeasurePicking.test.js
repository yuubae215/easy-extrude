/** ADR-213 D5 — what a measurement takes under the pointer. The highlight and the confirm both ask this. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CoordinateFrame } from '../../domain/CoordinateFrame.js'
import { FrameOrigin } from '../../domain/FrameOrigin.js'
import { ImportedMesh } from '../../domain/ImportedMesh.js'
import { edgeReading, elementOf } from '../../domain/measurement.js'
import { MeasureLine } from '../../domain/MeasureLine.js'
import { Solid } from '../../domain/Solid.js'
import { Vertex } from '../../graph/Vertex.js'
import { shellCornerSets } from '../../domain/hollowBody.js'
import { buildGeometry } from '../../model/CuboidModel.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { missText } from '../../view/MeasureWords.js'
import { projectToScreen } from './SnapSystem.js'
import { EDGE_PICK_PX, POINT_PICK_PX, pickForMeasure } from './MeasurePicking.js'

Object.assign(globalThis, { innerWidth: 1000, innerHeight: 800 })

// FACES order: 0 +X, 1 -X, 2 top, 3 bottom, 4 +Y, 5 -Y.
const TOP = 2
const V = (x, y, z) => new THREE.Vector3(x, y, z)

function box(id, [cx, cy, cz], [sx, sy, sz], { shell = null, turned = 0 } = {}) {
  const spin = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), turned)
  const at = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
    .map(([x, y, z]) => V(x * sx / 2, y * sy / 2, z * sz / 2).applyQuaternion(spin).add(V(cx, cy, cz)))
  const geometry = shell
    ? mergeGeometries(shellCornerSets(at, shell.outer, shell.inner).map(set => buildGeometry(set.map(c => V(c.x, c.y, c.z)))))
    : buildGeometry(at)
  const cuboid = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
  cuboid.updateMatrixWorld()
  return new Solid(id, id, at.map((p, i) => new Vertex(`${id}_v${i}`, p)), { cuboid })
}

/** Above, to the +X −Y side: the top, +X and −Y faces of a box at the origin are in sight. */
function camera(kind = 'perspective') {
  const cam = kind === 'perspective'
    ? new THREE.PerspectiveCamera(45, 1000 / 800, 1, 10000)
    : new THREE.OrthographicCamera(-250, 250, 200, -200, 1, 10000)
  cam.up.set(0, 0, 1)
  cam.position.set(400, -500, 450)
  cam.lookAt(0, 0, 50)
  cam.updateMatrixWorld()
  return cam
}

const pickAt = (objects, p, { filter = null, first = null, cam = camera(), off = [0, 0], edgePx = EDGE_PICK_PX.fine, marked = null } = {}) => {
  const s = projectToScreen(p, cam)
  return pickForMeasure({ objects: new Map(objects.map(o => [o.id, o])), sx: s.x + off[0], sy: s.y + off[1], camera: cam, filter, first, edgePx, marked })
}
const name = ({ pick, miss }) => pick ? `${pick.as}:${pick.ref ? `${pick.ref.type}${pick.ref.index}@${pick.ref.objectId}` : 'free'}` : `miss:${miss}`
const cube = (opts) => box('cube', [0, 0, 50], [200, 200, 100], opts)
const NEAR_CORNER = V(100, -100, 100)   // vertex 5
const HIDDEN_CORNER = V(-100, 100, 0)   // vertex 3
const TOP_EDGE_MIDDLE = V(100, 0, 100)
const TOP_MIDDLE = V(0, 0, 100)

for (const kind of ['perspective', 'orthographic']) {
  test(`without a filter: the corner, then the edge, then the face, then the ground (${kind})`, () => {
    const cam = camera(kind)
    assert.equal(name(pickAt([cube()], NEAR_CORNER, { cam, off: [0, POINT_PICK_PX - 1] })), 'point:vertex5@cube')
    assert.match(name(pickAt([cube()], TOP_EDGE_MIDDLE, { cam, off: [3, 3] })), /^edge:edge\d+@cube$/)
    assert.equal(name(pickAt([cube()], TOP_MIDDLE, { cam })), `face:face${TOP}@cube`, 'the middle of a face is the face, not its centre')
    const ground = pickAt([cube()], V(180, -180, 0), { cam })
    assert.equal(name(ground), 'point:free')
    assert.ok(ground.pick.position.distanceTo(V(180, -180, 0)) < 1e-6)
  })
}

test('an edge is picked along its whole length, and only as near as its limit', () => {
  const cam = camera()
  const along = V(100, 40, 100)
  const { pick } = pickAt([cube()], along, { cam })
  assert.equal(pick.as, 'edge')
  assert.ok(pick.position.distanceTo(along) < 1e-6, 'the touched place is right under perspective')
  // Square to the edge on the screen, just inside and just outside.
  const [a, b] = [V(100, -100, 100), V(100, 100, 100)].map(p => projectToScreen(p, cam))
  const n = [b.y - a.y, a.x - b.x].map(c => c / Math.hypot(b.y - a.y, a.x - b.x))
  for (const edgePx of Object.values(EDGE_PICK_PX)) {
    const at = (d) => pickAt([cube()], along, { cam, edgePx, off: n.map(c => c * d) }).pick.as
    assert.equal(at(edgePx - 0.5), 'edge')
    assert.notEqual(at(edgePx + 0.5), 'edge')
    assert.notEqual(at(-edgePx - 0.5), 'edge')
  }
})

test('what a face in front hides is not picked', () => {
  // The hidden corner stands behind the box's own body.
  assert.equal(name(pickAt([cube()], HIDDEN_CORNER, { filter: 'vertex' })).includes('vertex3@'), false)
  assert.equal(name(pickAt([cube()], V(-100, 0, 0), { filter: 'edge' })), 'miss:none')
  // And behind another box: the same corner is in sight until something stands before it.
  const screen = box('screen', [130, -165, 170], [80, 80, 80])
  assert.equal(name(pickAt([cube()], NEAR_CORNER, { filter: 'vertex' })), 'point:vertex5@cube')
  assert.equal(name(pickAt([cube(), screen], NEAR_CORNER, { filter: 'edge' })).includes('@cube'), false)
  screen.meshView.cuboid.visible = false
  assert.equal(name(pickAt([cube(), screen], NEAR_CORNER, { filter: 'vertex' })), 'point:vertex5@cube', 'a hidden thing hides nothing and is not picked')
})

test('a filter lets one kind through and never the ground', () => {
  assert.equal(name(pickAt([cube()], NEAR_CORNER, { filter: 'face', off: [-4, 0] })).startsWith('face:'), true)
  assert.match(name(pickAt([cube()], NEAR_CORNER, { filter: 'edge' })), /^edge:/)
  for (const filter of ['vertex', 'edge', 'face']) assert.equal(name(pickAt([cube()], V(300, -250, 0), { filter })), 'miss:none')
})

test('the middle of an edge and of a face are points, under the Vertex filter only', () => {
  assert.equal(name(pickAt([cube()], TOP_MIDDLE, { filter: 'vertex' })), `point:face${TOP}@cube`)
  assert.match(name(pickAt([cube()], TOP_EDGE_MIDDLE, { filter: 'vertex' })), /^point:edge\d+@cube$/)
})

test('the second pick is of the first one\'s kind, and is not the first one again', () => {
  const point = pickAt([cube()], NEAR_CORNER).pick
  const face  = pickAt([cube()], TOP_MIDDLE).pick
  assert.equal(name(pickAt([cube()], TOP_MIDDLE, { first: point })), 'miss:none', 'not the ground behind the box either')
  assert.equal(name(pickAt([cube()], V(180, -180, 0), { first: point })), 'point:free')
  assert.equal(name(pickAt([cube()], TOP_EDGE_MIDDLE, { first: point })), 'miss:none')
  assert.equal(name(pickAt([cube()], NEAR_CORNER, { first: point })), 'miss:same')
  assert.equal(name(pickAt([cube()], TOP_MIDDLE, { first: face })), 'miss:same')
  assert.match(name(pickAt([cube()], NEAR_CORNER, { first: face, off: [0, 20] })), /^face:face[05]@cube$/)
  assert.equal(name(pickAt([cube()], V(180, -180, 0), { first: face })), 'miss:none')
})

test('a turned box is picked where it is drawn', () => {
  const turned = cube({ turned: 0.6 })
  const at = (i) => turned.vertices[i].position
  assert.equal(name(pickAt([turned], TOP_MIDDLE)), `face:face${TOP}@cube`)
  assert.equal(name(pickAt([turned], at(5))), 'point:vertex5@cube')
  assert.equal(pickAt([turned], at(5).clone().lerp(at(6), 0.4)).pick.as, 'edge')
})

test('a container gives its outside faces; its inside says why not', () => {
  const tray = cube({ shell: { outer: { x: 200, y: 200, z: 100 }, inner: { x: 180, y: 180, z: 90 } } })
  assert.equal(name(pickAt([tray], V(100, 40, 40))), 'face:face0@cube')
  assert.equal(name(pickAt([tray], V(95, 0, 100), { filter: 'face' })), `face:face${TOP}@cube`, 'the rim')
  assert.equal(name(pickAt([tray], V(-20, 20, 10), { filter: 'face' })), 'miss:inside')
})

test('an imported shape gives corners that follow nothing, and says why it gives no edge or face', () => {
  const { cuboid } = cube().meshView
  const imported = { id: 'part', name: 'part', meshView: { cuboid, getSnapTargets: (_, { doVert }) => doVert ? [{ type: 'vertex', position: NEAR_CORNER.clone() }] : [] } }
  assert.equal(name(pickAt([imported], NEAR_CORNER)), 'point:free')
  assert.equal(name(pickAt([imported], TOP_MIDDLE)), 'miss:imported')
  assert.equal(name(pickAt([imported], TOP_MIDDLE, { filter: 'edge' })), 'miss:imported')
})

/** A round plate, 80 mm across and 20 mm thick: what a STEP reader hands over (ADR-220). */
function disc(id, at) {
  const n = 48, positions = [], indices = []
  const rim = (i, z) => [40 * Math.cos(2 * Math.PI * i / n), 40 * Math.sin(2 * Math.PI * i / n), z]
  for (const z of [0, 20]) {
    const first = positions.length / 3
    for (let i = 0; i < n; i++) positions.push(...rim(i, z))
    for (let i = 1; i < n - 1; i++) indices.push(first, first + (z ? i : i + 1), first + (z ? i + 1 : i))
  }
  const wall = positions.length / 3
  for (let i = 0; i <= n; i++) positions.push(...rim(i % n, 0), ...rim(i % n, 20))
  for (let i = 0; i < n; i++) { const a = wall + 2 * i; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setIndex(indices)
  const cuboid = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))   // as ImportedMeshView draws it
  cuboid.position.copy(at)
  cuboid.updateMatrixWorld()
  const shape = new ImportedMesh(id, id, { cuboid })
  shape.initCorners([V(-40, -40, 0).add(at), V(40, 40, 20).add(at)])
  shape.setMesh(positions, indices)
  return shape
}

test('a shape whose edges are still being read says so, hides what is behind it, and is not read on the spot (#624)', () => {
  const part = { id: 'part', name: 'part', meshView: { cuboid: cube().meshView.cuboid }, elementsOnTheWay: true, get elements() { throw new Error('read on the spot') } }
  for (const filter of [null, 'vertex', 'edge', 'face']) assert.equal(name(pickAt([part], TOP_MIDDLE, { filter })), 'miss:reading', `${filter}`)
  assert.equal(missText('reading', 'edge'), 'Still reading the edges and faces of this shape. Try again in a moment')
})

test('an imported shape is picked by its edges and flat faces, a round edge also by its centre, where it stands now', () => {
  for (const kind of ['perspective', 'orthographic']) {
    const cam = camera(kind), at = V(30, 20, 40), part = disc('part', at)
    const near = V(0, -40, 20).add(at), top = V(10, 10, 20).add(at), wall = V(2, -39.8, 10).add(at)
    const objectOf = () => part
    const rim = pickAt([part], near, { cam })
    assert.equal(rim.pick.as, 'edge')
    assert.equal(edgeReading(elementOf(rim.pick.ref, objectOf)).value.toFixed(3), '80.000')
    assert.equal(pickAt([part], top, { cam }).pick.as, 'face')
    assert.equal(name(pickAt([part], wall, { cam, filter: 'face' })), 'miss:curvedFace')

    // Under Vertex, the round edge means its centre, and so does the centre itself.
    const [byRim, byCentre] = [near, V(0, 0, 20).add(at)].map(p => pickAt([part], p, { cam, filter: 'vertex' }).pick)
    for (const pick of [byRim, byCentre]) {
      assert.equal(pick.as, 'point')
      assert.ok(pick.position.distanceTo(V(0, 0, 20).add(at)) < 1e-3)
    }
    assert.deepEqual(byRim.ref, rim.pick.ref)
  }
})

test('the centre of a circle needs no filter: pointed at, marked, or by the rim once a point is asked for', () => {
  const cam = camera(), at = V(30, 20, 40), part = disc('part', at)
  const center = V(0, 0, 20).add(at), rim = V(0, -40, 20).add(at)
  const under = V(0, 0, 0).add(at)   // the centre of the lower circle, inside the material
  const isCenter = ({ pick }, p) => pick?.as === 'point' && pick.position.distanceTo(p) < 1e-3
  assert.ok(isCenter(pickAt([part], center, { cam }), center))
  assert.equal(pickAt([part], center, { cam, off: [0, EDGE_PICK_PX.fine + 1] }).pick.as, 'face', 'a little beside it the face is meant')
  assert.equal(pickAt([part], rim, { cam }).pick.as, 'edge')

  const free = pickAt([], V(200, -200, 0), { cam }).pick
  assert.ok(isCenter(pickAt([part], rim, { cam, first: free }), center), 'where only a point goes, the rim is the centre')

  const lower = pickAt([part], V(0, -40, 0).add(at), { cam }).pick
  assert.equal(lower.as, 'edge')
  assert.equal(isCenter(pickAt([part], under, { cam }), under), false, 'nobody can point at what is inside')
  assert.ok(isCenter(pickAt([part], under, { cam, marked: lower.ref }), under), 'its mark is drawn over everything')

  // On a circle smaller than a finger, the mark of the one just measured goes before its rim.
  const far = camera()
  far.position.multiplyScalar(8)
  far.lookAt(0, 0, 50)
  far.updateMatrixWorld()
  const small = pickAt([part], rim, { cam: far, edgePx: EDGE_PICK_PX.coarse }).pick
  assert.equal(small.as, 'edge')
  assert.ok(isCenter(pickAt([part], rim, { cam: far, edgePx: EDGE_PICK_PX.coarse, marked: small.ref }), center))
})

test('a kept measurement does not stand in front of what it measured; its free end can be measured from', () => {
  const kept = (measures) => new MeasureLine('kept', 'kept', [new Vertex('a', TOP_EDGE_MIDDLE.clone()), new Vertex('b', V(180, -180, 0))], [], { visible: true }, measures)
  const edge = { objectId: 'cube', type: 'edge', index: 0 }
  const half = kept({ kind: 'distance', from: edge, to: null })
  assert.match(name(pickAt([cube(), half], TOP_EDGE_MIDDLE)), /^edge:edge\d+@cube$/)
  assert.equal(name(pickAt([cube(), half], V(180, -180, 0))), 'point:vertex1@kept')
  assert.equal(name(pickAt([cube(), kept({ kind: 'edgeLength', edge })], V(180, -180, 0))), 'point:free')
})

test('the origin of a frame is a point, also inside a body; a box\'s own Origin leaves the faces alone', () => {
  const frame = (id, name, at) => new FrameOrigin(new CoordinateFrame(id, name, 'cube', null), at, { name: 'Cube' })
  const base = frame('base', 'Robot', V(0, 0, 40)), own = frame('own', 'Origin', V(0, 0, 50))
  assert.equal(name(pickAt([cube(), base], V(0, 0, 40))), 'point:vertex0@base')
  assert.equal(name(pickAt([cube(), base], V(0, 0, 40), { filter: 'vertex' })), 'point:vertex0@base')
  assert.match(name(pickAt([cube(), base], V(0, 0, 40), { filter: 'face' })), /^face:/)
  assert.match(name(pickAt([cube(), own], V(0, 0, 50))), /^(face|edge):/)
  const corner = pickAt([cube()], NEAR_CORNER).pick
  assert.equal(name(pickAt([cube(), own], V(0, 0, 50), { first: corner })), 'point:vertex0@own')
})
