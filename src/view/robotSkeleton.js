/**
 * robotSkeleton — the single bundled source of every robot ARM the app can draw
 * (ADR-088, one row per model since ADR-179).
 *
 * BROWSER-ONLY MODULE. It is the *only* place the URDF texts are imported (via
 * Vite `?raw`), so `import.meta`/`?raw` never leaks into a module the
 * `node --test` lane executes (SceneService is imported by node tests; this
 * module must stay out of that graph — it is imported only by main.js/view).
 *
 * WHY (ADR-088 §1.1): a URDF is the single authority for its arm's kinematics.
 * Bundling it once and deriving EVERYTHING the app knows about that arm from the
 * one string — the drawn chain (`RobotStage` parses `urdfText`), the flange the
 * scene composes the tcp through (`flangeRestPose`), the `robot.kinematics` the
 * solver is told about, the joint order, the FK chain of the approximate preview
 * and the reach envelope — means none of them can describe a different arm.
 *
 * ADR-179 D4: there is one such bundle PER MODEL, keyed by the model catalog's
 * id (`ROBOT_MODELS`). Which bundle a robot reads is decided by its base frame's
 * declaration (`robotModelOf`), never by a global "the arm" — two models stand
 * in one scene, and a robot whose model is undeclared reads none.
 */

import ur5eUrdfText from '../../public/robot/skeleton_arm.urdf?raw'
import ur20UrdfText from '../../public/robot/skeleton_ur20.urdf?raw'
import ur20PrimitiveVisualUrdfText from '../../public/robot/ur20_primitive_visual.urdf?raw'
import { ROBOT_REST_POSE } from '../domain/robotConfig.js'
import { deriveFlangeRestPose, parseUrdfChain } from '../robotics/UrdfChain.js'
import { armFromUrdf } from '../context/ArmPreconditions.js'
import { kinematicsDeclarationFromUrdf } from '../domain/robotKinematics.js'
import { movableJoints } from '../robotics/Kinematics.js'
import { mToMM } from '../domain/worldUnits.js'
import { ROBOT_MODELS, ROBOT_MODEL_ID, reachEnvelopeFor } from '../domain/robotModel.js'

/**
 * The bundled URDF text of each model. Keyed by the catalog id, and checked
 * against the catalog's own `urdf` paths by `src/RobotModelAgreement.test.js`
 * (this module cannot be imported there — `?raw`), so a row whose file is not
 * bundled fails before it can boot.
 */
const URDF_TEXT_BY_MODEL = Object.freeze({
  [ROBOT_MODEL_ID.UR5E]: ur5eUrdfText,
  [ROBOT_MODEL_ID.UR20]: ur20UrdfText,
})

/**
 * The bundled URDF of each model whose realistic look is built from primitives
 * (`REALISTIC_LOOK.PRIMITIVES`, ADR-179 S4). Small (cylinders only), so it is
 * bundled rather than fetched. Checked against the catalog's `realisticUrdf`
 * paths by `src/RobotModelAgreement.test.js`, and its joints against the
 * skeleton's by `src/RobotVisualStyleAgreement.test.js`.
 */
const REALISTIC_URDF_TEXT_BY_MODEL = Object.freeze({
  [ROBOT_MODEL_ID.UR20]: ur20PrimitiveVisualUrdfText,
})

/**
 * Everything the app derives from ONE model's URDF.
 *
 * - `flangeRestPose` — the flange (tool0) pose at the shared rest pose in the
 *   robot BASE frame (ADR-151), position in the mm-scale scene (ADR-136). The
 *   scene composes each robot's tcp as base ∘ this ∘ tool mount.
 * - `chain` — the FK chain of the approximate arm preview (ADR-144).
 * - `kinematics` — the wire-shaped `robot.kinematics` (ADR-127 / DEF-030); null
 *   when the URDF stops being UR-shaped (ADR-127 D3's naive cone judgement).
 * - `jointNames` — the movable joints in chain order (ADR-135 D3), the order the
 *   solver's bare `joints` array is in.
 * - `reach` — the model's declared envelope when the drawn chain agrees with it,
 *   else null (ADR-141 / ADR-120).
 *
 * @param {string} id  a `ROBOT_MODELS` id
 */
function armOf(id) {
  const model = ROBOT_MODELS[id]
  const urdfText = URDF_TEXT_BY_MODEL[id]
  if (!urdfText) {
    throw new Error(`robotSkeleton: model "${id}" has a catalog row but no bundled URDF (${model.urdf})`)
  }
  const { position, quaternion } = deriveFlangeRestPose(urdfText, ROBOT_REST_POSE)
  const chain = parseUrdfChain(urdfText)
  const kinematics = kinematicsDeclarationFromUrdf(urdfText)
  return Object.freeze({
    id,
    label: model.label,
    urdfText,
    // How the realistic look is built, and — for a primitive build — the
    // bundled URDF it is drawn from (`view/realisticRobotAsset.js` reads both).
    realisticLook: model.realisticLook,
    realisticUrdfText: model.realisticUrdf === null ? null : realisticUrdfTextOf(id, model.realisticUrdf),
    flangeRestPose: Object.freeze({
      position:   Object.freeze({ x: mToMM(position.x), y: mToMM(position.y), z: mToMM(position.z) }),
      quaternion: Object.freeze({ ...quaternion }),
    }),
    chain,
    kinematics,
    jointNames: Object.freeze(movableJoints(chain).map(j => j.name)),
    reach: reachEnvelopeFor(kinematics, id),
  })
}

/** A row that names a realistic URDF must have it bundled — throw at boot, never draw nothing. */
function realisticUrdfTextOf(id, file) {
  const text = REALISTIC_URDF_TEXT_BY_MODEL[id]
  if (!text) throw new Error(`robotSkeleton: model "${id}" names a realistic URDF that is not bundled (${file})`)
  return text
}

/**
 * One derived arm per catalog row (ADR-179 D4) — every row, so a row added to
 * the catalog without its URDF throws here at boot rather than drawing nothing.
 * @type {Readonly<Record<string, ReturnType<typeof armOf>>>}
 */
export const ROBOT_ARMS = Object.freeze(
  Object.fromEntries(Object.keys(ROBOT_MODELS).map(id => [id, armOf(id)])))

/**
 * The flange rest pose per model — the one table `SceneService` is handed
 * (ADR-151 / ADR-179 D4).
 * @type {Readonly<Record<string, {position: object, quaternion: object}>>}
 */
export const FLANGE_REST_POSE_BY_MODEL = Object.freeze(
  Object.fromEntries(Object.values(ROBOT_ARMS).map(a => [a.id, a.flangeRestPose])))

/** The arm as the checks judge it (ADR-197 D9) — from the same URDF as the drawn one. */
const JUDGED_ARMS = Object.freeze(
  Object.fromEntries(Object.values(ROBOT_ARMS).map(a => [a.id, armFromUrdf(a.id, a.urdfText)])))

/** @param {string} modelId  a `ROBOT_MODELS` id */
export function judgedArmOf(modelId) {
  const arm = JUDGED_ARMS[modelId]
  if (!arm) throw new Error(`judgedArmOf: no arm for model "${modelId}"`)
  return arm
}
