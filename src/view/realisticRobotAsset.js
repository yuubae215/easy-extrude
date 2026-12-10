// @ts-nocheck
/**
 * realisticRobotAsset (view) — the ONE place a robot's REALISTIC look is built
 * (ADR-150 D1; per model since ADR-179 S4).
 *
 * Which build a stage gets is its arm's `realisticLook` (the model catalog's
 * closed vocabulary — `REALISTIC_LOOK`), picked from `INSTANTIATE_BY_LOOK`,
 * which throws on a word it does not declare (原則 #31 — never fall through to
 * another model's meshes):
 *
 *   - `vendorMeshes` (UR5e) — Universal Robots' visual meshes, loaded once and
 *     shared, as below;
 *   - `primitives` (UR20) — the bundled primitive URDF the arm row carries,
 *     parsed per stage (cylinders only; nothing to fetch, nothing to share).
 *
 * ## The shared vendor-mesh load
 *
 * Before this module each stage fetched and parsed its own ~9 MB copy inside
 * `RobotStage._loadRealisticRobot`, so every spawned arm was drawn as the
 * skeleton for the second the load took and then swapped — the flash the
 * dogfooder reported. Now:
 *
 *   - the parsed robot is a TEMPLATE loaded once (`createSharedAsset` — the
 *     pure memoiser in `domain/robotVisualStyle.js`, where `node --test` can
 *     ask "N requests, 1 fetch");
 *   - each stage gets `template.clone()` — its own joints (URDFRobot.copy
 *     rebuilds the joint map) over SHARED geometry, flagged
 *     `userData.sharedGeometry` so `RobotStage._disposeTree` releases the
 *     stage's materials but never the geometry other arms are drawing (原則 #9:
 *     the template's geometry lives as long as this module's cache);
 *   - `prefetchRealisticRobot()` starts the load at boot, so by the time a
 *     user spawns an arm the asset is usually already `ready`.
 *
 * BROWSER-ONLY MODULE (fetch + URDFLoader's DOMParser) — imported only by
 * `RobotStage.js` / `RobotStageSet.js`, never by a `node --test` file.
 */
import * as THREE from 'three'
import URDFLoader from 'urdf-loader'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { lodMeshUrl, restoreLodScene } from './robotMeshLod.js'
import { createSharedAsset } from '../domain/robotVisualStyle.js'
import { REALISTIC_LOOK } from '../domain/robotModel.js'
import {
  realisticPackages, realisticUrdfUrl, REALISTIC_BASE_YAW_CORRECTION,
} from './robotVisualStyle.js'

async function loadTemplate() {
  const manager = new THREE.LoadingManager()
  const loaded = new Promise((resolve, reject) => {
    manager.onLoad = resolve
    manager.onError = (url) => reject(new Error(`realisticRobotAsset: failed to load "${url}"`))
  })
  const loader = new URDFLoader(manager)
  loader.packages = realisticPackages()
  // The arm's visuals are drawn from the derived, simplified meshes (ADR-166
  // M8 — `robotMeshLod`); anything else loads the default way.
  const gltf = new GLTFLoader(manager)
  loader.loadMeshCb = (path, mgr, material, done) => {
    const lod = lodMeshUrl(path)
    if (!lod) return loader.defaultMeshLoader(path, mgr, material, done)
    gltf.load(lod, g => done(restoreLodScene(g.scene)), undefined, err => done(null, err))
  }
  const text = await fetch(realisticUrdfUrl()).then(r => {
    if (!r.ok) throw new Error(`realisticRobotAsset: failed to fetch realistic URDF (${r.status})`)
    return r.text()
  })
  const robot = loader.parse(text)
  // Cancel the official URDF's own base_link → base_link_inertia yaw
  // (REALISTIC_BASE_YAW_CORRECTION) so this root ends up in the SAME frame
  // convention as skeleton_arm.urdf's — and therefore the TCP marker
  // (derived solely from the skeleton) still lands on the drawn flange.
  robot.rotation.z = REALISTIC_BASE_YAW_CORRECTION
  await loaded   // wait for every referenced mesh, not just the URDF text
  return robot
}

const asset = createSharedAsset(loadTemplate)

/** Start the shared load without waiting for it. Failures surface on the next `instantiate`. */
export function prefetchRealisticRobot() {
  asset.request().catch(() => { /* reported by the stage that asks for it (原則 #11) */ })
}

/** A stage-private copy of the vendor-mesh robot: own joints, shared geometry. */
async function instantiateVendorMeshes() {
  const template = await asset.request()
  const robot = template.clone()
  robot.userData.sharedGeometry = true
  return robot
}

/**
 * A stage-private primitive build: parsed from the arm row's bundled URDF, so
 * the geometry is the stage's own (released by `RobotStage._disposeTree`). Its
 * root is the skeleton's own base_link — no yaw correction.
 * @param {{realisticUrdfText: string|null, label: string}} arm
 */
async function instantiatePrimitives(arm) {
  if (!arm.realisticUrdfText) throw new Error(`realisticRobotAsset: ${arm.label} declares a primitive look but carries no URDF`)
  return new URDFLoader().parse(arm.realisticUrdfText)
}

/** How each declared look is built — the declared table (原則 #31). */
const INSTANTIATE_BY_LOOK = Object.freeze({
  [REALISTIC_LOOK.VENDOR_MESHES]: instantiateVendorMeshes,
  [REALISTIC_LOOK.PRIMITIVES]:    instantiatePrimitives,
})

/**
 * The realistic robot for ONE arm (a `ROBOT_ARMS` row): a stage-private copy.
 * @param {{realisticLook: string, realisticUrdfText: string|null, label: string}} arm
 * @returns {Promise<import('three').Object3D>}
 */
export async function instantiateRealisticRobot(arm) {
  const build = Object.prototype.hasOwnProperty.call(INSTANTIATE_BY_LOOK, arm.realisticLook)
    ? INSTANTIATE_BY_LOOK[arm.realisticLook] : null
  if (!build) throw new Error(`realisticRobotAsset: undeclared realistic look "${arm.realisticLook}" for ${arm.label}`)
  return build(arm)
}

/** Where the shared asset is in its lifecycle (read-only; e2e / diagnostics). */
export function realisticAssetState() { return asset.state }
