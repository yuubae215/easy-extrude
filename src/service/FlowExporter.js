/**
 * FlowExporter — what is moved, as a BPMN 2.0 file that bpmn.io and other editors open and
 * change (ADR-247, ADR-248).
 *
 * Read from what a person declared (`domain/flowGraph`) and nothing else: what nobody said is
 * written as not declared. Who carries is a lane; one move is a row of tasks in it. No start or
 * end is drawn, for nothing says in what order two moves run. A place things lie in is a data
 * store, the nearest thing BPMN has, drawn once: whoever shares it is joined through it.
 *
 * Pure: no THREE, no DOM, no I/O.
 */
import { TRANSFER_STEP } from '../domain/transfer.js'
import { CARRIER } from '../domain/flowGraph.js'
import { localize } from '../context/SynonymQuotient.js'

/** @typedef {import('../domain/flowGraph.js').FlowGraph} FlowGraph */

const STEP_NAME = Object.freeze({ [TRANSFER_STEP.INSPECT]: 'Inspect', [TRANSFER_STEP.PROCESS]: 'Process' })

const xml = (/** @type {string} */ s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;')

/** What a place is, in words. */
export function placeWords(/** @type {{node: {kind?: string, arrangement?: string}|null, placeType: string|null, missing: boolean}} */ { node, placeType, missing }) {
  if (missing) return 'not on the screen'
  if (!node?.kind && placeType) return placeType.toLowerCase()
  return node?.kind ? [node.kind, node.arrangement].filter(Boolean).map(w => localize(w, 'en')).join(', ') : 'kind not declared'
}

/** The drawing's measures, px: BPMN editors draw a task 100 × 80 and a data store 50 × 50. */
const TASK = Object.freeze({ w: 100, h: 80 }), STORE = 50, PLACE_W = 130, GAP = 40, STEP_X = 150
/** A row of a lane: a free band for lines that pass by, the shapes, and room for names and notes under them. */
const ROW = Object.freeze({ h: 190, band: 12, middle: 75 })
const LEFT = 160, TOP = 80, HEAD = 30, NOTE = Object.freeze({ w: 200, h: 40 })

/**
 * @param {string} name  the diagram's
 * @param {FlowGraph} graph
 * @returns {{text: string, left: string[]}|null}  `left` = who is not in it, as sentences;
 *   null when nobody said that anything is moved
 */
export function flowBpmn(name, { lanes, places, moves }) {
  if (!moves.length) return null
  let n = 0
  const id = (/** @type {string} */ kind) => `${kind}_${++n}`
  /** @type {string[]} */
  const stores = [], flowNodes = [], flows = [], notes = [], shapes = [], edges = []
  const shape = (/** @type {string} */ of, x, y, w, h, more = '') => shapes.push(`<bpmndi:BPMNShape id="${of}_di" bpmnElement="${of}"${more}><dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" /></bpmndi:BPMNShape>`)
  const edge = (/** @type {string} */ of, /** @type {number[][]} */ points) => edges.push(`<bpmndi:BPMNEdge id="${of}_di" bpmnElement="${of}">${points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join('')}</bpmndi:BPMNEdge>`)

  // Who carries something, each as high as what stands in it.
  const inside = /** @type {string[][]} */ (lanes.map(() => []))
  const rows = lanes.map((_, i) => Math.max(0, ...[...places, ...moves].filter(o => o.lane === i).map(o => o.slot + 1)))
  let y = TOP
  const laneTop = rows.map(r => { const top = y; y += r * ROW.h; return top })
  const middleOf = (/** @type {{lane: number, slot: number}} */ o) => laneTop[o.lane] + o.slot * ROW.h + ROW.middle

  // From left to right: the places of a rank, then the moves that take from them.
  const tasksOf = (/** @type {typeof moves[0]} */ m) => (m.steps?.length ?? 0) + 2
  const placeX = /** @type {number[]} */ ([]), moveX = /** @type {number[]} */ ([])
  let x = LEFT + 2 * HEAD + GAP / 2
  for (let r = 0; r <= Math.max(...places.map(p => p.rank)); r++) {
    placeX.push(x)
    moveX.push(x + PLACE_W + GAP)
    const long = Math.max(0, ...moves.filter(m => m.rank === r).map(tasksOf))
    x += PLACE_W + GAP + (long ? (long - 1) * STEP_X + TASK.w + GAP : 0)
  }
  const width = x - LEFT

  const drawn = new Map(places.map(p => {
    const label = `${p.missing ? '?' : p.name}\n(${placeWords(p)})`, store = id('DataStore'), ref = id('Place')
    stores.push(`<bpmn:dataStore id="${store}" name="${xml(label)}" />`)
    flowNodes.push(`<bpmn:dataStoreReference id="${ref}" name="${xml(label)}" dataStoreRef="${store}" />`)
    const left = placeX[p.rank] + (PLACE_W - STORE) / 2, middle = middleOf(p)
    shapes.push(`<bpmndi:BPMNShape id="${ref}_di" bpmnElement="${ref}"><dc:Bounds x="${left}" y="${middle - STORE / 2}" width="${STORE}" height="${STORE}" />` +
      `<bpmndi:BPMNLabel><dc:Bounds x="${placeX[p.rank]}" y="${middle + STORE / 2 + 5}" width="${PLACE_W}" height="40" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>`)
    return [p.id, { ref, rank: p.rank, left, right: left + STORE, middle, band: middle - ROW.middle + ROW.band }]
  }))

  /** From the right of one to the left of the other; past anything between them along the free band. */
  const join = (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2, /** @type {boolean} */ next, /** @type {number} */ band) => {
    const out = x1 + 14, back = x2 - 14
    if (next) return y1 === y2 ? [[x1, y1], [x2, y2]] : [[x1, y1], [back, y1], [back, y2], [x2, y2]]
    return [[x1, y1], [out, y1], [out, band], [back, band], [back, y2], [x2, y2]]
  }

  for (const m of moves) {
    const names = ['Pick', ...(m.steps ?? []).map(s => STEP_NAME[/** @type {'inspect'|'process'} */ (s)]), 'Place']
    const tasks = names.map(() => id('Task')), ties = tasks.slice(1).map(() => id('Flow')), middle = middleOf(m)
    const at = (/** @type {number} */ i) => moveX[m.rank] + i * STEP_X
    inside[m.lane].push(...tasks)
    ties.forEach((tie, i) => {
      flows.push(`<bpmn:sequenceFlow id="${tie}" sourceRef="${tasks[i]}" targetRef="${tasks[i + 1]}" />`)
      edge(tie, [[at(i) + TASK.w, middle], [at(i + 1), middle]])
    })
    const from = drawn.get(m.from), to = drawn.get(m.to), end = at(tasks.length - 1) + TASK.w
    const property = id('Property'), take = id('Take'), put = id('Put')
    edge(take, join(from.right, from.middle, at(0), middle, true, 0))
    edge(put, join(end, middle, to.left, to.middle, to.rank === m.rank + 1, to.band))
    tasks.forEach((task, i) => {
      const ends = i === 0
        ? `<bpmn:property id="${property}" name="__targetRef_placeholder" /><bpmn:dataInputAssociation id="${take}"><bpmn:sourceRef>${from.ref}</bpmn:sourceRef><bpmn:targetRef>${property}</bpmn:targetRef></bpmn:dataInputAssociation>`
        : i === tasks.length - 1 ? `<bpmn:dataOutputAssociation id="${put}"><bpmn:targetRef>${to.ref}</bpmn:targetRef></bpmn:dataOutputAssociation>` : ''
      flowNodes.push(`<bpmn:task id="${task}" name="${names[i]}">${i > 0 ? `<bpmn:incoming>${ties[i - 1]}</bpmn:incoming>` : ''}${ties[i] ? `<bpmn:outgoing>${ties[i]}</bpmn:outgoing>` : ''}${ends}</bpmn:task>`)
      shape(task, at(i), middle - TASK.h / 2, TASK.w, TASK.h)
    })
    if (m.steps === null) {
      const of = id('Note'), tie = id('Association'), top = middle + TASK.h / 2 + 16
      notes.push(`<bpmn:textAnnotation id="${of}"><bpmn:text>What happens between Pick and Place is not declared</bpmn:text></bpmn:textAnnotation>`,
        `<bpmn:association id="${tie}" associationDirection="None" sourceRef="${tasks[0]}" targetRef="${of}" />`)
      shape(of, at(0) + 30, top, NOTE.w, NOTE.h)
      edge(tie, [[at(0) + 20, middle + TASK.h / 2], [at(0) + 30, top + 10]])
    }
  }

  const laneSet = lanes.map((lane, i) => {
    if (!rows[i]) return ''
    const of = id('Lane'), who = lane.kind === CARRIER.PERSON ? 'person' : lane.model
    shapes.unshift(`<bpmndi:BPMNShape id="${of}_di" bpmnElement="${of}" isHorizontal="true"><dc:Bounds x="${LEFT + HEAD}" y="${laneTop[i]}" width="${width - HEAD}" height="${rows[i] * ROW.h}" /></bpmndi:BPMNShape>`)
    return `<bpmn:lane id="${of}" name="${xml(who && who !== lane.name ? `${lane.name} · ${who}` : lane.name)}">${inside[i].map(o => `<bpmn:flowNodeRef>${o}</bpmn:flowNodeRef>`).join('')}</bpmn:lane>`
  }).join('')
  const text = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" exporter="easy-extrude">
${stores.join('\n')}
<bpmn:collaboration id="Collaboration_1"><bpmn:participant id="Participant_1" name="${xml(name)}" processRef="Process_1" /></bpmn:collaboration>
<bpmn:process id="Process_1" isExecutable="false">
<bpmn:laneSet id="LaneSet_1">${laneSet}</bpmn:laneSet>
${[...flowNodes, ...flows, ...notes].join('\n')}
</bpmn:process>
<bpmndi:BPMNDiagram id="Diagram_1"><bpmndi:BPMNPlane id="Plane_1" bpmnElement="Collaboration_1">
<bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true"><dc:Bounds x="${LEFT}" y="${TOP}" width="${width}" height="${y - TOP}" /></bpmndi:BPMNShape>
${[...shapes, ...edges].join('\n')}
</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>
`
  return { text, left: lanes.filter((_, i) => !moves.some(m => m.lane === i)).map(l => `${l.kind} "${l.name}": nothing says what it moves`) }
}
