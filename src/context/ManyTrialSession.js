/**
 * ManyTrialSession — answers one set of tried values after another (ADR-215 D6): first every
 * answer, then the range of each knob, then, when something says no, what to change. Asked for,
 * also one whole cycle with these values (ADR-221), or why one part of the tray cannot be taken (ADR-232), between two steps of the rest.
 *
 * It runs in a worker (`workers/manyTrial.worker.js`), because a proposal can ask the arm a few
 * hundred times. New values stop the work on the old ones: between two steps it looks whether
 * it is still wanted. Without a browser it runs where it is called.
 *
 * Pure but for `post` and `pause`, which are handed in.
 */

import { questionsOf, rangeOf } from './ManyTrial.js'
import { proposalFrom } from './TrialProposal.js'
import { plansFrom } from './PlanSearch.js'
import { whatWouldDo, whyNot } from './WhyNot.js'
import { surveyBox } from './BoxSurvey.js'
import { loadProofsOf } from './ProofFunctions.js'

/** How long to work on what to change (ms), the pauses not counted: in place, the page draws in them, and the same search would find less. There may be nothing to find, and all the combinations of eight values are a million and more. What is found took 12 s and more on a fast machine, so a phone needs the minute. */
export const SEARCH_FOR = 60_000

/** How long to look for plans in all (ms), the pauses not counted: about a minute on a fast machine, and what comes last is the least different. */
export const PLANS_FOR = 180_000

/** How long to work before looking for newer values (ms): under one long task. */
const SLICE = 25

/**
 * @typedef {{kind: 'open', doc: object, arms: Record<string, object>, waiting: string[], unseen: object[]}
 *   |{kind: 'sets', sets: {ref: string, values: import('./ManyTrial.js').Values}[]}
 *   |{kind: 'cycle', run: number, values: import('./ManyTrial.js').Values, place: number|null}
 *   |{kind: 'why', run: number, values: import('./ManyTrial.js').Values, place: number|null}
 *   |{kind: 'empty', run: number, values: import('./ManyTrial.js').Values, gone: number[]}
 *   |{kind: 'now', values: import('./ManyTrial.js').Values}
 *   |{kind: 'fix', fixed: string[]}
 *   |{kind: 'box', run: number, values: import('./ManyTrial.js').Values, sides: string[]}
 *   |{kind: 'plans', run: number, values: import('./ManyTrial.js').Values, moved: string|null, fixed: string[], ways?: string[], proposed?: import('./ManyTrial.js').Values|null, first?: import('./PlanSearch.js').Plan|null}
 *   |{kind: 'try', run: number, values: import('./ManyTrial.js').Values, moved: string|null}} Request
 * @typedef {{kind: 'answers', run: number, answers: [string, import('./ManyTrial.js').Answer][], open: string[]}
 *   |{kind: 'range', run: number, ref: string, ranges: {from: number, to: number}[]}
 *   |{kind: 'proposal', run: number, proposal: import('./TrialProposal.js').Found|import('./TrialProposal.js').None|null}
 *   |{kind: 'cycle', run: number, plan: import('./CycleTrial.js').CyclePlan}
 *   |{kind: 'next', run: number, gone: number[], plan: import('./CycleTrial.js').CyclePlan|import('./SupplySurvey.js').EmptiedPlan}
 *   |{kind: 'supply', run: number, supply: import('./SupplySurvey.js').Supply|{blockedBy: string[]}}
 *   |{kind: 'why', run: number, place: number, why: import('./WhyNot.js').Why, changes: import('./WhyNot.js').Change[]|null}
 *   |{kind: 'now', told: {numbers: Record<string, number>, seconds: number[], holds: number[]}}
 *   |{kind: 'box', run: number, places: import('./BoxSurvey.js').Place[], done: boolean}
 *   |{kind: 'plan', run: number, plan: import('./PlanSearch.js').Plan}
 *   |{kind: 'plans', run: number, stopped: boolean}
 *   |{kind: 'count', ref: string, yes: number, asked: number}} Reply
 *   `plan` — one that every answer says yes to (ADR-273), told as it is found; `plans` — no more come, `stopped` because the time was up;
 *   `box` — the places of a drawn box (ADR-270) as they are answered, a few at a time; asked with no `sides`, the asking ends;
 *   `now` — what can be worked out with the decided values alone, for an outcome (ADR-254);
 *   `supply` — the part at every place it may lie at (ADR-229), told only where somebody has said how the parts lie; `place` — the one of them a cycle is asked for, null = the one that is drawn;
 *   `next` — the part to take after those `gone`, from the top (ADR-229);
 *   `why` — what stops that part, told twice: first with `changes` null, then with what would do; asked for no part (`place` null), the asking ends;
 *   `count` — how many answers of a kept set say yes (ADR-218), of those a value can answer;
 *   `open` — what no value here answers; `proposal` null = nothing to propose, everything says yes
 */

/**
 * @param {(reply: Reply) => void} post
 * @param {() => Promise<void>} [pause]  lets newer requests in
 * @param {number} [searchFor]  ms
 * @returns {(request: Request) => Promise<void>}
 */
export function manyTrialSession(post, pause = () => new Promise(done => setTimeout(done)), searchFor = SEARCH_FOR) {
  /** @type {{asking: import('./ManyTrial.js').Questions, requirements: object[], open: Set<string>|null, sets: {ref: string, values: import('./ManyTrial.js').Values}[], uncounted: {ref: string, values: import('./ManyTrial.js').Values}[]}|null} */
  let subject = null
  let latest = 0
  /** What was answered last, to be answered again once a tool has come. @type {{run: number, values: import('./ManyTrial.js').Values, moved: string|null}|null} */
  let tried = null
  /** The tools the document's checks need; null = none is waited for. @type {Promise<unknown>|null} */
  let loaded = null
  /** The values nothing proposed may move. @type {string[]} */
  let fixed = []
  /** The values whose proposal is wanted, once the answers and the ranges are told. @type {{run: number, values: import('./ManyTrial.js').Values, moved: string|null, of: NonNullable<typeof subject>}|null} */
  let proposing = null
  /** What has been worked in `finish` (ms), and since when it works now. */
  let worked = 0, since = 0
  const workedSoFar = () => worked + performance.now() - since
  /** The last asking why, whose answer is still wanted. */
  let whyAsked = null

  /** Run a generator to its end, or give up (`undefined`) when newer values came or it is wanted no more. */
  async function finish(steps, run, wanted = () => true) {
    for (;;) {
      since = performance.now()
      do {
        const step = steps.next()
        if (step.done) return step.value
      } while (performance.now() - since < SLICE)
      worked += performance.now() - since
      await pause()
      if (run !== latest || !wanted()) return undefined
    }
  }

  /** The kept sets, one between two looks for newer values. Once the first answers told what no value can answer. */
  async function count() {
    while (subject?.open && subject.uncounted.length) {
      const { asking, open, uncounted } = subject, { ref, values } = uncounted.shift()
      const told = [...asking.answers(values)].filter(([id]) => !open.has(id))
      post({ kind: 'count', ref, yes: told.filter(([, a]) => a.status === 'pass').length, asked: told.length })
      await pause()
    }
  }

  async function attempt(request) {
    const { run, values, moved } = request
    latest = run
    proposing = null
    await pause()   // a slider sends many: only the last one is worth answering
    if (run !== latest || !subject) return
    tried = request
    const of = subject, { asking } = of, wanted = () => subject === of
    const answers = asking.answers(values)
    // What cannot be told with the first values lacks something else than a value, unless it waits for another answer to be yes.
    subject.open ??= new Set([...answers].filter(([, a]) => a.status === 'blocked' && !a.waitsForYes).map(([id]) => id))
    const { open } = subject
    post({ kind: 'answers', run, answers: asking.toShow(values, answers), open: [...open] })
    await count()
    if (run !== latest || !wanted()) return
    const survey = asking.supply(values), supply = survey && await finish(survey, run, wanted)
    if (supply === undefined) return
    if (supply) post({ kind: 'supply', run, supply })
    // The moved knob's own range is the one that did not change: the others first.
    for (const knob of asking.knobs.toSorted((a, b) => Number(a.ref === moved) - Number(b.ref === moved))) {
      const ranges = await finish(rangeOf(asking, values, knob, open), run, wanted)
      if (ranges === undefined) return
      post({ kind: 'range', run, ref: knob.ref, ranges })
    }
    await propose({ run, values, moved, of })
  }

  /** The questions, with only the values that may move. */
  const loose = asking => ({ ...asking, knobs: asking.knobs.filter(k => !fixed.includes(k.ref)) })

  /** What to change so that all say yes; begun anew when a value is fixed or let go meanwhile. */
  async function propose(wanted) {
    proposing = wanted
    const { run, values, moved, of: { asking, open, requirements } } = wanted
    worked = 0
    const search = () => proposalFrom(loose(asking), values, open, requirements, fixed.includes(moved) ? null : moved, () => workedSoFar() < searchFor)
    const proposal = asking.refusals(values, open).length ? await finish(search(), run, () => proposing === wanted) : null
    if (proposal !== undefined) post({ kind: 'proposal', run, proposal })
  }

  /** One cycle, for the values that were tried last: newer ones ask again. */
  async function cycle({ run, values, place = null }) {
    if (run !== latest || !subject) return
    const steps = place === null ? subject.asking.cycle(values) : null
    const plan = place === null ? steps && await finish(steps, run) : subject.asking.planAt(values, place)
    if (plan) post({ kind: 'cycle', run, plan })
  }

  /** The next part while the tray is emptied. */
  async function empty({ run, values, gone }) {
    if (run !== latest || !subject) return
    const steps = subject.asking.nextFromTop(values, gone), plan = steps && await finish(steps, run)
    if (plan) post({ kind: 'next', run, gone, plan })
  }

  /** What stops one part, and then which value alone would do. */
  async function why(request) {
    whyAsked = request
    const { run, values, place } = request
    if (run !== latest || !subject || place === null) return
    const { asking, open } = subject, wanted = () => whyAsked === request, asked = asking.supplyOf(values)
    const told = asked && await finish(whyNot(asked, place), run, wanted)
    if (!told) return
    post({ kind: 'why', run, place, why: told, changes: null })
    const changes = await finish(whatWouldDo(loose(asking), open ?? new Set(), values, place), run, wanted)
    if (changes) post({ kind: 'why', run, place, why: told, changes })
  }

  /** The run of the last box asked about. */
  let boxRun = null
  /** The places of a drawn box, told as they come. It does not wait for the tried values, nor they for it: the page asks in a session of its own. */
  async function box({ run, values, sides }) {
    boxRun = run
    await pause()
    if (boxRun !== run || !subject || sides.length === 0) return
    const { asking } = subject, knobs = sides.map(ref => asking.knobs.find(k => k.ref === ref))
    if (knobs.some(k => !k)) return
    const open = new Set([...asking.answers(values)].filter(([, a]) => a.status === 'blocked' && !a.waitsForYes).map(([id]) => id)), steps = surveyBox(asking, values, knobs, open)
    for (let done = false; !done;) {
      const places = [], from = performance.now()
      do {
        const step = steps.next()
        if (step.done) done = true
        else places.push(/** @type {import('./BoxSurvey.js').Place} */ (step.value))
      } while (!done && performance.now() - from < SLICE)
      post({ kind: 'box', run, places, done })
      await pause()
      if (boxRun !== run) return
    }
  }

  /** The plans from these values on, each told as it is found. As for a box, the page asks in a session of its own: the plans found stay while one of them is tried. */
  async function plans({ run, values, moved, fixed: still, ways = undefined, proposed = null, first = null }) {
    await loaded   // a check whose tool is not there yet would be left out of "every answer"
    if (!subject) return
    const { asking, requirements } = subject, open = new Set([...asking.answers(values)].filter(([, a]) => a.status === 'blocked' && !a.waitsForYes).map(([id]) => id))
    let spent = 0, from = performance.now(), found = first !== null
    const now = () => spent + performance.now() - from
    for (const plan of plansFrom(asking, values, open, requirements, { fixed: still, stay: moved, ways, proposed, first, goOn: () => now() < searchFor })) {
      if (plan) { found = true; post({ kind: 'plan', run, plan }) }
      if (performance.now() - from < SLICE) continue
      spent = now()
      if (spent > PLANS_FOR) return post({ kind: 'plans', run, stopped: true })
      await pause()
      from = performance.now()
    }
    post({ kind: 'plans', run, stopped: !found && now() >= searchFor })
  }

  return async (request) => {
    if (request.kind === 'box') return box(request)
    if (request.kind === 'plans') return plans(request)
    if (request.kind === 'why') return why(request)
    if (request.kind === 'fix') {
      fixed = request.fixed
      return proposing?.run === latest ? propose({ ...proposing }) : undefined
    }
    if (request.kind === 'empty') return empty(request)
    if (request.kind === 'try') return attempt(request)
    if (request.kind === 'cycle') return cycle(request)
    if (request.kind === 'sets') { subject.sets = request.sets; subject.uncounted = [...request.sets]; return count() }
    if (request.kind === 'now') return post({ kind: 'now', told: subject.asking.now(request.values) })
    return open(request)
  }

  /** The document's questions. Where one needs a tool that is still to be loaded, the others are answered meanwhile, and then all of them once more. */
  async function open({ doc, arms, waiting, unseen }) {
    const about = (/** @type {{ref: string, values: import('./ManyTrial.js').Values}[]} */ sets) =>
      ({ asking: questionsOf(doc, { armOf: id => arms[id], waiting, unseen }), requirements: doc.requirements ?? [], open: null, sets, uncounted: [...sets] })
    const before = subject = about([])
    tried = null
    const loading = loaded = loadProofsOf(doc)
    if (!loading) return
    await loading
    if (subject !== before) return
    subject = about(before.sets)
    if (tried?.run === latest) await attempt(tried)   // newer values that wait are answered with the tool anyway
  }
}
