/**
 * step.worker — reads one STEP file off the main thread, then is thrown away (ADR-217).
 *
 * Reading blocks this thread until it is done and reports no progress, so stopping it
 * means ending the worker; that also gives back the memory it took.
 *
 * In:  the file's `ArrayBuffer` (transferred)
 * Out: `{ready: true}` once the library runs, then the answer of `readStep`
 */
import occtimportjs from 'occt-import-js'
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url'
import { readStep, STEP_FAILURE } from '../domain/stepImport.js'

self.onmessage = async ({ data }) => {
  let occt
  try {
    // The library prints its own statistics; nobody reads them.
    occt = await occtimportjs({ locateFile: () => wasmUrl, print: () => {}, printErr: () => {} })
  } catch {
    self.postMessage({ failure: STEP_FAILURE.READER })
    return
  }
  self.postMessage({ ready: true })
  const answer = readStep(occt, new Uint8Array(data))
  const { positions, normals, indices } = answer.mesh ?? {}
  self.postMessage(answer, [positions, normals, indices].filter(Boolean).map(a => a.buffer))
}
