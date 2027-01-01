/**
 * Is what an arm is DRAWN as the same arm the checks judge, and are both where
 * the manufacturer says the real one is?
 *
 * Each model has two bundled URDFs (`ROBOT_MODELS`): `urdf`, the skeleton — the
 * ONE source of kinematics, TCP seed and reach envelope (ADR-088, ADR-141), and
 * the cylinders the checks and the STEP export read — and `realisticUrdf`, what
 * the screen shows. Both are cylinders. No manufacturer's 3D data is shipped
 * (ADR-261), so nothing here can be asked of a mesh: what the maker's own files
 * say is written down below as numbers, each with where it was read.
 *
 * Two questions, asked of every model:
 *   1. the look has the skeleton's joints, so the tool and the TCP marker stand
 *      on the drawn flange;
 *   2. the parts lie and end where the maker's do. Agreeing joint ORIGINS is not
 *      agreeing SILHOUETTES: the shoulder offset is a sum the kinematics never
 *      splits, and nothing in them says where a part ends (Issue #640).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { parseUrdfChain, restPoseToQ } from './robotics/UrdfChain.js'
import { movableJoints, forwardKinematics } from './robotics/Kinematics.js'
import { ROBOT_REST_POSE } from './domain/robotConfig.js'
import { ROBOT_MODELS } from './domain/robotModel.js'
import { COLOR, COLOR_RULES } from './theme/tokens.js'
import { contrastRatio, hslOf, hueDistance, isNeutral } from './theme/colorMath.js'

const path = (rel) => fileURLToPath(new URL(rel, import.meta.url))

const SKELETON_URDF   = readFileSync(path(`../${ROBOT_MODELS.ur5e.urdf}`), 'utf8')
const SKELETON_JOINTS = movableJoints(parseUrdfChain(SKELETON_URDF))

function attrNums(tag, attr) {
  const m = tag.match(new RegExp(`${attr}="([^"]*)"`))
  return m ? m[1].trim().split(/\s+/).map(Number) : [0, 0, 0]
}

function assertClose(actual, expected, msg, eps = 1e-6) {
  assert.equal(actual.length, expected.length, msg)
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) < eps,
      `${msg}: [${actual}] vs [${expected}] (index ${i})`)
  }
}

/**
 * What Universal Robots' own UR5e files say, in metres, each in its link's frame.
 * Read on 2027-01-01, before the files were removed from this repository (ADR-261),
 * from `ur_description` of https://github.com/ros-industrial/universal_robot at
 * 6507bb6756d0065d49b76230ff55f875f099a827: the joints and the planes of the two long
 * bones are the numbers in `urdf/ur5e.urdf`, the ends are the lowest and highest vertex of
 * `meshes/ur5e/visual/base.dae` and of `forearm.dae` past the axis of wrist_1.
 * `radii`: the footprint (151 mm across), wrist 3 (75) and the tool flange (63) are printed in the
 * drawings of the UR5e technical specification (December 2026); the others were cut out of the
 * same meshes. `tubes` is [how far from the link's joint, radius]: both tubes are thicker beside a joint.
 */
const UR5E_MEASURED = Object.freeze({
  joints: {
    shoulder_pan_joint:  { xyz: [0, 0, 0.1625],       rpy: [0, 0, 0] },
    shoulder_lift_joint: { xyz: [0, 0, 0],            rpy: [1.570796327, 0, 0] },
    elbow_joint:         { xyz: [-0.425, 0, 0],       rpy: [0, 0, 0] },
    wrist_1_joint:       { xyz: [-0.3922, 0, 0.1333], rpy: [0, 0, 0] },
    wrist_2_joint:       { xyz: [0, -0.0997, 0],      rpy: [1.570796327, 0, 0] },
    wrist_3_joint:       { xyz: [0, 0.0996, 0],       rpy: [1.570796327, 3.141592654, 3.141592654] },
  },
  upperArmPlane: 0.138, forearmPlane: 0.007,
  base: [0, 0.09910], forearmWristEnd: [-0.04945, 0.06045],
  radii: {
    base: 0.0755, shoulder: 0.0601, upperArmJoint: 0.0585, elbow: 0.0579, forearmWrist: 0.0391, wrist1: 0.0378, wrist2: 0.0382, wrist3: 0.0375, flange: 0.0315,
    tubes: { upper_arm_link: [[0.07, 0.0582], [0.1, 0.0430], [0.3, 0.0430], [0.35, 0.0581]], forearm_link: [[0.07, 0.0484], [0.1, 0.0382], [0.3, 0.0380]] },
  },
})
const UR5E_END_TOLERANCE = 1e-4   // the sizes in the URDFs are rounded to 0.1 mm

test("the UR5e skeleton has the six movable joints of the maker's file, at their origins", () => {
  assert.deepEqual(SKELETON_JOINTS.map(j => j.name), Object.keys(UR5E_MEASURED.joints))
  for (const joint of SKELETON_JOINTS) {
    const { xyz, rpy } = UR5E_MEASURED.joints[joint.name]
    assertClose(joint.origin.xyz, xyz, `${joint.name} xyz`)
    assertClose(joint.origin.rpy, rpy, `${joint.name} rpy`)
    assertClose(joint.axis, [0, 0, 1], `${joint.name} axis`)
  }
})

/** The origins of the shapes `linkName` is drawn from. */
function linkVisualOrigins(urdfText, linkName) {
  const block = urdfText.match(new RegExp(`<link\\s+name="${linkName}"\\s*>([\\s\\S]*?)</link>`))
  assert.ok(block, `no <link name="${linkName}">`)
  return [...block[1].matchAll(/<visual>([\s\S]*?)<\/visual>/g)].map(([, v]) => {
    const tag = v.match(/<origin\b[^>]*>/)
    return tag ? { xyz: attrNums(tag[0], 'xyz'), rpy: attrNums(tag[0], 'rpy') } : null
  })
}

/** The ends of the upright cylinders `urdfText` draws for `linkName`, in that link's frame, metres. */
function uprightCylinders(linkName, urdfText) {
  const block = urdfText.match(new RegExp(`<link\\s+name="${linkName}"\\s*>([\\s\\S]*?)</link>`))[1]
  return [...block.matchAll(/<visual>([\s\S]*?)<\/visual>/g)].flatMap(([, v]) => {
    const origin = v.match(/<origin\b[^>]*>/)[0], length = attrNums(v.match(/<cylinder\b[^>]*>/)[0], 'length')[0]
    const [x, y, z] = attrNums(origin, 'xyz')
    return attrNums(origin, 'rpy').every(a => a === 0) ? [{ x, y, from: z - length / 2, to: z + length / 2 }] : []
  })
}

test('the UR5e skeleton and its look both have their parts where the maker has them', () => {
  for (const file of [ROBOT_MODELS.ur5e.urdf, ROBOT_MODELS.ur5e.realisticUrdf]) {
    const text = readFileSync(path(`../${file}`), 'utf8')
    for (const [link, plane] of [['upper_arm_link', UR5E_MEASURED.upperArmPlane], ['forearm_link', UR5E_MEASURED.forearmPlane]]) {
      // The long bone is the one laid along -X (rpy pitch = π/2); knuckles run along +Z.
      const bone = linkVisualOrigins(text, link).find(o => o && Math.abs(o.rpy[1] - Math.PI / 2) < 1e-6)
      assert.ok(bone, `${file}: ${link} has no -X bone`)
      assertClose([bone.xyz[2]], [plane], `${file}: the plane of ${link}'s long bone`)
    }
    const base = uprightCylinders('base_link', text), top = Math.max(...base.map(c => c.to))
    assertClose([Math.min(...base.map(c => c.from)), top], UR5E_MEASURED.base, `${file}: base_link ends`, UR5E_END_TOLERANCE)
    const pan = SKELETON_JOINTS[0].origin.xyz[2], barrel = Math.min(...uprightCylinders('shoulder_link', text).map(c => c.from))
    assert.ok(pan + barrel < top, `${file}: a gap of ${(pan + barrel - top) * 1000} mm below the shoulder`)
    const wristX = SKELETON_JOINTS.find(j => j.name === 'wrist_1_joint').origin.xyz[0]
    const wrist = uprightCylinders('forearm_link', text).filter(c => Math.abs(c.x - wristX) < 1e-9)
    assertClose([Math.min(...wrist.map(c => c.from))], [UR5E_MEASURED.forearmWristEnd[0]], `${file}: the far side of the forearm`, UR5E_END_TOLERANCE)
    assert.ok(Math.max(...wrist.map(c => c.to)) > UR5E_MEASURED.forearmWristEnd[1] - UR5E_END_TOLERANCE, `${file}: the near side of the forearm is inside the cylinder`)
  }
})

test('the wrist end of the UR5e skeleton goes on to the wrist_1 joint — nothing else stands between them there', () => {
  const [wx, , wz] = SKELETON_JOINTS.find(j => j.name === 'wrist_1_joint').origin.xyz
  const wrist = uprightCylinders('forearm_link', SKELETON_URDF).find(c => Math.abs(c.x - wx) < 1e-9)
  assertClose([wrist.to], [wz], 'the wrist_1 joint', UR5E_END_TOLERANCE)
})

/**
 * What the maker publishes of the UR20 (its 3D data was never opened — ADR-179 D6):
 * the planes of the two long bones in `config/ur20/visual_parameters.yaml` of
 * Universal_Robots_ROS2_Description (BSD-3-Clause), the rest read off the drawing "Dimensions
 * and reach UR20" of its technical specification, good to about 3 mm. Metres, in the link's frame.
 * Of `radii`, the footprint (245 mm across) and wrist 3 with the tool flange (100) are printed there.
 */
const UR20_PUBLISHED = { upperArmPlane: 0.260, forearmPlane: 0.043, baseTop: 0.108, footprint: 0.245, wristEnd: -0.012, read: 0.003,
  radii: {
    base: 0.1225, shoulder: 0.091, upperArmJoint: 0.091, elbow: 0.0755, forearmWrist: 0.050, wrist1: 0.050, wrist2: 0.050, wrist3: 0.050, flange: 0.050,
    tubes: { upper_arm_link: [[0.15, 0.091], [0.25, 0.0775], [0.5, 0.0755], [0.75, 0.0755]], forearm_link: [[0.1, 0.0755], [0.2, 0.063], [0.3, 0.058], [0.4, 0.056], [0.5, 0.054], [0.6, 0.0525], [0.7, 0.0505]] },
  },
}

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

/** Every cylinder of `linkName`: where, which way it lies (its rpy), how thick, how long. */
function cylindersOf(linkName, urdfText) {
  const block = urdfText.match(new RegExp(`<link\\s+name="${linkName}"\\s*>([\\s\\S]*?)</link>`))[1]
  return [...block.matchAll(/<visual>([\s\S]*?)<\/visual>/g)].map(([, v]) => {
    const origin = v.match(/<origin\b[^>]*>/)[0], cylinder = v.match(/<cylinder\b[^>]*>/)[0]
    return { xyz: attrNums(origin, 'xyz'), rpy: attrNums(origin, 'rpy'), radius: attrNums(cylinder, 'radius')[0], length: attrNums(cylinder, 'length')[0] }
  })
}

// A housing is one cylinder, good to `housing`. A tube that narrows is a few cylinders in a row, good to `tube`.
for (const [id, radii, housing, tube] of /** @type {const} */ ([['ur5e', UR5E_MEASURED.radii, 0.0025, 0.0025], ['ur20', UR20_PUBLISHED.radii, 0.003, 0.005]])) {
  test(`${id}: the skeleton and its look are as thick as the maker's arm, link by link`, () => {
    for (const file of [ROBOT_MODELS[id].urdf, ROBOT_MODELS[id].realisticUrdf]) {
      const text = readFileSync(path(`../${file}`), 'utf8')
      const isUpright = c => c.rpy.every(a => a === 0), isTube = c => Math.abs(c.rpy[1] - Math.PI / 2) < 1e-6
      const widest = (link, keep = (/** @type {any} */ _c) => true) => Math.max(...cylindersOf(link, text).filter(keep).map(c => c.radius))
      const same = (what, drawn, wanted, good) => assert.ok(Math.abs(drawn - wanted) <= good + 1e-9, `${file}: ${what} is ${drawn * 2000} mm across, the maker's ${wanted * 2000}`)
      same('the base', widest('base_link'), radii.base, 1e-4)
      same('the shoulder', widest('shoulder_link'), radii.shoulder, housing)
      same('the upper arm at the shoulder', widest('upper_arm_link', c => isUpright(c) && c.xyz[0] === 0), radii.upperArmJoint, housing)
      same('the elbow', widest('forearm_link', c => isUpright(c) && c.xyz[0] === 0), radii.elbow, housing)
      same('the wrist end of the forearm', widest('forearm_link', c => isUpright(c) && c.xyz[0] !== 0), radii.forearmWrist, housing)
      for (const c of cylindersOf('wrist_1_link', text)) same('a part of wrist 1', c.radius, radii.wrist1, housing)
      for (const c of cylindersOf('wrist_2_link', text)) same('a part of wrist 2', c.radius, radii.wrist2, housing)
      same('wrist 3', widest('wrist_3_link'), radii.wrist3, housing)
      same('the tool flange', cylindersOf('wrist_3_link', text).at(-1).radius, radii.flange, 1e-4)
      for (const [link, points] of Object.entries(radii.tubes)) for (const [from, wanted] of points) {
        const there = cylindersOf(link, text).filter(c => isTube(c) && Math.abs(c.xyz[0] + from) <= c.length / 2)
        assert.ok(there.length, `${file}: ${link} has no tube ${from * 1000} mm from its joint`)
        same(`${link} ${from * 1000} mm from its joint`, Math.max(...there.map(c => c.radius)), wanted, tube)
      }
    }
  })
}

// ── The look and the judged arm are ONE arm — every catalog row is asked, so a third
// model cannot ship a look whose joints nobody compared (原則 #31). ──

for (const model of Object.values(ROBOT_MODELS)) {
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

/** The colours a look declares, as hex: URDFLoader takes the numbers of a URDF as linear light. */
function coloursOf(urdfText) {
  const shown = c => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0')
  return Object.fromEntries([...urdfText.matchAll(/<material name="([^"]+)">\s*<color rgba="([^"]+)"/g)]
    .map(([, name, rgba]) => [name, `#${rgba.split(' ').slice(0, 3).map(c => shown(Number(c))).join('')}`]))
}

test('the housing of the shoulder lift starts past the axis of the turning one: no piece of it comes out at the back', () => {
  for (const { id, realisticUrdf } of Object.values(ROBOT_MODELS)) {
    const text = readFileSync(path(`../${realisticUrdf}`), 'utf8')
    for (const c of uprightCylinders('upper_arm_link', text)) assert.ok(c.from >= 0, `${id}: a housing of the upper arm starts ${-c.from * 1000} mm behind the shoulder's axis`)
  }
})

test('the looks share their colours, each stands out from the backdrop, and the hue of "it touches here" is on the base alone', () => {
  const looks = Object.values(ROBOT_MODELS).map(m => readFileSync(path(`../${m.realisticUrdf}`), 'utf8'))
  const colours = coloursOf(looks[0])
  for (const text of looks) {
    assert.deepEqual(coloursOf(text), colours)
    for (const [, link, block] of text.matchAll(/<link name="([^"]+)">([\s\S]*?)<\/link>/g)) for (const [, used] of block.matchAll(/<material name="([^"]+)"\/>/g)) {
      assert.ok(colours[used], `${link} is drawn in "${used}", which the file does not declare`)
      const marks = !isNeutral(colours[used], COLOR_RULES.neutralMaxSaturation) && hueDistance(Number(hslOf(colours[used]).hue), Number(hslOf(COLOR.cautionTone).hue)) < 30
      assert.ok(!marks || link === 'base_link', `${link} is drawn in ${colours[used]}, the hue a touch is marked with`)
    }
  }
  for (const [name, hex] of Object.entries(colours)) for (const ground of ['backdropCenter', 'backdropEdge']) {
    assert.ok(contrastRatio(hex, COLOR[ground]) >= COLOR_RULES.minEntityContrast, `${name} ${hex} on ${ground}: ${contrastRatio(hex, COLOR[ground]).toFixed(2)}`)
  }
})

test("no manufacturer's 3D data is shipped: public/robot holds URDFs of cylinders and nothing else (ADR-261)", () => {
  const files = readdirSync(path('../public/robot'), { recursive: true }).map(String).sort()
  assert.deepEqual(files, Object.values(ROBOT_MODELS).flatMap(m => [m.urdf, m.realisticUrdf]).map(f => f.replace('public/robot/', '')).sort())
  for (const file of files) assert.equal(/<mesh\b/.test(readFileSync(path(`../public/robot/${file}`), 'utf8')), false, `${file} names a mesh`)
})
