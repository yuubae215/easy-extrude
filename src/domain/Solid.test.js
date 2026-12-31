import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { Solid } from './Solid.js'
import { Vertex } from '../graph/Vertex.js'
import { createInitialCorners, computeOutwardFaceNormal } from '../model/CuboidModel.js'
import { createMoveCommand } from '../command/MoveCommand.js'

// Issue 608: size and place must come back whatever the order of the steps was. Each step below
// records what its command records: a move the world corners (the real MoveCommand), a turn the
// pose alone, a face extrude the four body-frame corners it started from.
const view = { updateGeometry() {}, updateBoxHelper() {} }
const box = () => new Solid('s', 'S', createInitialCorners().map((p, i) => new Vertex(`v${i}`, p)), view)
const world = (solid) => solid.corners.map(c => c.clone())
const same = (a, b, what) => a.forEach((c, i) => assert.ok(c.distanceTo(b[i]) < 1e-6, `${what}: corner ${i} is off by ${c.distanceTo(b[i])}`))

/** A seeded generator, so a failure is the same failure next time. */
const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }

const moveBy = (solid, delta) => {
  const start = world(solid)
  solid.move(solid._position.clone(), delta)
  return createMoveCommand('Move', new Map([['s', start]]), new Map([['s', world(solid)]]), { getObject: () => solid })
}

const turnBy = (solid, quat) => {
  const [p0, q0] = [solid._position.clone(), solid.orientation.clone()]
  solid.rotate(q0, p0, new Vector3(30, -20, 10), quat)
  const [p1, q1] = [solid._position.clone(), solid.orientation.clone()]
  return { undo: () => solid.restorePose(p0, q0), execute: () => solid.restorePose(p1, q1) }
}

const extrudeBy = (solid, faceIndex, dist) => {
  const face = solid.faces[faceIndex]
  const saved = face.vertices.map(v => solid.localCorners[solid.vertices.indexOf(v)].clone())
  const normal = computeOutwardFaceNormal(solid.corners, faceIndex).applyQuaternion(solid.orientation.clone().conjugate())
  const write = (d) => solid.extrudeFace(face, saved, normal, d)
  write(dist)
  return { undo: () => write(0), execute: () => write(dist) }
}

test('extrude, move, undo both: the box is what it was, and redo gives the extruded one again', () => {
  const solid = box()
  const before = world(solid)
  const steps = [extrudeBy(solid, 0, 100), moveBy(solid, new Vector3(100, 0, 0))]
  const after = world(solid)
  ;[...steps].reverse().forEach(s => s.undo())
  same(solid.corners, before, 'undone')
  steps.forEach(s => s.execute())
  same(solid.corners, after, 'redone')
})

test('any order of extrude, move and turn goes back and forth to the same boxes', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const random = seeded(seed)
    const between = (lo, hi) => lo + random() * (hi - lo)
    const solid = box()
    const states = [world(solid)]
    const steps = []
    for (let n = 0; n < 8; n++) {
      const kind = Math.floor(random() * 3)
      if (kind === 0) steps.push(moveBy(solid, new Vector3(between(-200, 200), between(-200, 200), between(-200, 200))))
      else if (kind === 1) steps.push(turnBy(solid, new Quaternion().setFromAxisAngle(new Vector3(between(-1, 1), between(-1, 1), between(0.1, 1)).normalize(), between(-3, 3))))
      else steps.push(extrudeBy(solid, Math.floor(random() * 6), between(-10, 120)))
      states.push(world(solid))
    }
    for (let round = 0; round < 2; round++) {
      for (let n = steps.length - 1; n >= 0; n--) { steps[n].undo(); same(solid.corners, states[n], `seed ${seed}, undo ${n}`) }
      for (let n = 0; n < steps.length; n++) { steps[n].execute(); same(solid.corners, states[n + 1], `seed ${seed}, redo ${n}`) }
    }
  }
})
