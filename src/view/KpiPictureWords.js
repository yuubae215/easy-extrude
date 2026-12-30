/**
 * KpiPictureWords — what is written on and beside a KPI's picture in the 3D view (ADR-226). Pure.
 */
import { localizeOperator } from '../context/SynonymQuotient.js'
import { panelNumber } from './PanelNumbers.js'

/** Measured off the cell: three figures, so that a formula's rounded constants do not read as another answer. */
const measuredNumber = (x) => panelNumber(Number(x.toPrecision(3)))
const need = ({ op, value }) => `${localizeOperator(op, 'en')} ${panelNumber(value)}`

/** How long something takes, to compare by. */
export const secondsWords = (/** @type {number} */ s) => `${s.toFixed(2)} s`

/** What a cycle's time goes into, in a word. */
export const MOVE_WORDS = Object.freeze({ lines: 'straight', turns: 'joints', hand: 'hand', picture: 'picture' })

/** What most of a cycle's time goes into, and what that is made of: two lines, whatever it is. @param {import('../context/KpiPicture.js').CycleMost} m */
export const mostWords = ({ move, seconds, times, each }) => [
  `most: ${MOVE_WORDS[move]} ${secondsWords(seconds)}`,
  `${each ? `${each.variable ? `${each.variable} ` : ''}${panelNumber(each.mm)} mm` : 'done'} × ${times}`,
]

/**
 * What stands on the picture of a hand's opening: over it, beside each side of the part, and in two lines under it, whatever the answer.
 * @param {import('../context/KpiPicture.js').HandPicture} p
 */
export function handWords({ opening, clearance, sides, depth }) {
  const fit = sides.filter(s => s.fits).length, held = sides.some(s => s.held)
  return {
    title: `hand opens ${panelNumber(opening)} mm`,
    sides: sides.map(s => (clearance ? `${panelNumber(s.width)} + ${panelNumber(clearance)} mm` : `${panelNumber(s.width)} mm`)),
    fit: `one side has to fit: ${fit === 0 ? 'none' : `${fit} of ${sides.length}`}`,
    deep: !depth ? 'no depth is asked' : fit > 0 && !held && depth.fingers >= depth.asked ? `hold ${panelNumber(depth.asked)} mm deep: part is thinner` : `hold ${panelNumber(depth.asked)} mm deep, fingers ${panelNumber(depth.fingers)} mm`,
  }
}

/** The two labels of a picture: what is there, and what is needed (null = no number is asked). */
export const pictureLabels = ({ kind, measured, bend, seconds, unit, needed }) => kind === 'cycle_path' ? { has: `one cycle ${secondsWords(seconds)}`, needs: needed && need(needed) } : kind === 'finger_bend' ? { has: `bends ${panelNumber(bend)} ${unit}`, needs: needed && need(needed) } : ({
  has: kind === 'view_width' ? `sees ${measuredNumber(measured)} ${unit}` : `${measuredNumber(measured)} px`,
  needs: needed && (kind === 'view_width' ? `needs ${need(needed)}` : need(needed)),
})

/**
 * What the picture cannot say by itself, in one line; '' where it says all.
 * @param {import('../context/KpiPicture.js').KpiPicture} p
 */
export function pictureSays(p) {
  if (p.kind === 'none') return p.reason ? `No picture yet: ${p.reason}.` : 'Nothing in the 3D view stands by this KPI.'
  if (p.kind === 'things') return `${p.reason ? `No picture yet: ${p.reason}. ` : ''}${p.by === 'values' ? 'Its values move' : 'It is about'} `
  if (p.kind === 'finger_bend' || p.kind === 'cycle_path' || p.kind === 'hand_opens') return ''
  return [
    ...(p.formula === null ? [`The 3D view measures ${measuredNumber(p.measured)} ${p.unit}.`] : []),
    ...(p.agrees ? [] : [`The 3D view measures ${measuredNumber(p.measured)} ${p.unit}, the formula says ${measuredNumber(p.formula)}: one of them is off.`]),
    ...(p.armless ? ['No pose of the arm takes this picture.'] : []),
  ].join(' ')
}
