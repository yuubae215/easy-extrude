/**
 * TermCoach — which screen word is explained once, by lighting up the real thing
 * it names, the first time it appears (#481 · ADR-188).
 *
 * A word like "Undecided ranges" or "Requirements panel" names something you have
 * not seen yet. The one-line `explain` (src/view/Glossary.js) and the ⓘ next to the
 * word can say it again at any time, but a first-time user needs to *see* it once.
 * Games do this: the screen dims except the thing the new word names, and a card
 * beside it says what it is. The lit thing is the real one — the panel, the ranges
 * in the 3D view — so the explanation never goes stale when the screen changes.
 *
 * This module is the pure part:
 *
 *   - `COACH_BY_FLOOR_MODE` — the first appearance of each coached word is the
 *     moment its feature opens: the requirements panel opening in a mode. Every
 *     floor mode is declared (a coach or an explicit null), so a new mode cannot
 *     appear un-decided (PHILOSOPHY #31).
 *   - `COACH_TARGET` — what each coached word lights up. The words themselves
 *     (label, one line) come from the glossary only (§1.1).
 *   - `screenRectOfNdc` / `placeCoachCard` — the lit rectangle from projected
 *     points, and where the card goes beside it.
 *   - `parseSeen` / `serializeSeen` — the words already explained, kept as a
 *     display SETTING in localStorage (like `ee_tour` / `ee_home`).
 *   - `coachToShow` — who gets the COACH slot. The gesture hint and the term coach
 *     share one tier (ADR-113); the hint goes first and the word waits, so the slot
 *     holds 0..1 by construction, not by a close-the-other rule.
 *
 * No store, no DOM, no React (PHILOSOPHY #3).
 *
 * @see docs/adr/ADR-188-a-new-word-is-shown-once-with-a-figure.md (revised: the real screen, lit)
 * @module view/TermCoach
 */
import { glossary, TERM } from './Glossary.js'

/** localStorage key for the words already explained. */
export const SEEN_KEY = 'ee_terms_seen'

/** The floor modes (`uiStore.context.mode`, ADR-050 §4.3). */
export const FLOOR_MODE = Object.freeze({ NEGOTIATE: 'negotiate', AUTHOR: 'author', GHOST: 'ghost' })

/**
 * Floor mode → the word whose first appearance that mode is. Every mode has a row;
 * `null` would be a declared "no word to coach here".
 */
export const COACH_BY_FLOOR_MODE = Object.freeze({
  [FLOOR_MODE.NEGOTIATE]: TERM.REQUIREMENTS_PANEL,
  [FLOOR_MODE.AUTHOR]:    TERM.ADJUST_RANGES,
  [FLOOR_MODE.GHOST]:     TERM.UNDECIDED_RANGES,
})

/**
 * What a coach can light up:
 *   - PANEL   — the requirements panel itself (the DOM element carrying
 *               `data-coach-target="panel"`).
 *   - REGIONS — the open mode's ranges in the 3D view, projected to the screen
 *               each frame by the controller (`onCoachRegionsRect`), so the light
 *               follows the camera.
 */
export const SPOTLIGHT = Object.freeze({ PANEL: 'panel', REGIONS: 'regions' })

/** Coached word → what it lights up. */
export const COACH_TARGET = Object.freeze({
  [TERM.REQUIREMENTS_PANEL]: SPOTLIGHT.PANEL,
  [TERM.ADJUST_RANGES]:      SPOTLIGHT.REGIONS,
  [TERM.UNDECIDED_RANGES]:   SPOTLIGHT.REGIONS,
})

/**
 * The word whose feature is open right now, or null.
 *
 * @param {{active: boolean, mode: string|null}} floor  `uiStore.context`
 * @returns {string|null} a `TERM` value
 * @throws {Error} an open floor in an undeclared mode
 */
export function coachTermFor(floor) {
  if (!floor?.active || floor.mode == null) return null
  if (!(floor.mode in COACH_BY_FLOOR_MODE)) {
    throw new Error(`[TermCoach] undeclared floor mode "${floor.mode}" — add it to COACH_BY_FLOOR_MODE (a word or null)`)
  }
  return COACH_BY_FLOOR_MODE[floor.mode]
}

/**
 * The coach card's content: the glossary's words and what the word lights up.
 *
 * @param {string} term
 * @returns {{term: string, label: string, explain: string, target: string}}
 */
export function coachCard(term) {
  const row = glossary(term)
  const target = COACH_TARGET[term]
  if (!target) throw new Error(`[TermCoach] "${term}" lights up nothing — add it to COACH_TARGET`)
  return { term, label: row.label, explain: row.explain, target }
}

/**
 * @typedef {{left: number, top: number, width: number, height: number}} Rect
 */

/**
 * The screen rectangle around projected points, clipped to the canvas — the part
 * of the ranges the person can actually see. Points behind the camera are dropped.
 *
 * @param {{x: number, y: number, z: number}[]} ndc  `Vector3.project(camera)` results
 * @param {Rect} canvas  the canvas' client rect
 * @returns {Rect|null} null when nothing is in front of the camera or on screen
 */
export function screenRectOfNdc(ndc, canvas) {
  const pts = ndc.filter(p => p.z <= 1 && p.z >= -1)
  if (pts.length === 0) return null
  const sx = pts.map(p => canvas.left + (p.x + 1) / 2 * canvas.width)
  const sy = pts.map(p => canvas.top + (1 - p.y) / 2 * canvas.height)
  const left   = Math.max(canvas.left, Math.min(...sx))
  const right  = Math.min(canvas.left + canvas.width, Math.max(...sx))
  const top    = Math.max(canvas.top, Math.min(...sy))
  const bottom = Math.min(canvas.top + canvas.height, Math.max(...sy))
  if (right <= left || bottom <= top) return null
  return { left, top, width: right - left, height: bottom - top }
}

/**
 * Where the card goes: beside the lit rectangle on the side with room (above,
 * below, right, left — in that order), kept inside the viewport. With nothing lit,
 * or no side with room, the card is centred (it may then overlap the light).
 *
 * @param {Rect|null} hole      the lit rectangle (already padded)
 * @param {{width: number, height: number}} viewport
 * @param {{width: number, height: number}} card
 * @param {number} [gap]
 * @returns {{left: number, top: number}}
 */
export function placeCoachCard(hole, viewport, card, gap = 12) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)))
  const centre = { left: (viewport.width - card.width) / 2, top: (viewport.height - card.height) / 2 }
  if (!hole) return { left: clamp(centre.left, gap, viewport.width - card.width - gap), top: clamp(centre.top, gap, viewport.height - card.height - gap) }
  const midX = clamp(hole.left + hole.width / 2 - card.width / 2, gap, viewport.width - card.width - gap)
  const midY = clamp(hole.top + hole.height / 2 - card.height / 2, gap, viewport.height - card.height - gap)
  const fits = { w: card.width + 2 * gap, h: card.height + 2 * gap }
  if (hole.top >= fits.h) return { left: midX, top: hole.top - gap - card.height }
  if (viewport.height - (hole.top + hole.height) >= fits.h) return { left: midX, top: hole.top + hole.height + gap }
  if (viewport.width - (hole.left + hole.width) >= fits.w) return { left: hole.left + hole.width + gap, top: midY }
  if (hole.left >= fits.w) return { left: hole.left - gap - card.width, top: midY }
  return { left: clamp(centre.left, gap, viewport.width - card.width - gap), top: clamp(centre.top, gap, viewport.height - card.height - gap) }
}

/**
 * Read the stored set. Anything unreadable is an empty set — the cost is seeing an
 * explanation again, never losing one.
 *
 * @param {string|null} raw
 * @returns {Set<string>}
 */
export function parseSeen(raw) {
  if (!raw) return new Set()
  try {
    const list = JSON.parse(raw)
    return new Set(Array.isArray(list) ? list.filter(t => typeof t === 'string') : [])
  } catch {
    return new Set()
  }
}

/** @param {Set<string>} seen @returns {string} */
export function serializeSeen(seen) {
  return JSON.stringify([...seen].sort())
}

/**
 * Who holds the COACH slot now. The gesture hint goes first; a word waits for it.
 *
 * @param {{term: string|null, seen: Set<string>, gestureHintVisible: boolean}} s
 * @returns {null|{kind: 'gesture-hint'}|{kind: 'term', term: string}}
 */
export function coachToShow({ term, seen, gestureHintVisible }) {
  if (gestureHintVisible) return { kind: 'gesture-hint' }
  if (term && !seen.has(term)) return { kind: 'term', term }
  return null
}
