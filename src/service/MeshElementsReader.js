/**
 * MeshElementsReader — has the corners, edges and faces of a big imported shape read by
 * a worker as soon as it is in the scene (#624).
 *
 * The first measurement needs them, and reading them there held the screen for seconds.
 * A measurement that is only begun waits for the worker and says so (`elementsOnTheWay`):
 * the biggest shapes take it longer than a person takes to press Measure. A saved one, which
 * cannot be drawn without them, reads them on the spot, and then the worker's answer is dropped.
 */
import MeshElementsWorker from '../workers/meshElements.worker.js?worker'
import { ImportedMesh } from '../domain/ImportedMesh.js'
import { revivedElements } from '../domain/meshElements.js'

/** Below this the reading takes less than a few frames. */
const WORTH_A_WORKER = 20000

/** @param {object} entity  one that has just been added to the scene */
export function readElementsAside(entity) {
  const mesh = entity instanceof ImportedMesh ? entity.unreadMesh : null
  if (!mesh || mesh.indices.length / 3 < WORTH_A_WORKER) return
  const worker = new MeshElementsWorker()
  worker.onmessage = ({ data }) => { worker.terminate(); entity.adoptElements(mesh, revivedElements(data)) }
  worker.onerror = () => { worker.terminate(); entity.elementsOnTheWay = false }   // read on the spot when asked for
  entity.elementsOnTheWay = true
  worker.postMessage({ positions: mesh.positions, indices: mesh.indices })
}
