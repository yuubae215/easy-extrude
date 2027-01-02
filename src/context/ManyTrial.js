/**
 * ManyTrial — several values tried at once, and every question answered together (ADR-215).
 *
 * The values of a cell hang together: a longer finger moves the camera, which changes what it
 * sees and how far the arm must go. Decided one at a time, each step finds out later that an
 * earlier one no longer holds. So this reads the document with a value for EVERY variable, asks
 * all its requirements and all its checks, and says which values of each variable would get a
 * "yes" from all of them while the others stay where they are.
 *
 * A trial never writes: `withValues` is the document as if the values were decided.
 *
 * Pure (PHILOSOPHY #3). As in `ArmPreconditions`, the arm's shape is handed in.
 */

import { CONFLICT_REF_PREFIX } from './ContextDslSchema.js'
import { carryUnder, decisionOnVariable, heldCheckOf, layoutForChecks, ON_THE_WAY, pictureUnder, predicateForChecks, variablesDecidedBy, variablesReadIn, withoutLoads } from './LayoutReferences.js'
import { kpiWith, meetsCriterion } from './AdmissiblePromotion.js'
import { answerCheck, judgeInLayout, needsAnArm } from './PoseChecks.js'
import { handTakes, isPartOfCarry, withNearest } from './GripPreconditions.js'
import { MalformedPredicate } from './PredicateEngine.js'
import { MalformedSensingPredicate } from './SensingPreconditions.js'
import { withUnseenBodies } from './ArmPreconditions.js'
import { middleOf, trialScale, valueAt } from './TrialRange.js'
import { nextFromTop, planAt, surveySupply } from './SupplySurvey.js'
import { cycleAsked, isCycleTime, planCycleFor } from './CycleTrial.js'
import { cycleTimeOf, FOR_GRIP, FOR_JOINTS, FOR_TIME, loadsRead, motionRead } from './CycleLoad.js'

/**
 * @typedef {Record<string, number>} Values  variable ref → value
 * @typedef {{ref: string, unit: string|null, description: string|null, scale: import('./TrialRange.js').TrialScale, decided: number|null}} Knob
 *   `decided` — the value the document decides, null while there is none
 * @typedef {{status: 'pass'|'fail'|'blocked', kpi?: number|null, violations?: object[], detail?: object, needs?: string[], parts?: import('./CycleLoad.js').TimeParts, waitsForYes?: boolean}} Answer
 *   `parts` — of a time measured on a cycle: what it goes into, s;
 *   `waitsForYes` — it cannot be told only because another check says no with these values (ADR-228)
 * @typedef {{id: string, kind: 'requirement'|'check', reads: string[]}} Question
 *   `reads` — the knobs its answer can change with
 */

/** About how many places each slider has: they are short, and a round number reads better than an exact one. */
const STEPS = 250

/**
 * The variables that can be moved together: a single number with a scale, read by a
 * requirement, a check or something in the layout. A region is decided on the Floor tab.
 * @param {ContextDoc} doc
 * @returns {Knob[]}
 */
export function knobsOf(doc) {
  const read = new Set([
    ...variablesReadIn(doc.specification?.layout, doc),
    ...(doc.acceptance ?? []).flatMap(c => [...variablesReadIn(c.predicate, doc)]),
    ...(doc.requirements ?? []).flatMap(r => r.constrains ?? []),
  ])
  const isRegion = ref => (doc.requirements ?? []).some(r => r.constrains?.includes(ref) && r.admissible?.region)
  return (doc.variables ?? []).filter(v => read.has(v.ref) && !v.region && !isRegion(v.ref)).flatMap(v => {
    const scale = trialScale(doc, v, STEPS)
    const decision = decisionOnVariable(doc.decisions ?? [], v.ref)
    const decided = decision?.nominals?.[v.ref] ?? decision?.nominal ?? null
    return scale ? [{ ref: v.ref, unit: v.unit ?? null, description: v.description ?? null, scale, decided }] : []
  })
}

/** Where every knob starts: at its decided value, or in the middle. @param {Knob[]} knobs @returns {Values} */
export const startOf = (knobs) => Object.fromEntries(knobs.map(k => [k.ref, k.decided ?? middleOf(k.scale)]))

/**
 * The document as if all these values were decided, whichever way its markers read them.
 * @param {ContextDoc} doc
 * @param {Values} values
 * @returns {ContextDoc}
 */
export function withValues(doc, values) {
  const tried = (/** @type {import('../types/context-doc').Decision} */ d) => {
    const mine = variablesDecidedBy(d).filter(v => v in values)
    if (mine.length === 0) return d
    return d.nominals ? { ...d, nominals: { ...d.nominals, ...Object.fromEntries(mine.map(v => [v, values[v]])) } } : { ...d, nominal: values[mine[0]] }
  }
  const undecided = Object.keys(values).filter(v => !decisionOnVariable(doc.decisions ?? [], v))
  return { ...doc, decisions: [...(doc.decisions ?? []).map(tried), ...undecided.map(v => (
    /** @type {import('../types/context-doc').Decision} */ ({ ref: `d_trial_${v}`, resolves: `${CONFLICT_REF_PREFIX}${v}`, nominal: values[v], status: 'proposed', decidedBy: [], rationale: 'trial' })))] }
}

/** By its number where that can be computed, else by the range somebody stated. */
function answerRequirement(r, values, given) {
  const kpi = r.criterion ? kpiWith(r, values, given) : null
  if (kpi !== null) return { status: meetsCriterion(r.criterion, kpi) ? 'pass' : 'fail', kpi }
  const range = r.admissible?.interval
  if (range && r.constrains.length === 1) {
    const value = values[r.constrains[0]]
    return { status: value >= range[0] && value <= range[1] ? 'pass' : 'fail', kpi: null }
  }
  return { status: 'blocked', kpi: null, needs: ['a formula that can be computed from these values, and the number it has to meet'] }
}

/**
 * What a check's answer is read from: its own numbers, the things it names and what they hang from, and for an arm
 * everything it could touch. A check on the way reads the carrying it is about, and what the way asks of the grip or of the joints.
 */
function readBy(predicate, /** @type {ContextDoc} */ doc) {
  const { layout } = doc.specification ?? {}, entities = layout?.entities ?? []
  const carry = carryUnder(predicate, doc)
  if (ON_THE_WAY.includes(predicate.kind)) return carry ? [predicate, ...readBy(carry, doc), ...(predicate.kind === 'stays_held' ? loadsRead(carry, layout, FOR_GRIP) : motionRead(carry, layout, FOR_JOINTS))] : [predicate]
  const byRef = new Map(entities.map(e => [e.ref, e]))
  const picture = pictureUnder(predicate, doc)
  const named = new Set([...Object.values(predicate), ...Object.values(picture ?? {})].filter(v => typeof v === 'string' && byRef.has(v)))
  // A camera or a marked place takes no room, so an arm that is not asked about it passes through.
  const takesNoRoom = e => e.camera || e.lookArea || e.putPlace
  const asked = needsAnArm(predicate, layout) ? entities.filter(e => named.has(e.ref) || !takesNoRoom(e)) : [...named].map(ref => byRef.get(ref))
  const all = new Set()
  for (const start of asked) for (let e = start; e && !all.has(e); e = byRef.get(e.parentRef)) all.add(e)
  // No pose depends on a speed or a force, so the way that was found is kept while those are tried.
  return [predicate, picture, ...[...all].map(withoutLoads)]
}

/** What a requirement's number is measured from (ADR-228): the check that finds the way, and the one that asks the grip on it. */
export function measuredFrom(r, /** @type {ContextDoc} */ doc) {
  const carry = r.kpi?.measuredBy && (doc.acceptance ?? []).find(c => c.ref === r.kpi.measuredBy)
  return carry ? { carry, held: heldCheckOf(carry.predicate, doc) } : null
}

/** What a requirement measured on a cycle is read from. */
const readByTime = ({ carry, held }, /** @type {ContextDoc} */ doc) => [...readBy(carry.predicate, doc), ...loadsRead(carry.predicate, doc.specification?.layout, FOR_TIME), ...(held ? readBy(held.predicate, doc) : [])]

/** Every requirement and check, with what its answer is read from in the document: the numbers of a formula are its own. @param {ContextDoc} doc @returns {Map<string, any[]>} */
export function readsByQuestion(doc) {
  return new Map([
    ...(doc.requirements ?? []).map(r => { const from = measuredFrom(r, doc); return /** @type {[string, any[]]} */ ([r.ref, from ? readByTime(from, doc) : [{ $expr: r.kpi?.expr ?? '' }]]) }),
    ...(doc.acceptance ?? []).filter(c => c.predicate && typeof c.predicate === 'object').map(c => /** @type {[string, any[]]} */ ([c.ref, readBy(c.predicate, doc)])),
  ])
}

/**
 * Everything the document asks, ready to be asked again and again with other values. An answer
 * is kept for as long as the values it reads stay the same.
 * @param {ContextDoc} doc
 * @param {{armOf: ((modelId: string) => object)|null, waiting?: string[], unseen?: object[]}} reads
 *   `waiting` — the checks that wait for a fact (`blockedChecks`): no value here answers them;
 *   `unseen` — what only the screen shows (`withUnseenBodies`)
 */
export function questionsOf(doc, { armOf, waiting = [], unseen = [] }) {
  const knobs = knobsOf(doc)
  const refs = new Set(knobs.map(k => k.ref))
  const reading = (names) => [...names].filter(n => refs.has(n))
  /** What the last layout was resolved for: the checks of one trial share it. */
  let read = { values: /** @type {Values|null} */ (null), doc, layout: /** @type {object|undefined} */ (undefined) }
  const at = (values) => {
    if (read.values !== values) { const tried = withValues(doc, values); read = { values, doc: tried, layout: layoutForChecks(tried) } }
    return read
  }

  const kindOf = new Map((doc.acceptance ?? []).map(c => [c.ref, c.predicate?.kind]))
  /** How long the cycle found for these values lasts, leg by leg, or what is missing to say it. */
  const timeOf = ({ carry, held }, values, carried = answerNow(carry.ref, values)) => {
    const { doc: tried, layout } = at(values)
    return cycleTimeOf(predicateForChecks(carry.predicate, tried), held && predicateForChecks(held.predicate, tried), layout, armOf, carried)
  }
  const requirements = (doc.requirements ?? []).map(r => {
    const from = measuredFrom(r, doc)
    return from ? {
      id: r.ref, kind: 'requirement', arm: true, reads: reading(variablesReadIn(readByTime(from, doc), doc)),
      answer: (/** @type {Values} */ values) => {
        const time = timeOf(from, values)
        return 'blockedBy' in time ? { status: 'blocked', kpi: null, needs: time.blockedBy, ...(time.waitsForYes ? { waitsForYes: true } : {}) } : { status: meetsCriterion(r.criterion, time.seconds) ? 'pass' : 'fail', kpi: time.seconds, parts: time.parts }
      },
    } : {
      id: r.ref, kind: 'requirement', reads: reading(r.constrains ?? []), arm: false, answer: (/** @type {Values} */ values) => answerRequirement(r, values, doc.given),
    }
  })
  const checks = (doc.acceptance ?? []).filter(c => c.predicate && typeof c.predicate === 'object' && !waiting.includes(c.ref)).map(c => ({
    id: c.ref, kind: 'check', reads: reading(variablesReadIn(readBy(c.predicate, doc), doc)), arm: needsAnArm(c.predicate, doc.specification?.layout),
    answer: (/** @type {Values} */ values) => {
      const { doc: tried, layout } = at(values)
      const predicate = predicateForChecks(c.predicate, tried)
      try {
        return withUnseenBodies(answerCheck(predicate, layout, armOf, carriedFor(c.predicate, values)), unseen, more => judgeInLayout(predicate, layout, armOf, more))
      } catch (e) {
        // The document was read as valid, so it is this value that cannot be asked with (a distance of 0).
        if (e instanceof MalformedSensingPredicate || e instanceof MalformedPredicate) return { status: 'blocked', needs: [e.message] }
        throw e
      }
    },
  }))

  // The cheap ones first: a "no" from arithmetic saves asking the arm. Last the two ends of a carrying: its own answer says as much and more.
  const cost = (/** @type {{id: string, arm: boolean}} */ q) => Number(q.arm) + Number(q.arm && kindOf.get(q.id) === 'can_place')
  const questions = [...requirements, ...checks].filter(q => q.reads.length).sort((a, b) => cost(a) - cost(b))
  const kept = new Map(questions.map(q => [q.id, new Map()]))
  const keyOf = (q, values) => q.reads.map(v => values[v]).join()
  const knownOf = (q, values) => kept.get(q.id).get(keyOf(q, values))
  const ask = (q, values) => {
    const key = keyOf(q, values)
    const known = kept.get(q.id)
    if (!known.has(key)) known.set(key, q.answer(values))
    return known.get(key)
  }

  /** Each check a yes to the carrying answers as well, with the question about that carrying. */
  const partOf = new Map(unseen.length ? [] : checks.flatMap(({ id }) => {
    const predicateOf = (/** @type {string} */ ref) => doc.acceptance.find(c => c.ref === ref).predicate
    const carry = checks.find(c => kindOf.get(c.id) === 'can_carry' && kept.has(c.id) && isPartOfCarry(predicateOf(id), predicateOf(c.id)))
    return carry ? [[id, { carry, predicate: predicateOf(id) }]] : []
  }))
  /** Is it a yes? Where the carrying is known to be one, its two ends are not asked once more: that is most of what a search would ask. */
  const isYes = (/** @type {Question} */ q, /** @type {Values} */ values) => {
    const part = knownOf(q, values) ? null : partOf.get(q.id)
    if (part && knownOf(part.carry, values)?.status === 'pass') {
      const { doc: tried, layout } = at(values)
      if (handTakes(predicateForChecks(part.predicate, tried), layout, armOf)) return true
    }
    return ask(q, values).status === 'pass'
  }

  /** An answer by the check's ref, kept or not; a check that waits for a fact has none. */
  function answerNow(ref, values) {
    const q = checks.find(c => c.id === ref)
    return !q ? { status: 'blocked' } : kept.has(ref) ? ask(q, values) : q.answer(values)
  }
  /** What a check on the way builds on is asked once for all of them. */
  function carriedFor(predicate, values) {
    const carry = carryUnder(predicate, doc)
    return carry && answerNow(doc.acceptance.find(c => c.predicate === carry).ref, values)
  }

  /** What the survey of the places a part may lie at is asked with (ADR-229), or null: nothing here says how a part is carried. */
  function supplyAsked(values) {
    const carry = cycleAsked(doc)?.carry
    if (!carry || !armOf) return null
    const stays = heldCheckOf(carry.predicate, doc), picture = pictureUnder(carry.predicate, doc)
    const time = (doc.requirements ?? []).find(r => isCycleTime(r) && r.criterion)
    const { doc: tried, layout } = at(values), looked = picture ?? doc.acceptance.find(c => c.predicate?.kind === 'camera_sees' && c.predicate.target === carry.predicate.target)?.predicate ?? null
    const seen = picture && answerNow(doc.acceptance.find(c => c.predicate === picture).ref, values)
    return { layout, carry: predicateForChecks(carry.predicate, tried), held: stays ? predicateForChecks(stays.predicate, tried) : null, armOf,
      time: time ? { requirement: time, limit: typeof time.criterion.value === 'number' ? time.criterion.value : null } : null,
      picture: looked && predicateForChecks(looked, tried),
      poses: seen?.status === 'pass' ? seen.detail.poses ?? null : null,
      enclosed: unseen.flatMap(b => (b.corners?.length ? [{ name: b.name, corners: b.corners }] : [])) }
  }

  /** What is found shut for good while the tray is emptied with these values. */
  let shut = { key: '', never: new Map() }

  return {
    knobs,
    /** The next part from the top of the tray, those in `gone` taken away already. @param {Values} values @param {number[]} gone */
    nextFromTop: (values, gone) => {
      const asked = supplyAsked(values), key = JSON.stringify(values)
      if (shut.key !== key) shut = { key, never: new Map() }
      return asked && nextFromTop(asked, gone, shut.never)
    },
    /** The part at every place it may lie at with these values (ADR-229). Null = nothing here asks for it. @param {Values} values */
    supply: (values) => { const asked = supplyAsked(values); return asked && surveySupply(asked) },
    /** What that survey is asked with, for whoever asks about one of the parts more closely. @param {Values} values */
    supplyOf: supplyAsked,
    /** What the arm does for the part at one of those places. @param {Values} values @param {number} index */
    planAt: (values, index) => { const asked = supplyAsked(values); return asked && planAt(asked, index) },
    questions: /** @type {Question[]} */ (questions),
    /** Answers to these values as they are shown: a "no" about holding with the way that came nearest (ADR-255 D8). @param {Values} values @param {Map<string, Answer>} answers @returns {[string, Answer][]} */
    toShow: (values, answers) => {
      const { doc: tried, layout } = at(values), found = new Map()
      return [...answers].map(([id, a]) => {
        const check = tried.acceptance?.find(c => c.ref === id)
        return [id, check ? withNearest(predicateForChecks(check.predicate, tried), layout, armOf, found, a) : a]
      })
    },
    /**
     * What can be worked out with these values alone (ADR-254): the number of each requirement, how long
     * each cycle lasts, and how many times the needed force each hand holds with. A question that
     * reads a variable without a value here is left out, not asked with a middle one.
     * @param {Values} values  not every variable has to be there
     * @returns {{numbers: Record<string, number>, seconds: number[], holds: number[]}}
     */
    now: (values) => {
      const told = (/** @type {string[]} */ reads) => reads.every(ref => ref in values), seconds = [], holds = []
      /** @type {Record<string, number>} */
      const numbers = {}
      for (const q of requirements) {
        const kpi = told(q.reads) ? q.answer(values).kpi : null
        if (kpi != null) numbers[q.id] = kpi
      }
      for (const c of checks) {
        if (!told(c.reads)) continue
        const check = doc.acceptance.find(a => a.ref === c.id), { kind } = check.predicate
        if (kind === 'can_carry') {
          const from = measuredFrom({ kpi: { measuredBy: c.id } }, doc)
          const time = told(reading(variablesReadIn(readByTime(from, doc), doc))) ? timeOf(from, values) : null
          if (time && 'seconds' in time) seconds.push(time.seconds)
        }
        const held = kind === 'stays_held' ? answerNow(c.id, values).detail?.held : null
        if (held?.force > 0) holds.push(held.given / held.force)
      }
      return { numbers, seconds, holds }
    },
    /** How long one cycle lasts with these values, or null: nobody asks for it, or there is none. @param {Values} values @returns {number|null} */
    secondsOf: (values) => {
      const time = (doc.requirements ?? []).find(isCycleTime), q = time && questions.find(({ id }) => id === time.ref)
      return q ? ask(q, values).kpi ?? null : null
    },
    /** One question's answer. @param {string} id @param {Values} values @returns {Answer} */
    answerOf: (id, values) => ask(questions.find(q => q.id === id), values),
    /** Every answer. @param {Values} values @returns {Map<string, Answer>} */
    answers: (values) => new Map(questions.map(q => [q.id, ask(q, values)])),
    /**
     * The questions that do not say yes, at most `upTo` of them.
     * @param {Values} values @param {Set<string>} leaveOut @param {number} [upTo]
     */
    refusals: (values, leaveOut, upTo = 1) => {
      const no = []
      if (upTo === 1) {
        // One is enough: a "no" that is already known, or comes from arithmetic, saves asking the arm.
        const known = questions.find(q => !leaveOut.has(q.id) && (q.arm ? knownOf(q, values) : ask(q, values))?.status === 'fail')
        if (known) return [known.id]
      }
      for (const q of questions) {
        if (leaveOut.has(q.id) || isYes(q, values)) continue
        no.push(q.id)
        if (no.length === upTo) break
      }
      return no
    },
    /**
     * One whole cycle with these values (ADR-221), or why there is none. Null = nothing here asks for one.
     * @param {Values} values
     * @returns {Generator<void, import('./CycleTrial.js').CyclePlan>|null}
     */
    cycle: (values) => {
      const asked = cycleAsked(doc)
      if (!asked || !armOf) return null
      const time = doc.requirements?.find(isCycleTime), from = time && measuredFrom(time, doc)
      const { doc: tried, layout } = at(values)
      const stays = asked.carry && heldCheckOf(asked.carry.predicate, doc)
      return planCycleFor({ asked, answerOf: ({ ref }) => answerNow(ref, values), predicateOf: c => predicateForChecks(c.predicate, tried), layout, armOf, unseen,
        seconds: time ? requirements.find(q => q.id === time.ref).answer(values).kpi : null,
        slip: (stays && answerNow(stays.ref, values).detail?.held?.slip) ?? null,
        pacesOf: from && (cycle => { const told = timeOf(from, values, { status: 'pass', detail: { carry: { cycle } } }); return 'legs' in told ? told.legs : null }) })
    },
  }
}

/** @typedef {ReturnType<typeof questionsOf>} Questions */

/** How many places of a knob are asked before the edges are looked for between them. */
const PLACES = 24

/**
 * The values of one knob that every asked question says yes to while the others stay. Asked at
 * `PLACES` places and at the current value; an edge between a yes and a no is then found on the
 * slider's own step. A gap or a yes narrower than one place can be missed.
 * @param {Questions} asking @param {Values} values @param {Knob} knob @param {Set<string>} leaveOut
 * @returns {Generator<void, {from: number, to: number}[]>}  one step per value asked, so that it can be stopped between
 */
export function rangeOf(asking, values, { ref, scale }, leaveOut) {
  return yesOn(scale, values[ref], value => asking.refusals({ ...values, [ref]: value }, leaveOut).length === 0)
}

/**
 * The same for one question alone, where nothing but this knob changes its answer: true whatever the others are.
 * @param {Questions} asking @param {Values} values @param {Knob} knob @param {string} id
 * @returns {Generator<void, {from: number, to: number}[]>}
 */
export function rangeOfOne(asking, values, { ref, scale }, id) {
  return yesOn(scale, values[ref], value => asking.answerOf(id, { ...values, [ref]: value }).status === 'pass')
}

function* yesOn(scale, now, yesAt) {
  const places = placesOn(scale, PLACES, now)
  const said = []
  for (const value of places) { said.push(yesAt(value)); yield }
  /** From a yes towards a no: the last yes. */
  function* edge(yes, no) {
    let a = Math.round((yes - scale.from) / scale.step), b = Math.round((no - scale.from) / scale.step), last = yes
    while (Math.abs(a - b) > 1) {
      const m = Math.trunc((a + b) / 2), value = valueAt(scale, m)
      if (yesAt(value)) { a = m; last = value } else b = m
      yield
    }
    return last
  }
  const ranges = []
  for (let i = 0; i < places.length; i++) {
    if (!said[i]) continue
    const from = i > 0 ? yield* edge(places[i], places[i - 1]) : places[i]
    while (said[i + 1]) i++
    ranges.push({ from, to: i + 1 < places.length ? yield* edge(places[i], places[i + 1]) : places[i] })
  }
  return ranges
}

/** `n` + 1 places over a scale, on its own steps, with its end and the value itself among them. */
export function placesOn(scale, n, value) {
  const steps = (scale.to - scale.from) / scale.step
  const places = Array.from({ length: n + 1 }, (_, i) => valueAt(scale, Math.round(i / n * steps)))
  return [...new Set([...places, value])].filter(Number.isFinite).sort((a, b) => a - b)
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
