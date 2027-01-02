/** DrawnBoxWords — what the bar says about the box a thing may stand in (ADR-270). Pure. */

const span = (/** @type {number[]} */ [a, b]) => `${a} to ${b}`
/** A span that may lie on both sides of the robot. @param {[number, number]} ends @param {string} over @param {string} under  what more than 0 and less than 0 is called */
const aside = ([a, b], over, under) => (a >= 0 ? `${span([a, b])} mm ${over}` : b <= 0 ? `${span([-b, -a])} mm ${under}` : `${-a} mm ${under} to ${b} mm ${over}`)

/**
 * @param {import('../controller/DrawnBoxController.js').DrawnBox} shown
 * @param {(ref: string) => string} nameOf  an answer as the bar calls it
 * @returns {{count: string, sides: string[]}}
 */
export function drawnBoxWords({ on, box, fromArm, count: { asked, yes, most }, done, higher }, nameOf) {
  const share = yes === 0 || yes === asked ? null : Math.min(99, Math.max(1, Math.round(yes / asked * 100)))
  // Between two places nobody asked: it is said of the places, never of the whole box.
  const told = asked === 0 ? 'Asking about the places in it…'
    : yes === asked ? `All ${asked} places asked about say yes`
      : `${yes === 0 ? `None of ${asked} places says yes with the other values as they are` : `${share}% of ${asked} places say yes`}. Most often in the way: ${nameOf(most)}`
  return {
    count: asked === 0 ? told : `${told}${done ? '.' : '. Still asking…'}`,
    sides: [
      `Room for its middle: ${[box.x, box.y].map(([a, b]) => Math.round((b - a) * 10) / 10).join(' × ')} mm`,
      ...(fromArm ? [`From the robot: ${aside(fromArm.ahead, 'ahead', 'behind')}, ${aside(fromArm.left, 'to its left', 'to its right')}`] : []),
      box.height ? `Height of ${on}: ${span(box.height)} mm` : higher ? `Its height has no range: ${higher}` : `Pull an arrow to give the height of ${on} a range too.`,
    ],
  }
}
