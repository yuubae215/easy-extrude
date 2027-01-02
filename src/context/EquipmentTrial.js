/**
 * EquipmentTrial: a project as it would be with one row of the list in the place of what it has (ADR-267).
 *
 * `planTake` never writes over what the project decides. For a trial that is the question: a hand that is 221 mm
 * long makes `v_hand_length` 221, and nobody can choose it any more. So the values that stand where the row states a
 * number take the row's, and are held there. What is worked out in another way and does not come to the
 * row's number is a refusal: nobody is told an answer about a hand that does not exist.
 *
 * Pure: new documents, sharing what did not change.
 *
 * @typedef {import('./Equipment.js').EquipmentRow} EquipmentRow
 * @typedef {import('./ManyTrial.js').Values} Values
 */
import { fieldsFor, planTake, valuesIn, withAt } from './Equipment.js'
import { decisionOnVariable, markerOf, navigate, valuesForChecks, variablesDecidedBy, variablesReadIn } from './LayoutReferences.js'
import { withValues } from './ManyTrial.js'
import { KPI_PICTURES } from './ContextDslSchema.js'
import { cameraDeclarationOf, cameraSensingOf } from '../domain/visionCamera.js'
import { APPROVED_DECISION_STATUS } from './PersonaProjection.js'

const isNear = (/** @type {any} */ a, /** @type {any} */ b) => a === b || Math.abs(a - b) < 1e-6
const at = (/** @type {any} */ node, /** @type {string} */ path) => navigate(node, path.split('.'))

/** The values that are the device's own number: each stands alone where the row states one. @returns {Values} */
function heldBy(/** @type {ContextDoc} */ doc, /** @type {string} */ ref, /** @type {EquipmentRow} */ row) {
  const entity = entityIn(doc, ref)
  return Object.fromEntries(planTake(doc, ref, row).lines.flatMap(({ what, path, then }) => {
    const raw = at(entity, path), read = [...variablesReadIn(raw, doc)]
    return what === 'decided' && typeof then === 'number' && markerOf(raw) !== '$expr' && read.length === 1 ? [[read[0], then]] : []
  }))
}

const OF_BEFORE = 'the formula was written for the device before'
/** What these values are decided to be; one nobody decided is left out. @returns {Values} */
const valuesOf = (/** @type {ContextDoc} */ doc, /** @type {Values} */ of) => Object.fromEntries(Object.keys(of).flatMap(v => {
  const d = decisionOnVariable(doc.decisions ?? [], v), value = d && (d.nominals?.[v] ?? d.nominal)
  return typeof value === 'number' ? [[v, value]] : []
}))

const entityIn = (/** @type {ContextDoc} */ doc, /** @type {string} */ ref) => doc.specification.layout.entities.find(e => e.ref === ref)

/** What a camera's picture is worth one millimetre away: the width it sees, and its pixels over that width. Null where it does not say. */
function pictureOf(/** @type {ContextDoc} */ doc, /** @type {string} */ ref) {
  const entity = /** @type {any} */ (valuesForChecks(entityIn(doc, ref), doc)), half = cameraDeclarationOf(entity)?.fov?.horizontal, pixels = cameraSensingOf(entity)?.resolution?.width
  const wide = half ? 2 * Math.tan(half) : null
  return { view_width: wide, pixels_per_mm: wide && pixels ? pixels / wide : null }
}

/**
 * The requirements whose formula carries a number of the camera that was there. One that says what it counts (`kpi.shows`) is
 * brought to the new camera by the share between the two. Where that cannot be done it gives no number any more: a yes about the
 * camera before would be read as one about this one.
 * @param {ContextDoc} before @param {ContextDoc} after @param {string} ref @param {string} model
 * @returns {{requirements: any[]|undefined, rewritten: string[], unclear: Record<string, string>}}
 */
function formulasFor(before, after, ref, model) {
  const was = pictureOf(before, ref), is = pictureOf(after, ref), rewritten = /** @type {string[]} */ ([]), unclear = /** @type {Record<string, string>} */ ({})
  if (isNear(was.view_width, is.view_width) && isNear(was.pixels_per_mm, is.pixels_per_mm)) return { requirements: before.requirements, rewritten, unclear }
  const looks = (before.acceptance ?? []).filter(c => c.predicate?.kind === 'camera_sees' && c.predicate.camera === ref)
  const distances = new Set(looks.flatMap(c => [...variablesReadIn(c.predicate, before)]))
  const requirements = before.requirements?.map((/** @type {any} */ r) => {
    const { kpi, constrains = [] } = r
    if (!kpi?.expr) return r
    const picture = kpi.shows?.picture, mine = picture ? KPI_PICTURES[picture]?.check === 'camera_sees' && looks.some(c => c.ref === kpi.shows.check)
      : kpi.unit === KPI_PICTURES.pixels_per_mm.unit || (constrains.length > 0 && constrains.every((/** @type {string} */ v) => distances.has(v)))
    if (!mine) return r
    const { admissible: _range, ...rest } = r, { expr: _expr, ...silent } = kpi   // the range was worked out with the formula
    const cannot = (/** @type {string} */ why) => { unclear[r.ref] = why; return { ...rest, kpi: silent } }
    if (!picture) return cannot(`its formula was written for the camera before, and nothing in the file says what it counts: in the app, say which picture shows it`)
    if (!was[picture] || !is[picture]) return cannot(`${is[picture] ? 'the camera before' : model} does not say ${picture === 'pixels_per_mm' && (is[picture] ? was : is).view_width ? 'how many pixels it has across' : 'how wide it sees'}`)
    const share = is[picture] / was[picture]
    if (isNear(share, 1)) return r
    rewritten.push(r.ref)
    return { ...rest, kpi: { ...kpi, expr: `(${kpi.expr}) * ${Number(share.toPrecision(6))}` } }
  })
  return { requirements, rewritten, unclear }
}

/** Another arm does not speed its joints up as the one before did: where the list does not say how fast, nobody has said it (ADR-269). */
function withoutOldLimit(/** @type {ContextDoc} */ before, /** @type {ContextDoc} */ after, /** @type {string} */ ref, /** @type {EquipmentRow} */ row) {
  const path = 'motion.jointAccelerationLimit', { entities } = after.specification.layout
  if (row.kind !== 'arm' || at(row.values, path) !== undefined || entityIn(before, ref).robotModel === row.values.robotModel || at(entityIn(after, ref), path) === undefined) return after
  return { ...after, specification: { ...after.specification, layout: { ...after.specification.layout, entities: entities.map(e => (e.ref === ref ? withAt(e, path, undefined) : e)) } } }
}

/**
 * @param {ContextDoc} doc @param {string} ref  the arm, hand or camera @param {EquipmentRow} row
 * @returns {{doc: ContextDoc, held: Values, notStated: string[], unclear: Record<string, string>, refusal: string|null}}
 *   `unclear`: requirements that give no number with this camera, and why;
 *   `doc`: to be judged, never to be saved; `held`: the values that are the device's now;
 *   `notStated`: what the row does not say, so that it is still the number of the device before
 */
export function standIn(doc, ref, row) {
  const held = heldBy(doc, ref, row), plan = planTake(withValues(doc, held), ref, row)
  const off = plan.lines.find(l => l.what === 'decided' && l.then !== undefined && !isNear(l.now, l.then))
  const unit = off?.unit ? ` ${off.unit}` : '', stood = withoutOldLimit(doc, plan.doc, ref, row), values = valuesIn(stood, ref)
  const { requirements, unclear } = formulasFor(doc, stood, ref, row.model)
  return {
    doc: requirements ? { ...stood, requirements } : stood, held, unclear,
    notStated: fieldsFor(row.kind, values).filter(f => at(row.values, f.path) === undefined && at(values, f.path) !== undefined).map(f => f.label),
    refusal: off ? `${off.label} is worked out in this project${typeof off.now === 'number' ? ` and comes to ${off.now}${unit}` : ''}; ${row.model} has ${off.then}${unit}.` : plan.refusal,
  }
}

/**
 * The project with that row taken, for a copy that somebody will look at. A decision on one of the held values gets the
 * device's number and is open again: whoever agreed to the number before did not agree to this one.
 * @param {ContextDoc} doc @param {string} ref @param {EquipmentRow} row
 * @param {string} by  what marks whose words the reason is
 * @returns {{doc: ContextDoc|null, held: Values, widened: string[], reopened: string[], rewritten: string[], unclear: string[], formulaOfBefore: string[], refusal: string|null}}
 *   `rewritten`: requirements whose formula is for this camera now; `unclear`: those that give no number with it;
 *   `widened`: values whose range left the device's number out; `reopened`: decisions that were approved;
 *   `formulaOfBefore`: requirements about the device alone whose formula was written for the one before: they say so in their note (ADR-274)
 */
export function copyWith(doc, ref, row, by) {
  const { held, refusal } = standIn(doc, ref, row), no = (/** @type {string} */ why) => ({ doc: null, held, widened: [], reopened: [], rewritten: [], unclear: [], formulaOfBefore: [], refusal: why })
  if (refusal) return no(refusal)
  const decisions = doc.decisions ?? [], numbers = Object.fromEntries(Object.entries(held).filter(([v]) => decisionOnVariable(decisions, v)))
  const moved = decisions.flatMap((d, i) => {
    const mine = variablesDecidedBy(d).filter(v => v in numbers && (d.nominals?.[v] ?? d.nominal) !== numbers[v])
    return mine.length ? [{ i, d, mine }] : []
  })
  const signed = moved.find(m => m.d.status === 'signed')
  if (signed) return no(`${signed.d.ref} is signed: ${signed.mine.join(', ')} cannot be changed.`)
  const open = withValues(doc, numbers).decisions.map((d, i) => {
    const m = moved.find(x => x.i === i)
    return m ? { ...d, status: /** @type {const} */ ('proposed'), decidedBy: [], rationale: `${d.rationale ? `${d.rationale} ` : ''}${by}${m.mine.map(v => `${v} ${numbers[v]}`).join(', ')}: ${row.model}.` } : decisions[i]
  })
  // A range that leaves the device's number out would leave the value where no slider reaches.
  const isOut = (/** @type {any} */ { ref: v, domain }) => v in held && Array.isArray(domain) && (held[v] < domain[0] || held[v] > domain[1])
  const widened = (doc.variables ?? []).filter(isOut).map(v => v.ref)
  const variables = doc.variables?.map(v => (isOut(v) ? { ...v, domain: [Math.min(v.domain[0], held[v.ref]), Math.max(v.domain[1], held[v.ref])] } : v))
  const ready = /** @type {ContextDoc} */ ({ ...doc, ...(moved.length ? { decisions: open } : {}), ...(widened.length ? { variables } : {}) })
  const taken = withoutOldLimit(doc, planTake(ready, ref, row).doc, ref, row), { requirements, rewritten, unclear } = formulasFor(doc, taken, ref, row.model)
  const before = valuesOf(doc, held), formulaOfBefore = (requirements ?? []).filter(r => r.kpi?.expr && !rewritten.includes(r.ref) && r.constrains?.length && r.constrains.every((/** @type {string} */ v) => v in held)
    && r.constrains.some((/** @type {string} */ v) => before[v] !== held[v])).map(r => r.ref)
  const about = (/** @type {any} */ r) => (r.ref in unclear ? unclear[r.ref] : rewritten.includes(r.ref) ? `the formula is for ${row.model} now` : formulaOfBefore.includes(r.ref) && !r.note?.includes(OF_BEFORE) ? OF_BEFORE : null)
  const noted = requirements?.map((/** @type {any} */ r) => { const why = about(r); return why ? { ...r, note: `${r.note ? `${r.note} ` : ''}${by}${why}.` } : r })
  return { doc: noted ? { ...taken, requirements: noted } : taken, rewritten, unclear: Object.keys(unclear), formulaOfBefore, held, widened, reopened: moved.filter(m => APPROVED_DECISION_STATUS.has(m.d.status)).map(m => m.d.ref), refusal: null }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
