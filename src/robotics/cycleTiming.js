/**
 * cycleTiming: how long the parts of a cycle take (ADR-228). Pure.
 *
 * A move speeds up evenly, goes at its speed and slows down as evenly: the trapezoid a robot's
 * controller is given. Each move starts and ends at rest; no corner is rounded.
 *
 * A jaw follows two kinds of drive, each as a lag of the first order with one time constant `T`:
 *   pneumatic: the valve switches (`delay`), the fingers travel, and the pressure behind them, so the
 *              force, comes up as 1 − e^(−t/T);
 *   electric:  the motor comes up to its speed as 1 − e^(−t/T) while the fingers travel, and its
 *              current, so the force, does the same once they hold.
 *
 * A cup's vacuum comes up as the force of the pneumatic jaw does, with nothing to travel before (ADR-234).
 *
 * Units: whatever distance and speed share; seconds.
 *
 * @module robotics/cycleTiming
 */

import { DRIVE } from '../domain/robotHand.js'

/** A lag never quite ends; at this share of its force the jaw counts as pressing, and with the rest of it as having let go. */
export const SETTLED = 0.95

/**
 * @typedef {{seconds: number, ramp: number}} Pace  `ramp`: the share of the time it speeds up, and again slows down, 0–0.5
 * @param {number} distance @param {number} speed @param {number} acceleration
 * @returns {Pace}
 */
export function paceOf(distance, speed, acceleration) {
  if (distance <= 0) return { seconds: 0, ramp: 0 }
  const reaches = distance >= speed * speed / acceleration
  const seconds = reaches ? distance / speed + speed / acceleration : 2 * Math.sqrt(distance / acceleration)
  return { seconds, ramp: reaches ? speed / acceleration / seconds : 0.5 }
}

/** The share of the way that is done after a share of the time. @param {number} time 0–1 @param {number} ramp */
export function wayAfter(time, ramp) {
  if (time > 0.5) return 1 - wayAfter(1 - time, ramp)
  const top = 1 / (1 - ramp)
  return time < ramp ? top * time * time / (2 * ramp) : top * (time - ramp / 2)
}

/** The share of the time at which a share of the way is done. @param {number} way 0–1 @param {number} ramp */
export function timeAt(way, ramp) {
  if (way > 0.5) return 1 - timeAt(1 - way, ramp)
  const top = 1 / (1 - ramp)
  return way < top * ramp / 2 ? Math.sqrt(2 * ramp * way / top) : way / top + ramp / 2
}

/**
 * @typedef {{kind: string, timeConstant: number, delay: number, speed?: number}} Drive  s, s, and mm/s of one finger, which a cup has not
 * How long the fingers travel, the valve or the controller included.
 * @param {Drive} drive @param {number} travel  of one finger, mm
 */
export function travelTime({ kind, timeConstant: T, delay, speed }, travel) {
  if (travel <= 0) return delay
  if (kind === DRIVE.PNEUMATIC) return delay + travel / speed
  // speed · (t − T(1 − e^(−t/T))) = travel; the left side only grows, and lies between speed·(t − T) and speed·t.
  let from = travel / speed, to = from + T
  for (let i = 0; i < 50; i++) {
    const t = (from + to) / 2
    if (t - T * (1 - Math.exp(-t / T)) < travel / speed) from = t
    else to = t
  }
  return delay + to
}

/** Until each finger presses this hard, from the moment it touches; no longer than until the force counts as settled. */
export const pressTime = ({ timeConstant }, force, needed) => -timeConstant * Math.log(1 - Math.min(needed / force, SETTLED))

/** Until the part is free and the fingers are open again. @param {Drive} drive @param {number} travel */
export const letGoTime = (drive, travel) => pressTime(drive, 1, SETTLED) + travelTime(drive, travel)
