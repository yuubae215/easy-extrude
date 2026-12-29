/**
 * CyclePlayer — one cycle played on the arm, for the values in the bar (ADR-221): asked for,
 * then playing or held still at a moment. It knows no scene: what is drawn is handed to `draw`,
 * what is said to `show`.
 *
 * New values take the way it plays away; it asks for the new one and goes on as it was. Under
 * reduced motion it never runs by itself: a press goes one leg on.
 */
import { cycleFrame, cycleTimeline, nextLeg, PART_AT } from '../view/CycleMotionMath.js'

/**
 * @typedef {{kind: 'asking'}
 *   |{kind: 'none', plan: import('../context/CycleTrial.js').CyclePlan & {kind: 'none'}}
 *   |{kind: 'playing'|'held', at: number, end: number, seconds: number, paced: 'robot'|'requirement'|'none', phase: string, touch: {by: string, part: string, phase: string}|null, slip: import('../context/CycleTrial.js').PlayedSlip|null}} CycleShown
 *   `touch` — only where it stops for one; `slip` — from the moment the part leaves the fingers; `end` — how far it can be played; `paced` — whose speed it is: the one the robot is told, the requirement's time shared out, or nobody's
 */

/** The part where it lies and cannot be taken, and the arm where it is stopped (ADR-229). */
const stillFrame = (plan) => ({ plan, phase: null, joints: plan.joints, partAt: PART_AT.PICK, grip: 0, fallen: 0 })

export class CyclePlayer {
  /**
   * @param {object} deps
   * @param {() => void} deps.ask      plan the cycle for the values as they are
   * @param {(shown: CycleShown|null) => void} deps.show
   * @param {(frame: {plan: any, phase: string|null, joints: number[]|null, partAt: string, grip: number, fallen: number}|null) => void} deps.draw  null = the arm is let go
   * @param {() => boolean} [deps.ended]  a whole cycle was played: true = something else follows, and this one is not played again
   * @param {() => boolean} deps.reduced  reduced motion
   */
  constructor(deps) {
    this._deps = deps
    /** @type {CycleShown|null} */
    this._shown = null
    /** @type {{plan: any, timeline: import('../view/CycleMotionMath.js').CycleTimeline}|null} the cycle of the values as they are */
    this._way = null
    /** Where to go on once the new cycle is known: the share of a cycle, and whether it runs. */
    this._resume = { share: 0, playing: true }
    /** @type {{t0: number, at0: number}|null} set by the first frame after a start */
    this._anchor = null
  }

  get isAsking() { return this._shown?.kind === 'asking' }

  get isOn() { return this._shown !== null }

  /** The one button: play, hold, go on. @returns {void} */
  press() {
    const s = this._shown
    if (s === null) { this._resume = { share: 0, playing: true }; this._ask(); return }
    if (s.kind === 'asking' || s.kind === 'none') { this.stop(); return }
    if (this._isOver(s.at) && this._deps.ended?.()) return
    if (this._deps.reduced()) { this._hold(nextLeg(this._way.timeline, s.at)); return }
    if (s.kind === 'playing') this._hold(s.at)
    else this._play(s.at >= s.end - 1e-6 ? 0 : s.at)
  }

  /** Held still at this moment. @param {number} at  seconds */
  scrub(at) { if (this._way) this._hold(at) }

  /** The values changed: the way belongs to the old ones. The answers to the new ones ask for the next (`answered`). */
  valuesMoved() {
    const s = this._shown
    if (s === null) return
    this._resume = this._standing()
    this._way = null
    this._write({ kind: 'asking' })
  }

  /** Where it would go on from: null = it is off. A cycle that stopped for something begins again, for the next values may get past it. */
  _standing() {
    const s = this._shown
    if (s?.kind !== 'playing' && s?.kind !== 'held') return s && this._resume
    return this._way.timeline.stops && s.at >= s.end - 1e-6 ? { share: 0, playing: true } : { share: s.at / s.seconds, playing: s.kind === 'playing' }
  }

  /** While `change` takes the document it plays for away and brings the next, the cycle stays on. @template T @param {() => T} change @returns {T} */
  through(change) {
    const resume = this._standing(), done = change()
    if (resume) { this._resume = resume; this._write({ kind: 'asking' }) }
    return done
  }

  /** Play what is asked for now from its beginning, whatever was played. */
  restart() { this._way = null; this._resume = { share: 0, playing: true }; this._ask() }

  /** The answers to the values as they are came in: now a cycle can be asked for. */
  answered() { if (this._shown?.kind === 'asking') this._deps.ask() }

  /** @param {import('../context/CycleTrial.js').CyclePlan} plan */
  planned(plan) {
    if (this._shown?.kind !== 'asking') return
    if (plan.kind === 'none') { this._deps.draw(plan.why === 'cannot_take' ? stillFrame(plan) : null); this._write({ kind: 'none', plan }); return }
    this._way = { plan, timeline: cycleTimeline(plan.cycle, plan.seconds, plan.paces, plan.slip) }
    const { share, playing } = this._resume, at = Math.min(share * this._way.timeline.seconds, this._way.timeline.end)
    if (playing && !this._deps.reduced()) this._play(at)
    else this._hold(at)
  }

  /** @param {number} t  the loop's clock, seconds */
  tick(t) {
    if (this._shown?.kind !== 'playing') return
    this._anchor ??= { t0: t, at0: this._shown.at }
    const { timeline } = this._way, at = this._anchor.at0 + t - this._anchor.t0
    if (timeline.stops && at >= timeline.end) this._hold(timeline.end)
    else if (this._isOver(at) && this._deps.ended?.()) return
    else this._put('playing', at % timeline.seconds)
  }

  /** Is this the end of a cycle that got through? */
  _isOver(at) { const { stops, seconds } = this._way.timeline; return !stops && at >= seconds - 1e-6 }

  /** Let the arm go. */
  stop() {
    if (this._shown === null) return
    this._way = null
    this._anchor = null
    this._write(null)
    this._deps.draw(null)
  }

  _ask() { this._write({ kind: 'asking' }); this._deps.ask() }

  _play(at) { this._anchor = null; this._put('playing', at) }

  _hold(at) { this._anchor = null; this._put('held', Math.min(Math.max(0, at), this._way.timeline.end)) }

  _put(kind, at) {
    const { plan, timeline } = this._way, { touch, legs } = plan.cycle
    const frame = cycleFrame(timeline, at)
    this._deps.draw({ ...frame, plan })
    const stopped = touch && at >= timeline.end - 1e-6
    // The leg it stops in, also where that is the very start of it.
    const phase = stopped ? legs[touch.leg].phase : frame.phase
    this._write({ kind, at, end: timeline.end, seconds: timeline.seconds, paced: plan.paces ? 'robot' : plan.seconds !== null ? 'requirement' : 'none', phase, touch: stopped ? { by: touch.by, part: touch.part, phase } : null, slip: timeline.slip && at >= timeline.slip.at - 1e-6 ? plan.slip : null })
  }

  _write(shown) { this._shown = shown; this._deps.show(shown) }
}
