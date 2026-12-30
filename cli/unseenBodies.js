/**
 * What a requirements file shows beside its document (`onScreen`, ADR-243), as the checks
 * are told of it: the same reading the app makes of its live screen (`AppController`'s
 * `bodyOf`, ADR-197 D9), so a file is not judged free of a shape the app would name.
 */
import { routeOnScreen } from '../src/domain/traffic.js'
import { rotateVec3 } from '../src/domain/rotateVec3.js'
import { base64ToF32 } from '../src/service/SceneSerializer.js'

/** The corners of the box around an imported shape, where it stands. */
function boxCorners({ positions, offset, rotation }) {
  const p = base64ToF32(positions), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
  p.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], v); high[i % 3] = Math.max(high[i % 3], v) })
  if (p.length < 3) return []
  return [0, 1, 2, 3, 4, 5, 6, 7].map(n => {
    const at = { x: n & 4 ? high[0] : low[0], y: n & 2 ? high[1] : low[1], z: n & 1 ? high[2] : low[2] }
    const turned = rotation ? rotateVec3(at, rotation) : at
    return { x: turned.x + offset.x, y: turned.y + offset.y, z: turned.z + offset.z }
  })
}

/**
 * @param {import('../src/context/OnScreenPart.js').OnScreen|null} onScreen
 * @returns {Array<{name: string, writable: boolean, corners?: Array<{x:number,y:number,z:number}>, unsaid?: boolean}>}
 */
export function unseenBodies(onScreen) {
  return (onScreen?.objects ?? []).flatMap(o => {
    if (o.type === 'Solid') return [{ name: o.name, writable: true }]
    if (o.type === 'ImportedMesh') return [{ name: o.name, writable: false, corners: boxCorners(o) }]
    const route = o.type === 'AnnotatedLine' ? routeOnScreen(o) : null
    return route ? [route] : []
  })
}
