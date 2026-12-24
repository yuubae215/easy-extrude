/**
 * ChoiceList — how a panel offers a list of scene things to choose from (#498).
 *
 * The Parent and transfer lists name everything in the scene, so they grow with
 * it: 20 rows in the shipped pick-and-place cell. A short list is the browser's
 * own dropdown; a long one opens the panel's picker with a search field.
 */

/** The most choices a plain dropdown shows. Above it the list is searchable. */
export const PLAIN_LIST_MAX = 8

/** @param {readonly {value: string}[]} options */
export const needsSearch = (options) => options.length > PLAIN_LIST_MAX

/**
 * The options whose label has every typed word, in any order and any case.
 * @template {{label: string}} T
 * @param {readonly T[]} options
 * @param {string} query
 * @returns {T[]}
 */
export function matchingChoices(options, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return options.filter(o => words.every(w => o.label.toLowerCase().includes(w)))
}
