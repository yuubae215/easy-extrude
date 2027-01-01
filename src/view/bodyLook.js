/**
 * A look over a box (ADR-264): its shape, from its file, and which of the two is drawn. Each shape is fetched once, when the first box that
 * wears it is drawn, and its geometry is shared by all of them: nobody but this file may dispose it.
 */
import * as THREE from 'three'
import { lookFits } from '../domain/bodyLooks.js'
import { COLOR, hexNumber } from '../theme/tokens.js'

const JSON_CHUNK = 0x4e4f534a, READ = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }
const WIDE = { SCALAR: 1, VEC3: 3, VEC4: 4 }

/**
 * The one mesh of a `.glb` that `tools/looks/make.py` wrote: mm, z up, the box's floor middle at 0.
 * @param {ArrayBuffer} file
 * @returns {THREE.BufferGeometry}
 */
export function readLook(file) {
  const view = new DataView(file)
  if (file.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== JSON_CHUNK) throw new Error('not a .glb file')
  const head = view.getUint32(12, true), doc = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, head))), body = 20 + head + 8
  const { attributes, indices } = doc.meshes[0].primitives[0]
  const attribute = (/** @type {number} */ index) => {
    const { bufferView, componentType, count, type, normalized } = doc.accessors[index], { byteOffset, byteStride } = doc.bufferViews[bufferView]
    const Type = READ[componentType], wide = WIDE[type], step = byteStride ? byteStride / Type.BYTES_PER_ELEMENT : wide
    const all = new Type(file.slice(body + byteOffset, body + byteOffset + count * step * Type.BYTES_PER_ELEMENT))
    const packed = step === wide ? all : all.filter((_, i) => i % step < wide)   // without what fills each row up to four bytes
    return new THREE.BufferAttribute(packed, wide, normalized ?? false)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', attribute(attributes.POSITION))
  geometry.setAttribute('normal', attribute(attributes.NORMAL))
  geometry.setAttribute('color', attribute(attributes.COLOR_0))
  geometry.setIndex(attribute(indices))
  return geometry
}

const fetchLook = async (/** @type {string} */ name) => {
  // @ts-ignore Vite writes the address in, and only where it reads these very words
  const reply = await fetch(`${import.meta.env.BASE_URL}looks/${name}.glb`)
  if (!reply.ok) throw new Error(`HTTP ${reply.status}`)
  return reply.arrayBuffer()
}

/** @type {Map<string, {geometry: THREE.BufferGeometry|null, done: Promise<void>}>} */
const looks = new Map()

/** The shape, when it is here. @param {string} name @returns {THREE.BufferGeometry|null} */
export const lookNow = (name) => looks.get(name)?.geometry ?? null

/**
 * Have the shape brought. It never rejects: without it the box stays drawn as it is, and the next box that wears it asks again.
 * @param {string} name @param {(name: string) => Promise<ArrayBuffer>} [get]
 * @returns {Promise<void>}
 */
export function bringLook(name, get = fetchLook) {
  const known = looks.get(name)
  if (known) return known.done
  /** @type {{geometry: THREE.BufferGeometry|null, done: Promise<void>}} */
  const row = { geometry: null, done: Promise.resolve() }
  looks.set(name, row)
  row.done = get(name).then(file => { row.geometry = readLook(file) }).catch(e => {
    looks.delete(name)
    console.warn(`The look "${name}" did not come, so the box is drawn: ${e.message}`)
  })
  return row.done
}

/** How much of the box stays over a look (D2): enough to see what is judged, too little to hide what it is. */
export const JUDGED_OPACITY = 0.1

/**
 * One box and the look it wears. The box keeps its geometry, for every pick and snap reads it;
 * under a look only its material changes, to a faint one.
 */
export class WornLook {
  /** @param {THREE.Mesh<THREE.BufferGeometry, THREE.Material>} box @param {THREE.MeshStandardMaterial} material  the body's own: tint, hover, selection and violation reach the look through it */
  constructor(box, material) {
    this._box = box
    this._material = material
    /** @type {string|null} the look it is to wear; whether it is drawn is derived in `_draw` */
    this._name = null
    /** @type {THREE.Vector3[]|null} */
    this._corners = null
    /** @type {import('../domain/bodyLooks.js').Vec3|null} */
    this._inner = null
    /** @type {THREE.Mesh|null} a child of the box: it hides and leaves with it */
    this._mesh = null
    /** @type {THREE.MeshBasicMaterial|null} */
    this._faint = null
  }

  /** What is drawn now, null = the box. */
  get drawn() { return this._mesh ? this._name : null }

  /** @param {string|null} name */
  set(name) {
    this._name = name
    this._draw()
  }

  /** The box has these corners now (index bits as in `CuboidModel`: 1 = +x, 3 = +y, 4 = +z). @param {THREE.Vector3[]} corners @param {import('../domain/bodyLooks.js').Vec3|null} inner */
  sync(corners, inner) {
    this._corners = corners
    this._inner = inner
    if (this._name !== null) this._draw()
  }

  dispose() {
    this._name = null
    this._undress()
    this._faint?.dispose()
  }

  _draw() {
    const name = this._name, c = this._corners
    if (name === null || !c) return this._undress()
    const edges = [1, 3, 4].map(i => new THREE.Vector3().subVectors(c[i], c[0]))
    const [x, y, z] = edges.map(e => e.length())
    if (!lookFits(name, { x, y, z }, this._inner)) return this._undress()
    const shape = lookNow(name)
    if (!shape) {
      this._undress()
      void bringLook(name).then(() => { if (this._name === name && lookNow(name)) this._draw() })
      return
    }
    if (!this._mesh) this._dress()
    this._mesh.geometry = shape
    const floor = c[0].clone().addScaledVector(edges[0], 0.5).addScaledVector(edges[1], 0.5)
    const [ex, ey, ez] = edges.map(e => e.normalize())
    this._mesh.matrix.makeBasis(ex, ey, ez).setPosition(floor)
    this._mesh.matrixWorldNeedsUpdate = true
  }

  _dress() {
    this._mesh = new THREE.Mesh(undefined, this._material)
    this._mesh.raycast = () => {}   // what is pressed is the box
    this._mesh.matrixAutoUpdate = false
    this._box.add(this._mesh)
    this._faint ??= new THREE.MeshBasicMaterial({ color: hexNumber(COLOR.entityDefault), transparent: true, opacity: JUDGED_OPACITY, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    this._box.material = this._faint
    this._light(this._mesh, this._box, true)
  }

  _undress() {
    if (!this._mesh) return
    this._box.remove(this._mesh)   // its geometry is shared, and stays
    this._box.material = this._material
    this._light(this._box, this._mesh, false)
    this._mesh = null
  }

  /** The one that is drawn whole has the shadows; only a look has shades on its corners. */
  _light(whole, other, shades) {
    whole.castShadow = whole.receiveShadow = true
    other.castShadow = other.receiveShadow = false
    this._material.vertexColors = shades
    this._material.needsUpdate = true
  }
}
