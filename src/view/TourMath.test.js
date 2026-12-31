import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  TOUR_ANSWER, TOUR_DONE_WORDS, TOUR_SELECTION, TOUR_TRAIL, TOUR_TRAILS, startTour, nextTourState, tourStepDescriptor,
  tourAnchor, tourVisible, tourDetour,
} from './TourMath.js'

const { NONE, BOX, OTHER } = TOUR_SELECTION
const TOUR_STEPS = TOUR_TRAILS[TOUR_TRAIL.SHAPE]
const NO_ROBOT = { robot: null, reach: null, outOfReach: false, reachAnswer: TOUR_ANSWER.NOT_ASKED, poseShown: false }

// Fresh desktop boot: one solid, selected, object mode, nothing committed.
const bootFacts = () => ({
  ...NO_ROBOT, solidCount: 1, selection: BOX, mode: 'object',
  lastLabel: null, lastPhase: null, lastAdded: NONE,
})

// ── Catalog shape ────────────────────────────────────────────────────────────

for (const [way, steps] of Object.entries(TOUR_TRAILS)) test(`the trail "${way}" is frozen and ordered, with unique ids and total predicates`, () => {
  const TOUR_STEPS = steps
  assert.ok(Object.isFrozen(TOUR_STEPS))
  assert.ok(TOUR_STEPS.length >= 3)
  const ids = TOUR_STEPS.map(s => s.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const s of TOUR_STEPS) {
    assert.ok(Object.isFrozen(s))
    assert.ok(['string', 'function'].includes(typeof s.title))
    assert.ok(['string', 'function'].includes(typeof s.text))
    assert.ok(['object', 'edit'].includes(s.mode), `${s.id} declares its mode`)
    assert.equal(typeof s.needsBox, 'boolean')
    assert.equal(typeof s.anchor, 'string')
    assert.equal(typeof s.done, 'function')
    // every done predicate is total on valid facts (no throw, boolean-ish)
    assert.equal(typeof (!!s.done(bootFacts())), 'boolean')
  }
})

test('the add step anchors the Outliner "+ Add" button', () => {
  assert.equal(TOUR_STEPS[0].id, 'add')
  assert.equal(TOUR_STEPS[0].anchor, 'outliner-add')
})

// ── startTour ────────────────────────────────────────────────────────────────

test('startTour on fresh boot facts opens the add quest', () => {
  assert.deepEqual(startTour(bootFacts()), { status: 'active', step: 'add' })
})

test('a scene that already has boxes (boot Cube / loaded layout) does not count as "added"', () => {
  // Issue #482 second half / #479: a loaded layout used to open at "2/5 Select it"
  // because the add step counted solids. Only the user's own add completes it.
  assert.deepEqual(startTour({ ...bootFacts(), solidCount: 12 }), { status: 'active', step: 'add' })
  const state = { status: 'active', step: 'add' }
  assert.equal(nextTourState(state, { ...bootFacts(), solidCount: 12 }), state)
})

test('add completes on a BOX added by the user — not on an annotation or sketch with the same label (PR #507 review)', () => {
  const state = { status: 'active', step: 'add' }
  const landed = (lastAdded) => ({ ...bootFacts(), lastLabel: 'Add "Thing"', lastPhase: 'push', lastAdded })
  assert.equal(nextTourState(state, landed(OTHER)), state)
  assert.equal(nextTourState(state, landed(NONE)), state)
  assert.notEqual(nextTourState(state, landed(BOX)), state)
  assert.equal(startTour({ ...bootFacts(), lastAdded: 'robot' }), null, 'malformed lastAdded derives nothing')
})

test('the add step speaks about the scene that is there', () => {
  const words = (n) => tourStepDescriptor({ status: 'active', step: 'add' }, { ...bootFacts(), solidCount: n, selection: NONE }).title
  assert.equal(words(0), 'Add a box')
  assert.equal(words(1), 'Add another box')
})

test('startTour opens the first quest the facts leave open', () => {
  const facts = {
    ...NO_ROBOT, solidCount: 3, selection: BOX, mode: 'object',
    lastLabel: 'Add "Box.003"', lastPhase: 'push', lastAdded: BOX,
  }
  // add and select are demonstrated by these facts; grab wants a Move landing.
  assert.deepEqual(startTour(facts), { status: 'active', step: 'grab' })
})

test('startTour degrades to null on malformed facts — no wrong hint (#11)', () => {
  assert.equal(startTour(null), null)
  assert.equal(startTour({}), null)
  assert.equal(startTour({ ...bootFacts(), solidCount: NaN }), null)
  assert.equal(startTour({ ...bootFacts(), solidCount: -1 }), null)
  assert.equal(startTour({ ...bootFacts(), selection: true }), null)
  assert.equal(startTour({ ...bootFacts(), selection: 'robot' }), null)
  assert.equal(startTour({ ...bootFacts(), mode: '' }), null)
  assert.equal(startTour({ ...bootFacts(), lastPhase: 'preview' }), null)
})

// ── nextTourState ────────────────────────────────────────────────────────────

test('nextTourState returns the SAME reference while the quest is open', () => {
  const state = { status: 'active', step: 'add' }
  assert.equal(nextTourState(state, bootFacts()), state)
})

test('nextTourState advances when the open quest completes, skipping satisfied steps', () => {
  const state = { status: 'active', step: 'add' }
  // Adding a box auto-selects it → select is skipped, grab opens.
  const facts = { ...bootFacts(), solidCount: 2, lastLabel: 'Add "Box.002"', lastPhase: 'push', lastAdded: BOX }
  assert.deepEqual(nextTourState(state, facts), { status: 'active', step: 'grab' })
})

test('grab completes only on a committed Move push, not undo or another label', () => {
  const state = { status: 'active', step: 'grab' }
  const base = { ...bootFacts(), solidCount: 2 }
  assert.equal(nextTourState(state, { ...base, lastLabel: 'Move', lastPhase: 'undo' }), state)
  assert.equal(nextTourState(state, { ...base, lastLabel: 'Rotate Solid', lastPhase: 'push' }), state)
  assert.deepEqual(
    nextTourState(state, { ...base, lastLabel: 'Move 3 objects', lastPhase: 'push' }),
    { status: 'active', step: 'edit' })
})

test('select and grab are about a BOX — a selected robot satisfies neither (Issue #498)', () => {
  const select = { status: 'active', step: 'select' }
  assert.equal(nextTourState(select, { ...bootFacts(), selection: OTHER }), select)
  const grab = { status: 'active', step: 'grab' }
  assert.equal(nextTourState(grab, { ...bootFacts(), selection: OTHER, lastLabel: 'Move', lastPhase: 'push' }), grab)
})

test('the last quest completion lands on done', () => {
  const state = { status: 'active', step: 'extrude' }
  const facts = {
    ...NO_ROBOT, solidCount: 2, selection: BOX, mode: 'edit',
    lastLabel: 'Face Extrude', lastPhase: 'push', lastAdded: NONE,
  }
  assert.deepEqual(nextTourState(state, facts), { status: 'done', trail: 'shape' })
})

test('nextTourState never regresses: an undone box does not resurrect add', () => {
  const state = { status: 'active', step: 'grab' }
  const facts = { ...bootFacts(), solidCount: 1, lastLabel: 'Add "Box.002"', lastPhase: 'undo' }
  assert.equal(nextTourState(state, facts), state)
})

test('nextTourState holds the same state on malformed facts and passes null/done through', () => {
  const state = { status: 'active', step: 'add' }
  assert.equal(nextTourState(state, null), state)
  assert.equal(nextTourState(state, { junk: true }), state)
  assert.equal(nextTourState(null, bootFacts()), null)
  const done = { status: 'done' }
  assert.equal(nextTourState(done, bootFacts()), done)
})

test('a corrupt state (unknown step id) degrades to null — no wrong hint (#11)', () => {
  assert.equal(nextTourState({ status: 'active', step: 'fly' }, bootFacts()), null)
})

// ── Rendering projections ────────────────────────────────────────────────────

test('tourStepDescriptor projects the open quest with its trail position', () => {
  const d = tourStepDescriptor({ status: 'active', step: 'grab' }, bootFacts())
  assert.equal(d.id, 'grab')
  assert.equal(d.index, 3)
  assert.equal(d.total, TOUR_STEPS.length)
  assert.ok(Array.isArray(d.keys))
  assert.equal(d.detour, null)
  assert.equal(tourStepDescriptor(null, bootFacts()), null)
  assert.equal(tourStepDescriptor({ status: 'done' }, bootFacts()), null)
  assert.equal(tourStepDescriptor({ status: 'active', step: 'fly' }, bootFacts()), null)
})

// ── Detours: the words follow the scene as it is now ─────────────────────────

test('in Edit Mode an Object Mode step shows the way back instead of its instruction (#498)', () => {
  const d = tourStepDescriptor({ status: 'active', step: 'add' }, { ...bootFacts(), mode: 'edit' })
  assert.match(d.detour.text, /Edit Mode/)
  assert.deepEqual([...d.detour.keys], ['Tab'])
  assert.equal(d.index, 1, 'progress does not move — only the words')
})

test('the extrude step outside Edit Mode says to enter it first', () => {
  const step = TOUR_STEPS.find(s => s.id === 'extrude')
  assert.match(tourDetour(step, { ...bootFacts(), mode: 'object' }).text, /Enter Edit Mode/)
  assert.match(tourDetour(step, { ...bootFacts(), mode: 'object', selection: NONE }).text, /Select a box/)
  assert.equal(tourDetour(step, { ...bootFacts(), mode: 'edit' }), null)
})

test('a step that acts on a box says so when no box — or not a box — is selected', () => {
  const grab = TOUR_STEPS.find(s => s.id === 'grab')
  assert.match(tourDetour(grab, { ...bootFacts(), selection: NONE }).text, /Select a box first/)
  assert.match(tourDetour(grab, { ...bootFacts(), selection: OTHER }).text, /not a box/)
  assert.match(tourDetour(grab, { ...bootFacts(), selection: NONE, solidCount: 0 }).text, /no box/)
  assert.equal(tourDetour(grab, bootFacts()), null)
})

test('the add and select steps can be done from any Object Mode selection', () => {
  for (const id of ['add', 'select']) {
    const step = TOUR_STEPS.find(s => s.id === id)
    for (const selection of [NONE, BOX, OTHER]) {
      assert.equal(tourDetour(step, { ...bootFacts(), selection }), null, `${id}/${selection}`)
    }
  }
})

test('tourAnchor derives from the same descriptor (one state, one anchor — §1.1)', () => {
  assert.equal(tourAnchor({ status: 'active', step: 'add' }, bootFacts()), 'outliner-add')
  assert.equal(tourAnchor({ status: 'active', step: 'grab' }, bootFacts()), 'canvas')
  assert.equal(tourAnchor({ status: 'done' }, bootFacts()), null)
  assert.equal(tourAnchor(null, bootFacts()), null)
})

test('nothing pulses while a detour is shown — the step\'s control is not the next move', () => {
  assert.equal(tourAnchor({ status: 'active', step: 'add' }, { ...bootFacts(), mode: 'edit' }), null)
})

test('tourVisible suppresses under any overlay without touching the state', () => {
  const state = { status: 'active', step: 'add' }
  assert.equal(tourVisible(state), true)
  assert.equal(tourVisible(state, {}), true)
  assert.equal(tourVisible(state, { contextActive: true }), false)
  assert.equal(tourVisible(state, { demoActive: true }), false)
  assert.equal(tourVisible(state, { galleryOpen: true }), false)
  assert.equal(tourVisible(state, { homeOpen: true }), false)
  // An open drawer on a phone: the card would cover its bottom button (#490).
  assert.equal(tourVisible(state, { drawerOpen: true }), false)
  assert.equal(tourVisible({ status: 'done' }), true)
  assert.equal(tourVisible(null), false)
  assert.equal(tourVisible({ status: 'weird' }), false)
})

test('on touch every step and every detour is worded for a finger, with no keys (#490)', () => {
  const KEY = /\b(click|press|mouse|Tab|Shift|Enter|key)\b(?! Edit Mode| Mode)/i
  const said = []
  for (const step of TOUR_STEPS) {
    for (const mode of ['object', 'edit']) {
      for (const selection of [NONE, OTHER, TOUR_SELECTION.BOX]) {
        for (const solidCount of [0, 1]) {
          const d = tourStepDescriptor({ status: 'active', step: step.id }, { ...bootFacts(), mode, selection, solidCount }, false)
          for (const words of [d, d.detour].filter(Boolean)) {
            assert.ok(words.text?.trim(), step.id)
            assert.deepEqual([...words.keys], [], step.id)
            assert.doesNotMatch(words.text.replaceAll(/enter Edit Mode/gi, ''), KEY)
            said.push(words.text)
          }
        }
      }
    }
  }
  assert.equal(new Set(said).size, TOUR_STEPS.length + 6, 'five steps and six detours')
})

// ── The way with a robot (Issue 617) ─────────────────────────────────────────

test('with a robot, the person makes the answer no and then yes, and sees the pose', () => {
  const at = more => ({ ...bootFacts(), robot: 'UR20', reach: 1750, ...more })
  const walk = [
    [{}, 'add'],
    [{ lastAdded: BOX, lastPhase: 'push', lastLabel: 'Add "Cube"' }, 'far'],
    [{ lastPhase: 'push', lastLabel: 'Move' }, 'far'],          // moved, and still within reach
    [{ outOfReach: true }, 'ask'],
    [{ outOfReach: true, reachAnswer: TOUR_ANSWER.NO }, 'near'],
    [{ reachAnswer: TOUR_ANSWER.NO }, 'near'],
    [{ reachAnswer: TOUR_ANSWER.YES }, 'pose'],
  ]
  let state = startTour(at({}))
  for (const [facts, step] of walk) {
    state = nextTourState(state, at(facts))
    assert.equal(state.step, step)
    assert.equal(tourStepDescriptor(state, at(facts), true).total, TOUR_TRAILS.reach.length)
  }
  assert.match(tourStepDescriptor({ status: 'active', step: 'far' }, at({}), true).text, /1,750 mm/)
  assert.match(tourStepDescriptor({ status: 'active', step: 'near' }, at({ reachAnswer: TOUR_ANSWER.NO }), true).title, /“no”/)
  assert.deepEqual(nextTourState(state, at({ reachAnswer: TOUR_ANSWER.YES, poseShown: true })), { status: 'done', trail: 'reach' })
  assert.deepEqual(Object.keys(TOUR_DONE_WORDS).sort(), Object.keys(TOUR_TRAILS).sort())
})

test('a layout with a robot opened before a box is added changes the way; after it, nothing does', () => {
  const add = { status: 'active', step: 'add' }, box = { lastAdded: BOX, lastPhase: 'push', lastLabel: 'Add "Cube"' }
  assert.equal(nextTourState(add, { ...bootFacts(), ...box, robot: 'UR5e', reach: 850 }).step, 'far')
  assert.equal(nextTourState(add, { ...bootFacts(), ...box }).step, 'grab')
  const grab = { status: 'active', step: 'grab' }
  assert.equal(nextTourState(grab, { ...bootFacts(), robot: 'UR5e', reach: 850, lastPhase: 'push', lastLabel: 'Move' }).step, 'edit')
})
