/**
 * OutlinerRowMath — pure presentation derivation for ONE Outliner row: its
 * kind's mark, its visibility affordance (eye glyph + grey-out), and whether its
 * delete button may be pressed.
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
import { ROBOT_ROLE } from '../domain/robotFrames.js'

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
 * Whether the row's delete button exists, and whether it is shown. The caller
 * makes it pressable exactly when `shown` — it used to be merely transparent, so
 * a tap at the row's right end on a phone deleted the object unseen (Issue #495).
 *
 * @param {{hovered?: boolean, focused?: boolean, canHover?: boolean}} state
 * @returns {{present: boolean, shown: boolean}}
 */
export function deleteAffordance({ hovered = false, focused = false, canHover = true } = {}) {
  return { present: canHover, shown: canHover && (hovered || focused) }
}

const FRAME_TINT = '#a0c8ff'

/** A robot's base stands for the robot: an arm, not one more set of axes. */
export const ROBOT_MARK = Object.freeze({
  paths: Object.freeze(['M2.5 14h6', 'M5.5 14V9.5', 'M5.5 9.5 9 4.5', 'M9 4.5l3.5 2', 'M12.2 4.8l1.8 1-1 2.6']),
  color: FRAME_TINT, title: 'Robot',
})

/** Declared robot roles that replace their row kind's mark (a tcp keeps the axes). */
const MARK_OF_ROLE = Object.freeze({ [ROBOT_ROLE.BASE]: ROBOT_MARK })

/**
 * "Something is linked to this" — a chain. One mark for both directions: which way
 * each link runs is the Properties panel's list (Relations → Spatial Links).
 */
export const LINK_MARK = Object.freeze({
  paths: Object.freeze([
    'M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.3-2.3a2.6 2.6 0 0 0-3.7-3.7L8 4.3',
    'M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7L8 11.7',
  ]),
  color: '#F59E0B', title: 'Linked',
})

/**
 * The row's sizes by input. A finger needs 44px, so on touch the row is that tall
 * and the eye is a 44px square at its end; with a mouse the tree stays dense.
 * @param {boolean} canHover
 */
export function rowMetrics(canHover) {
  return canHover
    ? { minHeight: 0,  padY: 3, eyeWidth: 19, eyeHeight: 17, eyeIcon: 15, dockWidth: 180 }
    : { minHeight: 44, padY: 0, eyeWidth: 44, eyeHeight: 44, eyeIcon: 20, dockWidth: 260 }
}

/**
 * The mark of each row kind: a typed glyph, or drawn paths (16×16 viewBox).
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
    color: '#888888', title: 'Imported shape (read-only)',
  }),
  measure:        Object.freeze({ glyph: '↔', color: COLOR.measure, title: 'Measure line' }),
  frame: Object.freeze({
    paths: Object.freeze(['M5 11V2.5', 'M3.3 4.2 5 2.5 6.7 4.2', 'M5 11h8.5', 'M11.8 9.3l1.7 1.7-1.7 1.7', 'M5 11 2 14']),
    color: FRAME_TINT, title: 'Coordinate frame',
  }),
  'annot-line':   Object.freeze({ glyph: '⟿', color: '#888888', title: 'Annotated line (Route / Boundary)' }),
  'annot-region': Object.freeze({
    paths: Object.freeze(['M2 4h12v8H2Z']), dashed: true,
    color: '#888888', title: 'Annotated region (Zone)',
  }),
  'annot-point':  Object.freeze({ glyph: '⬤', color: '#888888', title: 'Annotated point (Hub / Anchor)' }),
})

/**
 * @param {string} type  row type, as `AppController` declares it on `objectAdded`
 * @param {string|null} [robotRole]  the frame's declared robot role (ADR-090)
 * @throws for an undeclared type (原則 #31 — a silent default is how four kinds
 *   came to share one mark)
 */
export function rowMark(type, robotRole = null) {
  const mark = MARK_OF_ROLE[robotRole] ?? ROW_MARKS[type]
  if (!mark) throw new Error(`rowMark: undeclared Outliner row type "${type}"`)
  return mark
}
