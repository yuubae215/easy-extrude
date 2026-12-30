/**
 * SceneSerializer — convert between live domain entities and plain JSON DTOs.
 *
 * The one writer of a scene (ADR-242): the exported file (SceneExporter), the snapshot an
 * undo goes back to, and saving to the BFF REST API (ADR-015) all come from here.
 *
 * DTO format (stored in the BFF DB):
 * {
 *   objects: SceneObjectDTO[],
 *   transformGraph: { nodes: TransformNode[], edges: TransformEdge[] }  // ADR-016
 * }
 *
 * SceneObjectDTO (Solid):
 * { type: 'Solid', id, name, description, ifcClass: string|null, vertices: [{ id, x, y, z }] }
 *
 * SceneObjectDTO (Profile):
 * { type: 'Profile', id, name, description,
 *   sketchRect: { p1: {x,y,z}, p2: {x,y,z} } | null }
 *
 * SceneObjectDTO (MeasureLine):
 * { type: 'MeasureLine', id, name, p1: {x,y,z}, p2: {x,y,z},
 *   measures: Measures }   // v1.5 — domain/measurement.js
 *
 * SceneObjectDTO (CoordinateFrame):
 * { type: 'CoordinateFrame', id, name, parentId,
 *   translation: {x,y,z}, rotation: {x,y,z,w} }
 *
 * SceneObjectDTO (ImportedMesh):
 * { type: 'ImportedMesh', id, name,
 *   positions: <base64 Float32Array>, normals: <base64 Float32Array>|null,
 *   indices: <base64 Uint32Array>|null, offset: {x,y,z},
 *   original?: { up: 'z'|'y', file: <base64 of the gzipped STEP file> } }
 *
 * SceneObjectDTO (AnnotatedLine):
 * { type: 'AnnotatedLine', id, name, description, placeType: string|null,
 *   vertices: [{ id, x, y, z }] }
 *
 * SceneObjectDTO (AnnotatedRegion):
 * { type: 'AnnotatedRegion', id, name, description, placeType: string|null,
 *   vertices: [{ id, x, y, z }] }
 *
 * SceneObjectDTO (AnnotatedPoint):
 * { type: 'AnnotatedPoint', id, name, description, placeType: string|null,
 *   vertex: { id, x, y, z } }
 *
 * SpatialLinkDTO (v1.3+):
 * { type: 'SpatialLink', id, sourceId, targetId,
 *   jointType: JointType|null, semanticType: SemanticType }
 *
 * The serialized payload (v1.2+) has an additional top-level `links` array.
 * v1.3 replaces the flat `linkType` field with `jointType` + `semanticType`.
 * v1.4 retires the semanticTypes `above` / `adjacent` and adds a top-level
 * `unclaimedRelations` array — what they said, by scene id (ADR-168 S2-2).
 * v1.5 replaces a MeasureLine's `anchorRef0` / `anchorRef1` with `measures` (ADR-213).
 */
import { Solid }            from '../domain/Solid.js'
import { Profile }          from '../domain/Profile.js'
import { MeasureLine }      from '../domain/MeasureLine.js'
import { measuresToDto }    from '../domain/measurement.js'
import { CoordinateFrame }  from '../domain/CoordinateFrame.js'
import { ImportedMesh }     from '../domain/ImportedMesh.js'
import { AnnotatedLine }    from '../domain/AnnotatedLine.js'
import { AnnotatedRegion }  from '../domain/AnnotatedRegion.js'
import { AnnotatedPoint }   from '../domain/AnnotatedPoint.js'

// ── Base64 helpers for typed arrays ──────────────────────────────────────────

/** @param {Float32Array} arr */
function f32ToBase64(arr) {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)
  let str = ''
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i])
  return btoa(str)
}

/** @param {string} b64 @returns {Float32Array} */
function base64ToF32(b64) {
  const str   = atob(b64)
  const bytes = new Uint8Array(str.length)
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i)
  return new Float32Array(bytes.buffer)
}

/** @param {Uint32Array} arr */
function u32ToBase64(arr) {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)
  let str = ''
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i])
  return btoa(str)
}

/** @param {string} b64 @returns {Uint32Array} */
function base64ToU32(b64) {
  const str   = atob(b64)
  const bytes = new Uint8Array(str.length)
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i)
  return new Uint32Array(bytes.buffer)
}

export { f32ToBase64, u32ToBase64, base64ToF32, base64ToU32 }

// ── Serialise ─────────────────────────────────────────────────────────────────

/**
 * What a coordinate frame DECLARES, apart from where it stands.
 * @param {import('../domain/CoordinateFrame.js').CoordinateFrame} obj
 */
function frameDeclarations(obj) {
  return {
    declaredBy: obj.declaredBy ?? null,
    // Robot TF role (ADR-090): identity is the entity, so the role must ride
    // the save file — otherwise a reloaded scene falls back to the legacy
    // name path and any robot but the first loses its identity.
    robotRole:  obj.robotRole ?? null,
    // A declared viewer (ADR-168 D2). Without it a reloaded scene would lose
    // the standpoint every relative direction names.
    frameRole:  obj.frameRole ?? null,
    // What the tcp's transform is measured from (ADR-151). Without it a
    // reloaded tcp would read as the pre-ADR-151 base-relative shape and be
    // reset to the default mount — the user's mount would not survive a save.
    mountedOn:  obj.mountedOn ?? null,
    // What the robot grasps with (ADR-152 D3). Without it a reloaded tcp
    // would read as "no hand declared" and the grasp gate would lose it.
    hand:       obj.hand ?? null,
    // Which arm the robot is (ADR-179 D1). Without it a reloaded robot would
    // read as "model not declared" and draw no arm.
    robotModel: obj.robotModel ?? null,
    // What the robot moves, from where to where (ADR-178 S2). Without it a
    // reloaded robot would have no transfer and no throughput estimate.
    transfers:  obj.transfers ? obj.transfers.map(t => ({ ...t })) : null,
    // The vision camera's declaration (ADR-164 D3). Without it a reloaded
    // camera would be an ordinary frame and the search would stop asking
    // "can it be seen".
    camera:     obj.camera ?? null,
  }
}

const placedOnJson = ({ frameId, position: p, rotation: q }) => (
  { frameId, position: { x: p.x, y: p.y, z: p.z }, rotation: { x: q.x, y: q.y, z: q.z, w: q.w } })

/**
 * Converts all live objects and links in a SceneModel into a plain-JSON payload
 * suitable for the BFF REST API.
 *
 * @param {import('../model/SceneModel.js').SceneModel} scene
 * @returns {Omit<import('../types/scene-file').SceneDTO, 'version'>}
 */
export function serializeScene(scene) {
  /** @type {import('../types/scene-file').Object[]} */
  const objects = []

  for (const obj of scene.objects.values()) {
    if (obj instanceof Solid) {
      // v1.3 format: serialize primary triple; world corners are derived on load (ADR-040)
      objects.push({
        type:        'Solid',
        id:          obj.id,
        name:        obj.name,
        description: obj.description ?? '',
        ifcClass:    obj.ifcClass ?? null,
        position:    { x: obj._position.x,   y: obj._position.y,   z: obj._position.z },
        orientation: { x: obj.orientation.x,  y: obj.orientation.y,  z: obj.orientation.z,  w: obj.orientation.w },
        // ADR-231: the frame it is placed from, and where from there. Absent = in the world.
        ...(obj.placedOn ? { placedOn: placedOnJson(obj.placedOn) } : {}),
        localCorners: obj.localCorners.map(lc => ({ x: lc.x, y: lc.y, z: lc.z })),
        // Absent key = a solid body (ADR-155 D2) — not written as null/zero.
        ...(obj.innerDimensions ? { innerDimensions: { ...obj.innerDimensions } } : {}),
        ...(obj.flowNode ? { flowNode: { ...obj.flowNode } } : {}),
      })
    } else if (obj instanceof Profile) {
      const sr = obj.sketchRect
      objects.push({
        type:        'Profile',
        id:          obj.id,
        name:        obj.name,
        description: obj.description ?? '',
        sketchRect: sr ? {
          p1: { x: sr.p1.x, y: sr.p1.y, z: sr.p1.z },
          p2: { x: sr.p2.x, y: sr.p2.y, z: sr.p2.z },
        } : null,
      })
    } else if (obj instanceof MeasureLine) {
      objects.push({
        type:       'MeasureLine',
        id:         obj.id,
        name:       obj.name,
        p1:         { x: obj.p1.x, y: obj.p1.y, z: obj.p1.z },
        p2:         { x: obj.p2.x, y: obj.p2.y, z: obj.p2.z },
        measures:   measuresToDto(obj.measures),
      })
    } else if (obj instanceof CoordinateFrame) {
      objects.push({
        type:       'CoordinateFrame',
        id:         obj.id,
        name:       obj.name,
        parentId:   obj.parentId,
        .../** @type {any} */ (frameDeclarations(obj)),   // held to the schema by SceneSchema.test.js
        translation: {
          x: obj.translation.x,
          y: obj.translation.y,
          z: obj.translation.z,
        },
        rotation: {
          x: obj.rotation.x,
          y: obj.rotation.y,
          z: obj.rotation.z,
          w: obj.rotation.w,
        },
      })
    } else if (obj instanceof ImportedMesh) {
      const bufs = obj.meshView.getGeometryBuffers()
      if (bufs) {
        objects.push({
          type:      'ImportedMesh',
          id:        obj.id,
          name:      obj.name,
          ifcClass:  obj.ifcClass ?? null,
          positions: f32ToBase64(bufs.positions),
          normals:   bufs.normals  ? f32ToBase64(bufs.normals)  : null,
          indices:   bufs.indices  ? u32ToBase64(bufs.indices)  : null,
          offset:    bufs.offset,
          ...(bufs.rotation ? { rotation: bufs.rotation } : {}),   // only when turned (ADR-217 D9)
          ...(obj.original ? { original: { ...obj.original } } : {}),   // the STEP file itself (ADR-246 D3)
        })
      }
    } else if (obj instanceof AnnotatedLine) {
      objects.push({
        type:        'AnnotatedLine',
        id:          obj.id,
        name:        obj.name,
        description: obj.description ?? '',
        placeType:   obj.placeType ?? null,
        ...(obj.traffic ? { traffic: { ...obj.traffic } } : {}),
        vertices: obj.vertices.map(v => ({
          id: v.id,
          x:  v.position.x,
          y:  v.position.y,
          z:  v.position.z,
        })),
      })
    } else if (obj instanceof AnnotatedRegion) {
      objects.push({
        type:        'AnnotatedRegion',
        id:          obj.id,
        name:        obj.name,
        description: obj.description ?? '',
        placeType:   obj.placeType ?? null,
        vertices: obj.vertices.map(v => ({
          id: v.id,
          x:  v.position.x,
          y:  v.position.y,
          z:  v.position.z,
        })),
      })
    } else if (obj instanceof AnnotatedPoint) {
      const v = obj.vertices[0]
      objects.push({
        type:        'AnnotatedPoint',
        id:          obj.id,
        name:        obj.name,
        description: obj.description ?? '',
        placeType:   obj.placeType ?? null,
        vertex: { id: v.id, x: v.position.x, y: v.position.y, z: v.position.z },
      })
    }
  }

  // Serialize SpatialLinks (ADR-038 v1.3 format).
  /** @type {import('../types/scene-file').Link[]} */
  const links = []
  for (const link of scene.links.values()) {
    links.push({
      type:         'SpatialLink',
      id:           link.id,
      sourceId:     link.sourceId,
      targetId:     link.targetId,
      jointType:    link.jointType,
      semanticType: link.semanticType,
      properties:   link.properties ?? {},
    })
  }

  // Phase A: no real transform-graph editing yet; emit a node per object.
  const nodes = objects.map(o => ({
    id:       `tnode_${o.id}`,
    objectId: o.id,
    label:    o.name,
    transform: {
      translation: [0, 0, 0],
      rotation:    [0, 0, 0, 1],
    },
  }))
  const worldId = 'tnode_world'
  const edges = nodes.map((n, i) => ({
    id:         `tedge_${i}`,
    parentId:   worldId,
    childId:    n.id,
    constraint: 'fixed',
  }))

  return {
    objects,
    links,
    transformGraph: { nodes, edges },
    ...(scene.unclaimedRelations?.length > 0 ? { unclaimedRelations: scene.unclaimedRelations.map(u => structuredClone(u)) } : {}),
  }
}
