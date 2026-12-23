/**
 * PropertiesGroups — how the Properties panel is grouped and folded (#496).
 *
 * The panel was one 200px column with no folding: Name → Location → Size → IFC
 * class → … → Description, then Checks, Relations and the grasp results below
 * everything else. What to look at for a given task was not said, and the most
 * used section (Checks) was furthest down. It is now four groups, in this
 * order, each with a header that folds it:
 *
 *   shape        — where it is and how big (location, size, the asset sliders)
 *   checks       — what was judged about it (checks, the grasp search)
 *   relations    — what it is tied to (a zone's owner and overlaps, links,
 *                  frames, declared relations — the speaker who declares an
 *                  owner is chosen here too, so they fold together)
 *   declarations — what it is said to be (IFC class, place type, mass, flow
 *                  node, description)
 *
 * The open/closed state is a display SETTING kept in localStorage, like the
 * words already explained (`ee_terms_seen`): what someone folded stays folded
 * on the next selection and after a reload. Pure — the component reads and
 * writes the storage.
 */

import { DECLARATION_HOME, ownerOfDeclaration } from './DeclarationOwnership.js'

export const PROPERTIES_GROUP = Object.freeze({
  SHAPE:        'shape',
  CHECKS:       'checks',
  RELATIONS:    'relations',
  DECLARATIONS: 'declarations',
})

/**
 * One row per group, in screen order. `contents` is what a closed header lists,
 * so a folded group still says what is inside it (a closed group is not a dead
 * end — 原則 #11).
 */
export const PROPERTIES_GROUPS = Object.freeze([
  Object.freeze({ id: PROPERTIES_GROUP.SHAPE,        label: 'Shape & position', defaultOpen: true,  contents: 'location · size' }),
  Object.freeze({ id: PROPERTIES_GROUP.CHECKS,       label: 'Checks',           defaultOpen: true,  contents: 'checks · grasp search' }),
  Object.freeze({ id: PROPERTIES_GROUP.RELATIONS,    label: 'Relations',        defaultOpen: false, contents: 'zone · links · frames · relations' }),
  Object.freeze({ id: PROPERTIES_GROUP.DECLARATIONS, label: 'Declarations',     defaultOpen: false, contents: 'IFC class · place type · mass · flow node · description' }),
])

/** localStorage key for the folded state. */
export const GROUPS_KEY = 'ee_properties_groups'

/** @param {string} id @returns {typeof PROPERTIES_GROUPS[number]} */
export function propertiesGroup(id) {
  const row = PROPERTIES_GROUPS.find(g => g.id === id)
  if (!row) throw new Error(`PropertiesGroups: undeclared group "${id}" — add a row to PROPERTIES_GROUPS`)
  return row
}

/** The default state: each group's `defaultOpen`. */
export const defaultGroupsOpen = () =>
  Object.fromEntries(PROPERTIES_GROUPS.map(g => [g.id, g.defaultOpen]))

/**
 * Read the stored state. Unknown ids and non-boolean values are dropped, and a
 * missing group takes its default — a group added later is never "closed
 * because nobody stored it open".
 *
 * @param {string|null} raw  localStorage value
 * @returns {Record<string, boolean>}
 */
export function parseGroupsOpen(raw) {
  const open = defaultGroupsOpen()
  if (!raw) return open
  try {
    const stored = JSON.parse(raw)
    if (stored && typeof stored === 'object') {
      for (const g of PROPERTIES_GROUPS) {
        if (typeof stored[g.id] === 'boolean') open[g.id] = stored[g.id]
      }
    }
  } catch { /* unreadable → defaults */ }
  return open
}

/** @param {Record<string, boolean>} open @returns {string} */
export const serializeGroupsOpen = (open) =>
  JSON.stringify(Object.fromEntries(PROPERTIES_GROUPS.map(g => [g.id, !!open[g.id]])))

/**
 * @param {Record<string, boolean>} open
 * @param {string} id  a declared group (throws otherwise)
 * @returns {Record<string, boolean>} a new state with that group flipped
 */
export function withGroupToggled(open, id) {
  propertiesGroup(id)
  return { ...open, [id]: !open[id] }
}

/**
 * Which groups the panel shows for a body type. An object (`generic`) has all
 * four; every other body (frame, link, variable, relation, nothing selected)
 * keeps its own body above and shows the two permanent slots — Checks and
 * Relations (ADR-110 D2 / ADR-168 S1b). An undeclared type throws (原則 #31).
 */
const GROUPS_BY_BODY = Object.freeze({
  generic:  [PROPERTIES_GROUP.SHAPE, PROPERTIES_GROUP.CHECKS, PROPERTIES_GROUP.RELATIONS, PROPERTIES_GROUP.DECLARATIONS],
  frame:    [PROPERTIES_GROUP.CHECKS, PROPERTIES_GROUP.RELATIONS],
  link:     [PROPERTIES_GROUP.CHECKS, PROPERTIES_GROUP.RELATIONS],
  variable: [PROPERTIES_GROUP.CHECKS, PROPERTIES_GROUP.RELATIONS],
  relation: [PROPERTIES_GROUP.CHECKS, PROPERTIES_GROUP.RELATIONS],
  none:     [PROPERTIES_GROUP.CHECKS, PROPERTIES_GROUP.RELATIONS],
})

/** The body types the table declares (the census reads this). */
export const PROPERTIES_BODY_TYPES = Object.freeze(Object.keys(GROUPS_BY_BODY))

/**
 * @param {string|null|undefined} bodyType  `nPanelData.type`, or null with nothing selected
 * @returns {readonly string[]} group ids in screen order
 */
export function groupsFor(bodyType) {
  const key = bodyType ?? 'none'
  const groups = GROUPS_BY_BODY[key]
  if (!groups) throw new Error(`PropertiesGroups: undeclared body type "${key}" — add a row to GROUPS_BY_BODY`)
  return groups
}

/**
 * Which group folds the editors of each declaration home away, or null when the
 * home is a body of its own above the groups. Every home has a row.
 */
export const GROUP_OF_HOME = Object.freeze({
  [DECLARATION_HOME.SOLID_PANEL]:    PROPERTIES_GROUP.DECLARATIONS,
  [DECLARATION_HOME.ROUTE_PANEL]:    PROPERTIES_GROUP.SHAPE,
  [DECLARATION_HOME.GRASP_PANEL]:    PROPERTIES_GROUP.CHECKS,
  [DECLARATION_HOME.TCP_PANEL]:      null,
  [DECLARATION_HOME.ROBOT_PANEL]:    null,
  [DECLARATION_HOME.RELATION_PANEL]: null,
  [DECLARATION_HOME.CAMERA_PANEL]:   null,
})

/**
 * The group a link to this declaration has to open to land on it (原則 #34).
 * @param {string} declaration  a key of `DECLARATION_OWNERS` (throws otherwise)
 * @returns {string|null}
 */
export function groupOfDeclaration(declaration) {
  const { home } = ownerOfDeclaration(declaration)
  if (!Object.hasOwn(GROUP_OF_HOME, home)) throw new Error(`PropertiesGroups: home "${home}" has no group row`)
  return GROUP_OF_HOME[home]
}
