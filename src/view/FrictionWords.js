/** FrictionWords: what is said of a friction out of a table (ADR-237). Pure. */
import { frictionOf } from '../domain/frictionPairs.js'
import { panelNumber } from './PanelNumbers.js'

/** The range as its source gives it. @param {import('../domain/frictionPairs.js').FrictionPair} pair */
export const pairRange = ({ from, to }) => (to === null ? `${panelNumber(from)} or more` : to === from ? panelNumber(from) : `${panelNumber(from)} to ${panelNumber(to)}`)
/** Under the number that was taken from it. @param {import('../domain/frictionPairs.js').FrictionPair} pair */
export const pairSays = (pair) => `Usual for ${pair.words}: ${pairRange(pair)}. ${pair.to === pair.from ? 'Not' : `The lowest, ${panelNumber(frictionOf(pair))}, is put in: not`} measured on your part. From`
