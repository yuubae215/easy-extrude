/** SupplyWords: what is said of the parts that lie in the tray (ADR-229). Pure. */
import { TAKEN } from '../context/SupplySurvey.js'
import { IN_PICTURE } from '../context/PartsInPicture.js'
import { FLOW_NODE_ARRANGEMENT } from '../domain/flowNode.js'
import { HELD_PART } from '../robotics/gripSurvey.js'
import { PICK } from '../robotics/pickSpread.js'

/** The arrangements a person chooses between, as buttons. */
export const LYING = Object.freeze([[FLOW_NODE_ARRANGEMENT.ARRANGED, 'In rows'], [FLOW_NODE_ARRANGEMENT.SCATTERED, 'Flat, loose'], [FLOW_NODE_ARRANGEMENT.BULK, 'In a heap']])

const secs = (/** @type {number} */ s) => `${s.toFixed(1)} s`
export const partWords = (/** @type {string|null} */ part) => (part === HELD_PART ? 'the part in the hand' : /finger/.test(part ?? '') ? 'a finger' : /^tool/.test(part ?? '') ? 'the hand' : `the ${(part ?? 'arm').replaceAll('_', ' ')}`)

/** Why one part is no yes, in a few words. @param {import('../context/SupplySurvey.js').AskedPlace} place */
export function howWords({ how, by, part, at, seconds }) {
  switch (how) {
    case TAKEN.YES: return seconds === null ? 'yes' : secs(seconds)
    case TAKEN.SLIDES: return 'it does not stay there: it slides'
    case TAKEN.TOPPLES: return 'it does not stay there: it falls over'
    case TAKEN.UNDER: return 'another part lies on it'
    case TAKEN.SLOW: return `too slow, ${secs(seconds)}`
    case TAKEN.SLIPS: return 'the grip is too weak'
    case TAKEN.PEELS: return 'the edge of the cup may come off'
    case TAKEN.TURNS: return 'a joint turns too far'
    case TAKEN.TURNS_OVER: return 'the arm would have to swing round'
    case TAKEN.UNSEEN: return 'the camera does not find it'
    case TAKEN.TOUCHES: return part === null ? at === 'put' ? `${by} stands where it is put down` : 'the others leave no room round it' : `${partWords(part)} touches ${by}${at === 'put' ? ' where it is put down' : at === 'way' ? ' on the way' : ''}`
    case TAKEN.NOT_PUT: return 'no hold that takes it can also put it down right'
    case TAKEN.NO_FIT: return 'the hand fits none of its sides'
    case TAKEN.NO_WAY: return at === 'put' ? 'no hold reaches where it is put down' : 'no hold reaches it'
    default: throw new Error(`SupplyWords: undeclared outcome "${how}"`)
  }
}

const LOST = Object.freeze({
  [PICK.LANDS]: 'the hand comes down on the part', [PICK.TOUCHES]: 'the hand touches something beside it', [PICK.MISSES]: 'the fingers miss it', [PICK.WEAK]: 'it slips',
})

const shareOf = (/** @type {import('../context/SupplySurvey.js').Again} */ { ok, picks }) => ok / picks
/** Never 100 % while one of them was lost. */
export const shareWords = (/** @type {number} */ share) => `${share === 1 ? 100 : Math.min(99, Math.round(share * 100))} %`

/** One part, picked over and over a little beside: how often it works, and what stops it. @param {import('../context/SupplySurvey.js').Again} again */
export function againWords({ picks, ok, crooked, most, lost }) {
  return [
    `works ${ok} times of ${picks}`,
    ...Object.entries(lost).sort((a, b) => b[1] - a[1]).map(([is, n]) => `${n}: ${LOST[is]}`),
    ...(crooked ? [`${crooked} may be put down crooked, by up to ${most.toFixed(1)}°: the fingers do not turn it straight`] : []),
  ].join(' · ')
}

/** All of the parts that can be taken, over and over. */
function againInAll({ places, spreadMissing }) {
  if (spreadMissing?.length === 0) return ['how often it works is not worked out for a cup']
  if (spreadMissing) return [`how often it works is not told, for nobody said ${spreadMissing.join(', ')}`]
  const all = places.flatMap(p => (p.again ? [p.again] : [])), shares = all.map(shareOf)
  if (!all.length) return []
  const [low, high] = [Math.min(...shares), Math.max(...shares)].map(shareWords)
  return [`each tried ${all[0].picks} times a little beside: works ${low === high ? low : `${low} to ${high}`} of the time`]
}

export const isYes = (/** @type {{how: string}} */ p) => p.how === TAKEN.YES
/** Is this an arrangement every part is asked in? @param {{arrangement: string|null}|null} holder */
export const isAsked = (holder) => LYING.some(([of]) => of === holder?.arrangement)

export const supplyCount = ({ places }) => ({ yes: places.filter(isYes).length, asked: places.length })

/** Which of them are in the picture, and in whose. @param {import('../context/SupplySurvey.js').Supply} supply */
function pictureWords({ picture, places }) {
  if (picture === null) return 'not looked at: whether the camera finds them, for no check asks it'
  if ('blockedBy' in picture) return `whether the camera finds them is not told, for this is missing: ${picture.blockedBy.join(', ')}`
  const [one, own, none] = [IN_PICTURE.ONE, IN_PICTURE.OWN, IN_PICTURE.NONE].map(is => places.filter(p => p.seen?.is === is).length)
  return [`one picture has ${one} of ${places.length} in it`, ...(own ? [`${own} ${own === 1 ? 'needs' : 'need'} a picture of ${own === 1 ? 'its' : 'their'} own`] : []), ...(none ? [`${none} ${none === 1 ? 'is' : 'are'} found in none`] : [])].join(', ')
}

/** Whether they stay where they lie; nothing to say of a level tray. @param {import('../context/SupplySurvey.js').Supply} supply */
function restWords({ rests }) {
  if (rests === null) return []
  if ('blockedBy' in rests) return [`the tray leans, and whether they stay there is not told, for this is missing: ${rests.blockedBy.join(', ')}`]
  if ('is' in rests) return [`the tray leans ${rests.slope.toFixed(1)}°, and whether a heap stays so is not worked out`]
  return [`the tray leans ${rests.slope.toFixed(1)}°`]
}

const inAll = (/** @type {number|null} */ seconds, /** @type {number} */ taken) => (seconds === null || taken === 0 ? '' : ` in ${secs(seconds)}, ${secs(seconds / taken)} each`)
/** While the tray is emptied. @param {{gone: number[], seconds: number|null}} emptying */
export const soFarWords = ({ gone, seconds }) => (gone.length ? `${gone.length} taken${inAll(seconds, gone.length)}` : 'From the top, one after another')

/** How far the emptying got, and what keeps the rest. @param {{taken: number, seconds: number|null, left: {how: string}[]}} plan */
export function emptiedWords({ taken, seconds, left }) {
  const all = `${taken} of ${taken + left.length} parts taken${inAll(seconds, taken)}.`
  return left.length ? `${all} Left: ${reasons(left)}.` : `${all} The tray is empty.`
}

/** What stops them, the most frequent first. */
function reasons(places) {
  const counts = new Map()
  for (const p of places) { const words = p.how === TAKEN.SLOW ? 'too slow' : howWords(p); counts.set(words, (counts.get(words) ?? 0) + 1) }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([words, n]) => `${n}: ${words}`).join(' · ')
}

/**
 * The whole in a few sentences: how many, how long from the best to the worst, and what stops the others, the most frequent first.
 * @param {import('../context/SupplySurvey.js').Supply} supply
 */
export function supplyWords(supply) {
  const { places, limit, wanted } = supply, { yes, asked } = supplyCount(supply)
  const times = places.flatMap(p => (p.seconds === null ? [] : [p.seconds]))
  return [
    `${yes} of ${asked} parts can be taken now${limit === null ? '' : ' and in time'}`,
    ...(times.length ? [`${secs(Math.min(...times))} at the fastest, ${secs(Math.max(...times))} at the slowest${limit === null ? '' : `; ${limit} s is asked`}`] : []),
    ...againInAll(supply),
    ...(yes < asked ? [reasons(places.filter(p => !isYes(p)))] : []),
    ...(wanted !== null && wanted > asked ? [`only ${asked} of ${wanted} go in`] : []),
    pictureWords(supply),
    ...restWords(supply),
    ...(wanted === null ? [] : ['where they lie is an example, not your tray']),
  ].join(' · ')
}
