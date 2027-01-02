/**
 * LayoutDecompiler — the scene→DSL inverse of LayoutCompiler (ADR-055).
 *
 * Pure computation: no I/O, no Three.js, no DOM. Loads under bare `node --test`.
 *
 * Recovers a Layout DSL (layout/1.2) from a SceneSerializer v1.6 scene JSON — the
 * φ⁻¹ of `compileLayout`. Makes Scene ⇄ Layout DSL *Mutual* at the What/How
 * geometry layer: the scene is "just another way to input the same geometry."
 *
 * ── Mutual up to a normal form ──────────────────────────────────────────────
 * `compileLayout` is many-to-one (strategy linear/grid/stack/radial/manual can all
 * yield the same positions; refs are slugged into ids), so a literal byte-identity
 * inverse is impossible — the same situation ADR-052 resolved for NL⇄doc as
 * "structural isomorphism on the quotient by synonyms". We adopt the geometric
 * analogue: the inverse emits the CANONICAL REPRESENTATIVE —
 *   • `strategy: 'manual'` with an explicit per-entity `position`
 *   • refs recovered by stripping the generated id prefix (already slugged, so
 *     stable under recompile; original human ref text is normalised away)
 * The meaningful invariant is the **scene fixpoint law**:
 *     compileLayout(decompileLayout(scene)) ≡ scene
 * for any Layout-DSL-expressible scene produced by `compileLayout`.
 *
 * ── Scope boundary (ADR-050/052: Context stays canonical) ───────────────────
 * This recovers only the What/How geometry layer. It NEVER reconstructs
 * Why/Context (KPI, criterion, Gap, Intent, Acceptance, provenance markers) —
 * the scene does not carry them (ADR-052 §1). When a Context doc is loaded, the
 * canonical Layout DSL remains `ContextService.getCompiled().layoutDsl`
 * (ADR-054); `decompileLayout` is for the **non-Context authoring path**
 * (a directly-built / hand-edited scene exported back to DSL).
 *
 * @module layout/LayoutDecompiler
 */

import { LAYOUT_DSL_VERSION, SCENE_JSON_VERSION } from './LayoutDslSchema.js'
import { migrateSceneRelations } from './LegacyRelations.js'
import { openedLayout } from './OpenedLayout.js'
import { isRobotFlangeFrame } from '../domain/robotFrames.js'
import { isOriginFrame } from '../domain/originFrame.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { sizeOfCorners, middleOfCorners } from '../domain/hollowBody.js'

const IDENTITY_QUATERNION = { x: 0, y: 0, z: 0, w: 1 }

/** Inverse of LayoutCompiler.ENTITY_PREFIX (id prefix → DSL entity type). */
const PREFIX_FOR_TYPE = {
  Solid:           'solid_',
  CoordinateFrame: 'cf_',
  AnnotatedLine:   'al_',
  AnnotatedRegion: 'ar_',
  AnnotatedPoint:  'ap_',
}

/** Scene entity types that the Layout DSL cannot express (reported, not dropped). */
const UNCONVERTIBLE_TYPES = new Set(['ImportedMesh', 'MeasureLine', 'Profile'])

// ── helpers ─────────────────────────────────────────────────────────────────

function stripPrefix(id, prefix) {
  return id.startsWith(prefix) ? id.slice(prefix.length) : id
}

function isIdentityQuat(q) {
  return !!q && q.x === 0 && q.y === 0 && q.z === 0 && q.w === 1
}

/** Recover full dimensions from the 8 body-frame corner vectors (max − min per axis). */
function dimsFromCorners(corners) {
  // The one corners → size reading (ADR-155 D2) — shared with the cavity check.
  return sizeOfCorners(corners)
}

function vec(v) {
  return { x: v.x ?? 0, y: v.y ?? 0, z: v.z ?? 0 }
}

const NOWHERE = Object.freeze({ x: 0, y: 0, z: 0 })
const plus = (a, b, sign) => ({ x: a.x + sign * b.x, y: a.y + sign * b.y, z: a.z + sign * b.z })

function quat(q) {
  return { x: q.x ?? 0, y: q.y ?? 0, z: q.z ?? 0, w: q.w ?? 1 }
}

// ── public API ───────────────────────────────────────────────────────────────

/**
 * The Layout DSL ref a scene Solid's id decompiles to — the one id → ref rule
 * (Pass B below). Exported so a caller asking "which scene object is this ref?"
 * reads the same rule rather than re-spelling the prefix strip (§1.1 — ADR-159).
 * @param {string} id  scene id of a Solid
 * @returns {string}
 */
export function solidRefOfSceneId(id) {
  return stripPrefix(id, PREFIX_FOR_TYPE.Solid)
}

/**
 * Recover a Layout DSL from a SceneSerializer v1.3 scene JSON.
 *
 * Also returns `refOf` — the scene id → ref reading this pass used (Passes B–D),
 * so a caller that cuts part of the result by scene id reads the same rule rather
 * than re-spelling the prefix strip (§1.1 — ADR-163). Output-only: the DSL is
 * unchanged by it.
 *
 * @param {{objects?: object[], links?: object[], unclaimedRelations?: object[]}} source
 * @returns {{ dsl: object, warnings: {id:string, type:string, reason:string}[],
 *            refOf: ReadonlyMap<string, string> }}
 */
export function decompileLayout(source) {
  if (!source || typeof source !== 'object') {
    throw new Error('decompileLayout: scene JSON must be a non-null object')
  }
  // An older scene may still say a retired relation word (ADR-168 S2-2).
  const { scene: sceneJson } = migrateSceneRelations(source, SCENE_JSON_VERSION)
  const objects  = Array.isArray(sceneJson.objects) ? sceneJson.objects : []
  const links    = Array.isArray(sceneJson.links)   ? sceneJson.links   : []
  const warnings = []

  // ── Pass A: index + identify Solids ──────────────────────────────────────
  const solidIds = new Set(objects.filter(o => o.type === 'Solid').map(o => o.id))

  // ── Pass B: Solid refs ───────────────────────────────────────────────────
  /** scene id → DSL ref */
  const idToRef = new Map()
  /** Solid scene id → recovered ref */
  const solidRefById = new Map()
  for (const o of objects) {
    if (o.type !== 'Solid') continue
    const ref = solidRefOfSceneId(o.id)
    idToRef.set(o.id, ref)
    solidRefById.set(o.id, ref)
  }

  // ── Pass C1: auto-Origin CFs (parent is a Solid, name 'Origin') → fold ────
  const originIds       = new Set()
  const solidIdByOrigin = new Map()
  for (const o of objects) {
    if (o.type !== 'CoordinateFrame') continue
    if (solidIds.has(o.parentId) && isOriginFrame(o)) {
      originIds.add(o.id)
      solidIdByOrigin.set(o.id, o.parentId)
      idToRef.set(o.id, `${solidRefById.get(o.parentId)}_origin`)
    }
  }

  // ── Pass C2: user frame CFs (parent is an Origin) → fold into Solid.frames ─
  /** Solid scene id → [frame CF object] */
  const framesBySolidId = new Map()
  for (const o of objects) {
    if (o.type !== 'CoordinateFrame' || !originIds.has(o.parentId)) continue
    const solidId = solidIdByOrigin.get(o.parentId)
    const solidRef = solidRefById.get(solidId)
    const frameRef = stripPrefix(o.id, `cf_${solidRef}_`)
    idToRef.set(o.id, frameRef)
    if (!framesBySolidId.has(solidId)) framesBySolidId.set(solidId, [])
    framesBySolidId.get(solidId).push(o)
  }

  // ── Pass C3: standalone CF refs (everything else) ─────────────────────────
  for (const o of objects) {
    if (o.type !== 'CoordinateFrame') continue
    if (originIds.has(o.id) || idToRef.has(o.id)) continue
    idToRef.set(o.id, stripPrefix(o.id, PREFIX_FOR_TYPE.CoordinateFrame))
  }

  // ── Pass D: annotation refs ───────────────────────────────────────────────
  for (const o of objects) {
    const prefix = PREFIX_FOR_TYPE[o.type]
    if (!prefix || o.type === 'Solid' || o.type === 'CoordinateFrame') continue
    idToRef.set(o.id, stripPrefix(o.id, prefix))
  }

  // ── Pass E: build entities[] in scene object order (preserves DSL order) ──
  const middles = new Map(objects.filter(o => o.type === 'Solid').map(o => [o.id, middleOfCorners(o.localCorners ?? [])]))
  const entities = []
  for (const o of objects) {
    switch (o.type) {
      case 'Solid': {
        const entity = {
          ref:  idToRef.get(o.id),
          type: 'Solid',
          name: o.name,
        }
        if (o.description) entity.description = o.description
        if (o.ifcClass != null) entity.ifcClass = o.ifcClass
        entity.dimensions = dimsFromCorners(o.localCorners ?? [])
        if (o.innerDimensions) entity.innerDimensions = vec(o.innerDimensions)
        if (o.look) entity.look = o.look
        // ADR-181 S1: the node declaration rides back as declared.
        if (o.flowNode != null) entity.flowNode = { ...o.flowNode }
        // A body placed from a frame rides back measured from it (ADR-231).
        const frameRef = o.placedOn ? idToRef.get(o.placedOn.frameId) : undefined
        const from = frameRef ? { ...o.placedOn } : { position: o.position, rotation: o.orientation }
        if (frameRef) entity.parentRef = frameRef
        // Its middle, wherever a pulled face left the body's origin; its frames are said from there (ADR-240).
        const middle = middles.get(o.id), off = rotateVec3(middle, from.rotation ?? { x: 0, y: 0, z: 0, w: 1 })
        entity.position   = plus(vec(from.position ?? { x: 0, y: 0, z: 0 }), off, 1)
        if (!isIdentityQuat(from.rotation)) entity.rotation = quat(from.rotation)

        const frameObjs = framesBySolidId.get(o.id) ?? []
        if (frameObjs.length > 0) {
          entity.frames = frameObjs.map(f => {
            const fr = { ref: idToRef.get(f.id), name: f.name }
            fr.translation = plus(vec(f.translation ?? { x: 0, y: 0, z: 0 }), middle, -1)
            if (!isIdentityQuat(f.rotation)) fr.rotation = quat(f.rotation)
            if (f.declaredBy && f.declaredBy !== 'modeller') fr.declaredBy = f.declaredBy
            return fr
          })
        }
        entities.push(entity)
        break
      }

      case 'CoordinateFrame': {
        if (originIds.has(o.id)) break               // auto-Origin: folded away
        if (originIds.has(o.parentId)) break          // user frame: folded into Solid
        // Standalone CF — e.g. robot_base / tcp (ADR-084 §2, TF tree revised).
        //   • World-parented root (robot_base): parentId null → no `parentRef`;
        //     `translation` / `rotation` ARE its world pose → schema `position` +
        //     `rotation`.
        //   • TF child (tcp → flange): parentId is another standalone CF →
        //     emit `parentRef`; `translation` / `rotation` are already LOCAL to
        //     that parent, so they map to `position` + `rotation` unchanged
        //     (the compiler re-reads them as a local offset).
        const parentRef = o.parentId ? idToRef.get(o.parentId) : undefined
        const entity = {
          ref:      idToRef.get(o.id),
          type:     'CoordinateFrame',
          name:     o.name,
          position: plus(vec(o.translation ?? { x: 0, y: 0, z: 0 }), middles.get(solidIdByOrigin.get(o.parentId) ?? o.parentId) ?? NOWHERE, -1),
        }
        if (isRobotFlangeFrame(o)) delete entity.position   // the arm's to say, not the file's (ADR-275)
        if (parentRef) entity.parentRef = parentRef
        if (!isRobotFlangeFrame(o) && !isIdentityQuat(o.rotation)) entity.rotation = quat(o.rotation)
        // Robot TF role (ADR-090): identity is the entity's declared role, so it
        // must survive Scene → DSL → Scene. Omitted when null, keeping ordinary
        // frames byte-identical to pre-ADR-090 output.
        if (o.robotRole) entity.robotRole = o.robotRole
        // ADR-168 D2: a declared viewer — dropping it would orphan every
        // front/back/left/right that names it.
        if (o.frameRole) entity.frameRole = o.frameRole
        // A scene from before ADR-275 says it of a tcp under the base; `openedLayout` seats it below.
        if (o.mountedOn) entity.mountedOn = o.mountedOn
        // ADR-152 D3: what the robot grasps with — the tcp's hand.
        if (o.hand) entity.hand = o.hand
        // ADR-179 D1: which arm the robot base is.
        if (o.robotModel) entity.robotModel = o.robotModel
        // ADR-178 S2: the robot's transfers, scene ids → refs. An id with no ref
        // (its entity is gone) is written as-is: the transfer stays broken.
        if (o.transfers?.length) {
          entity.transfers = o.transfers.map(t => ({
            from: idToRef.get(t.from) ?? t.from,
            to:   idToRef.get(t.to) ?? t.to,
            // ADR-181 S2: [] (declared nothing between) is written; absent stays absent.
            ...(Array.isArray(t.steps) ? { steps: t.steps.map(s => ({ kind: s.kind })) } : {}),
          }))
        }
        // ADR-164 D3: the frame is a vision camera.
        if (o.camera) entity.camera = o.camera
        entities.push(entity)
        break
      }

      case 'AnnotatedPoint': {
        const entity = { ref: idToRef.get(o.id), type: 'AnnotatedPoint', name: o.name }
        if (o.description) entity.description = o.description
        if (o.placeType != null) entity.placeType = o.placeType
        entity.position = vec(o.vertex ?? { x: 0, y: 0, z: 0 })
        entities.push(entity)
        break
      }

      case 'AnnotatedLine':
      case 'AnnotatedRegion': {
        const entity = { ref: idToRef.get(o.id), type: o.type, name: o.name }
        if (o.description) entity.description = o.description
        if (o.placeType != null) entity.placeType = o.placeType
        if (o.traffic != null) entity.traffic = { ...o.traffic }   // a line's (ADR-197 D11)
        entity.vertices = (o.vertices ?? []).map(vec)
        entities.push(entity)
        break
      }

      default: {
        if (UNCONVERTIBLE_TYPES.has(o.type)) {
          warnings.push({ id: o.id, type: o.type, reason: `${o.type} is not expressible in ${LAYOUT_DSL_VERSION}` })
        } else {
          warnings.push({ id: o.id, type: o.type, reason: `unknown scene entity type "${o.type}"` })
        }
      }
    }
  }

  // ── Pass F: constraints[] from SpatialLinks ───────────────────────────────
  const constraints = []
  for (const link of links) {
    const source = idToRef.get(link.sourceId)
    const target = idToRef.get(link.targetId)
    if (source === undefined || target === undefined) {
      warnings.push({
        id:   link.id ?? `${link.sourceId}→${link.targetId}`,
        type: 'SpatialLink',
        reason: `link endpoint not expressible in ${LAYOUT_DSL_VERSION} (source="${link.sourceId}", target="${link.targetId}")`,
      })
      continue
    }
    constraints.push({
      source,
      target,
      jointType:    link.jointType ?? null,
      semanticType: link.semanticType,
      properties:   link.properties ?? {},
    })
  }

  // ── Pass G: unclaimed relations (ADR-168 S2-2) — scene ids back to refs ────
  const unclaimedRelations = []
  for (const u of (Array.isArray(sceneJson.unclaimedRelations) ? sceneJson.unclaimedRelations : [])) {
    const subject = idToRef.get(u.subject)
    const of      = idToRef.get(u.of)
    if (subject === undefined || of === undefined) {
      warnings.push({
        id:   `${u.subject}→${u.of}`,
        type: 'UnclaimedRelation',
        reason: `unclaimed relation end not expressible in ${LAYOUT_DSL_VERSION} (subject="${u.subject}", of="${u.of}")`,
      })
      continue
    }
    unclaimedRelations.push({ ...structuredClone(u), subject, of })
  }

  const dsl = {
    version:  LAYOUT_DSL_VERSION,
    strategy: 'manual',
    entities,
    constraints,
    ...(unclaimedRelations.length > 0 ? { unclaimedRelations } : {}),
  }

  return { dsl: openedLayout(dsl), warnings, refOf: idToRef }
}
