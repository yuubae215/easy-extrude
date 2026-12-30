/**
 * stepFile — a decided layout as one STEP file a CAD program opens as an assembly of named
 * solids (ADR-246). No triangles: flat faces, cylinders, and the files other people drew.
 *
 * Each thing is a part of its own, drawn about its own origin and placed in the assembly.
 * Written in AP214, or AP242 when a file taken in is AP242. Lengths are mm.
 *
 * Pure: no THREE, no DOM, no I/O.
 * @module step/stepFile
 */
import { takenIn } from './stepOriginal.js'

/** @typedef {number[]} P3  x, y, z */
/** @typedef {{x: number, y: number, z: number, w: number}} Quat */
/**
 * A closed body with flat faces: corners, and faces as loops of corner numbers, seen from
 * outside anticlockwise. The first loop goes around the face; any other is a hole in it.
 * @typedef {{name: string, corners: P3[], faces: number[][][]}} FlatBody
 * @typedef {{name: string, center: P3, axis: P3, across: P3, radius: number, length: number}} Cylinder
 *   `axis` along it, `across` square to it, both of length 1
 * @typedef {{name: string, position: P3, rotation: Quat} & ({bodies: Array<FlatBody|Cylinder>} | {original: string})} StepThing
 *   where the thing stands, and what it is: bodies about its own origin, or a STEP file's text
 */

const sub = (/** @type {P3} */ a, /** @type {P3} */ b) => a.map((v, i) => v - b[i])
const cross = (/** @type {P3} */ a, /** @type {P3} */ b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (/** @type {P3} */ a) => { const l = Math.hypot(...a); return a.map(v => v / l) }
const along = (/** @type {P3} */ p, /** @type {P3} */ d, /** @type {number} */ by) => p.map((v, i) => v + d[i] * by)

/** The axes x and z of a frame turned by `q`. @param {Quat} q */
function axesXZ({ x, y, z, w }) {
  return { x: [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], z: [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)] }
}

/** A STEP real always has a point. */
function real(/** @type {number} */ n) {
  const s = String(+n.toFixed(9) || 0)
  return /[.e]/.test(s) ? s.replace(/^(-?\d+)e/, '$1.e').replace('e', 'E') : `${s}.`
}

/** Text in any script as a STEP string: `'` doubled, everything beyond ASCII by its number. */
export function stepText(/** @type {string} */ s) {
  return `'${s.replace(/[\r\n\t]+/g, ' ').replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[^\x20-\x7e]+/g, run =>
    `\\X2\\${[...Array(run.length).keys()].map(i => run.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('')}\\X0\\`)}'`
}

/** How far a corner may be off its face, mm. */
const FLAT = 1e-6

/** Faces whose corners do not lie in one plane, cut into triangles: a plane has to hold them all. */
function flat({ corners, faces }) {
  return faces.flatMap(loops => {
    const [q] = loops
    if (loops.length > 1 || q.length === 3) return [loops]
    const n = unit(cross(sub(corners[q[1]], corners[q[0]]), sub(corners[q[2]], corners[q[0]])))
    const off = Math.max(...q.map(i => Math.abs(sub(corners[i], corners[q[0]]).reduce((s, v, k) => s + v * n[k], 0))))
    return off <= FLAT ? [loops] : q.slice(2).map((_, i) => [[q[0], q[i + 1], q[i + 2]]])
  })
}

/**
 * @param {string} name       the assembly's
 * @param {StepThing[]} things
 * @param {string} [when]     ISO time for the header
 * @param {string[]} [notes]  what the header says is not in the file
 * @returns {{text: string, left: string[], notes: string[]}}  one char per byte; `left` = the
 *   things whose file names no part, which `notes` then says too
 */
export function stepFile(name, things, when = '', notes = []) {
  /** @type {string[]} */
  const lines = []
  let last = 0
  const e = (/** @type {string} */ body) => { lines.push(`#${++last}=${body};`); return `#${last}` }
  const point = (/** @type {P3} */ p) => e(`CARTESIAN_POINT('',(${p.map(real)}))`)
  const direction = (/** @type {P3} */ d) => e(`DIRECTION('',(${d.map(real)}))`)
  const placement = (/** @type {P3} */ p, /** @type {P3} */ z, /** @type {P3} */ x) => e(`AXIS2_PLACEMENT_3D('',${point(p)},${direction(z)},${direction(x)})`)
  const vertex = (/** @type {P3} */ p) => e(`VERTEX_POINT('',${point(p)})`)
  const line = (/** @type {P3} */ from, /** @type {P3} */ to) => e(`LINE('',${point(from)},${e(`VECTOR('',${direction(unit(sub(to, from)))},1.)`)})`)
  const oriented = (/** @type {string} */ edge, /** @type {boolean} */ forward) => e(`ORIENTED_EDGE('',*,*,${edge},${forward ? '.T.' : '.F.'})`)
  const bound = (/** @type {string[]} */ edges, outer = true) => e(`${outer ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',${e(`EDGE_LOOP('',(${edges}))`)},.T.)`)
  const solid = (/** @type {string} */ name, /** @type {string[]} */ faces) => e(`MANIFOLD_SOLID_BREP(${stepText(name)},${e(`CLOSED_SHELL('',(${faces}))`)})`)

  const flatBody = (/** @type {FlatBody} */ body) => {
    const { corners } = body
    const at = corners.map(vertex), edges = new Map()
    const edge = (/** @type {number} */ a, /** @type {number} */ b) => {
      const [i, j] = a < b ? [a, b] : [b, a], key = `${i},${j}`
      if (!edges.has(key)) edges.set(key, e(`EDGE_CURVE('',${at[i]},${at[j]},${line(corners[i], corners[j])},.T.)`))
      return oriented(edges.get(key), a < b)
    }
    return solid(body.name, flat(body).map(loops => {
      const [a, b, c] = loops[0].map(i => corners[i])
      const x = unit(sub(b, a)), n = unit(cross(x, sub(c, a)))
      const bounds = loops.map((loop, i) => bound(loop.map((v, k) => edge(v, loop[(k + 1) % loop.length])), i === 0))
      return e(`ADVANCED_FACE('',(${bounds}),${e(`PLANE('',${placement(a, n, x)})`)},.T.)`)
    }))
  }

  const cylinder = (/** @type {Cylinder} */ { name, center, axis, across, radius, length }) => {
    const ends = [along(center, axis, -length / 2), along(center, axis, length / 2)]
    const seamAt = ends.map(p => along(p, across, radius)), at = seamAt.map(vertex)
    const rings = ends.map((p, i) => e(`EDGE_CURVE('',${at[i]},${at[i]},${e(`CIRCLE('',${placement(p, axis, across)},${real(radius)})`)},.T.)`))
    const seam = e(`EDGE_CURVE('',${at[0]},${at[1]},${line(seamAt[0], seamAt[1])},.T.)`)
    const side = bound([oriented(rings[0], true), oriented(seam, true), oriented(rings[1], false), oriented(seam, false)])
    return solid(name, [
      e(`ADVANCED_FACE('',(${side}),${e(`CYLINDRICAL_SURFACE('',${placement(ends[0], axis, across)},${real(radius)})`)},.T.)`),
      e(`ADVANCED_FACE('',(${bound([oriented(rings[0], false)])}),${e(`PLANE('',${placement(ends[0], axis, across)})`)},.F.)`),
      e(`ADVANCED_FACE('',(${bound([oriented(rings[1], true)])}),${e(`PLANE('',${placement(ends[1], axis, across)})`)},.T.)`),
    ])
  }

  const application = e("APPLICATION_CONTEXT('core data for automotive mechanical design processes')")
  e(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${application})`)
  const productContext = e(`PRODUCT_CONTEXT('',${application},'mechanical')`)
  const definitionContext = e(`PRODUCT_DEFINITION_CONTEXT('part definition',${application},'design')`)
  const mm = e('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))')
  const radian = e('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))')
  const steradian = e('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())')
  const fine = e(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-6),${mm},'distance_accuracy_value','confusion accuracy')`)
  const context = e(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${fine}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${radian},${steradian}))REPRESENTATION_CONTEXT('',''))`)
  const originHere = () => placement([0, 0, 0], [0, 0, 1], [1, 0, 0])

  /** A part or an assembly: `representation` = its shape. @returns {{definition: string, representation: string}} */
  const product = (/** @type {string} */ name, /** @type {string} */ representation) => {
    const item = e(`PRODUCT(${stepText(name)},${stepText(name)},'',(${productContext}))`)
    e(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${item}))`)
    const definition = e(`PRODUCT_DEFINITION('design','',${e(`PRODUCT_DEFINITION_FORMATION('','',${item})`)},${definitionContext})`)
    e(`SHAPE_DEFINITION_REPRESENTATION(${e(`PRODUCT_DEFINITION_SHAPE('','',${definition})`)},${representation})`)
    return { definition, representation }
  }

  let used = 0
  /** Hangs a child in a parent, its `origin` on the parent's placement `at`. */
  const hang = (parent, child, origin, at, /** @type {string} */ name) => {
    const use = e(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${++used}',${stepText(name)},'',${parent.definition},${child.definition},$)`)
    const how = e(`(REPRESENTATION_RELATIONSHIP('','',${child.representation},${parent.representation})` +
      `REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(${e(`ITEM_DEFINED_TRANSFORMATION('','',${origin},${at})`)})SHAPE_REPRESENTATION_RELATIONSHIP())`)
    e(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(${how},${e(`PRODUCT_DEFINITION_SHAPE('Placement','',${use})`)})`)
  }

  const schemas = new Set(), left = []
  /** One file used by several things is written once. @type {Map<string, import('./stepOriginal.js').Original|null>} */
  const files = new Map()
  const fileOf = (/** @type {string} */ text) => {
    if (!files.has(text)) {
      const file = takenIn(text, last)
      files.set(text, file)
      if (file) { lines.push(file.data); last = file.last; schemas.add(file.schema) }
    }
    return files.get(text)
  }

  const placed = []
  for (const thing of things) {
    const origin = originHere()
    let made
    if ('original' in thing) {
      // In between stands a part with the name the screen has; the file's own names stay below it.
      const file = fileOf(thing.original)
      if (!file) { left.push(thing.name); continue }
      made = product(thing.name, e(`SHAPE_REPRESENTATION('',(${origin}),${context})`))
      for (const top of file.tops) {
        hang(made, { definition: `#${top.definition}`, representation: `#${top.representation}` }, `#${top.origin}`, origin, thing.name)
      }
    } else {
      const bodies = thing.bodies.map(b => ('faces' in b ? flatBody(b) : cylinder(b)))
      made = product(thing.name, e(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${[origin, ...bodies]}),${context})`))
    }
    const { x, z } = axesXZ(thing.rotation)
    placed.push({ thing, made, origin, at: placement(thing.position, z, x) })
  }
  const whole = product(name, e(`SHAPE_REPRESENTATION('',(${[originHere(), ...placed.map(p => p.at)]}),${context})`))
  for (const { thing, made, origin, at } of placed) hang(whole, made, origin, at, thing.name)

  const ap242 = [...schemas].find(s => /AP242/i.test(s))
  const said = [...notes, ...left.map(n => `"${n}": its STEP file names no part`)]
  const text = ['ISO-10303-21;', 'HEADER;', `FILE_DESCRIPTION((${[name, ...said.map(s => `Left out: ${s}`)].map(s => stepText(s.slice(0, 200)))}),'2;1');`,
    `FILE_NAME(${stepText(name)},'${when.slice(0, 19)}',(''),(''),'easy-extrude','easy-extrude','');`,
    `FILE_SCHEMA((${ap242 ? `'${ap242}'` : "'AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'"}));`, 'ENDSEC;', 'DATA;', ...lines, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n')
  return { text, left, notes: said }
}
