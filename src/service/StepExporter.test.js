/** The STEP file read back says what the screen says (ADR-246). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Quaternion, Scene, Vector3 } from 'three'
import occtimportjs from 'occt-import-js'
import { Vertex } from '../graph/Vertex.js'
import { Solid } from '../domain/Solid.js'
import { Profile } from '../domain/Profile.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { ImportedMesh } from '../domain/ImportedMesh.js'
import { ImportedMeshView } from '../view/ImportedMeshView.js'
import { armFromUrdf } from '../context/ArmPreconditions.js'
import { FILE_UP, keptFile, originalText, readStep, turnedUp } from '../domain/stepImport.js'
import { stepBytes, stepThingsOf } from './StepExporter.js'

const occt = await occtimportjs({ print: () => {}, printErr: () => {} })
const views = /** @type {any} */ (null)
const at = (x, y, z) => new Vector3(x, y, z)
const about = (axis, angle) => new Quaternion().setFromAxisAngle(at(...axis), angle)
const file = new Uint8Array(readFileSync(new URL('../../fixtures/step/bracket-inch.step', import.meta.url)))
const arm = armFromUrdf('ur5e', readFileSync(new URL('../../public/robot/skeleton_arm.urdf', import.meta.url), 'utf8'))
const reads = { poseOf: () => ({ position: at(500, 0, 200), quaternion: about([0, 0, 1], 1) }), armOf: () => arm, jointsOf: () => null }

function box(name, corners, more = {}) {
  const solid = Object.assign(new Solid(name, name, corners.map((c, i) => new Vertex(`${name}${i}`, at(...c))), views), more)
  solid.restorePose(at(10, 20, 400), about([1, 2, 3], 0.7).normalize())
  return solid
}
const CORNERS = [[-50, -40, -30], [50, -40, -30], [50, 40, -30], [-50, 40, -30], [-50, -40, 30], [50, -40, 30], [50, 40, 30], [-50, 40, 30]]

/** The bracket, as the import puts it in: turned up, then turned and moved by hand. */
function bracket(up) {
  const { mesh } = readStep(occt, file), positions = turnedUp(mesh.positions, up)
  const entity = new ImportedMesh('b', 'Bracket', new ImportedMeshView(new Scene()))
  entity.meshView.updateGeometryBuffers(positions, null, mesh.indices)
  entity.initCorners(entity.meshView.getInitialCorners8())
  entity.setMesh(positions, mesh.indices)
  entity.original = { up, file: keptFile(file) }
  entity.restorePose(at(300, -20, 90), about([0, 1, 0], 0.4))
  return entity
}

const back = (objects, more = reads) => {
  const what = stepThingsOf(objects, more), made = stepBytes('Cell', what, '2026-12-30T00:00:00.000Z')
  return { ...made, result: made && occt.ReadStepFile(made.bytes, { linearUnit: 'millimeter' }) }
}
const pointsOf = mesh => { const p = mesh.attributes.position.array; return Array.from({ length: p.length / 3 }, (_, i) => at(p[3 * i], p[3 * i + 1], p[3 * i + 2])) }
const sameCorners = (got, want) => {
  for (const c of want) assert.ok(got.some(p => p.distanceTo(c) < 1e-3), `a corner at ${c.toArray()}`)
  for (const p of got) assert.ok(want.some(c => p.distanceTo(c) < 1e-3), `nothing else, like ${p.toArray()}`)
}
/** Positive when every face looks outwards. */
const volume = ({ attributes, index }) => {
  const p = pointsOf({ attributes })
  let six = 0
  for (let i = 0; i < index.array.length; i += 3) six += p[index.array[i]].dot(p[index.array[i + 1]].clone().cross(p[index.array[i + 2]]))
  return six / 6
}

test('the file is kept as it was, byte for byte', () => {
  assert.deepEqual(Uint8Array.from(originalText({ file: keptFile(file) }), c => c.charCodeAt(0)), file)
})

test('a box and a tray stand where the screen has them, as solids that look outwards', () => {
  const plain = box('Table', CORNERS), tray = box('Tray', CORNERS, { innerDimensions: { x: 90, y: 70, z: 55 } })
  // A body pulled through itself on the screen has its corners in the other order.
  const through = box('Pulled', [...CORNERS.slice(4), ...CORNERS.slice(0, 4)])
  const { result, count, left } = back([plain, tray, through])
  assert.equal(count, 3)
  assert.deepEqual(left, [])
  sameCorners(pointsOf(result.meshes[0]), plain.corners)
  assert.deepEqual(result.meshes.map(m => [m.name, m.brep_faces.length]), [['Table', 6], ['Tray', 11], ['Pulled', 6]])
  const full = 100 * 80 * 60
  result.meshes.forEach((m, i) => assert.ok(Math.abs(volume(m) - [full, full - 90 * 70 * 55, full][i]) < 1, `${m.name}: ${volume(m)}`))
})

test('an imported shape goes out as the file it came from, where the screen has it, whichever axis was up', () => {
  for (const up of Object.values(FILE_UP)) {
    const shape = bracket(up)
    const { result } = back([shape])
    sameCorners(pointsOf(result.meshes[0]), shape.elements.vertices.map((_, i) => shape.elementAt('vertex', i).position))
  }
})

test('a robot goes out as cylinders in the posture it has on the screen, and says that it is approximate', () => {
  const base = Object.assign(new CoordinateFrame('r', 'robot_base', null, views), { robotRole: 'base', robotModel: 'ur5e' })
  const tcp = Object.assign(new CoordinateFrame('t', 'tcp', 'r', views), { robotRole: 'tcp', mountedOn: 'flange' })
  tcp.translation.set(0, 0, 150)
  const { result, left } = back([base, tcp])
  assert.deepEqual(left, [])
  assert.match(result.root.children[0].children[0].name, /^UR5e \(6-axis\), approximate$/)
  const drawn = arm.body.links.flat().length + arm.body.stand.length + 1   // and the tool's rod
  assert.ok(arm.body.stand.length > 0)
  assert.equal(result.meshes.length, drawn)
  assert.ok(result.meshes.every(m => m.brep_faces.length === 3), 'a side and two ends each')
  const [first] = arm.body.chain.joints.filter(j => j.type !== 'fixed')
  const turned = back([base, tcp], { ...reads, jointsOf: () => ({ [first.name]: 2 }) }).result
  const tip = r => pointsOf(r.meshes.at(-1))[0]
  assert.ok(tip(turned).distanceTo(tip(result)) > 100, 'the arm moved on the screen is moved in the file')
})

test('the UR5e in the file has the base and the wrist end of the forearm as long as the real ones (Issue #640)', () => {
  const base = Object.assign(new CoordinateFrame('r', 'robot_base', null, views), { robotRole: 'base', robotModel: 'ur5e' })
  const tcp = Object.assign(new CoordinateFrame('t', 'tcp', 'r', views), { robotRole: 'tcp', mountedOn: 'flange' })
  tcp.translation.set(0, 0, 150)
  const { meshes } = back([base, tcp]).result
  // The two flat ends are the faces whose corners all lie in one plane: as far apart as the cylinder is long.
  const lengthOf = mesh => {
    const points = pointsOf(mesh), ends = mesh.brep_faces.map(({ first, last }) => {
      const at3 = [...new Set(mesh.index.array.slice(3 * first, 3 * last + 3))].map(i => points[i])
      const normal = at3[1].clone().sub(at3[0]).cross(at3[2].clone().sub(at3[0])).normalize()
      return { at: at3[0], normal, flat: at3.every(p => Math.abs(p.clone().sub(at3[0]).dot(normal)) < 1e-3) }
    }).filter(f => f.flat)
    assert.equal(ends.length, 2, 'a cylinder has two flat ends')
    return Math.abs(ends[1].at.clone().sub(ends[0].at).dot(ends[0].normal))
  }
  // The reader gives no name to a body of a robot: they come in the order they were written in.
  const order = [...arm.body.stand, ...arm.body.links.flat()].map(p => p.part)
  const named = part => order.flatMap((name, i) => (name === part ? [lengthOf(meshes[i])] : []))
  // Each is a few cylinders end to end: together as long as the real one (the forearm's wrist end is the last three).
  const long = (/** @type {number[]} */ lengths) => lengths.reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(long(named('base_link')) - 99.1) < 0.01, `base_link ${named('base_link')}`)
  const forearm = named('forearm_link')
  assert.equal(forearm.length, 7)
  assert.ok(Math.abs(long(forearm.slice(-3)) - 109.9) < 0.01, `forearm_link ${forearm}`)
})

test('what cannot go out is named, to the person and in the file', () => {
  const old = Object.assign(bracket(FILE_UP.Z), { name: 'Old', original: null })
  const flat = box('Sheet', CORNERS.map(([x, y]) => [x, y, 0]))
  const nameless = Object.assign(new CoordinateFrame('r', 'arm', null, views), { robotRole: 'base' })
  const { left, bytes, count } = back([box('Table', CORNERS), old, flat, nameless, new Profile('p', 'p', views)])
  assert.equal(count, 1)
  assert.deepEqual(left, [
    '"Old": its STEP file was not kept with it. Import the STEP file again',
    '"Sheet": it has no thickness',
    'robot "arm": no robot model is chosen',
    '1 sketch: only solid shapes go into a STEP file',
  ])
  const text = String.fromCharCode(...bytes)
  for (const one of left) assert.ok(text.includes(`Left out: ${one}`), one)
  assert.equal(back([old]).bytes, undefined, 'and with nothing to give, no file')
})
