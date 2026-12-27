/** CycleWords — what is said of a cycle while it plays (ADR-221). Pure. */
import { LEG } from '../robotics/cyclePath.js'
import { HELD_PART } from '../robotics/gripSurvey.js'
import { panelNumber } from './PanelNumbers.js'

/** Every leg has its words (原則 #31). */
const LEG_WORDS = Object.freeze({
  [LEG.PICTURE]: 'Taking the picture', [LEG.TO_PART]: 'Going to the part', [LEG.DOWN]: 'Straight in to the part', [LEG.TAKE]: 'Taking hold',
  [LEG.LIFT]: 'Lifting the part', [LEG.CARRY]: 'Carrying the part', [LEG.LOWER]: 'Setting the part down', [LEG.LET_GO]: 'Letting go',
  [LEG.LEAVE]: 'Straight out again', [LEG.BACK]: 'Going back',
})

/** @param {string} phase */
export function legWords(phase) {
  if (!LEG_WORDS[phase]) throw new Error(`CycleWords: undeclared leg "${phase}" — add it to LEG_WORDS`)
  return LEG_WORDS[phase]
}

/** `the held part touches “Tray” here, while carrying the part`. */
export const touchWords = ({ by, part, phase }) =>
  `The ${part === HELD_PART ? 'part in the hand' : part.replaceAll('_', ' ')} touches “${by}” here. ${legWords(phase)} is not clear.`

/** Whose pace it is, so that it is not taken for a robot's speed. */
export const paceWords = ({ at, seconds, paced }) =>
  `${at.toFixed(1)} of ${panelNumber(Number(seconds.toFixed(1)))} s · ${paced ? 'cycle time' : 'even pace'}, not robot speed`

/**
 * Why there is no cycle to play.
 * @param {{why: string, checks: string[]}} plan
 * @param {(ref: string) => string} nameOf  a check's short name
 */
export function noCycleWords({ why, checks }, nameOf) {
  switch (why) {
    case 'answers': return `No cycle yet: “${checks.map(nameOf).join('”, “')}” has to say yes first.`
    case 'no_straight': return 'No cycle yet: the check does not say how far the hand goes straight in and out.'
    case 'no_way': return 'No way to hold the part works at both places and comes straight out again.'
    case 'other_form': return 'Every way turns the shoulder, the elbow or the wrist over to its other side.'
    case 'too_far': return 'Every way turns a joint farther in one move than the check allows.'
    default: throw new Error(`CycleWords: undeclared reason "${why}"`)
  }
}
