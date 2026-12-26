/**
 * ManyTrialSession — answers one set of tried values after another (ADR-215 D6): first every
 * answer, then the range of each knob, then, when something says no, what to change. Asked for,
 * also one whole cycle with these values (ADR-221), between two steps of the rest.
 *
 * It runs in a worker (`workers/manyTrial.worker.js`), because a proposal can ask the arm a few
 * hundred times. New values stop the work on the old ones: between two steps it looks whether
 * it is still wanted. Without a browser it runs where it is called.
 *
 * Pure but for `post` and `pause`, which are handed in.
 */

import { questionsOf, rangeOf } from './ManyTrial.js'
import { proposalFrom } from './TrialProposal.js'

/** How long to work before looking for newer values (ms): under one long task. */
const SLICE = 25

/**
 * @typedef {{kind: 'open', doc: object, arms: Record<string, object>, waiting: string[], unseen: object[]}
 *   |{kind: 'sets', sets: {ref: string, values: import('./ManyTrial.js').Values}[]}
 *   |{kind: 'cycle', run: number, values: import('./ManyTrial.js').Values}
 *   |{kind: 'try', run: number, values: import('./ManyTrial.js').Values, moved: string|null}} Request
 * @typedef {{kind: 'answers', run: number, answers: [string, import('./ManyTrial.js').Answer][], open: string[]}
 *   |{kind: 'range', run: number, ref: string, ranges: {from: number, to: number}[]}
 *   |{kind: 'proposal', run: number, proposal: import('./TrialProposal.js').Found|import('./TrialProposal.js').None|null}
 *   |{kind: 'cycle', run: number, plan: import('./CycleTrial.js').CyclePlan}
 *   |{kind: 'count', ref: string, yes: number, asked: number}} Reply
 *   `count` — how many answers of a kept set say yes (ADR-218), of those a value can answer;
 *   `open` — what no value here answers; `proposal` null = nothing to propose, everything says yes
 */

/**
 * @param {(reply: Reply) => void} post
 * @param {() => Promise<void>} [pause]  lets newer requests in
 * @returns {(request: Request) => Promise<void>}
 */
export function manyTrialSession(post, pause = () => new Promise(done => setTimeout(done))) {
  /** @type {{asking: import('./ManyTrial.js').Questions, requirements: object[], open: Set<string>|null, uncounted: {ref: string, values: import('./ManyTrial.js').Values}[]}|null} */
  let subject = null
  let latest = 0

  /** Run a generator to its end, or give up (`undefined`) when newer values came. */
  async function finish(steps, run) {
    for (let from = performance.now(); ;) {
      const step = steps.next()
      if (step.done) return step.value
      if (performance.now() - from < SLICE) continue
      await pause()
      if (run !== latest) return undefined
      from = performance.now()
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

  async function attempt({ run, values, moved }) {
    latest = run
    await pause()   // a slider sends many: only the last one is worth answering
    if (run !== latest || !subject) return
    const { asking, requirements } = subject
    const answers = asking.answers(values)
    // What cannot be told with the first values lacks something else than a value.
    subject.open ??= new Set([...answers].filter(([, a]) => a.status === 'blocked').map(([id]) => id))
    const { open } = subject
    post({ kind: 'answers', run, answers: [...answers], open: [...open] })
    await count()
    if (run !== latest) return
    // The moved knob's own range is the one that did not change: the others first.
    for (const knob of asking.knobs.toSorted((a, b) => Number(a.ref === moved) - Number(b.ref === moved))) {
      const ranges = await finish(rangeOf(asking, values, knob, open), run)
      if (ranges === undefined) return
      post({ kind: 'range', run, ref: knob.ref, ranges })
    }
    const proposal = asking.refusals(values, open).length ? await finish(proposalFrom(asking, values, open, requirements), run) : null
    if (proposal !== undefined) post({ kind: 'proposal', run, proposal })
  }

  /** One cycle, for the values that were tried last: newer ones ask again. */
  async function cycle({ run, values }) {
    if (run !== latest || !subject) return
    const steps = subject.asking.cycle(values)
    const plan = steps && await finish(steps, run)
    if (plan) post({ kind: 'cycle', run, plan })
  }

  return async (request) => {
    if (request.kind === 'try') return attempt(request)
    if (request.kind === 'cycle') return cycle(request)
    if (request.kind === 'sets') { subject.uncounted = [...request.sets]; return count() }
    const { doc, arms, waiting, unseen } = request
    subject = { asking: questionsOf(doc, { armOf: id => arms[id], waiting, unseen }), requirements: doc.requirements ?? [], open: null, uncounted: [] }
  }
}
