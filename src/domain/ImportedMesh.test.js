/** ADR-217 D9 — an imported shape is turned like a box, and what is measured on it turns with it. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Scene, Vector3 } from 'three'
import { ImportedMesh } from './ImportedMesh.js'
import { ImportedMeshView } from '../view/ImportedMeshView.js'
import { createSolidRotateCommand } from '../command/SolidRotateCommand.js'

const near = (a, b, why) => assert.ok(a.distanceTo(b) < 1e-4, `${why}: ${a.toArray()} is not ${b.toArray()}`)
const quarter = (x, y, z) => new Quaternion().setFromAxisAngle(new Vector3(x, y, z), Math.PI / 2)

/** One triangle in a box of 60 × 40 × 30 that does not start at the origin. */
const POSITIONS = [10, 0, 0, 70, 40, 0, 10, 40, 30]
const INDICES = [0, 1, 2]

function shape(saved = null) {
  const view = new ImportedMeshView(new Scene())
  const entity = new ImportedMesh('m', 'm', view)
  view.updateGeometryBuffers(POSITIONS, null, INDICES)
  if (saved) {
    view.place(saved.offset, saved.rotation)
    entity.orientation.copy(view.cuboid.quaternion)
  }
  entity.initCorners(view.getInitialCorners8())
  entity.setMesh(POSITIONS, INDICES)
  return entity
}

/** Every reader of where the shape is says the same: the drawing, the box and what is measured. */
function agrees(entity) {
  const { cuboid } = entity.meshView
  cuboid.updateMatrixWorld()
  const drawn = [0, 3, 6].map(i => new Vector3(...POSITIONS.slice(i, i + 3)).applyMatrix4(cuboid.matrixWorld))
  entity.meshView.getInitialCorners8().forEach((c, i) => near(entity.corners[i], c, `corner ${i}`))
  const measured = entity.elements.vertices.map((_, i) => entity.elementAt('vertex', i).position)
  for (const p of drawn) assert.ok(measured.some(m => m.distanceTo(p) < 1e-4), 'a drawn corner is where it is measured')
  const snaps = entity.meshView.getSnapTargets('m', { doVert: true }).map(t => t.position)
  drawn.forEach((p, i) => near(snaps[i], p, 'snap'))
}

const turn = (entity, q) => {
  entity.rotate(entity.orientation.clone(), entity._position, entity._position, q)
  entity.meshView.updateGeometry(entity.corners, entity.orientation)
}

test('turned about its middle, moved, and turned again, it is drawn where it is measured', () => {
  const entity = shape()
  const middle = entity._position
  near(middle, new Vector3(40, 20, 15), 'the middle of the box')
  turn(entity, quarter(0, 0, 1))
  near(entity._position, middle, 'the middle stays')
  agrees(entity)
  entity.move(entity.corners.map(c => c.clone()), new Vector3(100, -5, 3))
  entity.meshView.updateGeometry(entity.corners)
  agrees(entity)
  turn(entity, quarter(1, 0, 0).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.3)))
  near(entity._position, middle.clone().add(new Vector3(100, -5, 3)), 'and moved')
  agrees(entity)
})

test('what a file keeps puts it back as it was, and an unturned shape says nothing of turning', () => {
  const entity = shape()
  assert.equal('rotation' in entity.meshView.getGeometryBuffers(), false)
  turn(entity, quarter(0, 1, 0))
  entity.move(entity.corners.map(c => c.clone()), new Vector3(7, 8, 9))
  entity.meshView.updateGeometry(entity.corners)
  const again = shape(JSON.parse(JSON.stringify(entity.meshView.getGeometryBuffers())))
  again.corners.forEach((c, i) => near(c, entity.corners[i], `corner ${i}`))
  agrees(again)
  turn(again, quarter(0, 0, 1))
  agrees(again)
})

test('undo and redo put the shape and its drawing back', () => {
  const entity = shape()
  const start = [entity.orientation.clone(), entity._position]
  const before = entity.corners.map(c => c.clone())
  turn(entity, quarter(0, 0, 1))
  const after = entity.corners.map(c => c.clone())
  const service = { scene: { getObject: () => entity }, _updateWorldPoses() {}, syncMountedPosition() {} }
  const command = createSolidRotateCommand(entity, start[0], entity.orientation.clone(), start[1], entity._position, /** @type {any} */ (service), () => {})
  command.undo()
  entity.corners.forEach((c, i) => near(c, before[i], 'undone'))
  agrees(entity)
  command.execute()
  entity.corners.forEach((c, i) => near(c, after[i], 'done again'))
  agrees(entity)
})
