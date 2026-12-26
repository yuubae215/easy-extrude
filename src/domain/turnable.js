/**
 * Bodies that Rotate turns through one pose: `_position`, `orientation` and
 * `localCorners`, written by `rotate()` and `restorePose()`. A CoordinateFrame turns
 * too, but in its parent's frame, so it is not one of these.
 */
import { Solid } from './Solid.js'
import { ImportedMesh } from './ImportedMesh.js'

/** @param {unknown} obj @returns {obj is Solid | ImportedMesh} */
export const isTurnable = (obj) => obj instanceof Solid || obj instanceof ImportedMesh
