/**
 * IFCClassRegistry — curated list of IFC 4 entity classes for semantic classification.
 *
 * Each entry describes one IFC class that a Solid or ImportedMesh can be assigned to.
 * The list is intentionally selective. It is ordered for the work this app is
 * used for — the equipment around an automated production line, with the
 * neighbouring process steps kept as context — and folds the building-element
 * classes away (ADR-186). The full IFC schema (800+ classes) is not exposed.
 *
 * Schema per entry:
 *   name   — official IFC class name (e.g. 'IfcRailing'); every name below was
 *            checked against the IFC 4.3 schema (buildingSMART/IFC4.3.x-development),
 *            except the one in the 'Legacy' group
 *   label  — short human-readable label shown in the UI
 *   group  — id of an IFC_GROUPS row (undeclared groups throw — 原則 #31)
 *   color  — hex color used as a visual badge in the N-panel and outliner
 *
 * @see ADR-025, ADR-186
 */

// The field-word table lives in its own file: it is INPUT vocabulary (Japanese
// and English words people use in object names), not screen text (ADR-161 D2).
import { IFC_NAME_WORDS } from './IFCNameWords.js'
export { IFC_NAME_WORDS }

/**
 * The picker's groups, in the order it shows them. `folded` groups are closed
 * until opened or until the search matches inside them.
 * @type {ReadonlyArray<{ id: string, label: string, folded: boolean }>}
 */
export const IFC_GROUPS = Object.freeze([
  { id: 'Line',          label: 'Line equipment',          folded: false },
  { id: 'Zone',          label: 'Zones & context',         folded: false },
  { id: 'Generic',       label: 'Generic',                 folded: false },
  { id: 'Structural',    label: 'Structural',              folded: true  },
  { id: 'Architectural', label: 'Architectural',           folded: true  },
  { id: 'Site',          label: 'Site & building',         folded: true  },
  // Kept so a scene saved with it still shows its badge; not offered first.
  { id: 'Legacy',        label: 'Legacy (IFC2x3)',         folded: true  },
])

/** @typedef {{ name: string, label: string, group: string, color: string }} IFCClassEntry */

/** @type {IFCClassEntry[]} */
export const IFC_CLASSES = [
  // ── Line equipment ─────────────────────────────────────────────────────────
  // Safety fence / guard: IfcRailing (PredefinedType FENCE / GUARDRAIL in IFC 4.3).
  { name: 'IfcRailing',                   label: 'Fence / Guard',    group: 'Line',          color: '#E8D040' },
  { name: 'IfcSensor',                    label: 'Sensor',           group: 'Line',          color: '#40C8C0' },
  // Control panel enclosure: IfcElectricDistributionBoard (MOTORCONTROLCENTRE / SWITCHBOARD).
  { name: 'IfcElectricDistributionBoard', label: 'Control Panel',    group: 'Line',          color: '#E86890' },
  // The device inside it — a PLC is IfcController PredefinedType PROGRAMMABLE.
  { name: 'IfcController',                label: 'Controller (PLC)', group: 'Line',          color: '#C060E0' },
  { name: 'IfcActuator',                  label: 'Actuator',         group: 'Line',          color: '#F08840' },
  // Conveyors, lifts, cranes. IFC 4.3 has no CONVEYOR value — USERDEFINED.
  { name: 'IfcTransportElement',          label: 'Transport',        group: 'Line',          color: '#5890E8' },
  // A group of elements that act as one unit — a station or a cell, or an
  // abstract block that stands for the equipment of another process step.
  { name: 'IfcElementAssembly',           label: 'Assembly',         group: 'Line',          color: '#B07CC8' },
  { name: 'IfcFurniture',                 label: 'Table / Shelf',    group: 'Line',          color: '#78A858' },

  // ── Zones & context ────────────────────────────────────────────────────────
  // A zone that is not a room: the footprint of a neighbouring process step
  // kept only as context — put the step's name in the object's name.
  { name: 'IfcSpatialZone',               label: 'Spatial Zone',     group: 'Zone',          color: '#5FB3A0' },
  { name: 'IfcSpace',                     label: 'Space',            group: 'Zone',          color: '#88C8E8' },

  // ── Generic ───────────────────────────────────────────────────────────────
  { name: 'IfcBuildingElementProxy',      label: 'Proxy (Generic)',  group: 'Generic',       color: '#888888' },

  // ── Structural ─────────────────────────────────────────────────────────────
  { name: 'IfcColumn',                    label: 'Column',           group: 'Structural',    color: '#7B9FE0' },
  { name: 'IfcBeam',                      label: 'Beam',             group: 'Structural',    color: '#E09050' },
  { name: 'IfcMember',                    label: 'Member',           group: 'Structural',    color: '#E07060' },
  { name: 'IfcFooting',                   label: 'Footing',          group: 'Structural',    color: '#9B7944' },
  { name: 'IfcPile',                      label: 'Pile',             group: 'Structural',    color: '#7A5C3A' },

  // ── Architectural ──────────────────────────────────────────────────────────
  { name: 'IfcWall',                      label: 'Wall',             group: 'Architectural', color: '#C8C8C8' },
  { name: 'IfcWallStandardCase',          label: 'Wall (Standard)',  group: 'Architectural', color: '#B4B4B4' },
  { name: 'IfcSlab',                      label: 'Slab',             group: 'Architectural', color: '#A0A0A0' },
  { name: 'IfcRoof',                      label: 'Roof',             group: 'Architectural', color: '#C04830' },
  { name: 'IfcCurtainWall',               label: 'Curtain Wall',     group: 'Architectural', color: '#90C8F0' },
  { name: 'IfcDoor',                      label: 'Door',             group: 'Architectural', color: '#A07840' },
  { name: 'IfcWindow',                    label: 'Window',           group: 'Architectural', color: '#70B8F8' },
  { name: 'IfcStair',                     label: 'Stair',            group: 'Architectural', color: '#E8C040' },
  { name: 'IfcStairFlight',               label: 'Stair Flight',     group: 'Architectural', color: '#D4AC30' },
  { name: 'IfcRamp',                      label: 'Ramp',             group: 'Architectural', color: '#C8C060' },
  { name: 'IfcCovering',                  label: 'Covering',         group: 'Architectural', color: '#C09070' },

  // ── Site & building ────────────────────────────────────────────────────────
  { name: 'IfcSite',                      label: 'Site',             group: 'Site',          color: '#70A050' },
  { name: 'IfcBuilding',                  label: 'Building',         group: 'Site',          color: '#4878A0' },
  { name: 'IfcBuildingStorey',            label: 'Building Storey',  group: 'Site',          color: '#507888' },

  // ── Legacy ─────────────────────────────────────────────────────────────────
  // IFC2x3 only — IFC 4 removed it. Scenes saved with it keep their badge.
  { name: 'IfcEquipmentElement',          label: 'Equipment (IFC2x3)', group: 'Legacy',      color: '#98A040' },
]

/** Quick lookup by IFC class name.  Returns undefined for unknown names. */
export const IFC_CLASS_MAP = new Map(IFC_CLASSES.map(e => [e.name, e]))

const GROUP_IDS = new Set(IFC_GROUPS.map(g => g.id))
for (const e of IFC_CLASSES) {
  if (!GROUP_IDS.has(e.group)) throw new Error(`IFCClassRegistry: ${e.name} names undeclared group "${e.group}"`)
}

/**
 * Returns the IFCClassEntry for the given class name, or null if not found.
 * @param {string|null} name
 * @returns {IFCClassEntry|null}
 */
export function getIFCClassEntry(name) {
  if (!name) return null
  return IFC_CLASS_MAP.get(name) ?? null
}

/**
 * Returns the IFC classes grouped by their `group` field, in IFC_GROUPS order.
 * @returns {Map<string, IFCClassEntry[]>}
 */
export function getIFCClassesByGroup() {
  const groups = new Map(IFC_GROUPS.map(g => [g.id, []]))
  for (const entry of IFC_CLASSES) groups.get(entry.group).push(entry)
  return groups
}

for (const [word, cls] of IFC_NAME_WORDS) {
  if (!IFC_CLASS_MAP.has(cls)) throw new Error(`IFCClassRegistry: word "${word}" names unknown class ${cls}`)
}

/**
 * The class an object's name says it is, or null when no word matches.
 * @param {string|null|undefined} name
 * @returns {string|null}
 */
export function ifcClassFromName(name) {
  if (!name) return null
  const lc = String(name).toLowerCase()
  for (const m of WORD_MATCHERS) if (m.re ? m.re.test(lc) : lc.includes(m.word)) return m.cls
  return null
}

// A Latin word matches only as a whole word ("cell" is not in "parcel",
// "guard" is not in "safeguard"); a word in Japanese has no spaces to bound it,
// so it matches anywhere (PR #501 review 3). The table decides; it does not guess.
const LATIN = /^[a-z0-9 ]+$/
/** @type {{ word: string, re: RegExp|null, cls: string }[]} */
const WORD_MATCHERS = IFC_NAME_WORDS.map(([word, cls]) => ({
  word,
  re: LATIN.test(word) ? new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`) : null,
  cls,
}))

/** The classes the person named as their everyday ones (2026-12-16) — the chips' floor. */
export const IFC_EVERYDAY = Object.freeze(['IfcRailing', 'IfcSensor', 'IfcElectricDistributionBoard'])

/**
 * The one-tap chips under the IFC field (ADR-186): the class the name suggests,
 * then the recently used ones, then the everyday ones — unique, never the class
 * already set, at most `max`.
 * @param {{ current: string|null, name?: string|null, recent?: string[], max?: number }} p
 * @returns {{ name: string, suggested: boolean }[]}
 */
export function ifcQuickPicks({ current, name = null, recent = [], max = 4 }) {
  const out = []
  const seen = new Set(current ? [current] : [])
  const push = (cls, suggested) => {
    if (!cls || seen.has(cls) || !IFC_CLASS_MAP.has(cls) || out.length >= max) return
    seen.add(cls); out.push({ name: cls, suggested })
  }
  push(ifcClassFromName(name), true)
  for (const r of recent) push(r, false)
  for (const e of IFC_EVERYDAY) push(e, false)
  return out
}

/** How many recently used classes are kept (ADR-186 D5). */
export const IFC_RECENT_MAX = 6

/**
 * localStorage key for the recently used classes — a display SETTING kept on
 * this device (ADR-186 D5, revised 2026-12-21), like `ee_terms_seen` (ADR-188).
 * Not in the scene and not on any wire (原則 #29).
 */
export const IFC_RECENT_KEY = 'ee_ifc_recent'

/** Most-recent-first list after using `cls` (pure — the caller stores it). */
export function rememberIfcClass(recent, cls, max = IFC_RECENT_MAX) {
  if (!cls) return recent
  return [cls, ...recent.filter(r => r !== cls)].slice(0, max)
}

/**
 * Read the stored list tolerantly: a missing or broken value is an empty list;
 * names that are not (or are no longer) IFC classes, repeats and anything past
 * the limit are dropped, so a stale value never reaches the chips.
 * @param {string|null} raw  localStorage value
 * @returns {string[]} most recent first
 */
export function parseIfcRecent(raw) {
  if (!raw) return []
  let list
  try { list = JSON.parse(raw) } catch { return [] }
  if (!Array.isArray(list)) return []
  const out = []
  for (const cls of list) {
    if (typeof cls !== 'string' || !IFC_CLASS_MAP.has(cls) || out.includes(cls)) continue
    out.push(cls)
    if (out.length >= IFC_RECENT_MAX) break
  }
  return out
}

/** @param {string[]} recent most recent first @returns {string} */
export function serializeIfcRecent(recent) {
  return JSON.stringify(recent)
}
