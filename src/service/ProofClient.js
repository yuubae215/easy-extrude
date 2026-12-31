/**
 * ProofClient — the page's end of the added proof functions (ADR-259), which run in a worker of
 * their own: one that hangs or falls over takes nothing with it. The worker is made by the first
 * question, for the tool in it is large. Without workers (node, the test lanes) it is asked in place.
 */

/** How long an answer is waited for, ms: the tool has to come down a slow line first. */
export const PATIENCE = 30_000

/**
 * @param {{createWorker?: () => Worker, patience?: number}} [o]
 * @returns {{ask: (question: object) => Promise<any>, close: () => void}}
 *   `ask` — what the function sent, unread; rejects with words for a person when nothing came. After `close` it is never settled
 */
export function openProof({ createWorker = defaultWorker, patience = PATIENCE } = {}) {
  /** @type {Worker|null} */
  let worker = null
  let asked = 0
  /** @type {Map<number, {resolve: (reply: any) => void, reject: (e: Error) => void, timer: any}>} */
  const waiting = new Map()

  const settle = (id, how) => {
    const one = waiting.get(id)
    if (!one) return
    clearTimeout(one.timer)
    waiting.delete(id)
    how(one)
  }
  /** Whoever still waits is told why, and the next question makes a new worker. */
  const giveUp = (/** @type {string} */ words) => {
    worker?.terminate()
    worker = null
    for (const id of [...waiting.keys()]) settle(id, one => one.reject(new Error(words)))
  }
  const start = () => {
    const made = createWorker()
    if (!made) return null
    made.onmessage = ({ data: { id, reply, failed } }) => settle(id, one => (failed === undefined ? one.resolve(reply) : one.reject(new Error(`the tool stopped: ${failed}`))))
    // A script that failed to load says only that: an event with no message.
    made.onerror = event => giveUp(event.message ? `the tool stopped: ${event.message}` : 'the tool could not be loaded')
    return made
  }

  return {
    ask: question => new Promise((resolve, reject) => {
      const id = ++asked
      waiting.set(id, { resolve, reject, timer: setTimeout(() => giveUp(`the tool did not answer within ${Math.round(patience / 1000)} s`), patience) })
      worker ??= start()
      if (worker) worker.postMessage({ id, question })
      else import('@easy-extrude/proof-rapier').then(({ load }) => load()).then(answer => answer(question)).then(reply => settle(id, one => one.resolve(reply)), e => settle(id, one => one.reject(new Error(`the tool stopped: ${e.message}`))))
    }),
    close: () => {
      for (const { timer } of waiting.values()) clearTimeout(timer)
      waiting.clear()
      worker?.terminate()
      worker = null
    },
  }
}

const defaultWorker = () => (typeof Worker === 'undefined' ? null : new Worker(new URL('../workers/proof.worker.js', import.meta.url), { type: 'module' }))
