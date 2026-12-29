/** ADR-221 — a cycle on the arm: played, held, stopped at what it touches, and asked anew when a value moves. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CyclePlayer } from './CyclePlayer.js'
import { cycleFrame, cycleTimeline, nextLeg, PART_AT, PLAIN_SECONDS } from '../view/CycleMotionMath.js'
import { legWords, noCycleWords, touchWords } from '../view/CycleWords.js'
import { LEG } from '../robotics/cyclePath.js'

const [REST, OVER, DOWN, BELT, LOW] = [[0, 0], [1, 0], [1, 0.4], [-1, 0], [-1, 0.4]]
const cycle = (touch = null) => ({ touch, legs: [
  { phase: LEG.PICTURE, points: [REST] }, { phase: LEG.TO_PART, points: [REST, OVER] }, { phase: LEG.DOWN, points: [OVER, DOWN] }, { phase: LEG.TAKE, points: [DOWN] },
  { phase: LEG.LIFT, points: [DOWN, OVER] }, { phase: LEG.CARRY, points: [OVER, BELT] }, { phase: LEG.LOWER, points: [BELT, LOW] }, { phase: LEG.LET_GO, points: [LOW] },
  { phase: LEG.LEAVE, points: [LOW, BELT] }, { phase: LEG.BACK, points: [BELT, REST] },
] })
const way = (touch = null, seconds = 6) => ({ kind: 'way', seconds, cycle: cycle(touch) })
const TOUCH = { leg: 5, at: 0.5, by: 'tray', part: 'held part' }

const player = ({ reduced = false } = {}) => {
  const log = { asked: 0, shown: null, frame: null }
  const p = new CyclePlayer({ ask: () => { log.asked++ }, show: s => { log.shown = s }, draw: f => { log.frame = f }, reduced: () => reduced })
  return { p, log }
}

test('the legs fill the seconds given, in order, and the part goes with the hand between taking and letting go', () => {
  const t = cycleTimeline(cycle(), 6)
  assert.ok(Math.abs(t.legs.at(-1).start + t.legs.at(-1).length - 6) < 1e-9)
  assert.equal(t.end, 6)
  assert.equal(cycleTimeline(cycle(), null).seconds, PLAIN_SECONDS)
  const during = (phase, share) => { const l = t.legs.find(x => x.phase === phase); return cycleFrame(t, l.start + l.length * share) }
  assert.deepEqual([LEG.PICTURE, LEG.TAKE, LEG.LIFT, LEG.CARRY, LEG.LOWER, LEG.LET_GO, LEG.BACK].map(l => during(l, 0.5).partAt),
    [PART_AT.PICK, PART_AT.PICK, PART_AT.HAND, PART_AT.HAND, PART_AT.HAND, PART_AT.PUT, PART_AT.PUT])
  assert.deepEqual([during(LEG.DOWN, 0.5).grip, during(LEG.CARRY, 0.5).grip, during(LEG.LEAVE, 0.5).grip], [0, 1, 0])
  assert.ok(Math.abs(during(LEG.CARRY, 0.5).joints[0]) < 1e-9, 'half way between the two')
  // No jump anywhere: a hundredth of a second moves no joint far.
  for (let s = 0; s < 6; s += 0.01) assert.ok(Math.abs(cycleFrame(t, s + 0.01).joints[0] - cycleFrame(t, s).joints[0]) < 0.06)
})

test('it plays over and over from the clock, holds still, and lets the arm go', () => {
  const { p, log } = player()
  p.press()
  assert.deepEqual([log.asked, log.shown.kind], [1, 'asking'])
  p.planned(way())
  p.tick(100); p.tick(102)
  assert.deepEqual([log.shown.kind, log.shown.at], ['playing', 2])
  p.tick(107)
  assert.equal(log.shown.at, 1, 'the second time round')
  p.press(); p.tick(109)
  assert.deepEqual([log.shown.kind, log.shown.at], ['held', 1])
  p.press(); p.tick(200); p.tick(201)
  assert.equal(log.shown.at, 2, 'on from where it was held')
  p.scrub(3); assert.deepEqual([log.shown.kind, log.shown.at], ['held', 3])
  p.stop()
  assert.deepEqual([log.shown, log.frame, p.isOn], [null, null, false])
})

test('it stops where something is touched, in that very pose, and says what', () => {
  const { p, log } = player()
  p.press(); p.planned(way(TOUCH)); p.tick(0); p.tick(5.9)
  assert.equal(log.shown.kind, 'held')
  assert.deepEqual(log.shown.touch, { by: 'tray', part: 'held part', phase: LEG.CARRY })
  assert.ok(Math.abs(log.frame.joints[0]) < 1e-9, 'half way of the carry')
  assert.equal(touchWords(log.shown.touch), 'The part in the hand touches “tray” here. Carrying the part is not clear.')
  p.scrub(100); assert.equal(log.shown.at, log.shown.end, 'nothing is shown beyond it')
  p.press(); assert.deepEqual([log.shown.kind, log.shown.at, log.shown.touch], ['playing', 0, null])
  // Touched before it has moved: still named, in the leg that could not begin.
  p.stop(); p.press(); p.planned(way({ ...TOUCH, at: 0 })); p.scrub(100)
  assert.equal(log.shown.touch.phase, LEG.CARRY)
})

test('a value moved: the old way is gone, and the new one goes on where it was', () => {
  const { p, log } = player()
  p.valuesMoved(); p.answered()
  assert.equal(log.asked, 0, 'nothing plays, so nothing is asked')
  p.press(); p.planned(way()); p.tick(0); p.tick(3)
  p.valuesMoved(); p.valuesMoved()
  assert.equal(log.shown.kind, 'asking')
  p.scrub(1); assert.equal(log.shown.kind, 'asking')
  p.answered(); assert.equal(log.asked, 2)
  p.planned(way(null, 12))
  assert.deepEqual([log.shown.kind, log.shown.at], ['playing', 6])
  p.valuesMoved(); p.answered()
  p.planned({ kind: 'none', why: 'answers', checks: ['a'] })
  assert.deepEqual([log.shown.kind, log.frame], ['none', null])
  assert.equal(noCycleWords(log.shown.plan, () => 'can put down'), 'No cycle yet: “can put down” has to say yes first.')
  p.planned(way()); assert.equal(log.shown.kind, 'none', 'an answer nobody waits for')
  p.valuesMoved(); p.answered(); p.planned(way())
  assert.equal(log.shown.kind, 'playing', 'the next values may have one')
})

test('under reduced motion nothing runs: a press goes one leg on, and round again', () => {
  const { p, log } = player({ reduced: true })
  p.press(); p.planned(way()); p.tick(0); p.tick(4)
  assert.deepEqual([log.shown.kind, log.shown.at], ['held', 0])
  const phases = Array.from({ length: 11 }, () => { p.press(); return log.shown.phase })
  assert.deepEqual(phases.slice(0, 9), Object.values(LEG).slice(1))
  assert.equal(log.shown.at, 0)
  const t = cycleTimeline(cycle(TOUCH), 6)
  assert.equal(nextLeg(t, t.legs[5].start), t.end, 'the last step is where it touches')
})

test('every leg has its words', () => {
  for (const leg of Object.values(LEG)) assert.ok(legWords(leg))
  assert.throws(() => legWords('fly'), /undeclared leg/)
})

test('when something else follows, a cycle that is over is not played again', () => {
  let more = true
  const { p, log } = player()
  p._deps.ended = () => { if (more) p.restart(); return more }
  p.press(); p.planned(way()); p.tick(0); p.tick(6.1)
  assert.deepEqual([log.asked, log.shown.kind], [2, 'asking'])
  more = false
  p.planned(way()); p.tick(10); p.tick(17)
  assert.deepEqual([log.shown.kind, log.shown.at], ['playing', 1])
})
