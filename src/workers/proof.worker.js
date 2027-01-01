/** The worker around the added proof functions (ADR-259): a question in, what the function says out. Loaded by the first press, with the tool in it. */
import { load } from '@easy-extrude/proof-rapier'

self.onmessage = async ({ data: { id, question } }) => {
  try {
    self.postMessage({ id, reply: (await load())(question) })
  } catch (e) {
    self.postMessage({ id, failed: String(e?.message ?? e) })
  }
}
