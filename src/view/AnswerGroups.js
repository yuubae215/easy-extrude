/**
 * AnswerGroups — the answers of the bar that tries values together, by what they are about: the camera, the hand, the
 * arm, the cell. THE one place that says where an answer stands, so that a phone shows them all without sliding a row
 * sideways (asked for by the person who uses it, 2026-12-31). Inside a group an answer has a shorter name: the group
 * has said the rest. Pure.
 *
 * @module view/AnswerGroups
 */

/** In the order they are shown. `Cell` is for what is about more than one of the others, or about none. */
export const ANSWER_GROUPS = Object.freeze(['Camera', 'Hand', 'Arm', 'Cell'])

/** Every kind of check that can be asked has a row (原則 #31): its group, and its name there. */
const CHECK_ROW = Object.freeze({
  camera_sees:    ['Camera', 'sees it'],
  hand_fits:      ['Hand', 'opens enough'],
  stays_held:     ['Hand', 'stays in hand'],
  can_grip:       ['Arm', 'pick up'],
  can_place:      ['Arm', 'put down'],
  can_carry:      ['Arm', 'carry'],
  joints_keep_up: ['Arm', 'joints'],
  robot_reach:    ['Arm', 'reaches'],
  collision_free: ['Arm', 'no touch'],
  no_overlap:     ['Cell', 'no overlap'],
  reach_covers:   ['Cell', 'reach covers'],
  swept_volume:   ['Cell', 'swept volume'],
  gap_between:    ['Cell', 'gap'],
})

/** What a KPI is read from, by the picture it declares (`kpi.shows.picture`). */
const GROUP_OF_PICTURE = Object.freeze({ view_width: 'Camera', pixels_per_mm: 'Camera', finger_bend: 'Hand' })

const rowOf = (/** @type {string} */ kind) => {
  if (!CHECK_ROW[kind]) throw new Error(`AnswerGroups: undeclared check kind "${kind}" — add it to CHECK_ROW`)
  return CHECK_ROW[kind]
}

/** @param {{kind: string}} check */
export const checkNameInGroup = ({ kind }) => rowOf(kind)[1]

/**
 * @typedef {{ref: string, status: 'pass'|'fail'|'blocked', requirement?: any, kind?: string}} AnswerRow  a row of `ContextService.rowsOfMany()`: `requirement` or `kind`
 * @typedef {{name: string, answers: any[], yes: number, asked: number, status: 'pass'|'fail'|'blocked'}} AnswerGroup
 *   `asked` — how many a value here can answer, as in the title's count; `status` — `fail` where one says no, `blocked` where one cannot be told
 */

/**
 * The groups that hold something, in a fixed order, their answers in the order of the document: neither moves when an answer changes.
 * @param {{requirements: any[], checks: any[], open: string[]}} bar
 * @returns {AnswerGroup[]}
 */
export function answerGroups({ requirements, checks, open }) {
  /** A number that a check measures stands with that check; one nobody can place stands with the cell. */
  const ofRequirement = (/** @type {any} */ { kpi }) => {
    const measured = checks.find(c => c.ref === kpi?.measuredBy)
    return GROUP_OF_PICTURE[kpi?.shows?.picture] ?? (measured ? rowOf(measured.kind)[0] : 'Cell')
  }
  const all = [...requirements.map(r => ({ row: r, group: ofRequirement(r.requirement) })), ...checks.map(c => ({ row: c, group: rowOf(c.kind)[0] }))]
  return ANSWER_GROUPS.map(name => {
    const answers = all.filter(a => a.group === name).map(a => a.row), asked = answers.filter(a => !open.includes(a.ref))
    return {
      name, answers, asked: asked.length, yes: asked.filter(a => a.status === 'pass').length,
      status: /** @type {'pass'|'fail'|'blocked'} */ (answers.some(a => a.status === 'fail') ? 'fail' : answers.some(a => a.status !== 'pass') ? 'blocked' : 'pass'),
    }
  }).filter(g => g.answers.length > 0)
}
