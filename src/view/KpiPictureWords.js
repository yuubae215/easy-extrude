/**
 * KpiPictureWords — what is written on and beside a KPI's picture in the 3D view (ADR-226). Pure.
 */
import { localizeOperator } from '../context/SynonymQuotient.js'
import { panelNumber } from './PanelNumbers.js'

/** Measured off the cell: three figures, so that a formula's rounded constants do not read as another answer. */
const measuredNumber = (x) => panelNumber(Number(x.toPrecision(3)))
const need = ({ op, value }) => `${localizeOperator(op, 'en')} ${panelNumber(value)}`

/** The two labels of a picture: what is there, and what is needed (null = no number is asked). */
export const pictureLabels = ({ kind, measured, bend, unit, needed }) => kind === 'finger_bend' ? { has: `bends ${panelNumber(bend)} ${unit}`, needs: needed && need(needed) } : ({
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
  if (p.kind === 'finger_bend') return ''
  return [
    ...(p.formula === null ? [`The 3D view measures ${measuredNumber(p.measured)} ${p.unit}.`] : []),
    ...(p.agrees ? [] : [`The 3D view measures ${measuredNumber(p.measured)} ${p.unit}, the formula says ${measuredNumber(p.formula)}: one of them is off.`]),
    ...(p.armless ? ['No pose of the arm takes this picture.'] : []),
  ].join(' ')
}
