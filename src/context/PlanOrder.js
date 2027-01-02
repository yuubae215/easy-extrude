/**
 * PlanOrder — the order plans are listed in (ADR-273): by how few values they change, by how far
 * every value may be off, or by how long one part takes. An order is a preference of the project,
 * `planOrder` of the document. It hides no plan and changes no answer.
 *
 * Pure.
 */

/** @typedef {import('./PlanSearch.js').Plan} Plan */
/** @typedef {'few'|'room'|'fast'} PlanOrder */

/** @type {readonly PlanOrder[]} */
export const PLAN_ORDERS = Object.freeze(['few', 'room', 'fast'])

/** Nobody has said one: the plan the bar has always proposed comes first. */
export const DEFAULT_ORDER = 'few'

const few = (/** @type {Plan} */ a, /** @type {Plan} */ b) => a.changed.length - b.changed.length || a.moved - b.moved
const room = (/** @type {Plan} */ a, /** @type {Plan} */ b) => b.room.share - a.room.share
const fast = (/** @type {Plan} */ a, /** @type {Plan} */ b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity) || 0

/** What decides first, and what decides where that is the same. @type {Record<PlanOrder, ((a: Plan, b: Plan) => number)[]>} */
const BY = { few: [few], room: [room, few], fast: [fast, few] }

/** @param {Plan[]} plans @param {PlanOrder} order @returns {Plan[]} */
export function inOrder(plans, order) {
  if (!BY[order]) throw new Error(`PlanOrder: undeclared order "${order}"`)
  return plans.toSorted((a, b) => BY[order].reduce((so, by) => so || by(a, b), 0))
}

/** @param {ContextDoc|null} doc @returns {PlanOrder} */
export const orderOf = (doc) => doc?.planOrder ?? DEFAULT_ORDER

/** @param {ContextDoc} doc @param {PlanOrder} order @returns {ContextDoc} */
export const withOrder = (doc, order) => ({ ...doc, planOrder: order })

/**
 * The order that would have put this plan first, where the one in use did not. Null = nothing to
 * ask: it came first anyway, or it comes first in none.
 * @param {Plan[]} plans @param {Plan|undefined} taken @param {PlanOrder} order @returns {PlanOrder|null}
 */
export function orderToAsk(plans, taken, order) {
  const first = (/** @type {PlanOrder} */ o) => inOrder(plans, o)[0] === taken
  if (!taken || plans.length < 2 || first(order)) return null
  return PLAN_ORDERS.find(o => first(o) && (o !== 'fast' || taken.seconds !== null)) ?? null
}

/** @param {ContextDoc} doc @returns {string[]} */
export const planOrderIssues = (doc) => (doc.planOrder === undefined || PLAN_ORDERS.includes(doc.planOrder) ? []
  : [`planOrder: "${doc.planOrder}" is not an order. Use one of: ${PLAN_ORDERS.join(', ')}`])

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
