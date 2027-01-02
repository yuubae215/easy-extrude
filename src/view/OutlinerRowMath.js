/**
 * OutlinerRowMath — pure presentation derivation for ONE Outliner row: its
 * kind's mark, its visibility affordance (eye glyph + grey-out), whether its
 * menu button may be pressed, and what its marks say in words.
 *
 * WHY this is its own module rather than inline JSX ternaries: the eye is now a
 * *status* glyph, not just a hover-only button, and getting that wrong is a
 * silent failure (#11). Before this, a hidden entity looked exactly like a
 * visible one — the eye was `opacity: 0` unless the row was hovered, and its
 * glyph was the OPEN eye in both states. The robot skeleton ships hidden on the
 * default scene (ADR-089 follow-up) with its visibility owned by the
 * `robot_base` row's eye (ADR-087), so the very first thing a user meets is a
 * hidden entity that claims to be visible.
 *
 * DISCIPLINE:
 *   - Pure and THREE-free / DOM-free (`node --test` lane, PHILOSOPHY #3).
 *     Inputs are row state, outputs are plain style fragments; the component
 *     spreads them and owns nothing about the decision.
 *   - This module owns COLOUR/OPACITY state (the static cue), which is exactly
 *     what `ChromeMath` refuses to own — that module is Tier A *motion* only.
 *     The two compose: motion may be dropped under `prefers-reduced-motion`,
 *     the cue here never is (#11 — information preserved, movement dropped).
 *   - Sole derivation point for "is this row shown as hidden?" (#4 — one owner
 *     per visual flag).
 */
import { COLOR } from '../theme/tokens.js'
import { isRobotFlangeFrame, isRobotTcpFrame, ROBOT_ROLE } from '../domain/robotFrames.js'
import { isRobotModelId, robotModelById } from '../domain/robotModel.js'
import { IFC_CLASS_MAP } from '../domain/IFCClassRegistry.js'
import { PLACE_TYPE_MAP } from '../domain/PlaceTypeRegistry.js'

/**
 * Row-name colour when the row is the active/selected one.
 *
 * One of the six selection painters ADR-100 collapsed onto `accent`. This one
 * was already orange (`#ff8c69`) while the token vocabulary declared selection
 * to be blue-violet — the stakeholder's "make the accent orange" was really a
 * request to make the declaration agree with what the Outliner already did.
 */
const NAME_ACTIVE = COLOR.accent
/** Row-name colour, normal (visible) row. */
const NAME_NORMAL = COLOR.textPrimary
/** Row-name colour, hidden row — legible but clearly demoted. */
const NAME_HIDDEN = '#6f6f6f'

/** Eye tint, visible row (a quiet hover-revealed control). */
const EYE_VISIBLE = '#aaaaaa'
/** Eye tint, hidden row (a persistent status glyph — must read without hover). */
const EYE_HIDDEN = '#8c8c8c'

/** Opacity applied to a hidden row's icon and badges (the "grey out"). */
const CONTENT_HIDDEN_OPACITY = 0.4

/**
 * Derives the visibility-affordance fragment for a row.
 *
 * The load-bearing rule is `eyeOpacity`: on a VISIBLE row the eye stays a
 * hover-revealed control (chrome quiet at rest), but on a HIDDEN row it is
 * pinned on regardless of hover, because it is the only thing on screen saying
 * "this entity exists but is not drawn". A hidden row that looks identical to a
 * visible one until you hover it is the silent no-op #11 forbids.
 *
 * Without hover (touch) nothing can reveal the eye, so it is always on — an
 * invisible control that still takes a tap is the defect of Issue #495.
 *
 * @param {{visible?: boolean, hovered?: boolean, active?: boolean, canHover?: boolean}} state
 * @returns {{
 *   hidden: boolean,
 *   eyeOpen: boolean,
 *   eyeOpacity: number,
 *   eyeColor: string,
 *   eyeTitle: string,
 *   contentOpacity: number,
 *   nameColor: string,
 *   nameStyle: 'normal'|'italic',
 * }}
 */
export function visibilityAffordance({ visible = true, hovered = false, active = false, canHover = true } = {}) {
  const hidden = !visible
  return {
    hidden,
    // The glyph IS the state — an open eye on a hidden row is a lie (#4).
    eyeOpen:        !hidden,
    eyeOpacity:     (hovered || hidden || !canHover) ? 1 : 0,
    eyeColor:       hidden ? EYE_HIDDEN : EYE_VISIBLE,
    eyeTitle:       hidden ? 'Show' : 'Hide',
    contentOpacity: hidden ? CONTENT_HIDDEN_OPACITY : 1,
    // Active wins over hidden: the selection highlight must stay findable even
    // while the entity is not drawn (you hide something to then go move it).
    nameColor:      active ? NAME_ACTIVE : hidden ? NAME_HIDDEN : NAME_NORMAL,
    // A second, colour-independent channel so the state survives low contrast
    // and colour-vision differences (the glyph is the third).
    nameStyle:      hidden ? 'italic' : 'normal',
  }
}

/**
 * Whether the row's menu button (⋮) exists, and whether it is shown. The caller
 * makes it pressable exactly when `shown`: a control that is merely transparent
 * still takes a press (Issue #495 — a tap at a row's end deleted the object unseen).
 * With a mouse it comes on hover or keyboard focus; on touch the selected row has it.
 * It stays while its menu is open, and is gone while a link target is picked.
 *
 * @param {{hovered?: boolean, focused?: boolean, active?: boolean, open?: boolean, picking?: boolean, canHover?: boolean}} state
 * @returns {{present: boolean, shown: boolean}}
 */
export function menuAffordance({ hovered = false, focused = false, active = false, open = false, picking = false, canHover = true } = {}) {
  if (picking) return { present: false, shown: false }
  const shown = open || (canHover ? hovered || focused : active)
  return { present: canHover || shown, shown }
}

/** The menu button: three dots. */
export const MENU_MARK = Object.freeze({ paths: Object.freeze(['M8 3.2v.1', 'M8 8v.1', 'M8 12.8v.1']), strokeWidth: 2.4, title: 'Menu' })

/** An eye struck through: the usual sign for "hidden". The row's eye button draws the same. */
export const HIDDEN_MARK = Object.freeze({
  paths: Object.freeze(['M1.5 8S4 3.9 8 3.9 14.5 8 14.5 8 12 12.1 8 12.1 1.5 8 1.5 8Z', 'M8 6.1a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8Z', 'M2.5 13.5 13.5 2.5']),
  title: 'Hidden',
})

const FRAME_TINT = '#a0c8ff'

/** The robot's row (`outlinerRows`): an arm with an open C for a hand. */
export const ROBOT_MARK = Object.freeze({
  paths: Object.freeze(['M1.5 14h6', 'M4.5 14V9.2L7.6 3.6l3 1.7', 'M14.7 6.8A2.4 2.4 0 1 0 12.1 9.4']),
  color: FRAME_TINT, title: 'Robot',
})

/** A flange: the round plate at the end of the arm, with its bolt holes (ADR-275). */
export const FLANGE_MARK = Object.freeze({
  paths: Object.freeze(['M8 1.800a6.200 6.200 0 1 0 0 12.400 6.200 6.200 0 0 0 0-12.400Z', 'M8 6.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3Z', 'M8 4v.1', 'M8 12v.1', 'M4 8v.1', 'M12 8v.1']),
  color: FRAME_TINT, title: 'Flange',
})

/** A hand: two fingers on a palm. Its row is the tcp's (ADR-274). */
export const HAND_MARK = Object.freeze({
  paths: Object.freeze(['M8 1.5v3.5', 'M3.500 5h9', 'M3.500 5v6l1.700 2.500', 'M12.500 5v6l-1.700 2.500']),
  color: FRAME_TINT, title: 'Hand',
})

/** A camera. Its row is that of the frame it looks from. */
export const CAMERA_MARK = Object.freeze({
  paths: Object.freeze(['M1.8 4.8h3L6 3h4l1.2 1.8h3v8H1.8z', 'M10.4 8.6a2.4 2.4 0 1 1-4.8 0a2.4 2.4 0 1 1 4.8 0']),
  color: FRAME_TINT, title: 'Camera',
})

/**
 * "Something is linked to this" — a chain. One mark for both directions: which way
 * each link runs, and to what, is written under the name (`RowRelations`).
 */
export const LINK_MARK = Object.freeze({
  paths: Object.freeze([
    'M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.3-2.3a2.6 2.6 0 0 0-3.7-3.7L8 4.3',
    'M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7L8 11.7',
  ]),
  color: '#F59E0B', title: 'Linked',
})

/** The Document tab's rows: a shared variable (a value inside its range), a grasp
 * relation (fingers around a thing), and one of them with a side missing. */
export const VARIABLE_MARK = Object.freeze({
  paths: Object.freeze(['M2 4v8', 'M14 4v8', 'M2 8h5.2', 'M10.8 8H14', 'M9 6.200a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.600Z']), title: 'Shared variable',
})
export const GRASP_MARK = Object.freeze({
  paths: Object.freeze(['M8 1.500v3', 'M3 13.500V6.500a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v7', 'M6 9h4v4.500H6Z']), title: 'Grasp',
})
export const BROKEN_MARK = Object.freeze({
  paths: Object.freeze(['M8 2 14.5 13.500h-13Z', 'M8 6.500v3.2', 'M8 11.700v.1']), title: 'Something it names is gone',
})

/**
 * The row's sizes by input. A finger needs 44px, so on touch the row is that tall
 * and the eye and the triangle are 44px squares at its two ends; with a mouse the tree stays dense.
 * With a mouse a name is one line, cut with `…` (the tooltip has all of it, and the
 * panel can be made wider); a finger has no tooltip, so there it wraps.
 * @param {boolean} canHover
 */
export function rowMetrics(canHover) {
  return canHover
    ? { minHeight: 0,  padY: 3, eyeWidth: 19, eyeHeight: 17, eyeIcon: 15, toggleWidth: 16, indent: 10, oneLine: true,  relationText: 10 }
    : { minHeight: 44, padY: 0, eyeWidth: 44, eyeHeight: 44, eyeIcon: 20, toggleWidth: 44, indent: 12, oneLine: false, relationText: 12 }
}

/**
 * The mark of each row kind, drawn (16×16 viewBox) — never a typed character or
 * emoji, whose look and size belong to the device's fonts.
 * Colour is not enough to tell kinds apart — a box, a sketch, an imported shape
 * and a zone all used to be `⬡` (Issue #495) — so no two marks are alike, and
 * each has a title.
 */
export const ROW_MARKS = Object.freeze({
  cuboid: Object.freeze({
    paths: Object.freeze(['M8 1.8 13.6 5v6L8 14.2 2.4 11V5Z', 'M2.4 5 8 8.2 13.6 5', 'M8 8.2v6']),
    color: COLOR.entityDefault, title: 'Box',
  }),
  sketch: Object.freeze({
    paths: Object.freeze(['M2.5 13.5 3.3 10.3 11 2.6 13.4 5 5.7 12.7Z', 'M9.3 4.3 11.7 6.7']),
    color: '#80cbc4', title: 'Sketch',
  }),
  imported: Object.freeze({
    paths: Object.freeze(['M8 2 14.2 13.5H1.8Z', 'M4.9 7.75h6.2L8 13.5Z']),
    color: '#888888', title: 'Imported shape',
  }),
  measure: Object.freeze({
    paths: Object.freeze(['M2 4.5v7', 'M14 4.5v7', 'M2 8h12', 'M4.4 5.8 2 8l2.4 2.2', 'M11.6 5.8 14 8l-2.4 2.2']),
    color: COLOR.measure, title: 'Measure line',
  }),
  frame: Object.freeze({
    paths: Object.freeze(['M5 11V2.5', 'M3.3 4.2 5 2.5 6.7 4.2', 'M5 11h8.5', 'M11.8 9.3l1.7 1.7-1.7 1.7', 'M5 11 2 14']),
    color: FRAME_TINT, title: 'Coordinate frame',
  }),
  'annot-line': Object.freeze({
    paths: Object.freeze(['M2 12.5 6 6l4 3.5 4-6']), color: '#888888', title: 'Annotated line (Route / Boundary)',
  }),
  'annot-region': Object.freeze({
    paths: Object.freeze(['M2 4h12v8H2Z']), dashed: true,
    color: '#888888', title: 'Annotated region (Zone)',
  }),
  'annot-point': Object.freeze({
    paths: Object.freeze(['M8 14S3.5 9.6 3.5 6.3a4.5 4.5 0 0 1 9 0C12.5 9.6 8 14 8 14Z']), color: '#888888', title: 'Annotated point (Hub / Anchor)',
  }),
})

/**
 * A place type draws its own mark in place of its geometry's: Hub and Anchor used
 * to be the same disc in two colours. Its colour is the registry's.
 */
export const PLACE_MARKS = Object.freeze({
  Route:    Object.freeze({ paths: Object.freeze(['M2.5 13.5c0-6 8-2.5 8-8.5V3', 'M7.8 5.4 10.5 2.6l2.7 2.8']), title: 'Route' }),
  Boundary: Object.freeze({ paths: Object.freeze(['M3 3v10.5', 'M8 3v10.5', 'M13 3v10.5', 'M1.5 6h13', 'M1.5 10.5h13']), title: 'Boundary' }),
  Zone:     Object.freeze({ paths: Object.freeze(['M2 4h12v8H2Z']), dashed: true, title: 'Zone' }),
  Hub:      Object.freeze({ paths: Object.freeze(['M8 5.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z', 'M8 1.5v3.9', 'M8 10.6v3.9', 'M1.5 8h3.9', 'M10.6 8h3.9']), title: 'Hub' }),
  Anchor:   Object.freeze({ paths: Object.freeze(['M8 1.8a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Z', 'M8 5.2v9', 'M5 7.6h6', 'M2.6 9.6c.3 2.7 2.4 4.6 5.4 4.6s5.1-1.9 5.4-4.6']), title: 'Anchor' }),
})

/**
 * @param {string} type  row type, as `AppController` declares it on `objectAdded`
 * @param {string|null} [placeType]  the declared place type, when it has one
 * @throws for an undeclared type (原則 #31 — a silent default is how four kinds
 *   came to share one mark)
 */
export function rowMark(type, placeType = null) {
  const mark = (placeType && PLACE_MARKS[placeType]) || ROW_MARKS[type]
  if (!mark) throw new Error(`rowMark: undeclared Outliner row type "${type}"`)
  return mark
}

/** The mark of a row: a robot, its flange, a hand and a camera are drawn as what they are, not as the frame that carries them. */
export const markOf = (/** @type {{item: any, robot: boolean}} */ { item, robot }) => (robot ? ROBOT_MARK
  : isRobotFlangeFrame(item) ? FLANGE_MARK : isRobotTcpFrame(item) ? HAND_MARK : item.isCamera ? CAMERA_MARK : rowMark(item.type, item.placeType))

// Keyed by the frame's DECLARED role, not its name (ADR-090): names are not unique
// with N robots. A robot is a chain of ordinary-looking frames
// (world → base → flange → tcp), so the row says what they are and how to move them.
const ROBOT_FRAME_HINT = Object.freeze({
  [ROBOT_ROLE.BASE]: 'Robot base — where the arm stands. Select and move with G / R or in Properties to place the robot.',
  [ROBOT_ROLE.FLANGE]: 'The end of the arm — the hand and a hand camera are mounted here. It moves with the arm, so it is not placed by hand.',
  [ROBOT_ROLE.TCP]:  'The hand, by the point it works with (TCP). Its place is measured from the flange; choose the hand in Properties.',
})

/**
 * What a row's marks and badges say, in words: the kind first, then one entry per
 * sign. The row's tooltip and the head of its menu both read this, so a finger,
 * which has no tooltip, gets the same words (#495).
 *
 * @param {ReturnType<typeof foldRows>[number] & {on?: {name: string}|null, relations?: string[]}} row
 * @returns {Array<{mark?: object, badge?: string, color?: string, text: string}>}
 */
export function rowFacts({ item, robot, linkedInside, hiddenInside, on = null, relations = [] }) {
  const place = item.placeType ? PLACE_TYPE_MAP.get(item.placeType) : null
  const ifc = item.ifcClass ? IFC_CLASS_MAP.get(item.ifcClass) : null
  const mark = markOf({ item, robot })
  const hint = item.robotRole && ROBOT_FRAME_HINT[item.robotRole]
  return [
    { mark, color: place?.color, text: mark.title },
    hint && { text: hint },
    item.isCamera && { badge: 'CAMERA', color: COLOR.revealTone, text: 'Vision camera — the grasp search asks "can it be seen" from a camera' },
    ifc && { badge: ifc.label, color: ifc.color, text: `What it is used as (${ifc.name})` },
    place && { badge: place.name, color: place.color, text: place.description },
    on && { text: `on ${on.name}` },
    ...relations.map(text => ({ text })),
    // A link the nesting tells of has no line of its own.
    item.linked?.asSource && !relations.some(t => t.includes(' → ')) && { mark: LINK_MARK, text: 'Links to another object' },
    item.linked?.asTarget && !relations.some(t => t.includes(' ← ')) && { mark: LINK_MARK, text: 'Another object links to this' },
    item.visible === false && { mark: HIDDEN_MARK, text: 'Hidden in the 3D view' },
    linkedInside && { mark: LINK_MARK, text: 'Something inside is linked' },
    hiddenInside && { mark: HIDDEN_MARK, text: 'Something inside is hidden' },
  ].filter(Boolean)
}

/**
 * Where each root thing sits when it takes its position from another (fixed to it, or
 * mounted on it): the frame it is fixed to. Moving that frame's object moves it too, so
 * the tree says so. Fixed in two places it has no one parent, and in a loop none at all;
 * then it stays a root, and the chain on its row is what tells of the links.
 * @returns {Map<string, string>} root item id → frame id
 */
function carriedUnder(items) {
  const byId = new Map(items.map(i => [i.id, i]))
  const rootOf = (id) => {
    let at = byId.get(id)
    while (at?.parentId && byId.has(at.parentId)) at = byId.get(at.parentId)
    return at.id
  }
  const targets = new Map()
  for (const item of items) for (const target of item.linked?.poseFrom ?? []) {
    if (!byId.has(target)) continue   // its other end was deleted
    const root = rootOf(item.id)
    targets.set(root, [...(targets.get(root) ?? []), target])
  }
  const under = new Map([...targets].filter(([, t]) => t.length === 1).map(([root, [t]]) => [root, t]))
  const loops = [...under.keys()].filter(root => {
    const seen = new Set()
    let at = root
    while (under.has(at) && !seen.has(at)) { seen.add(at); at = rootOf(under.get(at)) }
    return at === root
  })
  loops.forEach(root => under.delete(root))
  return under
}

const armName = (/** @type {any} */ robot) => (isRobotModelId(robot.model?.id) ? robotModelById(robot.model.id).name : null)

/**
 * The rows of the geometry side, parents before children. A robot is ONE row: the scene
 * has no robot entity, a robot is its base frame (ADR-090), so the row of the base frame is
 * the robot's (`robot`), and what the robot carries sits under it (ADR-274 D7). Its name is the one the
 * rest of the screen uses (`robotNameOf`); `frameName` is the base frame's own.
 * A thing that moves with another sits under the frame it is fixed to (`carriedUnder`).
 *
 * @param {ReadonlyArray<{id: string, parentId: string|null, name: string}>} items
 * @param {ReadonlyArray<{id: string, label: string, model?: object}>} robots  the roster (`context.robots.list`)
 * @returns {Array<{key: string, item: any, depth: number, robot: boolean}>}
 */
export function outlinerRows(items, robots = []) {
  const robotById = new Map(robots.map(r => [r.id, r]))
  const under = carriedUnder(items)
  const byParent = new Map()
  // A frame's own children first, then what is fixed to it.
  for (const item of [...items.filter(i => !under.has(i.id)), ...items.filter(i => under.has(i.id))]) {
    const key = under.get(item.id) ?? item.parentId ?? null
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key).push(item)
  }
  const rows = []
  const visit = (item, depth) => {
    const robot = robotById.get(item.id)
    rows.push({ key: item.id, item: robot ? { ...item, name: robot.label, frameName: item.name, model: armName(robot) } : item, depth, robot: !!robot })
    for (const child of byParent.get(item.id) ?? []) visit(child, depth + 1)
  }
  for (const root of byParent.get(null) ?? []) visit(root, 0)
  return rows
}

/** The triangle of a row that holds others: it points at them when open. */
export const TOGGLE_PATH = Object.freeze({ open: 'M3.5 6 8 10.5 12.5 6', closed: 'M6 3.5 10.5 8 6 12.5' })

/**
 * The rows on screen: `outlinerRows` without those inside a closed one.
 * Every row starts closed (#495): inside an object is mostly its `Origin`, which
 * every object has. `open` is null for a row that holds nothing. A closed row says so when something
 * inside it is linked (`linkedInside`) or hidden (`hiddenInside`), since the row that
 * would say it is out of sight.
 *
 * @param {ReturnType<typeof outlinerRows>} rows
 * @param {Record<string, boolean>} openByKey  what the user opened / closed (`outlinerOpenRows`)
 * @param {boolean} [showAll]  every row is a possible pick (link target), so nothing is folded
 */
export function foldRows(rows, openByKey, showAll = false) {
  const shown = []
  let closed = null   // the closed row we are inside
  rows.forEach((row, i) => {
    if (closed && row.depth > closed.depth) {
      const { asSource, asTarget } = row.item.linked ?? {}
      if (asSource || asTarget) closed.linkedInside = true
      // A frame is undrawn until asked for, so only a thing or a robot counts as hidden.
      if (row.item.visible === false && (row.robot || row.item.type !== 'frame')) closed.hiddenInside = true
      return
    }
    const holds = rows[i + 1]?.depth > row.depth
    const open = holds ? showAll || (openByKey[row.key] ?? false) : null
    const out = { ...row, open, linkedInside: false, hiddenInside: false }
    closed = open === false ? out : null
    shown.push(out)
  })
  return shown
}

/**
 * `openByKey` with every row above `id` open, so that its row can be seen; the same
 * object when it already can.
 * @param {ReturnType<typeof outlinerRows>} rows
 * @param {Record<string, boolean>} openByKey
 * @param {string|null} id
 */
export function revealRow(rows, openByKey, id) {
  const at = rows.findIndex(r => r.item.id === id)
  if (at < 0 || foldRows(rows, openByKey).some(r => r.item.id === id)) return openByKey
  const next = { ...openByKey }
  let depth = rows[at].depth
  for (let i = at - 1; i >= 0 && depth > 0; i--) {
    if (rows[i].depth < depth) { next[rows[i].key] = true; depth = rows[i].depth }
  }
  return next
}
