import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armBodyFromUrdf, posedParts, touches, toolBody, axesOf, farthestOf } from './armBody.js'
import { parseUrdfChain } from './UrdfChain.js'
import { forwardKinematics, quatFromRpy } from './Kinematics.js'
import { toolParts } from '../domain/robotTool.js'
import { ROBOT_REST_POSE } from '../domain/robotConfig.js'

const urdf = (name) => readFileSync(new URL(`../../public/robot/${name}.urdf`, import.meta.url), 'utf8')
const HOME = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }

// A small fixed generator: the same "random" cases every run.
function random(seed) {
  let s = seed
  return (lo, hi) => { s = (s * 1664525 + 1013904223) % 4294967296; return lo + (hi - lo) * s / 4294967296 }
}

test('every moving link the skeletons draw is a part; what the root stands on is not', () => {
  for (const name of ['skeleton_arm', 'skeleton_ur20']) {
    const parts = armBodyFromUrdf(urdf(name), ROBOT_REST_POSE).links.flat()
    const count = (/** @type {string} */ text) => text.match(/<cylinder\b/g).length
    const root = urdf(name).match(/<link name="base_link">[\s\S]*?<\/link>/)[0]
    assert.equal(parts.length, count(urdf(name)) - count(root), name)
    assert.ok(!parts.some(p => p.part === 'base_link'))
    assert.ok(parts.every(p => p.half.every(h => h > 0)))
  }
})

test('the parts ride the same joints as the forward kinematics the screen uses', () => {
  const r = random(7)
  for (const name of ['skeleton_arm', 'skeleton_ur20']) {
    const text = urdf(name)
    const arm = armBodyFromUrdf(text, ROBOT_REST_POSE)
    const tool = toolBody(toolParts(null, 0.15))
    for (let i = 0; i < 20; i++) {
      const q = Array.from({ length: 6 }, () => r(-3, 3))
      const flange = forwardKinematics(parseUrdfChain(text), q)
      const roll = r(-3, 3)
      const [rod] = posedParts(arm, tool, HOME, q.with(5, q[5] - roll)).turning(roll).tool
      // the rod runs from the flange along its +Z
      for (const [k, a] of ['x', 'y', 'z'].entries()) {
        assert.ok(Math.abs(rod.center[k] - rod.axes[2][k] * rod.half[2] - flange.position[a] * 1000) < 1e-6)
      }
    }
  }
})

test('a cylinder that really enters a box is never missed, and one clearly away is never reported', () => {
  const r = random(42)
  let hits = 0
  let clear = 0
  for (let i = 0; i < 3000; i++) {
    const turn = () => axesOf(quatFromRpy(r(-3, 3), r(-3, 3), r(-3, 3)))
    const cyl = { part: 'c', round: true, center: [r(-200, 200), r(-200, 200), r(-200, 200)], axes: turn(), half: [40, 40, r(10, 200)] }
    const box = { center: [0, 0, 0], axes: turn(), half: [r(5, 120), r(5, 120), r(5, 120)] }
    // Points of the solid cylinder, straight from its definition.
    let nearest = Infinity
    for (let a = 0; a < 16; a++) for (const rad of [0, 0.5, 1]) for (let k = -10; k <= 10; k++) {
      const u = 40 * rad * Math.cos(a * Math.PI / 8), v = 40 * rad * Math.sin(a * Math.PI / 8), w = cyl.half[2] * k / 10
      const p = [0, 1, 2].map(j => cyl.center[j] + cyl.axes[0][j] * u + cyl.axes[1][j] * v + cyl.axes[2][j] * w)
      nearest = Math.min(nearest, Math.hypot(...box.axes.map((ax, j) => Math.max(0, Math.abs(ax[0] * p[0] + ax[1] * p[1] + ax[2] * p[2]) - box.half[j]))))
    }
    const said = touches(cyl, box)
    if (nearest === 0) { hits++; assert.ok(said, `case ${i}: inside the box, reported clear`) }
    if (nearest > 12) { clear++; assert.ok(!said, `case ${i}: ${nearest} mm away, reported touching`) }
    // Turned about its own axis it is the same cylinder.
    const [x, y, z] = cyl.axes
    const c = Math.cos(1), n = Math.sin(1)
    const turned = { ...cyl, axes: [x.map((v, j) => v * c + y[j] * n), y.map((v, j) => v * c - x[j] * n), z] }
    assert.equal(touches(turned, box), said, `case ${i}: turning a cylinder changed the answer`)
  }
  assert.ok(hits > 500 && clear > 300, `both sides are asked: ${hits} hits, ${clear} clear`)
})

test('no pose puts any part of the arm beyond `farthestOf`', () => {
  const r = random(3)
  for (const name of ['skeleton_arm', 'skeleton_ur20']) {
    const arm = armBodyFromUrdf(urdf(name), ROBOT_REST_POSE)
    const tool = toolBody(toolParts(null, 0.15))
    const limit = farthestOf(arm, tool)
    let seen = 0
    for (let i = 0; i < 2000; i++) {
      const w = posedParts(arm, tool, HOME, Array.from({ length: 6 }, () => r(-3.1, 3.1)))
      const t = w.turning(0)
      for (const p of [...w.fixed, ...t.arm, ...t.tool]) seen = Math.max(seen, Math.hypot(...p.center) + Math.hypot(...p.half))
    }
    assert.ok(seen <= limit, `${name}: ${seen} > ${limit}`)
    assert.ok(limit < seen * 2, `${name}: ${limit} is no bound worth asking against ${seen}`)
  }
})

test('touching is a hit, and the clearance is kept around the part', () => {
  const cyl = { part: 'c', round: true, center: [0, 0, 0], axes: axesOf(HOME.rotation), half: [40, 40, 100] }
  const wallAt = (gap) => ({ center: [40 + gap + 10, 0, 0], axes: axesOf(HOME.rotation), half: [10, 500, 500] })
  assert.equal(touches(cyl, wallAt(0)), true)
  assert.equal(touches(cyl, wallAt(1)), false)
  assert.equal(touches(cyl, wallAt(9), 10), true)
  assert.equal(touches(cyl, wallAt(11), 10), false)
})

test('with room asked around the part, or a little of it given away, no touch is missed and none is made up', () => {
  const r = random(11), yes = { said: 0, kept: 0 }
  for (let i = 0; i < 4000; i++) {
    const turn = () => axesOf(quatFromRpy(r(-3, 3), r(-3, 3), r(-3, 3)))
    const wide = r(5, 90), cyl = { part: 'c', round: true, center: [r(-300, 300), r(-300, 300), r(-300, 300)], axes: turn(), half: [wide, wide, r(3, 300)] }
    const box = { center: [0, 0, 0], axes: turn(), half: [r(1, 200), r(1, 200), r(1, 200)] }
    // How far the cylinder's axis stays from the box, place by place: the true distance is at most half a step less.
    const places = 400, step = 2 * cyl.half[2] / places
    const away = (/** @type {number} */ k) => Math.hypot(...box.axes.map((ax, j) => Math.max(0, Math.abs([0, 1, 2].reduce((sum, m) => sum + ax[m] * (cyl.center[m] + cyl.axes[2][m] * (k * step - cyl.half[2])), 0)) - box.half[j])))
    const axis = Math.min(...Array.from({ length: places + 1 }, (_, k) => away(k)))
    for (const clearance of [-5, 0, 10, 40]) {
      const said = touches(cyl, box, clearance)
      if (axis - step / 2 > wide + clearance + 1e-5) { yes.kept++; assert.equal(said, false, `case ${i}, ${clearance} mm: the axis is ${axis} mm away from a cylinder ${wide} wide`) }
      // The axis itself reaches in: whatever the width, that is a touch.
      if (clearance >= 0 && axis === 0) { yes.said++; assert.equal(said, true, `case ${i}, ${clearance} mm: the axis is in the box`) }
    }
  }
  assert.ok(yes.said > 1000 && yes.kept > 1000, `both sides are asked: ${JSON.stringify(yes)}`)
})

test('a place along the axis that only just comes near enough is found, wherever on it that is', () => {
  // A cylinder passes the edge of a box crosswise: the nearest place is where they cross, and nowhere else is near.
  const box = { center: [0, 0, 0], axes: axesOf(HOME.rotation), half: [50, 50, 50] }
  for (let at = -290; at <= 290; at += 7) for (const [gap, met] of /** @type {[number, boolean][]} */ ([[9.9, true], [10.1, false]])) {
    const side = Math.SQRT1_2, out = (20 + gap) * side
    const cyl = { part: 'c', round: true, axes: [[side, 0, side], [0, 1, 0], [-side, 0, side]], half: [20, 20, 300],
      center: [50 + out - side * at, 0, 50 + out + side * at] }
    assert.equal(touches(cyl, box, 10), met, `${gap} mm away, ${at} mm from the middle`)
  }
})

test('a pose leaves the next one as it is: what is kept of a part is not of a pose', () => {
  const r = random(5), arm = armBodyFromUrdf(urdf('skeleton_arm'), ROBOT_REST_POSE), tool = toolBody(toolParts(null, 0.15))
  const ask = (/** @type {number[]} */ q, a = arm) => { const posed = posedParts(a, tool, HOME, q), last = posed.turning(0); return [...posed.fixed, ...last.arm, ...last.tool] }
  const first = Array.from({ length: 6 }, () => r(-3, 3)), before = structuredClone(ask(first))
  for (let i = 0; i < 20; i++) ask(Array.from({ length: 6 }, () => r(-3, 3)))
  assert.deepEqual(ask(first), before)
  assert.deepEqual(ask(first, armBodyFromUrdf(urdf('skeleton_arm'), ROBOT_REST_POSE)), before, 'nor of the arm read before')
})
