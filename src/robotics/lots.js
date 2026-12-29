/**
 * lots — chance that can be had again: the same seed draws the same lots, on every machine
 * (ADR-230). Whatever is drawn here takes its seed from outside, so that it can be said and kept.
 *
 * @module robotics/lots
 */

/** The seed while nobody chose one. It says nothing of the world, so it may be filled in, and the screen shows it. */
export const FIRST_SEED = 226

/** Can this be a seed? @param {unknown} value */
export const isSeed = (value) => Number.isInteger(value) && /** @type {number} */ (value) >= 0 && /** @type {number} */ (value) < 2 ** 32

/** Lots between 0 and 1 (mulberry32). @param {number} seed @returns {() => number} */
export function lotsFrom(seed) {
  let a = seed | 0
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Lots round 0 with a standard deviation of 1 (Box and Muller). @param {() => number} lot */
export const normalFrom = (lot) => () => Math.sqrt(-2 * Math.log(1 - lot())) * Math.cos(2 * Math.PI * lot())
