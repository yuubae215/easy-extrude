/** WhyWords: what stops one part in the tray, and what would do (ADR-232). Pure. */
import { NO_PICTURE, STOPS } from '../context/WhyNot.js'
import { COVERED } from '../context/PartsInPicture.js'
import { NEXT_PART } from '../context/LyingPlaces.js'
import { IN_A_HEAP } from '../context/PartsOnFloor.js'
import { TAKEN } from '../context/SupplySurvey.js'
import { ASIDE } from '../robotics/pushAside.js'
import { legWords } from './CycleWords.js'
import { partWords } from './SupplyWords.js'
import { changesWords, checkShort, requirementShort } from './ManyTrialWords.js'
import { noMoveWords } from '../context/NoMoveWords.js'
import { panelNumber } from './PanelNumbers.js'

const round = (/** @type {number} */ n) => panelNumber(Math.round(n * 10) / 10)
const ways = (/** @type {number} */ n) => (n === 1 ? '1 way' : `${n} ways`)
const listed = (/** @type {string[]} */ names, last = 'and') => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} ${last} ${names.at(-1)}`)
const partsWords = (/** @type {number[]} */ others, last = 'and') => `${others.length > 1 && last === 'and' ? 'parts' : 'part'} ${listed(others.map(i => String(i + 1)), last)}`

/** What stops some of the ways. @param {import('../context/WhyNot.js').StopRow} row @param {'pick'|'put'|'way'} at */
function rowWords({ is, by, part, others, stuck }, at) {
  switch (is) {
    case STOPS.TOUCHES: return `${partWords(part)} touches ${by === NEXT_PART ? partsWords(others) : by}`
    case STOPS.FAR: return `${at === 'put' ? 'where it is put down, ' : ''}${noMoveWords(stuck)}`
    case STOPS.LINE: return noMoveWords(stuck)
    case STOPS.FULL: return `${by} stands where it is put down`
    default: throw new Error(`WhyWords: undeclared stop "${is}"`)
  }
}

const share = (/** @type {number} */ s) => `${Math.round(s * 100)} %`
/** What keeps it out of the picture. @param {import('../context/PartsInPicture.js').Unseen} unseen */
function unseenWords({ kind, by, other, part, has, needs }) {
  const what = other !== null ? partsWords([other]) : by === NEXT_PART ? 'another part' : by
  switch (kind) {
    case COVERED: return `Only ${share(has)} of it is to be seen${needs === null ? '' : `, and the camera needs ${share(needs)}`}: ${what ?? 'something'} is before it.`
    case 'out_of_view': return 'It is not whole in the picture: from that close the view is too small for it.'
    case 'faces_away': return 'It is turned away from the camera.'
    case 'too_few_pixels': return `It is imaged too small: ${has === null ? 'no' : round(has)} pixels, and ${round(needs)} are asked.`
    case 'depth_out_of_range': return 'It is nearer or farther than the camera can measure.'
    case 'hand_in_the_picture': return `${partWords(part)[0].toUpperCase()}${partWords(part).slice(1)} is before the camera.`
    case 'arm_does_not_get_there': return 'The arm does not reach where the camera would be over it.'
    case 'arm_touches': return `Where the camera would be over it, ${partWords(part)} touches ${what}.`
    case NO_PICTURE: return 'The picture itself cannot be taken: see “camera sees it”.'
    default: throw new Error(`WhyWords: undeclared reason not to be seen "${kind}"`)
  }
}

const hundredths = (/** @type {number} */ n) => panelNumber(Math.ceil(n * 100 - 1e-6) / 100)

const NO_WAY_IN = Object.freeze([[ASIDE.LANDS, 'it comes down on top of another part'], [ASIDE.SHIFTS, 'the part itself is moved'], [ASIDE.JAMS, 'another part has nowhere to go']])
/** What the hand would do to the others if it came in all the same (ADR-236). @param {import('../context/PartsOnFloor.js').AsideTold} aside @returns {string} */
function asideWords(aside) {
  if ('blockedBy' in aside) return `Whether the hand would push it aside is not told, for this is missing: ${aside.blockedBy.join(', ')}.`
  if ('is' in aside) return 'In a heap it is not worked out whether the hand would push the others aside.'
  const { best: { is, moved, lean }, ways: of } = aside, n = ways(of[is])
  const how = lean < 1 ? 'straight down' : `leaning ${Math.round(lean)}°`
  switch (is) {
    case ASIDE.CLEARS: return `It would touch nothing in ${n}, ${how}: only the distance the check asks to keep is missing.`
    case ASIDE.PUSHES: return `Allowed to touch, it would push ${listed(moved.map(m => `${partsWords([m.other])} ${round(m.far)} mm`))} aside in ${n}, ${how}, and the part stays where it is.`
    default: return `It cannot push its way in: ${NO_WAY_IN.filter(([no]) => of[no] > 0).sort((a, b) => of[b[0]] - of[a[0]]).map(([no, words]) => `in ${ways(of[no])} ${words}`).join(', ')}.`
  }
}

/** The two numbers. @param {import('../context/WhyNot.js').Short} short */
function shortWords(short) {
  const { kind, has, needs } = short
  switch (kind) {
    case 'force': return `${short.cup ? 'The cup sucks' : 'The fingers press'} with ${round(has)} N. ${legWords(short.phase)} needs ${round(needs)} N${short.peels ? ' for the edge of the cup to stay on' : ''}${short.safety > 1 ? `, ${round(short.safety)} times what just keeps it` : ''}: ${round(needs - has)} N more.`
    case 'time': return `One cycle takes ${panelNumber(Math.round(has * 100) / 100)} s and ${round(needs)} s is asked: ${panelNumber(Math.max(0.01, Math.round((has - needs) * 100) / 100))} s too long.${short.longest ? ` ${legWords(short.longest)} takes the longest.` : ''}`
    case 'turn': return `On the shortest way across a joint turns ${round(has)}°, and ${round(needs)}° is allowed.`
    case 'slides': return `The tray leans ${round(short.slope)}°, and it slides. The friction is ${panelNumber(has)}, and ${hundredths(needs)} would hold it: that is for up to ${round(Math.atan(has) * 180 / Math.PI)}°.`
    case 'topples': return `The tray leans ${round(has)}°, and it falls over: lying so it stands up to ${round(needs)}°.`
    default: throw new Error(`WhyWords: undeclared shortage "${kind}"`)
  }
}

/**
 * What stops it: a sentence, what the ways to hold it end in, and what follows from that.
 * @param {import('../context/WhyNot.js').Why} why
 * `seen`: what keeps it out of the picture, null = nothing does, or it is what `says` tells.
 * @returns {{says: string, seen: string|null, rows: {ways: number, words: string}[], also: string[]}}
 */
export function whyWords(why) {
  const { at, alone, rows, without, tooWide, opens, shared, way, short, gone, how, aside } = why, crowded = alone !== null && alone > 0, unseen = why.unseen && unseenWords(why.unseen), only = how === TAKEN.UNSEEN
  const says = only ? `The arm could take it, but the camera does not find it. ${unseen}` : short ? shortWords(short)
    : way ? `It can be taken hold of, but ${partWords(way.part)} touches ${way.by}. That is while: ${legWords(way.phase).toLowerCase()}.`
      : how === TAKEN.TURNS_OVER ? 'It can be taken hold of and put down, but every way across turns the shoulder, the elbow or the wrist over to its other side.'
      : how === TAKEN.NO_FIT ? 'The hand fits none of its sides.'
        : at === 'put' ? `${ways(why.ways)} to take it. None of them can put it down:`
          : crowded ? `${ways(why.ways)} to hold it were tried. ${alone} would do if it lay there alone. What stops those:`
            : `${ways(why.ways)} to hold it were tried. None would do, even if it lay there alone:`
  return {
    says, seen: only ? null : unseen, rows: rows.map(row => ({ ways: row.ways, words: rowWords(row, at) })),
    also: [
      ...(tooWide.length ? [`Not held across its ${listed(tooWide.map(round))} mm: the hand opens ${round(opens)} mm.`] : []),
      ...(shared ? [`${ways(shared.put)} would put it down right, and ${shared.put === 1 ? 'it does not take' : 'none of those takes'} it here.`] : []),
      ...(aside ? [asideWords(aside)] : []),
      ...without.map(w => `Without ${w.by}, ${w.ways} would do.`),
      ...(gone?.length ? [`Enough to take out first: ${partsWords(gone, 'or')}.`] : gone ? ['No single other part is in the way: more than one has to go first.'] : only && why.unseen.by === NEXT_PART ? ['With all the others gone it would be seen, but still not brought away.'] : crowded ? ['With all the others gone it would be held, but still not brought away.'] : []),
    ],
  }
}

/** The same in one line or two: the most frequent, and what follows. @param {import('../context/WhyNot.js').Why} why */
export function whyShort(why) {
  const { says, seen, rows, also } = whyWords(why), [most] = rows
  if (!most) return [says, ...also.slice(0, 1), ...(seen ? [seen] : [])].join(' ')
  const asked = rows.reduce((n, row) => n + row.ways, 0)
  return `${most.words[0].toUpperCase()}${most.words.slice(1)}${rows.length > 1 ? `, in ${most.ways} of ${ways(asked)}` : ''}. ${also.at(-1) ?? ''}${seen ? ` ${seen}` : ''}`.trim()
}

/**
 * A value that does it alone, as a button says it, and what comes with it.
 * @param {import('../context/WhyNot.js').Change} change @param {import('../controller/ManyTrialController.js').ManyBar} bar
 */
export function changeWords({ ref, value, how, no }, { values, knobs, requirements, checks }) {
  const names = no.map(id => { const r = requirements.find(x => x.ref === id), c = checks.find(x => x.ref === id); return r ? requirementShort(r).name : c ? checkShort(c) : id })
  return {
    press: changesWords({ changed: [ref], values: { [ref]: value } }, values, knobs)[0],
    but: [...(how === TAKEN.SLOW ? ['it is taken, but too slowly'] : []), ...(names.length ? [`then no: ${[...new Set(names)].join(', ')}`] : [])].join(' · '),
  }
}

/** Before the buttons. @param {import('../context/WhyNot.js').Change[]|null} changes */
export const changesTitle = (changes) => (changes === null ? 'Looking for a value that would do alone…' : changes.length ? 'One value alone would do. Press to try it:' : 'No value would do alone, at the places tried.')
