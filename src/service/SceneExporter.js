/**
 * SceneExporter — produce a human-readable JSON snapshot of the current scene.
 *
 * Pure computation: no I/O, no DOM, no Three.js scene mutations.
 *
 * What the scene says is written by `serializeScene` and by nothing else (ADR-242);
 * this module only adds `coordinateSystem`, `exportedAt` and, on each object, numbers
 * worked out from it for a reader without this app (`readableOf`): bounding boxes,
 * corners, faces, world poses, lengths. The import ignores those.
 *
 * The file is a copy of the screen. The project itself is the requirements file.
 */

import * as THREE from 'three'
import { Solid }           from '../domain/Solid.js'
import { Profile }         from '../domain/Profile.js'
import { MeasureLine }     from '../domain/MeasureLine.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { ImportedMesh }    from '../domain/ImportedMesh.js'
import { readMeasurement } from '../domain/measurement.js'
import { SCENE_JSON_VERSION } from '../layout/LayoutDslSchema.js'
import { FACES, computeOutwardFaceNormal, getCentroid } from '../model/CuboidModel.js'
import { serializeScene } from './SceneSerializer.js'
import { downloadBlob } from './BrowserDownload.js'

// ── Internal helpers ──────────────────────────────────────────────────────────

/** @param {THREE.Vector3} v @returns {{x:number,y:number,z:number}} */
function vec3(v) {
  return { x: round(v.x), y: round(v.y), z: round(v.z) }
}

/** @param {THREE.Quaternion} q @returns {{x:number,y:number,z:number,w:number}} */
function quat(q) {
  return { x: round(q.x), y: round(q.y), z: round(q.z), w: round(q.w) }
}

/** Round to 6 significant decimal places to avoid floating-point noise. */
function round(n) { return Math.round(n * 1e6) / 1e6 }

/**
 * Convert a quaternion to Euler ZYX angles (ROS RPY convention) in degrees.
 * ZYX order matches Blender / ROS REP-103: roll=X, pitch=Y, yaw=Z.
 * @param {THREE.Quaternion} q
 * @returns {{ roll: number, pitch: number, yaw: number }}
 */
function eulerZYX(q) {
  const e = new THREE.Euler().setFromQuaternion(q, 'ZYX')
  const deg = THREE.MathUtils.radToDeg
  return {
    roll:  round(deg(e.x)),
    pitch: round(deg(e.y)),
    yaw:   round(deg(e.z)),
  }
}

/**
 * Compute axis-aligned bounding box from an array of THREE.Vector3 positions.
 * @param {THREE.Vector3[]} positions
 * @returns {{ min: object, max: object, size: object, center: object }}
 */
function boundingBox(positions) {
  if (positions.length === 0) return null
  const box = new THREE.Box3().setFromPoints(positions)
  const size   = new THREE.Vector3(); box.getSize(size)
  const center = new THREE.Vector3(); box.getCenter(center)
  return {
    min:    vec3(box.min),
    max:    vec3(box.max),
    size:   vec3(size),
    center: vec3(center),
  }
}

/**
 * Build the `attachedFrames` list for a given parent object id.
 * Includes translation, rotation, euler angles, and world pose if available.
 *
 * @param {string} parentId
 * @param {import('../model/SceneModel.js').SceneModel} scene
 * @param {(id: string) => {position: THREE.Vector3, quaternion: THREE.Quaternion}|null} worldPoseOf
 * @returns {object[]}
 */
function attachedFrames(parentId, scene, worldPoseOf) {
  return [...scene.objects.values()]
    .filter(o => o instanceof CoordinateFrame && o.parentId === parentId)
    .map(frame => {
      const wp = worldPoseOf(frame.id)
      const entry = {
        id:       frame.id,
        name:     frame.name,
        translation: vec3(frame.translation),
        rotation:    quat(frame.rotation),
        eulerZYX_deg: eulerZYX(frame.rotation),
      }
      if (wp) {
        entry.worldPosition = vec3(wp.position)
        entry.worldRotation = quat(wp.quaternion)
        entry.worldEulerZYX_deg = eulerZYX(wp.quaternion)
      }
      return entry
    })
}

// ── What a person or another tool reads from the file ────────────────────────

/**
 * Numbers worked out from what the scene says, for whoever reads the file without this
 * app. The import never reads them: everything it needs is written by `serializeScene`.
 *
 * @param {import('../model/SceneModel.js').SceneObject} obj
 * @param {import('../model/SceneModel.js').SceneModel} scene
 * @param {(id: string) => {position: THREE.Vector3, quaternion: THREE.Quaternion}|null} worldPoseOf
 * @returns {object}
 */
function readableOf(obj, scene, worldPoseOf) {
  if (obj instanceof CoordinateFrame) {
    const wp = worldPoseOf(obj.id)
    return {
      eulerZYX_deg: eulerZYX(obj.rotation),
      ...(wp ? {
        worldPosition:     vec3(wp.position),
        worldRotation:     quat(wp.quaternion),
        worldEulerZYX_deg: eulerZYX(wp.quaternion),
      } : {}),
    }
  }

  if (obj instanceof MeasureLine) {
    const { value } = readMeasurement(obj, id => scene.getObject(id))
    return { distance: value === undefined ? null : round(value) }
  }

  if (obj instanceof Solid) {
    const corners = obj.corners
    return {
      boundingBox: boundingBox(corners),
      centroid:    vec3(getCentroid(corners)),
      vertices:    obj.vertices.map(v => ({ id: v.id, ...vec3(v.position) })),
      faces: FACES.map((face, index) => ({
        index,
        name:   face.name,
        normal: vec3(computeOutwardFaceNormal(corners, index)),
        center: vec3(getCentroid(face.corners.map(ci => corners[ci]))),
      })),
      attachedFrames: attachedFrames(obj.id, scene, worldPoseOf),
    }
  }

  if (obj instanceof Profile || obj instanceof ImportedMesh) {
    return {
      boundingBox:    boundingBox(obj.corners),
      attachedFrames: attachedFrames(obj.id, scene, worldPoseOf),
    }
  }

  return {}   // a line, a region or a point on the floor: its own numbers are readable as they are
}

// ── Main export function ──────────────────────────────────────────────────────

/**
 * The current scene as a JSON-ready object: what `serializeScene` writes — the one
 * writer of a scene (ADR-242) — with numbers to read beside it.
 *
 * @param {import('../model/SceneModel.js').SceneModel} scene
 * @param {(id: string) => {position: THREE.Vector3, quaternion: THREE.Quaternion}|null} worldPoseOf
 *   Callback that returns the cached world pose for a CoordinateFrame id.
 *   Pass `(id) => sceneService.worldPoseOf(id)` from AppController.
 * @returns {object} Plain JSON-serializable object.
 */
export function exportScene(scene, worldPoseOf) {
  const { transformGraph: _unused, objects, ...rest } = serializeScene(scene)   // the graph is a stub nobody reads
  return {
    version:          SCENE_JSON_VERSION,
    coordinateSystem: 'ROS REP-103 (+X forward, +Y left, +Z up)',
    exportedAt:       new Date().toISOString(),
    objects: objects.map(dto => ({ ...readableOf(scene.getObject(dto.id), scene, worldPoseOf), ...dto })),
    ...rest,
  }
}

/**
 * Trigger a browser file-download of the scene JSON.
 * Side-effectful; must only be called from the Controller layer.
 *
 * @param {import('../model/SceneModel.js').SceneModel} scene
 * @param {(id: string) => object|null} worldPoseOf
 * @param {string} [filename]
 */
export function downloadSceneJson(scene, worldPoseOf, filename = 'scene.json') {
  const payload = exportScene(scene, worldPoseOf)
  const json    = JSON.stringify(payload, null, 2)
  const blob    = new Blob([json], { type: 'application/json' })
  const dot     = filename.lastIndexOf('.')
  downloadBlob(blob, dot > 0 ? filename.slice(0, dot) : filename, dot > 0 ? filename.slice(dot) : '', 'scene')
}
