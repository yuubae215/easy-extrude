/**
 * meshElements.worker — reads the corners, edges and faces of one big shape aside (#624).
 * In: `{positions, indices}` (copied). Out: what `meshElements` returns, as plain `{x, y, z}` data.
 */
import { meshElements } from '../domain/meshElements.js'

self.onmessage = ({ data }) => self.postMessage(meshElements(data.positions, data.indices))
