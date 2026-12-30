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

/** What “can the robot reach it?” says about the selected box: not asked, or a check's status. */
export const TOUR_ANSWER = Object.freeze({ NOT_ASKED: 'none', YES: 'pass', NO: 'fail', UNKNOWN: 'blocked' })

/** Which way the tour goes once a box is there. A scene with a robot asks it; one without shapes the box. */
export const TOUR_TRAIL = Object.freeze({ SHAPE: 'shape', REACH: 'reach' })

/**
 * @typedef {object} TourFacts
 * @property {number} solidCount     Solid entities currently in the scene
 * @property {string} selection      a `TOUR_SELECTION` value
 * @property {string} mode           scene selection mode ('object'|'edit')
 * @property {string|null} lastLabel committed label of the most recent
 *                                   CommandStack landing (null before any)
 * @property {string|null} lastPhase 'push'|'undo'|'redo' of that landing
 * @property {string|null} robot    what the scene's robot is called; null = none
 * @property {number|null} reach     how far its arm reaches, in mm
 * @property {boolean} outOfReach    the selected box is farther away than that
 * @property {string} reachAnswer    a `TOUR_ANSWER`: what the check says of the selected box
 * @property {boolean} poseShown     the arm stands in the pose behind that answer
 * @property {string} lastAdded      what that landing ADDED, as a `TOUR_SELECTION`
 *                                   value (`none` unless it was a push of an
 *                                   add command; `box` = a Solid, by type)
 */

/**
 * @typedef {{status:'active', step:string}|{status:'done', trail:string}} TourState
 * `null` (not shown: not started on touch / persisted done / dismissed) is the third
 * member of the union at the store level.
 */

/**
 * The user's own add of a BOX just landed. Decided by type in the controller
 * (`command.addedEntity instanceof Solid`), not by the label: annotations and
 * sketches land as `Add "…"` too (PR #507 review — PHILOSOPHY #2).
 */
const isBoxAdded = (f) => f.lastAdded === TOUR_SELECTION.BOX

/** A committed move of the selected box: `Move`, `Move N objects` (GrabOperationHandler). */
const isBoxMoved = (f) => f.lastPhase === 'push' && /^Move( |$)/.test(f.lastLabel ?? '') && f.selection === TOUR_SELECTION.BOX

/** A distance as the card says it: `1,750 mm`. */
const mm = (n) => `${Math.round(n).toLocaleString('en-US')} mm`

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
 * names the row at the bottom, which every touch layout has (#618).
 *
 * `title` / `text` may be functions of the facts, so the card speaks about the
 * scene that is there: "Add a box" on an empty scene, "Add another box" when the
 * boot Cube (or a loaded layout) already has some.
 */
const ADD_AND_SELECT = Object.freeze([
  Object.freeze({
    id:       'add',
    title:    (f) => (f.solidCount > 0 ? 'Add another box' : 'Add a box'),
    text:     'Click “+ Add” in the Scene Collection and choose Box. The same menu opens with',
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
])

/** Without a robot in the scene: move the box and shape it. */
const SHAPE_STEPS = Object.freeze([
  Object.freeze({
    id:       'grab',
    title:    'Move it',
    text:     'Press G, move the mouse, then click to place the box.',
    touch:    'Tap Grab in the row at the bottom. Drag anywhere to move it, then tap Confirm.',
    keys:     Object.freeze(['G']),
    anchor:   'canvas',
    mode:     'object',
    needsBox: true,
    // The box must still be the selection: moving a robot is not this quest.
    done:     isBoxMoved,
  }),
  Object.freeze({
    id:       'edit',
    title:    'Enter Edit Mode',
    text:     'Press Tab to edit the box’s vertices, edges and faces.',
    touch:    'Tap Edit in the row at the bottom.',
    keys:     Object.freeze(['Tab']),
    anchor:   'canvas',
    mode:     'object',
    needsBox: true,
    done:     (f) => f.mode === 'edit' && f.selection === TOUR_SELECTION.BOX,
  }),
  Object.freeze({
    id:       'extrude',
    title:    'Extrude a face',
    text:     'Click a face, press E, move the mouse, then click to finish.',
    touch:    'Drag a face to pull it out. Lift your finger to finish.',
    keys:     Object.freeze(['E']),
    anchor:   'canvas',
    mode:     'edit',
    needsBox: true,
    done:     (f) => f.lastPhase === 'push' && f.lastLabel === 'Face Extrude',
  }),
])

/** With a robot in the scene: the question of this app, answered no and then yes by the person's own hand (Issue 617). */
const REACH_STEPS = Object.freeze([
  Object.freeze({
    id:       'far',
    title:    (f) => `Move it far from “${f.robot}”`,
    text:     (f) => `The arm reaches ${mm(f.reach ?? 0)}. Move the box farther away than that: click to place it. Start with`,
    touch:    'Tap Grab in the row at the bottom, drag the box far away from the robot, then tap Confirm.',
    keys:     Object.freeze(['G']),
    anchor:   'canvas',
    mode:     'object',
    needsBox: true,
    done:     (f) => f.outOfReach,
  }),
  Object.freeze({
    id:       'ask',
    title:    'Ask if the robot reaches it',
    text:     (f) => `In Properties, under Checks, press + Can “${f.robot}” reach it? Properties opens with`,
    touch:    'Open Properties. Under Checks, tap + Can “…” reach it?',
    keys:     Object.freeze(['N']),
    anchor:   'canvas',
    mode:     'object',
    needsBox: true,
    done:     (f) => f.reachAnswer !== TOUR_ANSWER.NOT_ASKED,
  }),
  Object.freeze({
    id:       'near',
    title:    (f) => (f.reachAnswer === TOUR_ANSWER.NO ? 'The answer is “no”: bring it back' : 'Bring it back'),
    text:     (f) => `Move the box next to “${f.robot}”, until the answer in Properties is “yes”. Start with`,
    touch:    'Tap Grab, drag the box next to the robot and tap Confirm, until the answer in Properties is “yes”.',
    keys:     Object.freeze(['G']),
    anchor:   'canvas',
    mode:     'object',
    needsBox: true,
    done:     (f) => f.reachAnswer === TOUR_ANSWER.YES,
  }),
  Object.freeze({
    id:       'pose',
    title:    'The answer is “yes”: see how',
    text:     'Press “Show this pose” under the answer. The arm goes to the box.',
    touch:    'In Properties, tap “Show this pose” under the answer. The arm goes to the box.',
    keys:     Object.freeze([]),
    anchor:   'canvas',
    mode:     'object',
    needsBox: true,
    done:     (f) => f.poseShown,
  }),
])

/** Each trail from its first step to its last. The first two steps are the same ones. */
export const TOUR_TRAILS = Object.freeze({
  [TOUR_TRAIL.SHAPE]: Object.freeze([...ADD_AND_SELECT, ...SHAPE_STEPS]),
  [TOUR_TRAIL.REACH]: Object.freeze([...ADD_AND_SELECT, ...REACH_STEPS]),
})

/** What the last card says, by the way that was taken. */
export const TOUR_DONE_WORDS = Object.freeze({
  [TOUR_TRAIL.SHAPE]: 'You can add, move and shape a box. Next, ask whether a robot reaches it: put one in with “+ Add”, then start the tour again under Start ▾.',
  [TOUR_TRAIL.REACH]: 'You asked whether the robot reaches a part, and moved the part until it does. The same place in Properties asks whether it can be seen, gripped and carried.',
})

/**
 * The trail an open step is on. A step that both share goes by the scene as it is now, so a
 * layout opened meanwhile changes the way; after it, the step itself says which.
 * @param {string} id  a step id
 * @param {TourFacts} facts
 * @returns {string|null}  a `TOUR_TRAIL`; null for a step nobody declared
 */
export function trailOf(id, facts) {
  if (ADD_AND_SELECT.some(s => s.id === id)) return facts?.robot != null ? TOUR_TRAIL.REACH : TOUR_TRAIL.SHAPE
  return Object.values(TOUR_TRAIL).find(t => TOUR_TRAILS[t].some(s => s.id === id)) ?? null
}

const NO_KEYS = Object.freeze([])

const SELECTIONS = new Set(Object.values(TOUR_SELECTION))
const ANSWERS = new Set(Object.values(TOUR_ANSWER))

/** Facts validation — anything off-shape means "derive nothing" (#11). */
function isTourFacts(f) {
  return !!f && typeof f === 'object' &&
    Number.isFinite(f.solidCount) && f.solidCount >= 0 &&
    SELECTIONS.has(f.selection) &&
    SELECTIONS.has(f.lastAdded) &&
    (f.robot === null || typeof f.robot === 'string') && ANSWERS.has(f.reachAnswer) &&
    typeof f.outOfReach === 'boolean' && typeof f.poseShown === 'boolean' &&
    typeof f.mode === 'string' && f.mode.length > 0 &&
    (f.lastLabel === null || typeof f.lastLabel === 'string') &&
    (f.lastPhase === null || f.lastPhase === 'push' ||
     f.lastPhase === 'undo' || f.lastPhase === 'redo')
}

/** First step at or after `from` whose `done(facts)` is false; -1 if none. */
function firstOpenIndex(steps, facts, from = 0) {
  for (let i = Math.max(from, 0); i < steps.length; i++) {
    if (!steps[i].done(facts)) return i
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
  const steps = TOUR_TRAILS[trailOf('add', facts)]
  const i = firstOpenIndex(steps, facts)
  if (i === -1) return null
  return { status: 'active', step: steps[i].id }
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
  const trail = trailOf(state.step, facts)
  if (trail === null) return null
  const steps = TOUR_TRAILS[trail], cur = steps.findIndex(s => s.id === state.step)
  if (!steps[cur].done(facts)) return state
  const nxt = firstOpenIndex(steps, facts, cur + 1)
  if (nxt === -1) return { status: 'done', trail }
  return { status: 'active', step: steps[nxt].id }
}

/**
 * The detour the card shows INSTEAD of the step's own instruction, when the
 * current facts make that instruction impossible to follow right now; `null`
 * when the step can be done as written. Mode first (it changes what every key
 * does), then the selection the step acts on.
 *
 * @param {object} step an entry of `TOUR_TRAILS`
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
        'You are in Edit Mode. Tap Back in the row at the bottom first.')
    }
    if (step.mode === 'edit') {
      return facts.selection === TOUR_SELECTION.BOX
        ? say('Enter Edit Mode first — press', 'Tab',
          'Enter Edit Mode first: tap Edit in the row at the bottom.')
        : say('Select a box, then enter Edit Mode — press', 'Tab',
          'Tap a box, then Edit in the row at the bottom.')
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
  const trail = trailOf(state.step, facts)
  if (trail === null) return null
  const steps = TOUR_TRAILS[trail], i = steps.findIndex(s => s.id === state.step), step = steps[i]
  const resolve = (v) => (typeof v === 'function' ? v(facts ?? {}) : v)
  return {
    id: step.id,
    title: resolve(step.title),
    text: finePointer ? resolve(step.text) : step.touch,
    keys: finePointer ? step.keys : NO_KEYS,
    anchor: step.anchor,
    index: i + 1,
    total: steps.length,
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
