/**
 * One work cell, opened to be asked about without a screen (ADR-263).
 *
 * Nothing is judged here. The app's own document service opens the file, its own questions
 * answer, and its own search proposes, so what an AI is told is what the bar would show. What
 * is said of an answer is put in the app's words, cut short: an AI pays for every line it reads.
 *
 * No file is touched: `files.js` does that.
 */
import { readFileSync } from 'node:fs'
import { armFromUrdf } from '../src/context/ArmPreconditions.js'
import { machineNumbers } from '../src/context/MachineNumbers.js'
import { knobsOf, questionsOf, rangeOf, startOf } from '../src/context/ManyTrial.js'
import { splitFile } from '../src/context/OnScreenPart.js'
import { armCheckLines, cameraCheckLines, checkQuestion, gapCheckLines, gripCheckLines } from '../src/context/SensingCheckOffers.js'
import { proposalFrom } from '../src/context/TrialProposal.js'
import { movableThings } from '../src/context/PlaceTrial.js'
import { loadProofsOf } from '../src/context/ProofFunctions.js'
import { notReadWhole, unknownFields } from '../src/context/UnknownFields.js'
import { setLabel } from '../src/context/ValueSets.js'
import { robotModelById } from '../src/domain/robotModel.js'
import { ContextService } from '../src/service/ContextService.js'
import { checkShort, countWords, requirementShort, requirementWhy } from '../src/view/ManyTrialWords.js'
import { supplyWords } from '../src/view/SupplyWords.js'
import { unseenBodies } from '../cli/unseenBodies.js'
import { RINGS, RING_OF_KIND, ringsOf } from './rings.js'

/** Enough to act on. The rest is on the screen, where somebody can look at it. */
const MOST_REASONS = 4

/** How long a search goes on before it lets a cancelled call be heard (ms). */
const SLICE = 25

const SAYS = Object.freeze({ pass: 'yes', fail: 'no', blocked: 'cannot tell' })

/** The screen the document service draws on. There is none here. */
const NO_SCREEN = Object.freeze({ importFromJson: async () => ({ imported: 0, skipped: 0 }) })

const arms = new Map()
/** The arm's shape, read from the URDF the app draws. */
function armOf(modelId) {
  if (!arms.has(modelId)) arms.set(modelId, armFromUrdf(modelId, readFileSync(new URL(`../${robotModelById(modelId).urdf}`, import.meta.url), 'utf8')))
  return arms.get(modelId)
}

/**
 * @param {object} source  a requirements file as it was read, or one a device of the list stands in (`standIn`)
 * @param {{held?: Record<string, number>, by?: string, unclear?: Record<string, string>}} [with_]  `held`: values that are the device's own numbers and cannot be moved; `by`: its name; `unclear`: why a requirement gives no number with it
 * @throws {Error} in the app's words, when it is not one or cannot be opened
 */
export async function openCell(source, { held = {}, by = '', unclear = {} } = {}) {
  const service = new ContextService(NO_SCREEN, { armOf })
  await service.loadContext(source, {})
  const doc = service.getDoc(), knobs = doc ? knobsOf(doc) : []
  if (knobs.length === 0) throw new Error('This file has no value that can be moved. Values are made in the app, on the thing they place.')

  await loadProofsOf(doc)   // a check may be answered by an added function (ADR-262): an AI is not told to wait and ask again
  const { onScreen } = splitFile(source)
  const { waiting } = service.askingRequest()
  const asking = questionsOf(doc, { armOf, waiting, unseen: unseenBodies(onScreen) })
  const start = { ...startOf(knobs), ...held }
  // What cannot be told with the first values lacks something else than a value, unless it waits for another answer to be yes: as in `ManyTrialSession`.
  const open = new Set([...asking.answers(start)].filter(([, a]) => a.status === 'blocked' && !a.waitsForYes).map(([id]) => id))
  const notMeasured = machineNumbers(doc).filter(n => n.provisional)
  const unread = notReadWhole({ unknown: unknownFields(source), skipped: onScreen?.unread })

  /** Every value: those given, and the others where they began. */
  function whole(given) {
    for (const [ref, value] of Object.entries(given)) {
      const knob = knobs.find(k => k.ref === ref)
      if (!knob) throw new Error(`"${ref}" is not a value of this cell. Its values are ${knobs.map(k => k.ref).join(', ')}.`)
      if (ref in held) {
        if (value === held[ref]) continue
        throw new Error(`${ref} is ${held[ref]}${knob.unit ? ` ${knob.unit}` : ''} with ${by}: it is the device's own number. Leave it out, or try another device.`)
      }
      const { from, to } = knob.scale
      if (value < from || value > to) throw new Error(`${ref} can be ${from} to ${to}${knob.unit ? ` ${knob.unit}` : ''}, and ${value} is outside.`)
    }
    return { ...start, ...given }
  }

  /** A number about the device alone that the project wrote for the one it had: its formula knows nothing of this one. */
  const forTheOneBefore = ({ requirement: r }) => Object.keys(held).length > 0 && !!r.constrains?.length && r.constrains.every(v => v in held)

  const requirementAnswer = (row) => ({ ref: row.ref, asks: requirementShort(row).name, answer: SAYS[row.status], why: [unclear[row.ref] ?? requirementWhy(row)], ...(forTheOneBefore(row) ? { formulaOfTheDeviceBefore: true } : {}) })

  function checkAnswer(row) {
    const lines = [...armCheckLines(row), ...cameraCheckLines(row), ...gripCheckLines(row), ...gapCheckLines(row), ...row.needs.map(n => `needs: ${n}`)]
    return { ref: row.ref, asks: checkQuestion(row) ?? checkShort(row), answer: SAYS[row.status], ...(lines.length ? { why: lines.slice(0, MOST_REASONS) } : {}) }
  }

  /** What becomes of every part that lies in the tray: on the bar it stands beside the answers and is counted with none. Null = nobody said how they lie. */
  function partsIn(values) {
    const survey = asking.supply(values)
    if (!survey) return null
    let step = survey.next()
    while (!step.done) step = survey.next()
    const supply = step.value
    return supply && ('blockedBy' in supply ? `cannot tell, for this is missing: ${supply.blockedBy.join(', ')}` : supplyWords(supply))
  }

  const rowsFor = (values) => service.rowsOfMany(values, asking.toShow(values, asking.answers(values)))

  /**
   * How far out everything is a yes, beginning at one ring, and what stops it there. What becomes of the other parts in the tray is not asked.
   * `oneMove`: where it stops at that first ring, the values that would do it by themselves, each with where.
   */
  function reach(given, first = RINGS[0]) {
    const values = whole(given), { requirements, checks } = rowsFor(values), ring = ringsOf({ requirements, checks, open: [...open] })
    for (const ref in unclear) ring.set(ref, RING_OF_KIND.camera)   // no picture says where it belongs, or the camera does not
    const outward = RINGS.slice(RINGS.indexOf(first))
    const not = [...requirements.map(requirementAnswer), ...checks.map(checkAnswer)].filter(a => a.answer !== 'yes')
    const stopsAt = outward.find(r => not.some(a => ring.get(a.ref) === r)) ?? null
    const says = countWords([...requirements, ...checks], [...open]), nearer = not.filter(a => !outward.includes(ring.get(a.ref))).map(a => a.ref)
    const mine = asking.questions.filter(q => ring.get(q.id) === first), others = new Set(asking.questions.filter(q => !mine.includes(q)).map(q => q.id))
    const oneMove = stopsAt !== first || first === RING_OF_KIND.arm ?   // for an arm that is a search of its own: `find`
      {} : Object.fromEntries(knobs.filter(k => !(k.ref in held) && mine.some(q => q.reads.includes(k.ref))).flatMap(k => {
      const steps = rangeOf(asking, values, k, others)
      let step = steps.next()
      while (!step.done) step = steps.next()
      return step.value.length ? [[k.ref, step.value.map(r => `${r.from} to ${r.to}${k.unit ? ` ${k.unit}` : ''}`)]] : []
    }))
    return { says, oneMove, nearer, yes: requirements.length + checks.length - not.length, stopsAt, because: not.filter(a => ring.get(a.ref) === stopsAt), fartherOut: not.filter(a => ring.get(a.ref) !== stopsAt && outward.includes(ring.get(a.ref))).map(a => a.ref) }
  }

  /** Every answer to these values. */
  function answer(given) {
    const values = whole(given)
    const { requirements, checks } = rowsFor(values)
    const rows = [...requirements, ...checks], partsInTray = partsIn(values)
    return {
      says: countWords(rows, [...open]),
      values,
      answers: [...requirements.map(requirementAnswer), ...checks.map(checkAnswer)].map(a => (notMeasured.some(n => n.of.includes(a.ref)) ? { ...a, provisional: true } : a)),
      ...(partsInTray ? { partsInTray } : {}),
    }
  }

  return {
    /** What can be moved, what is asked, and what was kept before. */
    describe: () => ({
      ...(unread ? { notReadWhole: unread } : {}),
      values: knobs.map(({ ref, unit, description, scale, decided }) => ({
        ref, ...(description ? { means: description } : {}), ...(unit ? { unit } : {}), from: scale.from, to: scale.to, step: scale.step, decided, startsAt: start[ref],
      })),
      // For whoever asks a person which of it may move (ADR-269).
      things: movableThings(doc),
      now: answer({}),
      // Once here, not beside every answer that stands on them: the list is the longest thing there is to say.
      ...(notMeasured.length ? { notMeasured: notMeasured.map(({ name, value, unit }) => `${name}: ${value}${unit ? ` ${unit}` : ''}`) } : {}),
      ...(waiting.length ? { waitForAFact: waiting } : {}),
      kept: (doc.valueSets ?? []).map(s => ({ name: setLabel(s.ref), values: s.values, ...(s.by ? { by: s.by } : {}), ...(s.note ? { note: s.note } : {}) })),
    }),
    values: knobs.map(k => k.ref).filter(ref => !(ref in held)),
    answer,
    reach,
    whole,

    /**
     * The fewest changes that make every answer yes, beginning at these values.
     * @param {Record<string, number>} given
     * @param {{fixed: string[], goOn: () => boolean}} how  `goOn` false = the time is up
     * @param {() => Promise<void>} pause  lets a cancelled call be heard; it throws to end the search
     */
    async find(given, { fixed, goOn }, pause) {
      const values = whole(given)
      for (const ref of fixed) whole({ [ref]: values[ref] })   // says so when it is no value of this cell
      if (asking.refusals(values, open).length === 0) return { found: 'nothing has to change', ...answer(given) }
      const loose = { ...asking, knobs: knobs.filter(k => !fixed.includes(k.ref) && !(k.ref in held)) }
      const steps = proposalFrom(loose, values, open, doc.requirements ?? [], null, goOn)
      let proposal = null, since = performance.now()
      while (proposal === null) {
        const step = steps.next()
        if (step.done) proposal = step.value
        else if (performance.now() - since > SLICE) { await pause(); since = performance.now() }
      }
      const moves = (/** @type {{changed: string[], values: Record<string, number>}} */ p) => p.changed.map(ref => ({ ref, from: values[ref], to: p.values[ref] }))
      if (proposal.kind === 'found') return { found: 'yes', changes: moves(proposal), ...answer(proposal.values) }
      const { concession } = proposal, gives = concession && doc.requirements.find(r => r.ref === concession.requirement)
      return {
        found: proposal.stopped ? 'not in the time there was: there may be one' : 'no combination at the places tried',
        tried: proposal.tried,
        ...(concession ? { ifOneGives: { requirement: concession.requirement, asks: gives.criterion.value, wouldBe: concession.kpi, changes: moves(concession) } } : {}),
      }
    },
  }
}
