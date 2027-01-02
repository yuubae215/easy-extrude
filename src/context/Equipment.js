/**
 * Equipment: the list of arms, hands and cameras, and what a project takes from it (ADR-258).
 *
 * A row of the list is one model at one version. A row is never changed: a number that was wrong is
 * put right in the next version, which says why. A project names the row it took (`entity.equipment`)
 * and keeps the numbers itself, so nothing agreed in it moves when the list does: a newer version
 * is told, compared line by line, and taken by somebody or left.
 *
 * The values of a row are written as a layout entity writes them (`hand.maxOpening`), in the same units.
 *
 * Pure: new documents and lists, sharing what did not change. The clock is the caller's.
 *
 * @typedef {'arm'|'hand'|'camera'} EquipmentKind
 * @typedef {{kind: EquipmentKind, model: string, rev: number, on: string, basis: 'measured'|'asserted'|'assumed', from: string, url?: string, why?: string, note?: string, values: Record<string, any>}} EquipmentRow
 *   `on`: the day; `basis`: how the numbers are known, in the words of a fact's `status`; `from`: the data sheet, or who measured; `why`: what this version puts right
 * @typedef {import('../types/context-doc').HydratedEntity} Entity
 */
import { CAMERA_DEVICE_PRESETS, HAND_DEVICE_PRESETS_BY_KIND } from './DevicePresets.js'
import { GRIPPER_KIND } from './GraspDeclarationCatalog.js'
import { factPathsIn, markerOf, navigate, valuesForChecks } from './LayoutReferences.js'
import { DRIVE, HAND_BODY_KIND, HAND_LOOK, HAND_STATE, JAW_DRIVES, handMountGap, resolveHand } from '../domain/robotHand.js'
import { isRobotBaseFrame, isRobotTcpFrame } from '../domain/robotFrames.js'
import { robotHolding } from '../domain/armMounting.js'
import { ROBOT_MODELS, isRobotModelId } from '../domain/robotModel.js'
import { CAMERA_STATE, cameraDeclarationOf, cameraSensingOf } from '../domain/visionCamera.js'

/** @type {Readonly<Record<string, EquipmentKind>>} */
export const EQUIPMENT_KIND = Object.freeze({ ARM: 'arm', HAND: 'hand', CAMERA: 'camera' })
export const EQUIPMENT_FILE_VERSION = 'equipment/1'
/** How the numbers are known. @type {readonly EquipmentRow['basis'][]} */
export const EQUIPMENT_BASIS = Object.freeze(['measured', 'asserted', 'assumed'])

const { PARALLEL_JAW, SUCTION } = GRIPPER_KIND
const at = (/** @type {any} */ values, /** @type {string} */ path) => navigate(values, path.split('.'))
const isJaw = (/** @type {any} */ v) => at(v, 'hand.kind') === PARALLEL_JAW
const isCup = (/** @type {any} */ v) => at(v, 'hand.kind') === SUCTION
const hasBody = (/** @type {string} */ kind) => (/** @type {any} */ v) => at(v, 'hand.body.kind') === kind
const hasDrive = (/** @type {any} */ v) => at(v, 'hand.drive.kind') !== undefined

/**
 * @typedef {object} EquipmentField  one number, or one word, a row may state
 * @property {string} path      where an entity has it
 * @property {string} label
 * @property {string} [unit]    as it is shown
 * @property {number} [scale]   shown = stored × scale; the store is the entity's own unit
 * @property {readonly string[]|((values: any) => readonly string[])} [words]  one of these instead of a number
 * @property {(values: any) => boolean} [when]  only asked then
 * @property {boolean} [clears] a row of another model that does not state it takes it off: it was the last device's (ADR-197)
 */
const DEGREES = 180 / Math.PI
/** What a row may state, by kind. What the program, the part or the place decides is not here: it is the project's. @type {Readonly<Record<EquipmentKind, readonly EquipmentField[]>>} */
export const EQUIPMENT_FIELDS = Object.freeze({
  arm: [
    { path: 'robotModel', label: 'Arm', words: Object.keys(ROBOT_MODELS) },
    { path: 'motion.jointAccelerationLimit', label: 'Most a joint may speed up', unit: '°/s²' },
  ],
  hand: [
    { path: 'hand.kind', label: 'Holds with', words: [PARALLEL_JAW, SUCTION] },
    { path: 'mass', label: 'Mass (no check reads it yet)', unit: 'kg' },
    { path: 'position.z', label: 'Flange to fingertip or cup face', unit: 'mm' },
    { path: 'hand.maxOpening', label: 'Max opening', unit: 'mm', when: isJaw },
    { path: 'hand.minOpening', label: 'Min opening', unit: 'mm', when: isJaw, clears: true },
    { path: 'hand.cupDiameter', label: 'Cup diameter', unit: 'mm', when: isCup },
    { path: 'hand.cupHeight', label: 'Cup height', unit: 'mm', when: isCup },
    { path: 'hand.cups.x', label: 'Cups along x', when: isCup, clears: true },
    { path: 'hand.cups.y', label: 'Cups along y', when: isCup, clears: true },
    { path: 'hand.cups.pitchX', label: 'Middle to middle along x', unit: 'mm', when: isCup, clears: true },
    { path: 'hand.cups.pitchY', label: 'Middle to middle along y', unit: 'mm', when: isCup, clears: true },
    { path: 'hand.sealTiltTolerance', label: 'Tilt the cup still seals at', unit: '°', scale: DEGREES, when: isCup },
    { path: 'hand.body.kind', label: 'Housing', words: [HAND_BODY_KIND.CYLINDER, HAND_BODY_KIND.BOX] },
    { path: 'hand.body.radius', label: 'Housing radius', unit: 'mm', when: hasBody(HAND_BODY_KIND.CYLINDER) },
    { path: 'hand.body.length', label: 'Housing length', unit: 'mm', when: hasBody(HAND_BODY_KIND.CYLINDER) },
    { path: 'hand.body.size.0', label: 'Housing x', unit: 'mm', when: hasBody(HAND_BODY_KIND.BOX) },
    { path: 'hand.body.size.1', label: 'Housing y', unit: 'mm', when: hasBody(HAND_BODY_KIND.BOX) },
    { path: 'hand.body.size.2', label: 'Housing length', unit: 'mm', when: hasBody(HAND_BODY_KIND.BOX) },
    { path: 'hand.fingers.length', label: 'Finger length', unit: 'mm', when: isJaw },
    { path: 'hand.fingers.thickness', label: 'Finger thickness', unit: 'mm', when: isJaw },
    { path: 'hand.fingers.width', label: 'Finger width', unit: 'mm', when: isJaw },
    { path: 'hand.look', label: 'Fingers move on', words: Object.values(HAND_LOOK), when: isJaw, clears: true },
    { path: 'hand.swing.link', label: 'Length of the swinging link', unit: 'mm', when: isJaw, clears: true },
    { path: 'hand.swing.travel', label: 'Tips come out on closing', unit: 'mm', when: isJaw, clears: true },
    { path: 'hand.drive.kind', label: 'Driven by', words: v => (isCup(v) ? [DRIVE.VACUUM] : JAW_DRIVES) },
    { path: 'hand.drive.speed', label: 'Speed of one finger', unit: 'mm/s', when: v => isJaw(v) && hasDrive(v) },
    { path: 'hand.drive.delay', label: 'Delay before it moves', unit: 's', when: hasDrive },
    { path: 'hand.drive.timeConstant', label: 'Time constant', unit: 's', when: hasDrive },
  ],
  camera: [
    { path: 'camera.fovHalfAngles.horizontal', label: 'Field of view across', unit: '°', scale: 2 * DEGREES, clears: true },
    { path: 'camera.fovHalfAngles.vertical', label: 'Field of view up-down', unit: '°', scale: 2 * DEGREES, clears: true },
    { path: 'camera.resolution.width', label: 'Pixels across', unit: 'px', clears: true },
    { path: 'camera.resolution.height', label: 'Pixels up-down', unit: 'px', clears: true },
    { path: 'camera.depthRange.near', label: 'Measures depth from', unit: 'mm', clears: true },
    { path: 'camera.depthRange.far', label: 'Measures depth to', unit: 'mm', clears: true },
  ],
})
/** The fields that are asked of a thing with these values. @param {EquipmentKind} kind @param {any} values */
export const fieldsFor = (kind, values) => EQUIPMENT_FIELDS[kind].filter(f => !f.when || f.when(values))
/** @param {EquipmentField} field @param {any} values */
export const wordsOf = ({ words }, values) => (typeof words === 'function' ? words(values) : words ?? null)

/** `node` with `value` at `path`; undefined takes it off, and what is left empty with it. */
export function withAt(/** @type {any} */ node, /** @type {string} */ path, /** @type {any} */ value) {
  const put = (/** @type {any} */ of, /** @type {string[]} */ [key, ...more]) => {
    const next = Array.isArray(of) ? [...of] : of === undefined && /^\d+$/.test(key) ? [] : { ...of }
    const inner = more.length ? put(of?.[key], more) : value
    if (inner === undefined || (typeof inner === 'object' && !Array.isArray(inner) && Object.keys(inner).length === 0)) delete next[key]
    else next[key] = inner
    return next
  }
  return put(node, path.split('.'))
}

const sorted = (/** @type {any} */ v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v)
const isSame = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
const nameKey = (/** @type {string} */ model) => model.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
const isModel = (/** @type {EquipmentRow} */ row, /** @type {string} */ model) => nameKey(row.model) === nameKey(model)

// ── The rows ──────────────────────────────────────────────────────────────────

/** Rows that come with the app, from the makers' own pages (ADR-197). None is ever changed: version 2 of a hand is the one with its size (ADR-265), version 3 the one whose tips come out as it closes (ADR-266). @type {readonly EquipmentRow[]} */
export const BUILT_IN = Object.freeze([
  ...Object.values(ROBOT_MODELS).map(m => ({ kind: EQUIPMENT_KIND.ARM, model: m.name, rev: 1, on: '2026-12-31', basis: /** @type {const} */ ('asserted'), from: 'The arm this app draws and calculates with', values: { robotModel: m.id } })),
  ...Object.entries(HAND_DEVICE_PRESETS_BY_KIND).flatMap(([kind, presets]) => presets.flatMap(p => [...(p.isNew ? [] : [builtIn(EQUIPMENT_KIND.HAND, p, { hand: { kind, ...p.facts } })]), ...(p.shapes ?? []).map((/** @type {any} */ shape, /** @type {number} */ i) => shaped(p, shape, kind, p.isNew ? i + 1 : i + 2))])),
  ...CAMERA_DEVICE_PRESETS.map(p => builtIn(EQUIPMENT_KIND.CAMERA, p, { camera: p.facts })),
])
/** @returns {EquipmentRow} */
function builtIn(/** @type {EquipmentKind} */ kind, /** @type {any} */ { label, note, missing, source }, /** @type {any} */ values) {
  return { kind, model: label, rev: 1, on: source.read, basis: 'asserted', from: source.title, url: source.url, note: [note, missing].filter(Boolean).join(' '), values }
}
/** The same device with its size. @returns {EquipmentRow} */
function shaped(/** @type {any} */ { label, note, missing, facts }, /** @type {any} */ { values, why, left, source, read }, /** @type {any} */ kind, /** @type {number} */ rev) {
  return { kind: EQUIPMENT_KIND.HAND, model: label, rev, on: read, basis: 'asserted', from: source.title, url: source.url, ...(why ? { why } : {}), note: [note, left, missing].filter(Boolean).join(' '), values: { ...values, hand: { kind, ...facts, ...values.hand } } }
}
export const isBuiltIn = (/** @type {EquipmentRow} */ row) => BUILT_IN.some(b => b.kind === row.kind && b.rev === row.rev && isModel(b, row.model))

/** Why nobody could take these values, in the words of whoever reads them in a layout. @param {EquipmentKind} kind @param {any} values @returns {string[]} */
function unreadable(kind, values) {
  if (kind === EQUIPMENT_KIND.ARM) {
    const limit = at(values, 'motion.jointAccelerationLimit')
    return [...(isRobotModelId(values?.robotModel) ? [] : ['Choose which arm it is.']), ...(limit === undefined || limit > 0 ? [] : ['Most a joint may speed up must be more than 0.'])]
  }
  if (kind === EQUIPMENT_KIND.HAND) {
    if (!values?.hand?.kind) return ['Choose what the hand holds with.']
    const { state, errors } = resolveHand(values.hand), { mass, position } = values
    return [...(state === HAND_STATE.DECLARED ? [] : errors), ...(mass === undefined || mass > 0 ? [] : ['The mass must be more than 0.']), ...(position === undefined || position.z > 0 ? [] : ['Flange to fingertip must be more than 0.'])]
  }
  if (!values?.camera) return ['Enter at least one number.']
  const fov = cameraDeclarationOf(values), sensing = cameraSensingOf(values)
  return [fov, sensing].flatMap(read => (read?.state === CAMERA_STATE.MALFORMED ? read.errors : []))
}

const leaves = (/** @type {any} */ node, path = '') => (node !== null && typeof node === 'object'
  ? Object.entries(node).flatMap(([key, below]) => leaves(below, path ? `${path}.${key}` : key)) : [{ path, value: node }])

/** Why this is no row of the list. @param {any} row @returns {string[]} */
export function rowIssues(row) {
  if (row === null || typeof row !== 'object') return ['not a row']
  const { kind, model, rev, on, basis, from, values } = row, issues = []
  if (!Object.hasOwn(EQUIPMENT_FIELDS, kind)) return [`kind "${kind}" is not one of ${Object.keys(EQUIPMENT_FIELDS).join(', ')}`]
  if (typeof model !== 'string' || nameKey(model) === '') issues.push('Enter the model name.')
  if (!Number.isInteger(rev) || rev < 1) issues.push('The version is a whole number from 1.')
  if (typeof on !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(on)) issues.push('It has no day, like 2026-12-31.')
  if (!EQUIPMENT_BASIS.includes(basis)) issues.push('Choose how the numbers are known.')
  if (typeof from !== 'string' || from.trim() === '') issues.push('Enter where the numbers are from.')
  if (['url', 'why', 'note'].some(key => row[key] !== undefined && typeof row[key] !== 'string')) issues.push('A remark is not text.')
  const known = fieldsFor(kind, values)
  for (const { path, value } of leaves(values)) {
    const field = known.find(f => f.path === path), words = field && wordsOf(field, values)
    if (!field) issues.push(`"${path}" is not something a row of the list states here.`)
    else if (words ? !words.includes(value) : !(typeof value === 'number' && Number.isFinite(value))) issues.push(`${field.label}: "${value}" cannot stand there.`)
  }
  return issues.length ? issues : unreadable(kind, values)
}

/** @typedef {{kind: EquipmentKind, model: string, rows: EquipmentRow[]}} EquipmentModel  `rows`: the newest first */
/** The list by model, those of a kind together, by name. @param {readonly EquipmentRow[]} rows @returns {EquipmentModel[]} */
export function modelsOf(rows) {
  const models = /** @type {EquipmentModel[]} */ ([])
  for (const row of rows) {
    const known = models.find(m => m.kind === row.kind && nameKey(m.model) === nameKey(row.model))
    if (known) known.rows.push(row)
    else models.push({ kind: row.kind, model: row.model, rows: [row] })
  }
  const kinds = Object.keys(EQUIPMENT_FIELDS)
  return models.map(m => ({ ...m, rows: m.rows.sort((a, b) => b.rev - a.rev) })).sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.model.localeCompare(b.model))
}

/** The rows of one model, the newest first. @param {readonly EquipmentRow[]} rows @param {EquipmentKind} kind @param {string} model */
export const rowsOf = (rows, kind, model) => rows.filter(r => r.kind === kind && isModel(r, model)).sort((a, b) => b.rev - a.rev)

/**
 * The row that would stand next in the list, or why it cannot.
 * @param {readonly EquipmentRow[]} rows
 * @param {Omit<EquipmentRow, 'rev'>} said
 * @param {{isNew: boolean, after?: number}} how  `isNew`: said to be a model the list does not have; `after`: a version some project names, which is not given out again
 * @returns {{row: EquipmentRow|null, refusal: string|null}}
 */
export function nextRow(rows, said, { isNew, after = 0 }) {
  const known = rows.find(r => typeof said.model === 'string' && isModel(r, said.model)), latest = known && rowsOf(rows, said.kind, said.model)[0]
  const text = (/** @type {'why'|'note'|'url'|'from'} */ key) => said[key]?.trim()
  const row = /** @type {EquipmentRow} */ ({ kind: said.kind, model: known?.model ?? said.model.replace(/\s+/g, ' ').trim(), rev: Math.max(latest?.rev ?? 0, after) + 1, on: said.on, basis: said.basis, from: text('from') ?? '',
    ...(text('url') ? { url: text('url') } : {}), ...(text('why') ? { why: text('why') } : {}), ...(text('note') ? { note: text('note') } : {}), values: said.values })
  const no = (/** @type {string} */ refusal) => ({ row: null, refusal })
  if (known && known.kind !== said.kind) return no(`${known.model} is in the list as another kind of equipment.`)
  if (known && isNew) return no(`${known.model} is in the list already. Make a new version of it.`)
  const [issue] = rowIssues(row)
  if (issue) return no(issue)
  if (latest && isSame([latest.values, latest.basis, latest.from], [row.values, row.basis, row.from])) return no(`Nothing is different from version ${latest.rev}.`)
  if (latest && !row.why) return no('Say what this version changes.')
  return { row, refusal: null }
}

/**
 * The list with the rows of another one. Of two rows of the same model and version that say different things, the one here stays and is told.
 * @param {readonly EquipmentRow[]} own @param {readonly EquipmentRow[]} incoming
 * @returns {{rows: EquipmentRow[], added: EquipmentRow[], differing: EquipmentRow[]}}
 */
export function mergedLists(own, incoming) {
  const rows = [...own], added = [], differing = []
  for (const row of incoming) {
    const here = [...BUILT_IN, ...rows].find(r => r.rev === row.rev && isModel(r, row.model))
    if (!here) { rows.push(row); added.push(row) }
    else if (!isSame({ ...here, model: '' }, { ...row, model: '' })) differing.push(row)
  }
  return { rows, added, differing }
}

/** @param {readonly EquipmentRow[]} rows */
export const equipmentFile = (rows) => ({ version: EQUIPMENT_FILE_VERSION, equipment: rows })
/** What a file of the list holds, or null when it is none. @param {any} file @returns {{rows: EquipmentRow[], unread: number}|null} */
export function readEquipmentFile(file) {
  if (file?.version !== EQUIPMENT_FILE_VERSION || !Array.isArray(file.equipment)) return null
  const rows = file.equipment.filter((/** @type {any} */ row) => rowIssues(row).length === 0)
  return { rows, unread: file.equipment.length - rows.length }
}

// ── In a project ──────────────────────────────────────────────────────────────

/** What kind of equipment a layout entity is, or null. @param {Entity} entity @returns {EquipmentKind|null} */
export const kindOf = (entity) => (isRobotBaseFrame(entity) ? EQUIPMENT_KIND.ARM : isRobotTcpFrame(entity) ? EQUIPMENT_KIND.HAND : entity.camera ? EQUIPMENT_KIND.CAMERA : null)

const entitiesOf = (/** @type {ContextDoc} */ doc) => doc.specification?.layout?.entities ?? []
const entityOf = (/** @type {ContextDoc} */ doc, /** @type {string} */ ref) => entitiesOf(doc).find(e => e.ref === ref)
/** The place of a tcp is a number of the hand only while it is said from the flange. */
const isAsked = (/** @type {EquipmentField} */ { path }, /** @type {Entity} */ entity, /** @type {ContextDoc} */ doc) => path !== 'position.z' || robotHolding(entitiesOf(doc), entity) !== null

/**
 * What an entity states of what a row may state; a number nobody has decided yet is left out.
 * @param {ContextDoc} doc @param {string} ref @returns {any}
 */
export function valuesIn(doc, ref) {
  const entity = entityOf(doc, ref), kind = kindOf(entity), read = valuesForChecks(entity, doc)
  return fieldsFor(kind, read).filter(f => isAsked(f, entity, doc)).reduce((values, { path }) => {
    const value = at(read, path)
    return ['number', 'string'].includes(typeof value) ? withAt(values, path, value) : values
  }, {})
}

/**
 * @typedef {object} TakeLine  one number, here and in the row
 * @property {string} path @property {string} label @property {string} [unit] @property {number} [scale]
 * @property {'same'|'change'|'gone'|'decided'|'value'|'basis'} what  `gone`: it was the device's before, and this one does not state it; `decided`: the project decides it, so it stays; `value`: the project decides it, and it goes with the hand (ADR-274); `basis`: the number is the same, and no longer only assumed
 * @property {any} now   undefined = not stated here, or not decided yet
 * @property {any} then
 * @property {boolean} [measured]  the number here was measured in this project
 */

/**
 * Taking a row for one arm, hand or camera: every line of it, and the document after. A value the project
 * decides (a variable, a decision, what is worked out from one) is never written over. A fact the entity
 * reads takes the number, unless another thing reads it too: then the number is written here alone. The housing and
 * the fingers, or the cups, are the device itself (ADR-265): where the row states both, a formula there gives way to another number.
 * @param {ContextDoc} doc @param {string} ref @param {EquipmentRow} row
 * @returns {{lines: TakeLine[], doc: ContextDoc, refusal: string|null}}
 */
export function planTake(doc, ref, row) {
  const old = entityOf(doc, ref)
  if (!old || kindOf(old) !== row.kind) throw new Error(`Equipment: "${ref}" is no ${row.kind}`)
  const read = valuesForChecks(old, doc), lines = /** @type {TakeLine[]} */ ([])
  let entity = /** @type {any} */ (old), given = doc.given
  // Another kind of hand, or of housing, is not the old one with some numbers changed.
  for (const [path, whole] of [['hand.kind', 'hand'], ['hand.body.kind', 'hand.body']]) {
    const now = at(entity, path), then = at(row.values, path)
    if (now === undefined || then === undefined || now === then) continue
    entity = withAt(entity, whole, undefined)
    if (whole === 'hand') lines.push({ path: 'hand', label: 'Everything else said of the hand before', what: 'gone', now: '', then: undefined })
  }
  const wholeShape = at(row.values, 'hand.body') !== undefined && (at(row.values, 'hand.fingers') ?? at(row.values, 'hand.cupHeight')) !== undefined
  const another = !old.equipment || nameKey(old.equipment.model) !== nameKey(row.model)
  const others = new Set(factPathsIn(entitiesOf(doc).filter(e => e !== old)).map(path => path.split('.')[0]))
  for (const field of EQUIPMENT_FIELDS[row.kind]) {
    const { path, label, unit, scale } = field, then = at(row.values, path), raw = at(entity, path), marker = markerOf(raw), now = at(read, path)
    if (!isAsked(field, old, doc) || (then === undefined && (raw === undefined || !field.clears || !another))) continue
    const line = (/** @type {TakeLine['what']} */ what, more = {}) => lines.push({ path, label, ...(unit ? { unit } : {}), ...(scale ? { scale } : {}), what, now: typeof now === 'object' ? undefined : now, then, ...more })
    const itself = marker === '$expr' && wholeShape && /^hand\.(body|fingers)\./.test(path)
    if (marker && marker !== '$fact' && !itself) { line('decided'); continue }
    if (then === undefined) { line('gone'); entity = withAt(entity, path, undefined); continue }
    const fact = marker === '$fact' && given.find(f => f.ref === raw.$fact.split('.')[0])
    if (fact && !others.has(fact.ref)) {
      if (now !== then || (fact.status === 'assumed' && row.basis !== 'assumed')) {
        line(now === then ? 'basis' : 'change', fact.status === 'measured' ? { measured: true } : {})
        given = given.map(f => (f === fact ? { ...withAt(f, raw.$fact.split('.').slice(1).join('.'), then), status: row.basis } : f))
      } else line('same')
      continue
    }
    line(now === then ? 'same' : 'change', fact?.status === 'measured' ? { measured: true } : {})
    if (raw === undefined || now !== then) entity = withAt(entity, path, then)
  }
  entity = { ...entity, equipment: { model: row.model, rev: row.rev } }
  const after = { ...doc, ...(given ? { given } : {}), specification: { ...doc.specification, layout: { ...doc.specification.layout, entities: entitiesOf(doc).map(e => (e === old ? entity : e)) } } }
  const tip = at(row.values, 'position.z')
  const before = new Set(brokenIn(read)), [broken] = brokenIn(valuesForChecks(entity, after)).filter(why => !before.has(why))
  return { lines, doc: /** @type {ContextDoc} */ (after), refusal: broken ? `It does not go with what this project decides: ${broken}${typeof tip === 'number' && broken.startsWith('The TCP') ? ` In the list it ends ${tip} mm from the flange: set that length first.` : ''}` : null }
}
/** A hand that reads, and whose fingertip or cup is where the project has the TCP. */
function handBroken(/** @type {any} */ { hand, position }) {
  const { errors, hand: read } = resolveHand(hand), gap = read && typeof position?.z === 'number' ? handMountGap(read, position.z) : null
  return gap ? [...errors, gap] : errors
}
/** What the readers of a layout cannot read of this hand or camera. */
const brokenIn = (/** @type {any} */ entity) => (entity.hand ? handBroken(entity) : entity.camera ? [cameraDeclarationOf(entity), cameraSensingOf(entity)].flatMap(r => r.errors) : [])

/** Does the project say something else than the row, where the row has the say? @param {TakeLine[]} lines */
export const differsFrom = (lines) => lines.some(l => ['change', 'gone', 'value'].includes(l.what))

/** A length and an opening are what a hand is: where the project decides them, another hand brings its own (ADR-274). @param {EquipmentKind} kind @param {TakeLine[]} lines @returns {TakeLine[]} */
export const linesOfDevice = (kind, lines) => (kind !== EQUIPMENT_KIND.HAND ? lines
  : lines.map(l => (l.what === 'decided' && l.then !== undefined ? { ...l, what: l.now === l.then || Math.abs(l.now - l.then) < 1e-6 ? 'same' : 'value' } : l)))

/**
 * @typedef {object} ProjectEquipment  one arm, hand or camera of the project, against the list
 * @property {string} ref @property {string} name @property {EquipmentKind} kind
 * @property {{model: string, rev: number}|null} is  the row it names; null = nobody said which one it is
 * @property {EquipmentRow|null} row     that row, where the list has it
 * @property {EquipmentRow|null} newer   the newest version, where it is newer
 * @property {TakeLine[]} differs        where its numbers are not those of `row`
 * @property {boolean} hasValues         it states something that could go into the list
 */
/** @param {ContextDoc|null} doc @param {readonly EquipmentRow[]} rows @returns {ProjectEquipment[]} */
export function equipmentIn(doc, rows) {
  if (!doc) return []
  return entitiesOf(doc).flatMap(entity => {
    const kind = kindOf(entity)
    if (!kind) return []
    const is = entity.equipment ?? null, known = is ? rowsOf(rows, kind, is.model) : [], row = known.find(r => r.rev === is.rev) ?? null
    return [{ ref: entity.ref, name: entity.name ?? entity.ref, kind, is, row, newer: is && known[0]?.rev > is.rev ? known[0] : null,
      differs: row ? linesOfDevice(kind, planTake(doc, entity.ref, row).lines).filter(l => differsFrom([l])) : [], hasValues: leaves(valuesIn(doc, entity.ref)).length > 0 }]
  })
}

/** R19: what names a row is an arm, a hand or a camera, and names it by model and version. @param {ContextDoc} doc @returns {string[]} */
export function equipmentIssues(doc) {
  const entities = doc.specification?.layout?.entities
  return (Array.isArray(entities) ? entities : []).flatMap(e => {
    if (e?.equipment === undefined) return []
    const { model, rev } = e.equipment ?? {}, say = (/** @type {string} */ what) => [`entity "${e.ref}": equipment ${what}`]
    if (typeof model !== 'string' || model.trim() === '' || !Number.isInteger(rev) || rev < 1) return say('needs a model name and a version, a whole number from 1')
    return kindOf(e) ? [] : say('is only for a robot base, a robot tcp or a camera')
  })
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
