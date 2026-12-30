/**
 * StepReader — hands a STEP file to a worker of its own and waits for the answer (ADR-217).
 *
 * The worker, and the 7.6 MB library in it, are fetched on the first call and not before.
 */
import StepWorker from '../workers/step.worker.js?worker'
import { STEP_FAILURE } from '../domain/stepImport.js'

/**
 * @param {ArrayBuffer} buffer  transferred; empty afterwards
 * @returns {{answer: Promise<ReturnType<typeof import('../domain/stepImport.js').readStep> & {file?: string}>, stop: () => void}}
 *   `answer` never rejects, and never settles once stopped
 */
export function readStepFile(buffer) {
  const worker = new StepWorker()
  const answer = new Promise(resolve => {
    let ready = false
    const finish = (value) => { worker.terminate(); resolve(value) }
    worker.onmessage = ({ data }) => { if (data.ready) ready = true; else finish(data) }
    // The browser ends a worker that takes too much memory; one that never ran could not be fetched.
    worker.onerror = () => finish({ failure: ready ? STEP_FAILURE.MEMORY : STEP_FAILURE.READER })
    worker.postMessage(buffer, [buffer])
  })
  return { answer, stop: () => worker.terminate() }
}
