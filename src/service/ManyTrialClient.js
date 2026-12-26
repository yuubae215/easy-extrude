/**
 * ManyTrialClient — the page's end of a `ManyTrialSession`: in a worker where one can be loaded,
 * else in place (node, the test lanes, and a page left open while a newer version was put on the
 * server: the worker file it names is gone by then).
 */
import { manyTrialSession } from '../context/ManyTrialSession.js'

/**
 * @param {(reply: import('../context/ManyTrialSession.js').Reply) => void} onReply
 * @param {(error: {message: string}) => void} onError
 * @param {() => void} [onInPlace]  the worker could not be loaded; the answers come from the page itself, slower
 * @returns {{send: (request: import('../context/ManyTrialSession.js').Request) => void, close: () => void}}
 */
export function openManyTrial(onReply, onError, onInPlace = () => {}) {
  let closed = false
  const inPlace = () => {
    const answer = manyTrialSession(reply => { if (!closed) onReply(reply) })
    return request => { answer(request).catch(e => { if (!closed) onError(e) }) }
  }
  if (typeof Worker === 'undefined') return { send: inPlace(), close: () => { closed = true } }

  const worker = new Worker(new URL('../workers/manyTrial.worker.js', import.meta.url), { type: 'module' })
  /** What was sent before the worker first answered: it is asked again in place when the worker never loads. */
  let unanswered = []
  let send = request => { unanswered?.push(request); worker.postMessage(request) }
  worker.onmessage = ({ data }) => { unanswered = null; onReply(data) }
  worker.onerror = event => {
    // A script that failed to load says only that: an event with no message. One that threw has a message.
    if (event.message || !unanswered) return onError({ message: event.message || 'the worker stopped' })
    const asked = unanswered
    unanswered = null
    send = inPlace()
    onInPlace()
    asked.forEach(request => send(request))
  }
  return { send: request => send(request), close: () => { closed = true; worker.terminate() } }
}
