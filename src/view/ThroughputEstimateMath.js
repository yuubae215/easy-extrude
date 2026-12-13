/**
 * ThroughputEstimateMath — the throughput estimate of one transfer, said as one
 * line under the transfer's row on the robot's panel (ADR-178 S3a).
 *
 * ## It says the answer, it decides none
 *
 * Every number comes from `domain/throughputEstimate.estimateThroughput` (via
 * `domain/transfer.transferEstimates`): the kind of answer, the swing, the
 * seconds per case, the rows used. This module only words them. There is one
 * sentence per answer kind (D7 — four, closed); an answer kind this table does
 * not know throws, so a fifth kind added to the domain cannot reach the screen
 * as a blank line (原則 #31).
 *
 * ## The estimate is worded as an estimate (D6)
 *
 * It is the FRONT's answer, interpolated between measured rows — never a
 * measurement and never the engine's judgement. The sentence says "estimated"
 * and names its basis (the measured swings it was read between, or the one row
 * it sits on) and the rows' provenance, so a reader can see what it rests on.
 *
 * ## No matching row names what does not match
 *
 * "No measured row" alone leaves the reader to guess which declaration to
 * change. The sentence names each condition that no row of the table has
 * (e.g. robot model UR5e — rows exist for UR20), and, when every condition is
 * in the table on its own but no row has them together, says so.
 *
 * Pure (no THREE / no DOM): node --test runs it.
 *
 * @module view/ThroughputEstimateMath
 */

import { ESTIMATE_KIND, MEASURED_THROUGHPUT_ROWS, CONDITION_UNKNOWN, AZIMUTH_J1_TOLERANCE_DEG, stepsKey, rowMatchesNodes } from '../domain/throughputEstimate.js'
import { robotModelById, isRobotModelId } from '../domain/robotModel.js'
import { nameOfPattern, nameOfPair, patternOfPair } from '../domain/transferTask.js'
import { localize } from '../context/SynonymQuotient.js'

/** The catalog's name for a robot model id (the id itself when it is not in the catalog). */
const catalogLabel = (id) => (isRobotModelId(id) ? robotModelById(id).label : id)

/** How a condition is named in a sentence — the closed set of `estimateThroughput`'s conditions. */
const CONDITION_LABEL = Object.freeze({
  nodes:               'node pair',
  moving:              'moving nodes',
  robotModel:          'robot model',
  cameraConfiguration: 'camera',
  steps:               'steps between',
})

/** Words for a condition's value on screen. Unlisted values are shown as they are. */
const VALUE_LABEL = Object.freeze({
  hand:  'on the hand',
  fixed: 'fixed',
  none:  'none',
})

const valueText = (v) => VALUE_LABEL[v] ?? String(v)

// ── Node pairs, in words (ADR-181 S3) ───────────────────────────────────────
// The words are the dictionary's English forms (`QUOTIENT_TABLE`, materialFlow).

/** One side of a pattern: "conveyor or fixture (arranged)". */
const sideText = (s) => `${s.kinds.map(k => localize(k, 'en')).join(' or ')} (${localize(s.arrangement, 'en')})`

/**
 * A node-pair pattern as said on screen: its task name when it is exactly one
 * row of the name table, else the combination ("container (bulk) → pallet (stacked)").
 * @param {import('../domain/transferTask.js').PairPattern} p
 */
export function pairPatternText(p) {
  const name = nameOfPattern(p)
  return name ? localize(name, 'en') : `${sideText(p.from)} → ${sideText(p.to)}`
}

/**
 * A declared node pair as said on screen (its name, or the combination).
 * @param {import('../domain/transferTask.js').NodePair} pair
 */
export function nodePairText(pair) {
  const name = nameOfPair(pair)
  return name ? localize(name, 'en') : pairPatternText(patternOfPair(pair))
}
const deg = (v) => `${Math.round(v)}°`
const round1 = (v) => Math.round(v * 10) / 10
/** A band [min, max] as one number when it is (nearly) one, else "min–max". */
const band = (min, max, fmt) => (fmt(min) === fmt(max) ? fmt(min) : `${fmt(min)}–${fmt(max)}`)

/**
 * The conditions that keep `conditions` from matching any row, each with the
 * values the table does have — or `[]` when every condition is in the table
 * on its own and only the combination is missing.
 *
 * @param {{nodePair?: any, task?: string|null, robotModel: string|null, cameraConfiguration: string|null, steps?: ReadonlyArray<string>|null, moving?: boolean|null}} conditions
 * @param {ReadonlyArray<{nodePairs: ReadonlyArray<any>, robotModel: string, cameraConfiguration: string, steps?: readonly string[], moving?: boolean}>} rows
 * @returns {Array<{condition: string, value: string|null, tableHas: string[]}>}
 */
export function unmatchedConditions(conditions, rows = MEASURED_THROUGHPUT_ROWS) {
  const valuesOf = {
    robotModel:          rows.map(r => r.robotModel),
    cameraConfiguration: rows.map(r => r.cameraConfiguration),
  }
  const out = []
  // ADR-181 S3 (D7): the node pair, read off the rows' patterns. Without a
  // declared pair the migration-time task stands in (D6); with neither, the
  // pair is undeclared.
  const nodes = { nodePair: conditions.nodePair ?? null, task: conditions.task ?? null }
  if (!rows.some(r => rowMatchesNodes(r, nodes))) {
    const value = nodes.nodePair ? nodePairText(nodes.nodePair)
      : nodes.task != null ? `${localize(nodes.task, 'en')} (from the task — the nodes do not name it)`
        : null
    out.push({ condition: 'nodes', value, tableHas: [...new Set(rows.flatMap(r => r.nodePairs.map(pairPatternText)))] })
  }
  // ADR-181 S3 Q4 (a): a declared moving node, when no row moved
  const moving = conditions.moving ?? null
  if (moving != null && !rows.some(r => r.moving === moving)) {
    const said = (m) => (m ? 'a node moving' : 'still nodes')
    out.push({ condition: 'moving', value: said(moving), tableHas: [...new Set(rows.map(r => said(r.moving)))] })
  }
  // ADR-181 S2: the steps between, read off the rows (each row says what stood
  // between when it was measured — [] reads "nothing between"). Undeclared
  // steps are not a miss until S3.
  const steps = conditions.steps ?? null
  const stepsWords = (list) => (list.length === 0 ? 'nothing between' : stepsKey(list))
  if (Array.isArray(steps) && !rows.some(r => stepsKey(r.steps ?? []) === stepsKey(steps))) {
    out.push({ condition: 'steps', value: stepsWords(steps), tableHas: [...new Set(rows.map(r => stepsWords(r.steps ?? [])))] })
  }
  for (const condition of Object.keys(CONDITION_LABEL)) {
    if (condition === 'steps' || condition === 'nodes' || condition === 'moving') continue
    const value = conditions[condition] ?? null
    const tableHas = [...new Set(valuesOf[condition])].filter(v => v !== CONDITION_UNKNOWN)
    const known = value !== null && value !== CONDITION_UNKNOWN
    if (!known || !tableHas.includes(value)) out.push({ condition, value: known ? value : null, tableHas })
  }
  return out
}

/**
 * One line for one estimate. `tone` is 'estimate' for an estimate, 'gap' for
 * every answer that is not one (the panel styles a gap as muted text — it is
 * not an error in the layout).
 *
 * @param {{kind: string} & Record<string, any>} estimate  an `estimateThroughput` answer
 * @param {{rows?: ReadonlyArray<any>, azimuthError?: object|null}} [opts]  `rows`: the table (tests
 *   pass their own; the app never does). `azimuthError`: `transferEstimates`' measure of how far
 *   the azimuth misses J1 here (ADR-178 D3 — owner 2026-12-11 chose (b): say it under the number)
 * @returns {{tone: 'estimate'|'gap', text: string, basis: string|null, caution: string|null}}
 *   `caution` only ever qualifies an estimate (a gap has no number to be off)
 * @throws {Error} on an answer kind this module has no sentence for
 */
export function estimateLine(estimate, { rows = MEASURED_THROUGHPUT_ROWS, azimuthError = null } = {}) {
  const line = wordAnswer(estimate, rows)
  return { ...line, caution: line.tone === 'estimate' ? azimuthCaution(azimuthError) : null }
}

/**
 * The note under an estimate whose swing the azimuth may misread (ADR-178 D3):
 * nothing inside the line, a sentence past it, and a sentence when an end is
 * too close to the axis to compare at all (said, not skipped — 原則 #11).
 * @param {{deg: number|null, beyondTolerance?: boolean, insideOffset?: boolean}|null} e
 * @returns {string|null}
 */
export function azimuthCaution(e) {
  if (!e) return null
  if (e.insideOffset) {
    return 'J1 not checked — an end is closer to the robot\'s axis than its shoulder offset, so the swing is read as the azimuth difference only'
  }
  if (!e.beyondTolerance) return null
  return `The swing is read as the azimuth difference; for this arm J1 turns about ${deg(e.deg)} more or less here `
    + `(the two ends are at very different distances from the axis) — beyond the ${AZIMUTH_J1_TOLERANCE_DEG}° the estimate is accepted for, so it may be off`
}

/** The one sentence per answer kind (D7). */
function wordAnswer(estimate, rows) {
  switch (estimate?.kind) {
    case ESTIMATE_KIND.ESTIMATED: {
      const { swingDeg, secondsPerCase: s, casesPerHour: c, basis } = estimate
      const where = basis.rowCount === 1
        ? `measured at ${deg(basis.rowSwingDeg[0])}`
        : `interpolated between the rows measured at ${basis.rowSwingDeg.map(deg).join(' and ')}`
      return {
        tone: 'estimate',
        text: `≈ ${band(c.min, c.max, (v) => String(Math.round(v)))} cases/h (estimated) · ${band(s.min, s.max, (v) => String(round1(v)))} s/case · swing ${deg(swingDeg)}`,
        basis: `${where} — ${basis.provenance.join('; ')}`,
      }
    }
    case ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE: {
      const { swingDeg, measuredRangeDeg: r } = estimate
      const range = r.min === r.max ? `only ${deg(r.min)}` : `${deg(r.min)}–${deg(r.max)}`
      const text = swingDeg === null
        ? `No estimate — one end stands on the robot's own axis, so it has no swing (measured: ${range})`
        : `No estimate — swing ${deg(swingDeg)} is outside the measured range (${range}); not extrapolated`
      return { tone: 'gap', text, basis: null }
    }
    case ESTIMATE_KIND.NO_MATCHING_ROW: {
      const misses = unmatchedConditions(estimate.conditions, rows)
      const shown = (cond, v) => (cond === 'robotModel' ? catalogLabel(v) : valueText(v))
      const text = misses.length === 0
        ? 'No estimate — no measured row for this node pair, robot model and camera together'
        : 'No estimate — no measured row for ' + misses.map(({ condition, value, tableHas }) => {
          const label = CONDITION_LABEL[condition]
          const has = tableHas.map(v => shown(condition, v)).join(', ')
          return value === null
            ? `an undeclared ${label} (rows need: ${has})`
            : `${label} ${shown(condition, value)} (rows exist for: ${has})`
        }).join('; ')
      return { tone: 'gap', text, basis: null }
    }
    case ESTIMATE_KIND.NOT_DECLARED:
      return {
        tone: 'gap',
        text: `No estimate — the ${estimate.missing.join(' and ')} end${estimate.missing.length > 1 ? 's are' : ' is'} not in the scene`,
        basis: null,
      }
    default:
      throw new Error(`ThroughputEstimateMath: no sentence for estimate kind "${estimate?.kind}"`)
  }
}
