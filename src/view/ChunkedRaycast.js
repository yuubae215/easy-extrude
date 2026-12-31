/**
 * ChunkedRaycast — a ray through a big imported shape without asking every triangle (#624).
 *
 * three.js tests all of them for each ray, and a pointer that measures sends a dozen
 * rays a frame. A reader writes a shape face by face, so triangles that follow each
 * other lie near each other: a box around every `CHUNK` of them lets a ray skip almost
 * all, and costs one pass to make. The answer is three.js's own, triangle numbers included.
 */
import { Box3, Matrix4, Mesh, Ray, Vector3 } from 'three'

/** Triangles in one box. */
export const CHUNK = 256

/** @param {import('three').BufferGeometry} geometry @returns {Box3[]} */
export function chunkBoxes(geometry) {
  const { array } = geometry.attributes.position, index = geometry.index?.array ?? null
  const corners = index ? index.length : array.length / 3
  const boxes = []
  for (let from = 0; from < corners; from += CHUNK * 3) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    for (let i = from, to = Math.min(from + CHUNK * 3, corners); i < to; i++) {
      const at = (index ? index[i] : i) * 3, x = array[at], y = array[at + 1], z = array[at + 2]
      if (x < x0) x0 = x; if (x > x1) x1 = x
      if (y < y0) y0 = y; if (y > y1) y1 = y
      if (z < z0) z0 = z; if (z > z1) z1 = z
    }
    boxes.push(new Box3(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1)))
  }
  return boxes
}

const inverse = new Matrix4(), ray = new Ray()

/**
 * `Mesh.raycast`, asked only for the runs of triangles whose boxes the ray enters.
 * @param {Mesh} mesh
 * @param {Box3[]} boxes  of `chunkBoxes`, for the geometry the mesh has now
 * @param {import('three').Raycaster} raycaster
 * @param {import('three').Intersection[]} found
 */
export function raycastInChunks(mesh, boxes, raycaster, found) {
  const { geometry } = mesh, { start, count } = geometry.drawRange
  ray.copy(raycaster.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert())
  for (let i = 0; i < boxes.length; i++) {
    if (!ray.intersectsBox(boxes[i])) continue
    const first = i
    while (i + 1 < boxes.length && ray.intersectsBox(boxes[i + 1])) i++
    geometry.setDrawRange(first * CHUNK * 3, (i + 1 - first) * CHUNK * 3)
    Mesh.prototype.raycast.call(mesh, raycaster, found)
  }
  geometry.setDrawRange(start, count)
}
