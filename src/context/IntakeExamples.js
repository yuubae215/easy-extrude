/**
 * IntakeExamples — ready-made entries the guided intake offers at each step, so
 * a person starting from an empty project picks and corrects instead of naming
 * and inventing (Issue #480; the "選ぶだけ" stage ADR-063 decided on).
 *
 * The seed chips of ADR-058 do this only for a forked template: they read the
 * forked document, and an empty project has none. These do not depend on one.
 *
 * An example is a complete entry: every field its form requires is filled, under
 * the form's own submit predicate (`IntakeExamples.test.js`). Its numbers are
 * examples, and the screen says so; nothing is written until the person adds it.
 *
 * The KPI expressions are NOT copied here. A requirement names its KPI by
 * discipline and name, and `RoleKpiCatalog` supplies unit, expression and
 * operator (§1.1). Where that expression is closed-form, `allowed` is exactly
 * the range the compiler derives from the threshold — also tested, so the
 * number a person sees does not change under them on commit.
 *
 * Pure: no THREE, no DOM, no I/O (PHILOSOPHY #3).
 *
 * @module context/IntakeExamples
 */
import { ROLE_KPI_CATALOG, instantiateKpiExpr } from './RoleKpiCatalog.js'

/**
 * @typedef {object} IntakeExample
 * @property {string} id     stable key — also the entry's ref
 * @property {string} label  what it is, in the reader's words
 * @property {string} detail one line: what picking it fills in
 * @property {object} entry  the document entry the form starts from
 */

const ACTORS = Object.freeze([
  { ref: 'vision_engineer', label: 'Vision engineer', detail: 'Needs the camera to see the part well enough.', role: 'developer', discipline: 'vision' },
  { ref: 'robot_engineer', label: 'Robot engineer', detail: 'Needs the arm to move safely and fast enough.', role: 'developer', discipline: 'robot' },
  { ref: 'mech_engineer', label: 'Mechanical engineer', detail: 'Needs room to install and service the equipment.', role: 'developer', discipline: 'mech' },
  { ref: 'gripper_engineer', label: 'Gripper engineer', detail: 'Needs the gripper to clear what is around the part.', role: 'developer', discipline: 'eoat' },
  { ref: 'cell_operator', label: 'Cell operator', detail: 'Will use the finished cell every day (an end user).', role: 'maintainer', endUser: true },
])

const VARIABLES = Object.freeze([
  { ref: 'v_camera_distance', label: 'Camera distance', description: 'Distance from the camera to the part', unit: 'mm', domain: [100, 1000] },
  { ref: 'v_robot_base_x', label: 'Robot position', description: 'Robot base position along the cell depth', unit: 'mm', domain: [0, 3000] },
  { ref: 'v_gripper_gap', label: 'Gripper gap', description: 'Distance from the gripper centre to the nearest obstacle', unit: 'mm', domain: [0, 300] },
])

const REQUIREMENTS = Object.freeze([
  { ref: 'r_camera_detail', label: 'The camera sees enough detail', on: 'v_camera_distance', discipline: 'vision', kpi: 'resolution', value: 10, allowed: [100, 350] },
  { ref: 'r_wrist_margin', label: 'The wrist stays clear of its limit', on: 'v_camera_distance', discipline: 'robot', kpi: 'singularityMargin', value: 15, allowed: [380, 600] },
  { ref: 'r_cycle_time', label: 'One pick is fast enough', on: 'v_robot_base_x', discipline: 'robot', kpi: 'cycleTime', value: 8, allowed: [400, 1000] },
  { ref: 'r_install_room', label: 'There is room to install the robot', on: 'v_robot_base_x', discipline: 'mech', kpi: 'installClearance', value: 350, allowed: [600, 3000] },
  { ref: 'r_gripper_clear', label: 'The gripper does not touch anything', on: 'v_gripper_gap', discipline: 'eoat', kpi: 'tcpClearance', value: 5, allowed: [50, 300] },
])

function kpiAsset(discipline, name) {
  const asset = ROLE_KPI_CATALOG[discipline]?.find(k => k.name === name)
  if (!asset) throw new Error(`[IntakeExamples] no KPI "${name}" for "${discipline}" in RoleKpiCatalog`)
  return asset
}

/**
 * Who states it: the one actor of that discipline, else the only actor there is.
 * With several and no match, nobody is chosen — the form asks (PHILOSOPHY #31).
 */
function ownerFor(discipline, actors) {
  const match = actors.find(a => a.discipline === discipline)
  if (match) return match.ref
  return actors.length === 1 ? actors[0].ref : ''
}

const actorExample = ({ ref, label, detail, ...rest }) => ({ id: ref, label, detail, entry: { ref, ...rest } })

const variableExample = ({ ref, label, description, unit, domain }) => ({
  id: ref, label, detail: `${description}: ${domain[0]} to ${domain[1]} ${unit}.`,
  entry: { ref, unit, domain: [...domain], description },
})

function requirementExample(row, actors, variables) {
  const asset = kpiAsset(row.discipline, row.kpi)
  const variable = variables.find(v => v.ref === row.on)
  return {
    id: row.ref,
    label: row.label,
    detail: `${row.kpi} ${asset.suggestedOp} ${row.value} ${asset.unit}, so ${row.on} is ${row.allowed[0]} to ${row.allowed[1]} ${variable.unit}.`,
    entry: {
      ref: row.ref,
      by: ownerFor(row.discipline, actors),
      kpi: { name: asset.name, expr: instantiateKpiExpr(asset, row.on), unit: asset.unit },
      criterion: { op: asset.suggestedOp, value: row.value },
      constrains: [row.on],
      admissible: { interval: [...row.allowed], source: 'stated' },
      negotiability: 'must',
    },
  }
}

/** Per entry kind, the examples that make sense in this document. An undeclared kind throws. */
const EXAMPLES_BY_KIND = Object.freeze({
  actor:    () => ACTORS.map(actorExample),
  variable: () => VARIABLES.map(variableExample),
  // A requirement limits something being decided, so only those whose variable is in the file.
  requirement: ({ actors, variables }) => REQUIREMENTS
    .filter(r => variables.some(v => v.ref === r.on))
    .map(r => requirementExample(r, actors, variables)),
})

const KEY_OF_KIND = Object.freeze({ actor: 'actors', variable: 'variables', requirement: 'requirements' })

/**
 * The examples still to offer: those already in the document are left out.
 *
 * @param {'actor'|'variable'|'requirement'} kind
 * @param {{actors: object[], variables: object[], requirements: object[]}} doc
 * @returns {IntakeExample[]}
 * @throws {Error} undeclared kind
 */
export function intakeExamples(kind, doc) {
  const examples = EXAMPLES_BY_KIND[kind]
  if (!examples) throw new Error(`[IntakeExamples] no examples declared for entry kind "${kind}"`)
  const taken = new Set(doc[KEY_OF_KIND[kind]].map(e => e.ref))
  return examples(doc).filter(x => !taken.has(x.id))
}
