/**
 * PlanWords — what is said of the plans that pass (ADR-273): of each its three numbers, and of all
 * of them how many were found. "Best" is never said, for there may be better ones nobody found. Pure.
 */
import { panelNumber } from './PanelNumbers.js'
import { valueWords } from './RangeWords.js'

/** @typedef {import('../context/PlanSearch.js').Plan} Plan */

/** Every order, its button and how it reads in a sentence. @type {Record<import('../context/PlanOrder.js').PlanOrder, {name: string, asked: string}>} */
export const ORDER_WORDS = Object.freeze({
  few: { name: 'Fewest changes', asked: 'the one with the fewest changes' },
  room: { name: 'Most room', asked: 'the one with the most room' },
  fast: { name: 'Fastest', asked: 'the fastest one' },
})

/** @param {Plan} plan @returns {{few: string, room: string, fast: string}}  under the button of each order */
export const planNumbers = ({ changed, room, seconds }) => ({
  few: changed.length === 0 ? 'no change' : changed.length === 1 ? '1 change' : `${changed.length} changes`,
  room: `room ${panelNumber(Number((room.share * 100).toFixed(1)))} %`,
  fast: seconds === null ? '–' : `${seconds.toFixed(2)} s`,
})

/** How many ends are named before the rest is only counted. */
const NAMED = 2

/** Which value leaves the least, and how far it may be off. @param {Plan} plan @param {import('../context/ManyTrial.js').Knob[]} knobs */
export function tightWords({ room: { share, tight } }, knobs) {
  if (tight.length === 0) return 'No value moved alone turns an answer to no.'
  const ways = [...new Set(tight.map(e => e.ref))].map(ref => {
    const ends = tight.filter(e => e.ref === ref), way = ends.map(e => (e.way === 'up' ? 'higher' : 'lower')).join(' or ')
    return { ref, way, by: Math.min(...ends.map(e => e.by)) }
  })
  const rest = ways.length > NAMED ? `, and ${ways.length - NAMED} more` : ''
  if (share === 0) return `No room: an answer turns to no with ${ways.slice(0, NAMED).map(w => `${w.ref} a step ${w.way}`).join(', ')}${rest}.`
  return `Every answer stays yes up to ${ways.slice(0, NAMED).map(({ ref, way, by }) => `${ref} ${valueWords(Number(by.toPrecision(3)), knobs.find(k => k.ref === ref)?.unit ?? undefined)} ${way}`).join(', ')}${rest}.`
}

/** What the one place for words says while the plans are shown, or null: then it says what it says without them. @param {import('../controller/ManyTrialController.js').ManyBar} bar */
export function plansWords({ plans, fixed }) {
  if (!plans?.shown) return null
  const n = plans.list.length
  if (plans.looking) return n === 0 ? 'Looking for plans that make every answer yes…' : `${n} ${n === 1 ? 'plan' : 'plans'} so far, still looking. Press one to try it.`
  if (n === 0) return null
  if (n === 1) return `Only one plan was found${fixed.length ? ` with ${fixed.length === 1 ? fixed[0] : `${fixed.length} values`} fixed` : ''}, so there is no order to choose.`
  return `${n} plans found${plans.stopped ? ', then the time was up' : ''}. Press one to try it.`
}

/** Why an order cannot be pressed, or null. @param {import('../controller/ManyTrialController.js').ManyBar['plans']} plans @param {import('../context/PlanOrder.js').PlanOrder} order */
export function orderStopped(plans, order) {
  if (!plans.looking && plans.list.length < 2) return plans.list.length ? 'There is only one plan' : 'There is no plan'
  return order === 'fast' && plans.list.length && plans.list.every(p => p.seconds === null) ? 'Nothing here measures how long one part takes' : null
}

/** @param {import('../context/PlanOrder.js').PlanOrder} order */
export const askOrderWords = (order) => `You decided on ${ORDER_WORDS[order].asked}. List plans by “${ORDER_WORDS[order].name}” from now on?`
