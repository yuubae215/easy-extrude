/**
 * ManyTrialClient — the page's end of a `ManyTrialSession`: in a worker where there is one,
 * else in place (node, the test lanes).
 */
import { manyTrialSession } from '../context/ManyTrialSession.js'

/**
 * @param {(reply: import('../context/ManyTrialSession.js').Reply) => void} onReply
 * @param {(error: {message: string}) => void} onError
 * @returns {{send: (request: import('../context/ManyTrialSession.js').Request) => void, close: () => void}}
 */
export function openManyTrial(onReply, onError) {
  if (typeof Worker === 'undefined') {
    let closed = false
    const answer = manyTrialSession(reply => { if (!closed) onReply(reply) })
    return { send: request => { answer(request).catch(onError) }, close: () => { closed = true } }
  }
  const worker = new Worker(new URL('../workers/manyTrial.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }) => onReply(data)
  worker.onerror = onError
  return { send: request => worker.postMessage(request), close: () => worker.terminate() }
}
