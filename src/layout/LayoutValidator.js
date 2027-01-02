/**
 * LayoutValidator — validate a Layout DSL object before compilation.
 *
 * Pure computation: no I/O, no Three.js, no DOM.
 *
 * @param {object} dsl
 * @returns {{ valid: boolean, errors: string[] }}
 */
import { drivesSourcePose } from '../domain/fixedJointFollowers.js'
import { placedOnIssues } from '../domain/placedOnFrame.js'
import {
  SUPPORTED_LAYOUT_VERSIONS,
  VALID_STRATEGIES,
  VALID_AXES,
  VALID_ENTITY_TYPES,
  VALID_JOINT_TYPES,
  VALID_SEMANTIC_TYPES,
} from './LayoutDslSchema.js'
import { trayRecordIssues } from '../domain/trayRecord.js'
import { hollowBodyGap, trayNormalFormGap } from '../domain/hollowBody.js'
import { viewerFrameGap } from '../domain/viewerFrame.js'
import { flowNodeIssues } from '../domain/flowNode.js'
import { lookAreaIssues } from '../domain/lookPlace.js'
import { putPlaceIssues } from '../domain/putPlace.js'
import { trafficIssues } from '../domain/traffic.js'
import { transferDeclarationErrors } from '../domain/transfer.js'
import { isRetiredRelationWord, unclaimedIssues } from './LegacyRelations.js'
import { isZonePlaceType, plateElevationOf, zoneElevationConflicts } from '../domain/zone.js'

export function validateLayoutDsl(dsl) {
  const errors = []

  if (!dsl || typeof dsl !== 'object') {
    return { valid: false, errors: ['DSL must be a non-null object'] }
  }

  if (!SUPPORTED_LAYOUT_VERSIONS.includes(dsl.version)) {
    errors.push(`version must be one of ${SUPPORTED_LAYOUT_VERSIONS.map(v => `"${v}"`).join(', ')}, got "${dsl.version}"`)
  }

  if (!Array.isArray(dsl.entities)) {
    errors.push('entities must be an array')
    return { valid: false, errors }
  }

  if (dsl.entities.length === 0) {
    errors.push('entities array must not be empty')
  }

  const strategy = dsl.strategy ?? 'manual'
  if (!VALID_STRATEGIES.includes(strategy)) {
    errors.push(`strategy "${strategy}" is not valid. Use one of: ${VALID_STRATEGIES.join(', ')}`)
  }

  if (dsl.strategyOptions?.axis && !VALID_AXES.includes(dsl.strategyOptions.axis)) {
    errors.push(`strategyOptions.axis "${dsl.strategyOptions.axis}" is not valid. Use one of: ${VALID_AXES.join(', ')}`)
  }

  // Build full ref namespace: entity refs + frame refs + implicit _origin refs
  const entityRefs = new Set()
  const frameRefs  = new Set()

  for (const [i, entity] of dsl.entities.entries()) {
    if (!entity || typeof entity !== 'object') {
      errors.push(`entities[${i}] must be an object`)
      continue
    }

    if (!VALID_ENTITY_TYPES.includes(entity.type)) {
      errors.push(`entities[${i}].type "${entity.type}" is not valid. Use one of: ${VALID_ENTITY_TYPES.join(', ')}`)
    }

    if (!entity.ref || typeof entity.ref !== 'string') {
      errors.push(`entities[${i}] must have a non-empty string "ref"`)
    } else if (entityRefs.has(entity.ref)) {
      errors.push(`entities[${i}].ref "${entity.ref}" is not unique`)
    } else {
      entityRefs.add(entity.ref)
    }

    if (!entity.name || typeof entity.name !== 'string') {
      errors.push(`entities[${i}] must have a non-empty string "name"`)
    }

    // ADR-181 S1: a node of the material flow is a Solid's declaration (Q1), and
    // an unknown word is refused with the reason (never dropped to "not a node").
    if (entity.flowNode !== undefined && entity.flowNode !== null) {
      if (entity.type !== 'Solid') {
        errors.push(`entities[${i}] ("${entity.ref}") flowNode: only a Solid declares itself a node of the material flow`)
      }
      for (const issue of flowNodeIssues(entity.flowNode)) errors.push(`entities[${i}] ("${entity.ref}") ${issue}`)
    }

    // ADR-208: a place to look at is a frame; a part has it by carrying the frame.
    if (entity.lookArea !== undefined && entity.lookArea !== null) {
      if (entity.type !== 'CoordinateFrame') errors.push(`entities[${i}] ("${entity.ref}") lookArea: only a CoordinateFrame is a place to look at`)
      for (const issue of lookAreaIssues(entity.lookArea)) errors.push(`entities[${i}] ("${entity.ref}") ${issue}`)
    }

    // ADR-214: a place to put a part down is a frame, hung from what the part is put on.
    if (entity.putPlace !== undefined && entity.putPlace !== null) {
      if (entity.type !== 'CoordinateFrame') errors.push(`entities[${i}] ("${entity.ref}") putPlace: only a CoordinateFrame is a place to put a part down`)
      for (const issue of putPlaceIssues(entity.putPlace)) errors.push(`entities[${i}] ("${entity.ref}") ${issue}`)
    }

    // ADR-197 D11: what passes along a Route is the line's to say.
    if (entity.traffic !== undefined && entity.traffic !== null) {
      if (entity.type !== 'AnnotatedLine') errors.push(`entities[${i}] ("${entity.ref}") traffic: only an AnnotatedLine says what passes along it`)
      for (const issue of trafficIssues(entity.traffic)) errors.push(`entities[${i}] ("${entity.ref}") ${issue}`)
    }

    // ADR-178 S2 / ADR-181 S4: a malformed transfer list is refused with the
    // reason — a retired `task` among them, with what to declare instead (Q1 (a)).
    for (const issue of transferDeclarationErrors(entity.transfers)) {
      errors.push(`entities[${i}] ("${entity.ref}") transfers: ${issue}`)
    }

    if (entity.type === 'Solid') {
      if (entity.dimensions) {
        const d = entity.dimensions
        if (typeof d.x !== 'number' || d.x <= 0 ||
            typeof d.y !== 'number' || d.y <= 0 ||
            typeof d.z !== 'number' || d.z <= 0) {
          errors.push(`entities[${i}].dimensions must have positive x, y, z numbers`)
        }
      }

      // A tray (ADR-133 D1 / ADR-155 D2/D4): the cavity must fit inside the outer
      // size, and a tray declares W ≥ D (long side on local +x) — its normal form,
      // so one tray has one spelling and ±x always names the short ends.
      if (entity.innerDimensions !== undefined && entity.innerDimensions !== null) {
        const outer = entity.dimensions
        const gap = outer ? hollowBodyGap(outer, entity.innerDimensions)
          : 'a tray needs "dimensions" (outer size) to go with "innerDimensions"'
        if (gap) errors.push(`entities[${i}] (Solid "${entity.ref}") innerDimensions: ${gap}`)
        const form = outer ? trayNormalFormGap(outer) : null
        if (form) errors.push(`entities[${i}] (Solid "${entity.ref}") dimensions: ${form}`)
      }
      // ADR-271: what the drawing says and what was measured; the body's sizes are written from them.
      if (entity.tray !== undefined) for (const issue of trayRecordIssues(entity.tray, entity.dimensions, entity.innerDimensions)) errors.push(`entities[${i}] (Solid "${entity.ref}") ${issue}`)

      if (entity.look !== undefined && (typeof entity.look !== 'string' || entity.look === '')) errors.push(`entities[${i}].look must be the name of a look`)

      // Optional rotation (ADR-055, additive within layout/1.0): body orientation
      // quaternion. Omitted ⇒ identity. Lets a rotated Solid round-trip scene⇄DSL.
      if (entity.rotation !== undefined && entity.rotation !== null) {
        const r = entity.rotation
        if (typeof r.x !== 'number' || typeof r.y !== 'number' ||
            typeof r.z !== 'number' || typeof r.w !== 'number') {
          errors.push(`entities[${i}].rotation must be a quaternion {x,y,z,w} of numbers`)
        }
      }

      for (const [j, frame] of (entity.frames ?? []).entries()) {
        if (!frame.ref || typeof frame.ref !== 'string') {
          errors.push(`entities[${i}].frames[${j}] must have a non-empty string "ref"`)
          continue
        }
        if (entityRefs.has(frame.ref) || frameRefs.has(frame.ref)) {
          errors.push(`entities[${i}].frames[${j}].ref "${frame.ref}" conflicts with an existing ref`)
        } else {
          frameRefs.add(frame.ref)
        }
      }
    }

    if (entity.type === 'AnnotatedPoint' && !entity.position && strategy === 'manual') {
      errors.push(`entities[${i}] (AnnotatedPoint "${entity.ref}") requires a "position" when strategy is "manual"`)
    }

    if ((entity.type === 'AnnotatedLine' || entity.type === 'AnnotatedRegion') && !Array.isArray(entity.vertices)) {
      errors.push(`entities[${i}] (${entity.type} "${entity.ref}") requires a "vertices" array`)
    }
  }

  // Standalone CoordinateFrame TF-parent links (ADR-084 §2 revised): a
  // `parentRef` must reference an existing top-level entity and not itself.
  // Checked after the first pass so a forward reference (parent declared later)
  // still resolves. The runtime reparent guard (_isDescendant) rejects deeper
  // cycles; here we only catch the trivial self-parent.
  for (const [i, entity] of dsl.entities.entries()) {
    if (!entity || typeof entity !== 'object') continue
    if (entity.parentRef === undefined || entity.parentRef === null) continue
    if (entity.type === 'Solid') continue   // a body from a frame: placedOnIssues, below
    if (entity.type !== 'CoordinateFrame') {
      errors.push(`entities[${i}] ("${entity.ref}") "parentRef" is only valid on a CoordinateFrame or a Solid`)
      continue
    }
    if (entity.parentRef === entity.ref) {
      errors.push(`entities[${i}] (CoordinateFrame "${entity.ref}") "parentRef" cannot reference itself`)
    } else if (!entityRefs.has(entity.parentRef)) {
      errors.push(`entities[${i}] (CoordinateFrame "${entity.ref}") "parentRef" "${entity.parentRef}" does not match any entity ref`)
    }
  }

  // A body placed from a frame (ADR-231).
  errors.push(...placedOnIssues(dsl))

  // A declared viewer (ADR-168 D2): the frame a relative direction is seen
  // from. The shapes it cannot take are named in one place (viewerFrame.js).
  for (const entity of dsl.entities) {
    const gap = entity && typeof entity === 'object' ? viewerFrameGap(entity) : null
    if (gap) errors.push(gap)
  }

  // All resolvable refs: entity refs + frame refs + implicit <ref>_origin for Solids
  const originRefs = new Set([...entityRefs].map(r => `${r}_origin`))
  const allRefs    = new Set([...entityRefs, ...frameRefs, ...originRefs])

  for (const [i, c] of (dsl.constraints ?? []).entries()) {
    if (!c || typeof c !== 'object') {
      errors.push(`constraints[${i}] must be an object`)
      continue
    }
    if (!c.source || !allRefs.has(c.source)) {
      errors.push(`constraints[${i}].source "${c.source}" does not match any entity ref, frame ref, or "<ref>_origin"`)
    }
    if (!c.target || !allRefs.has(c.target)) {
      errors.push(`constraints[${i}].target "${c.target}" does not match any entity ref, frame ref, or "<ref>_origin"`)
    }
    if (c.jointType !== null && c.jointType !== undefined && !VALID_JOINT_TYPES.includes(c.jointType)) {
      errors.push(`constraints[${i}].jointType "${c.jointType}" is not valid. Use one of: ${VALID_JOINT_TYPES.join(', ')} or null`)
    }
    if (isRetiredRelationWord(c.semanticType)) {
      errors.push(`constraints[${i}].semanticType "${c.semanticType}" is retired (ADR-168) — it is read into unclaimedRelations on load; claim it as an arrangement`)
    } else if (!c.semanticType || !VALID_SEMANTIC_TYPES.includes(c.semanticType)) {
      errors.push(`constraints[${i}].semanticType "${c.semanticType}" is not valid. Use one of: ${VALID_SEMANTIC_TYPES.join(', ')}`)
    }
    // ADR-239: how a fixed joint has its two ends stand.
    if (c.at != null) {
      const { position: p, rotation: r } = c.at
      if (!drivesSourcePose(c)) errors.push(`constraints[${i}].at: only a fixed joint that is not a "mounts" carries its source`)
      if (![p?.x, p?.y, p?.z, r?.x, r?.y, r?.z, r?.w].every(Number.isFinite)) errors.push(`constraints[${i}].at must have a "position" {x,y,z} and a "rotation" {x,y,z,w} of numbers`)
    }
  }

  // Zones (ADR-170 S1): a zone's plate is level — its vertices share one Z, and
  // that Z is the floor its members stand on. One thing belongs to zones of one
  // elevation only (D5): a file that says otherwise is reported, never rewritten.
  const zones = []
  for (const [i, e] of dsl.entities.entries()) {
    if (!e || e.type !== 'AnnotatedRegion' || !isZonePlaceType(e.placeType)) continue
    const elevation = plateElevationOf((e.vertices ?? []).map(v => ({ z: v?.z ?? 0 })))
    if (elevation === null) {
      errors.push(`entities[${i}] (Zone "${e.ref}") vertices must share one Z — a zone's plate is level and that Z is its elevation (ADR-170)`)
    }
    zones.push({ id: e.ref, name: e.name, elevation })
  }
  const contains = (dsl.constraints ?? [])
    .filter(c => c && c.semanticType === 'contains')
    .map(c => ({ zoneId: c.source, thingId: c.target }))
  for (const { thingId, zones: zs } of zoneElevationConflicts({ zones, contains })) {
    const where = zs.map(z => `"${z.id}" (${z.elevation === null ? 'not level' : `Z = ${z.elevation}`})`).join(', ')
    errors.push(`"${thingId}" belongs to zones at more than one elevation: ${where} — one thing stands on one floor (ADR-170 D5)`)
  }

  // Unclaimed relations (ADR-168 S2-2): what a retired word said, kept until
  // someone claims it. Both ends name things of this layout.
  if (dsl.unclaimedRelations !== undefined && !Array.isArray(dsl.unclaimedRelations)) {
    errors.push('unclaimedRelations must be an array')
  }
  for (const [i, u] of (Array.isArray(dsl.unclaimedRelations) ? dsl.unclaimedRelations : []).entries()) {
    for (const issue of unclaimedIssues(u)) errors.push(`unclaimedRelations[${i}]: ${issue}`)
    if (u && typeof u === 'object') {
      if (typeof u.subject === 'string' && !allRefs.has(u.subject)) {
        errors.push(`unclaimedRelations[${i}].subject "${u.subject}" does not match any entity ref, frame ref, or "<ref>_origin"`)
      }
      if (typeof u.of === 'string' && !allRefs.has(u.of)) {
        errors.push(`unclaimedRelations[${i}].of "${u.of}" does not match any entity ref, frame ref, or "<ref>_origin"`)
      }
    }
  }

  return { valid: errors.length === 0, errors }
}
