/**
 * EmptyScenePrompt — what the screen says when the scene holds nothing
 * (Issue #482, the second proposal: "in the empty state, show the first move —
 * place a box, choose a template, start the tour — in the middle of the screen").
 *
 * With every object deleted, the screen was a dark space, a grid and the small
 * `+ Add` button at the bottom of the Outliner. An empty scene is a legitimate
 * state (PHILOSOPHY #31 — zero is a state), so it gets words of its own: the
 * first moves, in the middle, where the scene would be.
 *
 * Pure: no store, no DOM (PHILOSOPHY #3). The card is `components/Onboarding/
 * EmptyScenePrompt.jsx`; the moves go through the same callbacks as the menus
 * and the Outliner, so pressing one here is pressing that entry.
 *
 * @module view/EmptyScenePrompt
 */
import { glossary, TERM } from './Glossary.js'

/**
 * The first moves, in the order shown. Each names the callback it presses
 * (`uiStore.callbacks`), the same one its usual entry fires.
 *   - add-box  — `outlinerOnAdd`: the Outliner's `+ Add` (places a box).
 *   - layout   — `onOpenHome`: Start ▾ → From a layout template.
 *   - tour     — `onTourRestart`: Help → the quest tour. Not offered while the
 *                tour is already running (its card already says what to do).
 */
export const EMPTY_SCENE_MOVES = Object.freeze([
  Object.freeze({ id: 'add-box', callback: 'outlinerOnAdd', label: () => 'Add a box' }),
  Object.freeze({ id: 'layout',  callback: 'onOpenHome',    label: () => `Start from a ${glossary(TERM.LAYOUT_TEMPLATE).label}`, term: TERM.LAYOUT_TEMPLATE }),
  Object.freeze({ id: 'tour',    callback: 'onTourRestart', label: () => `Take the ${glossary(TERM.QUEST_TOUR).label}`, term: TERM.QUEST_TOUR }),
])

/** How long the scene must stay empty before the card shows (a template load empties it for a moment). */
export const EMPTY_SCENE_SETTLE_MS = 400

/**
 * Whether the empty-scene card is shown. Hidden behind anything that owns the
 * screen's starting point: a stage claim (Home / template gallery — ADR-113),
 * the requirements panel, the guided story — and Document intake, where the
 * person is already typing: the card lay over the form (#480) — and a STEP file on its
 * way in, whose shape stands where the card would (ADR-217).
 *
 * @param {{itemCount: number, stageClaimed: boolean, contextActive: boolean, demoActive: boolean, docIntakeOpen: boolean, importing: boolean}} s
 * @returns {boolean}
 */
export function emptyScenePromptVisible({ itemCount, stageClaimed, contextActive, demoActive, docIntakeOpen, importing }) {
  if (typeof docIntakeOpen !== 'boolean') throw new Error('[EmptyScenePrompt] docIntakeOpen must be declared (true/false)')
  if (typeof importing !== 'boolean') throw new Error('[EmptyScenePrompt] importing must be declared (true/false)')
  if (!Number.isInteger(itemCount) || itemCount < 0) throw new Error(`[EmptyScenePrompt] itemCount must be a count, got ${itemCount}`)
  return itemCount === 0 && !stageClaimed && !contextActive && !demoActive && !docIntakeOpen && !importing
}

/**
 * The moves to offer now.
 *
 * @param {{tourActive: boolean}} s
 * @returns {{id: string, callback: string, label: string, term?: string}[]}
 */
export function emptySceneMoves({ tourActive }) {
  return EMPTY_SCENE_MOVES
    .filter(m => !(m.id === 'tour' && tourActive))
    .map(m => ({ id: m.id, callback: m.callback, label: m.label(), ...(m.term ? { term: m.term } : {}) }))
}
