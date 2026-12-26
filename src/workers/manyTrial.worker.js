/** The worker around `ManyTrialSession` (ADR-215 D6): messages in, answers out. */
import { manyTrialSession } from '../context/ManyTrialSession.js'

const answer = manyTrialSession(reply => self.postMessage(reply))
self.onmessage = ({ data }) => {
  // A rejected promise does not reach the page's `error` listener on its own.
  answer(data).catch(e => setTimeout(() => { throw e }))
}
