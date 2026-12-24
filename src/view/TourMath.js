/**
 * TourMath — pure derivation from scene facts to the onboarding tour's
 * eligible step (ADR-065 Phase 6, "オンボーディングツアー").
 *
 * The tour is the structural generalisation of the mobile first-visit gesture
 * overlay: instead of a one-shot poster, it derives the NEXT affordance from
 * committed scene facts (object count, selection, mode, the last CommandStack
 * landing) and pulses the matching control — discovery as a design
 * deliverable (PHILOSOPHY #16), expressed as a quest trail.
 *
 * DISCIPLINE:
 *   - Pure and THREE-free (`node --test` lane). No DOM, no store, no I/O.
 *   - A wrong hint is worse than none (#11): malformed facts never advance
 *     the tour, a corrupt state degrades to `null` (no hint), and a step
 *     already satisfied by the facts is SKIPPED, never re-asked.
 *   - The FSM state itself lives in `uiStore.tour` (a discriminated union,
 *     sole writer AppController — see STATE_TRANSITIONS §tour). It is
 *     user-visible APP state (which quest is open), not presentation
 *     history, so the uiStore placement does not violate ADR-062 §2.
 *   - Progress only moves FORWARD: `nextTourState` never regresses a step
 *     (undoing the added box does not resurrect the "Add a box" quest —
 *     the user has demonstrably seen that affordance).
 *   - Step "done" predicates read only committed facts: entity counts,
 *     the committed selection, the mode, and the last CommandStack landing
 *     (a landing is a committed operation — optimistic previews never land).
 *   - The WORDS follow the scene as it is now, even though progress does not
 *     move back: a step whose instruction cannot be followed in the current
 *     state shows the detour to it (`tourDetour`, Issue #482 / #479 / #498).
 */

import { hasFinePointer } from './Viewport.js'

/**
 * What is selected, as far as the tour cares. The tour teaches the box loop, so
 * a robot or a frame being selected is NOT "a box is selected" — the step text
 * says "box", and a robot satisfying it made the card lie (Issue #498).
 * The controller decides the value by type (`instanceof Solid` — PHILOSOPHY #2).
 */
export const TOUR_SELECTION = Object.freeze({
  NONE:  'none',
  BOX:   'box',
  OTHER: 'other',
})

/**
 * @typedef {object} TourFacts
 * @property {number} solidCount     Solid entities currently in the scene
 * @property {string} selection      a `TOUR_SELECTION` value
 * @property {string} mode           scene selection mode ('object'|'edit')
 * @property {string|null} lastLabel committed label of the most recent
 *                                   CommandStack landing (null before any)
 * @property {string|null} lastPhase 'push'|'undo'|'redo' of that landing
 * @property {string} lastAdded      what that landing ADDED, as a `TOUR_SELECTION`
 *                                   value (`none` unless it was a push of an
 *                                   add command; `box` = a Solid, by type)
 */

/**
 * @typedef {{status:'active', step:string}|{status:'done'}} TourState
 * `null` (not shown: not started on touch / persisted done / dismissed) is the third
 * member of the union at the store level.
 */

/**
 * The user's own add of a BOX just landed. Decided by type in the controller
 * (`command.addedEntity instanceof Solid`), not by the label: annotations and
 * sketches land as `Add "…"` too (PR #507 review — PHILOSOPHY #2).
 */
const isBoxAdded = (f) => f.lastAdded === TOUR_SELECTION.BOX

/**
 * The ordered quest trail (desktop core-modeling loop, S-01…S-06).
 *
 * Each step declares, besides its `done` predicate over committed facts:
 *   - `mode`  — the mode the step is performed in;
 *   - `needsBox` — whether it acts on a selected box.
 * When the CURRENT facts break either, the card does not repeat an instruction
 * that cannot be followed right now: it shows the detour that gets there
 * (`tourDetour`). Progress does not move — only the words follow the scene
 * (Issue #482 second half / #479 / #498: "1/5 Add a box" in Edit Mode, or with
 * a robot selected).
 *
 * `touch` is the instruction where there is no mouse or keyboard (Issue #490). It
 * names only what every touch layout has: the hold menu and the header's mode menu
 * are on a phone and on a tablet, while the operation toolbar is a phone's.
 *
 * `title` / `text` may be functions of the facts, so the card speaks about the
 * scene that is there: "Add a box" on an empty scene, "Add another box" when the
 * boot Cube (or a loaded layout) already has some.
 */
export const TOUR_STEPS = Object.freeze([
  Object.freeze({
    id:       'add',
    title:    (f) => (f.solidCount > 0 ? 'Add another box' : 'Add a box'),
    text:     'Click “+ Add” in the Scene Collection — or press',
    touch:    'Tap “+ Add”, then choose Box.',
    keys:     Object.freeze(['Shift+A']),
    anchor:   'outliner-add',
    mode:     'object',
    needsBox: false,
    // The user's own add, not the count: a loaded layout brings boxes without
    // anyone having used “+ Add”, and the boot Cube is one nobody added.
    done:     isBoxAdded,
  }),
  Object.freeze({
    id:       'select',
    title:    'Select a box',
    text:     'Click a box in the viewport to select it.',
    touch:    'Tap a box in the 3D view.',
    keys:     Object.freeze([]),
    anchor:   'canvas',
    mode:     'object',
    needsBox: false,
    done:     (f) => f.selection === TOUR_SELECTION.BOX,
  }),
  Object.freeze({
    id:       'grab',
    title:    'Move it',
    text:     'Press G, move the mouse, then click to place the box.',
    touch:    'Hold the box and choose Grab. Drag anywhere to move it, then tap Confirm.',
    keys:     Object.freeze(['G']),
    anchor:   'canvas',
    mode:     'object',
    needsBox: true,
    // MoveCommand labels are 'Move' / 'Move N objects' (GrabOperationHandler).
    // The box must still be the selection: moving a robot is not this quest.
    done:     (f) => f.lastPhase === 'push' && /^Move( |$)/.test(f.lastLabel ?? '') &&
                     f.selection === TOUR_SELECTION.BOX,
  }),
  Object.freeze({
    id:       'edit',
    title:    'Enter Edit Mode',
    text:     'Press Tab to edit the box’s vertices, edges and faces.',
    touch:    'Open the Object menu at the top and choose Edit Mode.',
    keys:     Object.freeze(['Tab']),
    anchor:   'canvas',
    mode:     'object',
    needsBox: true,
    done:     (f) => f.mode === 'edit' && f.selection === TOUR_SELECTION.BOX,
  }),
  Object.freeze({
    id:       'extrude',
    title:    'Extrude a face',
    text:     'Click a face, drag to pull it out, then click to confirm.',
    touch:    'Drag a face to pull it out. Lift your finger to finish.',
    keys:     Object.freeze([]),
    anchor:   'canvas',
    mode:     'edit',
    needsBox: true,
    done:     (f) => f.lastPhase === 'push' && f.lastLabel === 'Face Extrude',
  }),
])

const NO_KEYS = Object.freeze([])

const SELECTIONS = new Set(Object.values(TOUR_SELECTION))

/** Facts validation — anything off-shape means "derive nothing" (#11). */
function isTourFacts(f) {
  return !!f && typeof f === 'object' &&
    Number.isFinite(f.solidCount) && f.solidCount >= 0 &&
    SELECTIONS.has(f.selection) &&
    SELECTIONS.has(f.lastAdded) &&
    typeof f.mode === 'string' && f.mode.length > 0 &&
    (f.lastLabel === null || typeof f.lastLabel === 'string') &&
    (f.lastPhase === null || f.lastPhase === 'push' ||
     f.lastPhase === 'undo' || f.lastPhase === 'redo')
}

/** First step at or after `from` whose `done(facts)` is false; -1 if none. */
function firstOpenIndex(facts, from = 0) {
  for (let i = Math.max(from, 0); i < TOUR_STEPS.length; i++) {
    if (!TOUR_STEPS[i].done(facts)) return i
  }
  return -1
}

/**
 * Start the tour from a facts snapshot: the first step the user has not
 * already satisfied becomes the open quest (a returning power user whose
 * facts satisfy everything gets no tour at all — nothing left to teach).
 *
 * @param {TourFacts} facts
 * @returns {TourState|null} `null` for malformed facts or a fully-satisfied trail
 */
export function startTour(facts) {
  if (!isTourFacts(facts)) return null
  const i = firstOpenIndex(facts)
  if (i === -1) return null
  return { status: 'active', step: TOUR_STEPS[i].id }
}

/**
 * FSM transition: advance the open quest when its `done` predicate holds
 * against the new facts, skipping any following steps the same facts already
 * satisfy; `{status:'done'}` after the last. Anything that cannot honestly
 * advance returns the SAME state reference (the caller can identity-compare
 * to skip a store write); a corrupt state (unknown step id) degrades to
 * `null` — no hint beats a wrong hint (#11).
 *
 * @param {TourState|null} state
 * @param {TourFacts} facts
 * @returns {TourState|null}
 */
export function nextTourState(state, facts) {
  if (!state || state.status !== 'active') return state
  if (!isTourFacts(facts)) return state
  const cur = TOUR_STEPS.findIndex(s => s.id === state.step)
  if (cur === -1) return null
  if (!TOUR_STEPS[cur].done(facts)) return state
  const nxt = firstOpenIndex(facts, cur + 1)
  if (nxt === -1) return { status: 'done' }
  return { status: 'active', step: TOUR_STEPS[nxt].id }
}

/**
 * The detour the card shows INSTEAD of the step's own instruction, when the
 * current facts make that instruction impossible to follow right now; `null`
 * when the step can be done as written. Mode first (it changes what every key
 * does), then the selection the step acts on.
 *
 * @param {object} step a `TOUR_STEPS` entry
 * @param {TourFacts} facts
 * @param {boolean} [finePointer]  `hasFinePointer()`
 * @returns {{text: string, keys: readonly string[]}|null}
 */
export function tourDetour(step, facts, finePointer = hasFinePointer()) {
  if (!isTourFacts(facts)) return null
  const say = (text, key, touch) => finePointer
    ? { text, keys: Object.freeze(key ? [key] : []) }
    : { text: touch, keys: NO_KEYS }
  if (facts.mode !== step.mode) {
    if (step.mode === 'object') {
      return say('You are in Edit Mode. Go back to Object Mode first — press', 'Tab',
        'You are in Edit Mode. Open the Edit menu at the top and choose Object Mode first.')
    }
    if (step.mode === 'edit') {
      return facts.selection === TOUR_SELECTION.BOX
        ? say('Enter Edit Mode first — press', 'Tab',
          'Enter Edit Mode first: open the Object menu at the top.')
        : say('Select a box, then enter Edit Mode — press', 'Tab',
          'Tap a box, then enter Edit Mode from the Object menu at the top.')
    }
  }
  if (step.needsBox && facts.selection !== TOUR_SELECTION.BOX) {
    if (facts.solidCount === 0) {
      return say('There is no box in the scene. Add one first — press', 'Shift+A',
        'There is no box in the scene. Add one first: tap “+ Add”, then Box.')
    }
    return facts.selection === TOUR_SELECTION.OTHER
      ? say('That is not a box. Select a box first — click one in the viewport.', null,
          'That is not a box. Tap a box in the 3D view first.')
      : say('Select a box first — click one in the viewport.', null,
          'Tap a box in the 3D view first.')
  }
  return null
}

/**
 * Rendering projection of the open quest against the scene as it is now: the
 * step's words (resolved against the facts), its 1-based position in the
 * trail, and the detour, if any. `null` when there is nothing to render
 * (inactive, done — the done banner is the card's own literal).
 *
 * @param {TourState|null} state
 * @param {TourFacts} facts
 * @param {boolean} [finePointer]  `hasFinePointer()` — which wording
 * @returns {{id:string, title:string, text:string, keys:readonly string[],
 *            anchor:string, index:number, total:number,
 *            detour:{text:string, keys:readonly string[]}|null}|null}
 */
export function tourStepDescriptor(state, facts, finePointer = hasFinePointer()) {
  if (!state || state.status !== 'active') return null
  const i = TOUR_STEPS.findIndex(s => s.id === state.step)
  if (i === -1) return null
  const step = TOUR_STEPS[i]
  const resolve = (v) => (typeof v === 'function' ? v(facts ?? {}) : v)
  return {
    id: step.id,
    title: resolve(step.title),
    text: finePointer ? resolve(step.text) : step.touch,
    keys: finePointer ? step.keys : NO_KEYS,
    anchor: step.anchor,
    index: i + 1,
    total: TOUR_STEPS.length,
    detour: tourDetour(step, facts, finePointer),
  }
}

/**
 * The affordance anchor the open quest points at, or `null`. Chrome controls
 * consult this (Outliner "+ Add" — Tier A breathing glow) so the card and the
 * pulsed control derive from ONE state (§1.1). While a detour is shown, the
 * step's own control is not the next move, so nothing pulses.
 *
 * @param {TourState|null} state
 * @param {TourFacts} facts
 * @returns {string|null}
 */
export function tourAnchor(state, facts) {
  const d = tourStepDescriptor(state, facts)
  if (!d || d.detour) return null
  return d.anchor
}

/**
 * Whether the tour surface (card + anchor pulse) should render right now.
 * An active overlay suppresses the tour WITHOUT mutating its state — the
 * quest resumes where it was when the overlay closes. Shared by TourCard and
 * every anchor consumer so the two cannot disagree (§1.1).
 *
 * On the narrow layout the side panels are drawers over the whole height; the card
 * would cover their bottom buttons, so an open drawer suppresses it too. The card
 * itself is drawn there (Issue #490), above the operation toolbar — it used to be
 * hidden because it landed ON the toolbar and took the presses meant for Confirm
 * (Issue #497).
 *
 * @param {TourState|null} state
 * @param {{contextActive?:boolean, demoActive?:boolean, galleryOpen?:boolean, homeOpen?:boolean, drawerOpen?:boolean}} [overlays]
 * @returns {boolean}
 */
export function tourVisible(state, overlays = {}) {
  if (!state || (state.status !== 'active' && state.status !== 'done')) return false
  return !(overlays.contextActive || overlays.demoActive || overlays.galleryOpen || overlays.homeOpen || overlays.drawerOpen)
}
