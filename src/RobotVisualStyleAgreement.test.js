/**
 * Is the "realistic" render style the SAME arm as the bundled skeleton?
 * (`src/view/robotVisualStyle.js` / `RobotStage.setRenderStyle`)
 *
 * The skeleton (`public/robot/skeleton_arm.urdf`) stays the ONE source of
 * kinematics/TCP-seed/reach-envelope (ADR-088, ADR-141) — the realistic URDF
 * (`public/robot/ur5e_visual/urdf/ur5e.urdf`, Universal Robots' own file,
 * unmodified) never feeds any of that. So this is not a second source in the
 * §1.1 sense, PROVIDED its joint origins agree with the skeleton's — if they
 * ever drift, the two render styles would silently draw two different arms.
 * That is the one fact this file exists to keep loud.
 *
 * Cannot use `parseUrdfChain` (`robotics/UrdfChain.js`) on the realistic file
 * directly: it is scoped to a single serial chain (its own documented
 * non-goal), and the official file has three fixed-joint branches off
 * `base_link` / `wrist_3_link` (the ROS-Industrial `base`/`flange`/`tool0`
 * frames) that are not part of the movable chain. So the six movable joints
 * are compared by NAME with a small local extraction instead of widening that
 * parser's contract for a one-off check.
 *
 * PER-JOINT agreement is necessary but was NOT sufficient: the official file
 * also roots its movable chain through an extra FIXED joint,
 * `base_link-base_link_inertia` (rpy `0 0 π`), that `skeleton_arm.urdf` does
 * not have (`domain/robotVisualStyle.js: REALISTIC_BASE_YAW_CORRECTION`'s
 * docstring). Six matching RELATIVE joint origins say nothing about that
 * shared root, so the tests below also run actual forward kinematics on both
 * chains (with `RobotStage`'s correction applied to the realistic one) and
 * assert the resulting flange POSE agrees — the same class of check ADR-146's
 * cross-language fixtures run, aimed at the one fact this file exists to keep
 * loud: "the TCP marker lands where the drawn arm's flange actually is."
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { parseUrdfChain, restPoseToQ } from './robotics/UrdfChain.js'
import { movableJoints, forwardKinematics, quatFromRpy, quatRotateVec } from './robotics/Kinematics.js'
import { REALISTIC_BASE_YAW_CORRECTION } from './domain/robotVisualStyle.js'
import { ROBOT_REST_POSE } from './domain/robotConfig.js'

const path = (rel) => fileURLToPath(new URL(rel, import.meta.url))

const SKELETON_URDF   = readFileSync(path('../public/robot/skeleton_arm.urdf'), 'utf8')
const REALISTIC_URDF  = readFileSync(path('../public/robot/ur5e_visual/urdf/ur5e.urdf'), 'utf8')
const REALISTIC_DIR   = path('../public/robot/ur5e_visual')

const SKELETON_JOINTS = movableJoints(parseUrdfChain(SKELETON_URDF))

function attrNums(tag, attr) {
  const m = tag.match(new RegExp(`${attr}="([^"]*)"`))
  return m ? m[1].trim().split(/\s+/).map(Number) : [0, 0, 0]
}

/**
 * The named `<joint name="…">…</joint>` block's origin xyz/rpy and axis, from
 * raw URDF text. Requires a `type="…"` attribute so this matches the actual
 * kinematic joint and not a bare `<joint name="…">` stub inside a
 * `<transmission>` block (the official file declares one of those per joint,
 * BEFORE the real joint definition — the first `.match()` would otherwise
 * silently grab the stub, which carries no origin/axis at all).
 */
function namedJoint(urdfText, name) {
  const block = urdfText.match(
    new RegExp(`<joint\\s+name="${name}"\\s+type="[^"]+"[^>]*>([\\s\\S]*?)</joint>`))
  assert.ok(block, `no kinematic <joint name="${name}" type="…"> in the realistic URDF`)
  const originTag = block[1].match(/<origin\b[^>]*>/)
  const axisTag = block[1].match(/<axis\b[^>]*>/)
  return {
    origin: originTag
      ? { xyz: attrNums(originTag[0], 'xyz'), rpy: attrNums(originTag[0], 'rpy') }
      : { xyz: [0, 0, 0], rpy: [0, 0, 0] },
    axis: axisTag ? attrNums(axisTag[0], 'xyz') : null,
  }
}

function assertClose(actual, expected, msg, eps = 1e-6) {
  assert.equal(actual.length, expected.length, msg)
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) < eps,
      `${msg}: [${actual}] vs [${expected}] (index ${i})`)
  }
}

test('the skeleton has exactly the six UR movable joints this file assumes', () => {
  assert.deepEqual(SKELETON_JOINTS.map(j => j.name), [
    'shoulder_pan_joint', 'shoulder_lift_joint', 'elbow_joint',
    'wrist_1_joint', 'wrist_2_joint', 'wrist_3_joint',
  ])
})

for (const joint of SKELETON_JOINTS) {
  test(`realistic URDF's "${joint.name}" origin agrees with the skeleton's`, () => {
    const real = namedJoint(REALISTIC_URDF, joint.name)
    assertClose(real.origin.xyz, joint.origin?.xyz ?? [0, 0, 0], `${joint.name} xyz`)
    assertClose(real.origin.rpy ?? [0, 0, 0], joint.origin?.rpy ?? [0, 0, 0], `${joint.name} rpy`)
    if (joint.axis) assertClose(real.axis ?? [0, 0, 0], joint.axis, `${joint.name} axis`)
  })
}

test('REALISTIC_BASE_YAW_CORRECTION still matches the fixed joint it exists to cancel', () => {
  const baseFixed = namedJoint(REALISTIC_URDF, 'base_link-base_link_inertia')
  assertClose(baseFixed.origin.xyz, [0, 0, 0], 'base_link-base_link_inertia xyz')
  assert.ok(Math.abs(baseFixed.origin.rpy[2] - REALISTIC_BASE_YAW_CORRECTION) < 1e-6,
    `base_link-base_link_inertia rpy.z (${baseFixed.origin.rpy[2]}) no longer matches ` +
    `REALISTIC_BASE_YAW_CORRECTION (${REALISTIC_BASE_YAW_CORRECTION}) — RobotStage's ` +
    'correction needs updating, not just this constant')
})

test("with the yaw correction applied, the realistic chain's flange pose agrees with the skeleton's (forward kinematics)", () => {
  const skeletonChain = { joints: SKELETON_JOINTS }
  const skeletonFk = forwardKinematics(skeletonChain, restPoseToQ(skeletonChain, ROBOT_REST_POSE))

  // Independently reconstructed from the REALISTIC file's own declared values
  // (not copied from SKELETON_JOINTS) — this is what actually loads at
  // runtime: RobotStage's yaw correction, then the file's own fixed root
  // joint, then its own six movable joints.
  const baseFixed = namedJoint(REALISTIC_URDF, 'base_link-base_link_inertia')
  const realisticChain = {
    joints: [
      { name: 'yaw_correction', type: 'fixed',
        origin: { xyz: [0, 0, 0], rpy: [0, 0, REALISTIC_BASE_YAW_CORRECTION] } },
      { name: 'base_link-base_link_inertia', type: 'fixed', origin: baseFixed.origin },
      ...SKELETON_JOINTS.map(j => {
        const real = namedJoint(REALISTIC_URDF, j.name)
        return { name: j.name, type: j.type, axis: real.axis ?? undefined, origin: real.origin }
      }),
    ],
  }
  const realisticFk = forwardKinematics(realisticChain, restPoseToQ(realisticChain, ROBOT_REST_POSE))

  assertClose(
    [realisticFk.position.x, realisticFk.position.y, realisticFk.position.z],
    [skeletonFk.position.x, skeletonFk.position.y, skeletonFk.position.z],
    'flange position (this is what the TCP marker sits at)')

  // Quaternions double-cover SO(3): q and -q are the SAME rotation, so compare
  // via |dot product| rather than raw components (both signs are correct).
  const dot = realisticFk.quaternion.x * skeletonFk.quaternion.x
    + realisticFk.quaternion.y * skeletonFk.quaternion.y
    + realisticFk.quaternion.z * skeletonFk.quaternion.z
    + realisticFk.quaternion.w * skeletonFk.quaternion.w
  assert.ok(Math.abs(Math.abs(dot) - 1) < 1e-6,
    `flange orientation mismatch (|dot|=${Math.abs(dot)}, expected ≈1)`)
})

test('every VISUAL mesh the realistic URDF references actually ships in public/robot/ur5e_visual', () => {
  // Collision meshes are deliberately not shipped (NOTICE.md) — urdf-loader's
  // `parseCollision` defaults to `false`, so `RobotStage` never requests them.
  const refs = [...REALISTIC_URDF.matchAll(/filename="package:\/\/ur_description\/(meshes\/ur5e\/visual\/[^"]+)"/g)]
  assert.ok(refs.length > 0, 'no visual package:// mesh refs found — did the URDF change shape?')
  for (const [, relPath] of refs) {
    assert.ok(existsSync(path(`../public/robot/ur5e_visual/${relPath}`)),
      `referenced mesh "${relPath}" is missing from public/robot/ur5e_visual`)
  }
})

test('provenance is declared, not silent (Apache-2.0 source)', () => {
  assert.ok(existsSync(`${REALISTIC_DIR}/LICENSE.txt`))
  assert.ok(existsSync(`${REALISTIC_DIR}/NOTICE.md`))
})

/**
 * Agreeing joint ORIGINS is not agreeing SILHOUETTES. The UR shoulder offset
 * (d4 = 0.1333) is a sum the kinematics never splits, but the real arm splits
 * it: the upper arm runs 0.138 out along the lift axis and the forearm comes
 * back to 0.007, leaving only a short rise at the wrist. The skeleton used to
 * draw both bones on the joint plane (z=0) and the whole offset at wrist_1 —
 * same DH, visibly different arm, and every joint-origin test above stayed
 * green. So the PLANE each long bone is drawn on is asked here, against the
 * plane the official mesh is placed on.
 */
function linkVisualOrigins(urdfText, linkName) {
  const block = urdfText.match(new RegExp(`<link\\s+name="${linkName}"\\s*>([\\s\\S]*?)</link>`))
  assert.ok(block, `no <link name="${linkName}">`)
  return [...block[1].matchAll(/<visual>([\s\S]*?)<\/visual>/g)].map(([, v]) => {
    const tag = v.match(/<origin\b[^>]*>/)
    return tag ? { xyz: attrNums(tag[0], 'xyz'), rpy: attrNums(tag[0], 'rpy') } : null
  })
}

for (const link of ['upper_arm_link', 'forearm_link']) {
  test(`the skeleton draws ${link}'s long bone on the same plane as the UR mesh`, () => {
    const [meshOrigin] = linkVisualOrigins(REALISTIC_URDF, link)
    // The long bone is the one laid along -X (rpy pitch = π/2); knuckles run along +Z.
    const bone = linkVisualOrigins(SKELETON_URDF, link)
      .find(o => o && Math.abs(o.rpy[1] - Math.PI / 2) < 1e-6)
    assert.ok(bone, `${link} has no -X bone in the skeleton`)
    assert.ok(Math.abs(bone.xyz[2] - meshOrigin.xyz[2]) < 1e-6,
      `${link}: skeleton bone plane z=${bone.xyz[2]} vs UR mesh z=${meshOrigin.xyz[2]}`)
  })
}

/**
 * The plane a bone is drawn on says nothing about where a part ENDS. The base can
 * ran up to the shoulder joint, 64 mm past the real casting, and the forearm's wrist
 * cylinder started at the bone's axis, 57 mm short of the far side of the casting —
 * in a STEP file, where nothing is drawn over it, both showed (Issue #640). So the
 * ends of those two cylinders are asked against the ends of the official meshes.
 */
const MESH_END_TOLERANCE = 1e-4   // the sizes in the URDF are rounded to 0.1 mm

/** Every vertex of the mesh the realistic URDF draws for `linkName`, in that link's frame, metres. */
function meshPoints(linkName) {
  const block = REALISTIC_URDF.match(new RegExp(`<link\\s+name="${linkName}"\\s*>([\\s\\S]*?)</link>`))[1]
  const file = block.match(/<visual>[\s\S]*?filename="package:\/\/ur_description\/([^"]+)"/)[1]
  const dae = readFileSync(path(`../public/robot/ur5e_visual/${file}`), 'utf8')
  assert.match(dae, /<unit name="meter" meter="1"\/>\s*<up_axis>Z_UP</, `${file}: read as metres, Z up`)
  const [origin] = linkVisualOrigins(REALISTIC_URDF, linkName)
  const turn = quatFromRpy(...origin.rpy)
  const numbers = text => text.trim().split(/\s+/).map(Number)
  const positions = new Map([...dae.matchAll(/<float_array id="([^"]+)-positions-array"[^>]*>([^<]*)</g)].map(([, id, text]) => [id, numbers(text)]))
  const points = [...dae.matchAll(/<node\b[^>]*>([\s\S]*?)<\/node>/g)].flatMap(([, node]) => {
    const m = numbers(node.match(/<matrix\b[^>]*>([^<]*)</)[1])   // row by row
    const p = positions.get(node.match(/<instance_geometry url="#([^"]+)"/)[1])
    return Array.from({ length: p.length / 3 }, (_, i) => {
      const [x, y, z] = [0, 4, 8].map(r => m[r] * p[3 * i] + m[r + 1] * p[3 * i + 1] + m[r + 2] * p[3 * i + 2] + m[r + 3])
      const at = quatRotateVec(turn, { x, y, z })
      return [at.x + origin.xyz[0], at.y + origin.xyz[1], at.z + origin.xyz[2]]
    })
  })
  assert.ok(points.length > 1000 && points.flat().every(Number.isFinite), `${file}: ${points.length} vertices read`)
  return points
}

/** The ends of the upright cylinders the skeleton draws for `linkName`, in that link's frame, metres. */
function uprightCylinders(linkName, urdfText = SKELETON_URDF) {
  const block = urdfText.match(new RegExp(`<link\\s+name="${linkName}"\\s*>([\\s\\S]*?)</link>`))[1]
  return [...block.matchAll(/<visual>([\s\S]*?)<\/visual>/g)].flatMap(([, v]) => {
    const origin = v.match(/<origin\b[^>]*>/)[0], length = attrNums(v.match(/<cylinder\b[^>]*>/)[0], 'length')[0]
    const [x, y, z] = attrNums(origin, 'xyz')
    return attrNums(origin, 'rpy').every(a => a === 0) ? [{ x, y, from: z - length / 2, to: z + length / 2 }] : []
  })
}
const endsOf = (points) => points.reduce(([lo, hi], p) => [Math.min(lo, p[2]), Math.max(hi, p[2])], [Infinity, -Infinity])

test('the base can ends where the UR base mesh ends, and the shoulder barrel still reaches into it', () => {
  const [can, ...more] = uprightCylinders('base_link')
  assert.equal(more.length, 0)
  const [bottom, top] = endsOf(meshPoints('base_link_inertia'))
  assertClose([can.from, can.to], [bottom, top], 'base_link ends', MESH_END_TOLERANCE)
  const pan = SKELETON_JOINTS[0].origin.xyz[2], [barrel] = uprightCylinders('shoulder_link')
  assert.ok(pan + barrel.from < can.to, `a gap of ${(pan + barrel.from - can.to) * 1000} mm below the shoulder`)
})

test("the forearm's wrist cylinder wraps the end of the UR forearm mesh and goes on to the wrist_1 joint", () => {
  const [wx, wy, wz] = SKELETON_JOINTS.find(j => j.name === 'wrist_1_joint').origin.xyz
  const wrist = uprightCylinders('forearm_link').find(c => Math.hypot(c.x - wx, c.y - wy) < 1e-9)
  assert.ok(wrist, 'forearm_link has no cylinder on the wrist_1 axis')
  // The casting past the axis of wrist_1, seen from the elbow: nothing of the long bone is there.
  const [bottom, top] = endsOf(meshPoints('forearm_link').filter(p => p[0] < wx))
  assertClose([wrist.from], [bottom], 'the far side of the forearm', MESH_END_TOLERANCE)
  assertClose([wrist.to], [wz], 'the wrist_1 joint', MESH_END_TOLERANCE)
  assert.ok(wrist.to > top, 'the mesh ends inside the cylinder on this side too')
})

/**
 * The UR20 has no mesh here to ask (ADR-179 D6), so what the maker publishes is written down:
 * the planes of the two long bones in `config/ur20/visual_parameters.yaml` of
 * Universal_Robots_ROS2_Description (BSD-3-Clause), the rest read off the drawing "Dimensions
 * and reach UR20" of its technical specification, good to about 3 mm. Metres, in the link's frame.
 */
const UR20_PUBLISHED = { upperArmPlane: 0.260, forearmPlane: 0.043, baseTop: 0.108, footprint: 0.245, wristEnd: -0.012, read: 0.003 }

test('the UR20 skeleton and its primitive look both have their parts where the maker says the UR20 has them', () => {
  const { urdf, realisticUrdf } = ROBOT_MODELS.ur20, { read } = UR20_PUBLISHED
  for (const file of [urdf, realisticUrdf]) {
    const text = readFileSync(path(`../${file}`), 'utf8')
    for (const [link, plane] of [['upper_arm_link', UR20_PUBLISHED.upperArmPlane], ['forearm_link', UR20_PUBLISHED.forearmPlane]]) {
      const bone = linkVisualOrigins(text, link).find(o => Math.abs(o.rpy[1] - Math.PI / 2) < 1e-6)
      assertClose([bone.xyz[2]], [plane], `${file}: the plane of ${link}'s long bone`)
    }
    const base = uprightCylinders('base_link', text), joints = movableJoints(parseUrdfChain(text))
    assertClose([Math.min(...base.map(c => c.from)), Math.max(...base.map(c => c.to))], [0, UR20_PUBLISHED.baseTop], `${file}: base_link ends`, read)
    const widest = Math.max(...[...text.match(/<link\s+name="base_link"\s*>([\s\S]*?)<\/link>/)[1].matchAll(/radius="([^"]+)"/g)].map(m => Number(m[1])))
    assertClose([2 * widest], [UR20_PUBLISHED.footprint], `${file}: footprint`)
    const lowest = Math.min(...uprightCylinders('shoulder_link', text).map(c => c.from))
    assert.ok(joints[0].origin.xyz[2] + lowest <= UR20_PUBLISHED.baseTop + read, `${file}: no gap below the shoulder`)
    const wristX = joints.find(j => j.name === 'wrist_1_joint').origin.xyz[0]
    const wrist = uprightCylinders('forearm_link', text).filter(c => Math.abs(c.x - wristX) < 1e-9)
    assertClose([Math.min(...wrist.map(c => c.from))], [UR20_PUBLISHED.wristEnd], `${file}: the far side of the forearm`, read)
  }
})

// ── ADR-179 S4: the UR20's realistic look is a primitive build on ITS skeleton's joints ──
//
// The UR20 has no vendor meshes here (D6), so its realistic URDF is ours — a
// plain serial chain `parseUrdfChain` reads directly. The claim is the same as
// above, made per model: the realistic look and the judged arm are ONE arm.
// Every catalog row with a primitive look is asked, not just the UR20, so a
// third model cannot ship a look whose joints nobody compared (原則 #31).

import { ROBOT_MODELS, REALISTIC_LOOK } from './domain/robotModel.js'

for (const model of Object.values(ROBOT_MODELS).filter(m => m.realisticLook === REALISTIC_LOOK.PRIMITIVES)) {
  const skeletonText = readFileSync(path(`../${model.urdf}`), 'utf8')
  const lookText = readFileSync(path(`../${model.realisticUrdf}`), 'utf8')
  const skeleton = parseUrdfChain(skeletonText)
  const look = parseUrdfChain(lookText)

  test(`${model.id}: the primitive look has the skeleton's joints — names, origins, axes and limits`, () => {
    assert.deepEqual(look.joints.map(j => j.name), skeleton.joints.map(j => j.name))
    skeleton.joints.forEach((sj, i) => {
      const lj = look.joints[i]
      assert.equal(lj.type, sj.type, `${sj.name} type`)
      assertClose(lj.origin?.xyz ?? [0, 0, 0], sj.origin?.xyz ?? [0, 0, 0], `${sj.name} xyz`, 1e-12)
      assertClose(lj.origin?.rpy ?? [0, 0, 0], sj.origin?.rpy ?? [0, 0, 0], `${sj.name} rpy`, 1e-12)
      if (sj.axis) assertClose(lj.axis ?? [0, 0, 0], sj.axis, `${sj.name} axis`, 1e-12)
      // Limits are text-compared: the parser keeps only lower/upper, and the look
      // must not carry a different arm's effort/velocity either, even though
      // nothing reads them from it.
      const limit = (text) => text.match(new RegExp(`<joint\\s+name="${sj.name}"[\\s\\S]*?(<limit\\b[^>]*>)`))?.[1]
      assert.equal(limit(lookText), limit(skeletonText), `${sj.name} limit`)
    })
  })

  test(`${model.id}: forward kinematics of the primitive look land the flange where the skeleton's does`, () => {
    const a = forwardKinematics({ joints: movableJoints(skeleton) }, restPoseToQ({ joints: movableJoints(skeleton) }, ROBOT_REST_POSE))
    const b = forwardKinematics({ joints: movableJoints(look) }, restPoseToQ({ joints: movableJoints(look) }, ROBOT_REST_POSE))
    assertClose([b.position.x, b.position.y, b.position.z], [a.position.x, a.position.y, a.position.z], 'flange position', 1e-12)
    const dot = a.quaternion.x * b.quaternion.x + a.quaternion.y * b.quaternion.y + a.quaternion.z * b.quaternion.z + a.quaternion.w * b.quaternion.w
    assert.ok(Math.abs(Math.abs(dot) - 1) < 1e-12, `flange orientation mismatch (|dot|=${Math.abs(dot)})`)
  })

  test(`${model.id}: the primitive look ships no mesh — cylinders only (D6: no vendor geometry)`, () => {
    assert.equal(/<mesh\b/.test(lookText), false)
    assert.ok((lookText.match(/<cylinder\b/g) ?? []).length > 0)
  })

  test(`${model.id}: the tool flange's face sits on tool0 — the last link's visuals end at z = 0`, () => {
    const lastJoint = skeleton.joints[skeleton.joints.length - 1].name
    const lastLink = lookText.match(new RegExp(`<joint\\s+name="${lastJoint}"[\\s\\S]*?<child\\s+link="([^"]+)"`))[1]
    const block = lookText.match(new RegExp(`<link\\s+name="${lastLink}"\\s*>([\\s\\S]*?)</link>`))[1]
    const tops = [...block.matchAll(/<visual>([\s\S]*?)<\/visual>/g)].map(([, v]) => {
      const z = attrNums(v.match(/<origin\b[^>]*>/)[0], 'xyz')[2]
      const len = Number(v.match(/length="([^"]+)"/)[1])
      return z + len / 2
    })
    assert.ok(Math.abs(Math.max(...tops)) < 1e-9, `the flange face is at z=${Math.max(...tops)}, not on tool0`)
  })
}
