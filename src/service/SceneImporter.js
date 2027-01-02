/**
 * SceneImporter — parse and validate a scene JSON file produced by SceneExporter.
 *
 * Pure computation: no I/O, no DOM, no Three.js mutations.
 *
 * Supported versions:
 *   "1.0" — no ImportedMesh geometry
 *   "1.1" — geometry buffers included
 *   "1.2" — SpatialLinks with flat `linkType` field
 *   "1.3" — SpatialLinks with `jointType` + `semanticType` (ADR-038)
 *   "1.4" — `above` / `adjacent` retired; `unclaimedRelations` (ADR-168 S2-2)
 *   "1.5" — a MeasureLine says what it measures: `measures` (ADR-213)
 *   "1.6" — a robot's hand hangs under its flange, a frame of its own (ADR-275)
 *
 * Backward compatibility: v1.2 files with `linkType` are auto-migrated on import.
 *                         A retired relation word (`above` / `adjacent`) in any
 *                         version is moved into `unclaimedRelations` here, so
 *                         nothing downstream sees it (LegacyRelations.js).
 *                         A MeasureLine without `measures` is a distance of two
 *                         points (`measuresFromDto`).
 *                         Files missing `links` are imported with links treated as [].
 *
 * Usage:
 *   const parsed = parseImportJson(jsonText)   // throws on invalid input
 *   await sceneService.importFromJson(parsed, viewContext, { clear: true })
 */

import { SEMANTIC_TYPES } from '../domain/SpatialLink.js'
import { SCENE_JSON_VERSION } from '../layout/LayoutDslSchema.js'
import { migrateSceneRelations, unclaimedIssues } from '../layout/LegacyRelations.js'

/** @typedef {'Solid'|'Profile'|'MeasureLine'|'CoordinateFrame'|'ImportedMesh'} ObjType */

export const SUPPORTED_VERSIONS = new Set(['1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6'])

/**
 * Scene object types that round-trip through serialize/deserialize. Single
 * source for the type set (memory_management contract "SceneImporter KNOWN_TYPES
 * Coverage"); the scene-1.6 JSON Schema binds its object-type enum to this
 * (ADR-064 Phase 3 drift test).
 */
export const KNOWN_TYPES = [
  'Solid', 'Profile', 'MeasureLine', 'CoordinateFrame', 'ImportedMesh',
  'AnnotatedLine', 'AnnotatedRegion', 'AnnotatedPoint',
]

const VALID_JOINT_TYPES    = new Set(['fixed', 'revolute', 'continuous', 'prismatic', 'floating', 'planar'])
const VALID_SEMANTIC_TYPES = new Set(SEMANTIC_TYPES)
// v1.2 flat linkType values still accepted for backward compat
const VALID_LEGACY_LINK_TYPES = new Set([...VALID_SEMANTIC_TYPES])

/**
 * Parse and lightly validate the JSON text of an exported scene file.
 *
 * @param {string} jsonText  Raw text content of the .json file.
 * @returns {{ version: string, objects: object[], links: object[], unclaimedRelations: object[], unread: number }}
 *   `unread`: entries left out because nothing here knows their kind or they have no id
 * @throws {Error} if the JSON is malformed or the schema is invalid, or an old
 *   link says a retired relation word and has a joint (RetiredRelationError).
 */
export function parseImportJson(jsonText) {
  let parsedRoot
  try {
    parsedRoot = JSON.parse(jsonText)
  } catch {
    throw new Error('File is not valid JSON')
  }
  if (!parsedRoot || typeof parsedRoot !== 'object') {
    throw new Error('JSON root is not an object')
  }

  if (!SUPPORTED_VERSIONS.has(parsedRoot.version)) {
    throw new Error(`Unsupported version: ${parsedRoot.version}`)
  }

  // Retired relation words move before any link is read (ADR-168 S2-2).
  const root = Array.isArray(parsedRoot.links) ? migrateSceneRelations(parsedRoot, SCENE_JSON_VERSION).scene : parsedRoot

  if (!Array.isArray(root.objects)) {
    throw new Error('The objects field is not an array')
  }

  // Light per-entry type check (no deep validation — invalid entries are left out and counted)
  const knownTypes = new Set(KNOWN_TYPES)
  const objects = root.objects.filter(o => {
    if (!o || typeof o !== 'object') return false
    if (!knownTypes.has(o.type))     return false
    if (typeof o.id !== 'string' || !o.id) return false
    return true
  })

  // Parse SpatialLinks (v1.2+); treat missing array as empty for older files.
  // v1.3+: validates jointType + semanticType
  // v1.2:  validates legacy linkType (migration happens in SceneService on reconstruction)
  const links = Array.isArray(root.links) ? root.links.filter(l => {
    if (!l || typeof l !== 'object')              return false
    if (typeof l.id !== 'string' || !l.id)        return false
    if (typeof l.sourceId !== 'string')            return false
    if (typeof l.targetId !== 'string')            return false
    // v1.3 format
    if ('semanticType' in l) {
      if (!VALID_SEMANTIC_TYPES.has(l.semanticType)) return false
      if (l.jointType !== null && l.jointType !== undefined && !VALID_JOINT_TYPES.has(l.jointType)) return false
      return true
    }
    // v1.2 legacy format
    if (!VALID_LEGACY_LINK_TYPES.has(l.linkType)) return false
    return true
  }) : []

  if (root.unclaimedRelations !== undefined && !Array.isArray(root.unclaimedRelations)) {
    throw new Error('The unclaimedRelations field is not an array')
  }
  const unclaimedRelations = root.unclaimedRelations ?? []
  for (const [i, u] of unclaimedRelations.entries()) {
    const issues = unclaimedIssues(u)
    if (issues.length > 0) throw new Error(`unclaimedRelations[${i}]: ${issues.join('; ')}`)
  }

  const unread = root.objects.length - objects.length + (Array.isArray(root.links) ? root.links.length - links.length : 0)
  return { version: root.version, objects, links, unclaimedRelations, unread }
}
