/**
 * FlowExporter — what the robots move, as a BPMN 2.0 file that bpmn.io and other editors
 * open and change (ADR-247).
 *
 * Read from what a person declared (`domain/transfer`, `domain/flowNode`) and nothing else:
 * what nobody said is written as not declared. A robot is a lane; one transfer is one row of
 * it, from its own start to its own end, for nothing says in what order two transfers run.
 * A place things lie in is a data store, the nearest thing BPMN has. Two robots that share a
 * place are joined through it.
 *
 * Pure: no THREE, no DOM, no I/O.
 */
import { resolveRobots } from '../domain/robotFrames.js'
import { resolveTransfers, TRANSFER_STEP } from '../domain/transfer.js'
import { robotModelOf, ROBOT_MODEL_STATE } from '../domain/robotModel.js'
import { localize } from '../context/SynonymQuotient.js'

/** @typedef {import('../domain/transfer.js').ResolvedTransfer} ResolvedTransfer */
/** @typedef {{label: string, transfers: ReadonlyArray<ResolvedTransfer>}} FlowLane */
/** @typedef {{lanes: FlowLane[], says: Record<string, string>, left: string[]}} Flow  `says` = place id → what it is, in words */

const STEP_NAME = Object.freeze({ [TRANSFER_STEP.INSPECT]: 'Inspect', [TRANSFER_STEP.PROCESS]: 'Process' })

/** How far down the chain a robot stands: 0 = it takes from no other robot. */
function depths(/** @type {FlowLane[]} */ lanes) {
  const depth = lanes.map(() => 0)
  // As many rounds as there are lanes: a ring stops there instead of going round for ever.
  for (let round = 1; round < lanes.length; round++) lanes.forEach((lane, i) => {
    lanes.forEach((other, k) => {
      if (k !== i && other.transfers.some(o => lane.transfers.some(t => t.from === o.to))) depth[i] = Math.min(lanes.length, Math.max(depth[i], depth[k] + 1))
    })
  })
  return depth
}

/**
 * What of the scene is flow.
 * @param {Iterable<any>} objects  the scene's
 * @returns {Flow}  lanes in the order things pass; `left` = sentences for a person
 */
export function flowOf(objects) {
  const all = [...objects], left = []
  /** @type {FlowLane[]} */
  const lanes = []
  for (const robot of /** @type {any[]} */ (resolveRobots(all))) {
    const transfers = resolveTransfers(robot.baseFrame, all)
    if (!transfers.length) { left.push(`robot "${robot.label}": nothing says what it moves`); continue }
    const model = robotModelOf(robot.baseFrame)
    lanes.push({ label: model.state === ROBOT_MODEL_STATE.DECLARED ? `${robot.label} · ${model.model.label}` : robot.label, transfers })
  }
  const depth = depths(lanes)
  /** @type {Record<string, string>} */
  const says = {}
  for (const o of all) {
    const node = o.flowNode
    says[o.id] = node?.kind ? [node.kind, node.arrangement].filter(Boolean).map(w => localize(w, 'en')).join(', ') : 'kind not declared'
  }
  return { lanes: lanes.map((lane, i) => ({ lane, at: depth[i] })).sort((a, b) => a.at - b.at).map(l => l.lane), says, left }
}

const xml = (/** @type {string} */ s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;')

/** The drawing's measures, px: BPMN editors draw a task 100 × 80, an event 36, a data store 50 × 50. */
const TASK = Object.freeze({ w: 100, h: 80 }), EVENT = 36, STORE = 50
const STEP_X = 150, ROW = 250, LEFT = 160, HEAD = 30, NOTE = Object.freeze({ w: 210, h: 44 })

/**
 * @param {string} name  the diagram's
 * @param {Flow} flow
 * @returns {string|null}  null when nobody said that anything is moved
 */
export function flowBpmn(name, { lanes, says }) {
  if (!lanes.length) return null
  let n = 0
  const id = (/** @type {string} */ kind) => `${kind}_${++n}`
  /** @type {string[]} */
  const stores = [], flowNodes = [], flows = [], notes = [], shapes = [], edges = [], laneSet = []
  const shape = (/** @type {string} */ of, x, y, w, h, more = '') => shapes.push(`<bpmndi:BPMNShape id="${of}_di" bpmnElement="${of}"${more}><dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" /></bpmndi:BPMNShape>`)
  /** A shape whose name stands under it. */
  const named = (/** @type {string} */ of, x, y, size) => shapes.push(`<bpmndi:BPMNShape id="${of}_di" bpmnElement="${of}"><dc:Bounds x="${x}" y="${y}" width="${size}" height="${size}" />` +
    `<bpmndi:BPMNLabel><dc:Bounds x="${x + size / 2 - 65}" y="${y + size + 5}" width="130" height="40" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>`)
  const edge = (/** @type {string} */ of, /** @type {number[][]} */ points) => edges.push(`<bpmndi:BPMNEdge id="${of}_di" bpmnElement="${of}">${points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join('')}</bpmndi:BPMNEdge>`)

  /** Each place once, however often it is drawn. @type {Map<string, string>} */
  const places = new Map()
  /** The place put to in the row above, where it was drawn. @type {{place: string, ref: string, x: number}|null} */
  let above = null
  let row = 0, right = 0
  const laneBoxes = /** @type {{of: string, y: number, h: number}[]} */ ([])
  const poolX = LEFT, top = 80

  for (const lane of lanes) {
    const inLane = /** @type {string[]} */ ([]), laneTop = top + row * ROW
    let below = /** @type {typeof above} */ (null)
    for (const t of lane.transfers) {
      const y = top + row * ROW + 40, middle = y + TASK.h / 2
      const shared = above && !t.missing.includes('from') && above.place === t.from ? above : null
      const storeMiddle = y - ROW + TASK.h + 60   // of the place in the row above
      let x = shared ? shared.x - TASK.w / 2 : LEFT + HEAD * 2 + 110

      /** A place, drawn under the task at `atX`. */
      const place = (/** @type {'from'|'to'} */ end, /** @type {number} */ atX) => {
        const of = t[end], label = `${end === 'from' ? t.fromLabel : t.toLabel}\n(${says[of] ?? 'not on the screen'})`
        if (!places.has(of)) { const store = id('DataStore'); places.set(of, store); stores.push(`<bpmn:dataStore id="${store}" name="${xml(label)}" />`) }
        const ref = id('Place')
        flowNodes.push(`<bpmn:dataStoreReference id="${ref}" name="${xml(label)}" dataStoreRef="${places.get(of)}" />`)
        inLane.push(ref)
        named(ref, atX + TASK.w / 2 - STORE / 2, y + TASK.h + 35, STORE)
        return { place: of, ref, x: atX + TASK.w / 2 }
      }
      const note = (/** @type {string} */ text, /** @type {string} */ about, /** @type {number} */ atX) => {
        const of = id('Note'), tie = id('Association')
        notes.push(`<bpmn:textAnnotation id="${of}"><bpmn:text>${xml(text)}</bpmn:text></bpmn:textAnnotation>`,
          `<bpmn:association id="${tie}" associationDirection="None" sourceRef="${about}" targetRef="${of}" />`)
        shape(of, atX + TASK.w / 2 + 45, y + TASK.h + 40, NOTE.w, NOTE.h)
        edge(tie, [[atX + TASK.w - 15, y + TASK.h], [atX + TASK.w / 2 + 45, y + TASK.h + 55]])
      }

      const names = ['Pick', ...(t.steps ?? []).map(s => STEP_NAME[/** @type {'inspect'|'process'} */ (s)]), 'Place']
      const start = id('Start'), end = id('End'), tasks = names.map(() => id('Task')), line = [start, ...tasks, end]
      const ties = line.slice(1).map(() => id('Flow'))
      ties.forEach((tie, i) => flows.push(`<bpmn:sequenceFlow id="${tie}" sourceRef="${line[i]}" targetRef="${line[i + 1]}" />`))
      inLane.push(...line)

      const eventX = x - 50 - EVENT
      flowNodes.push(`<bpmn:startEvent id="${start}"><bpmn:outgoing>${ties[0]}</bpmn:outgoing></bpmn:startEvent>`)
      shape(start, eventX, middle - EVENT / 2, EVENT, EVENT)
      edge(ties[0], [[eventX + EVENT, middle], [x, middle]])
      tasks.forEach((task, i) => {
        const first = i === 0, last = i === tasks.length - 1, property = id('Property'), how = id('Link')
        let link = ''
        if (first && t.missing.includes('from')) note('The place it picks at is not on the screen', task, x)
        else if (first) {
          const from = shared ?? place('from', x)
          link = `<bpmn:property id="${property}" name="__targetRef_placeholder" /><bpmn:dataInputAssociation id="${how}"><bpmn:sourceRef>${from.ref}</bpmn:sourceRef><bpmn:targetRef>${property}</bpmn:targetRef></bpmn:dataInputAssociation>`
          // The place of the row above has its name under it: go round the name.
          edge(how, shared ? [[from.x + STORE / 2, storeMiddle], [from.x + 85, storeMiddle], [from.x + 85, y - 15], [from.x, y - 15], [from.x, y]] : [[from.x, y + TASK.h + 35], [from.x, y + TASK.h]])
        }
        if (last && t.missing.includes('to')) note('The place it puts to is not on the screen', task, x)
        else if (last) {
          below = place('to', x)
          link = `<bpmn:dataOutputAssociation id="${how}"><bpmn:targetRef>${below.ref}</bpmn:targetRef></bpmn:dataOutputAssociation>`
          edge(how, [[below.x, y + TASK.h], [below.x, y + TASK.h + 35]])
        }
        if (first && t.steps === null) note('What happens between Pick and Place is not declared', task, x)
        flowNodes.push(`<bpmn:task id="${task}" name="${names[i]}"><bpmn:incoming>${ties[i]}</bpmn:incoming><bpmn:outgoing>${ties[i + 1]}</bpmn:outgoing>${link}</bpmn:task>`)
        shape(task, x, y, TASK.w, TASK.h)
        // Room for the note between the two places it stands between.
        const step = first && t.steps === null ? STEP_X + 170 : STEP_X
        edge(ties[i + 1], [[x + TASK.w, middle], [last ? x + TASK.w + 50 : x + step, middle]])
        x += last ? TASK.w + 50 : step
      })
      flowNodes.push(`<bpmn:endEvent id="${end}"><bpmn:incoming>${ties.at(-1)}</bpmn:incoming></bpmn:endEvent>`)
      shape(end, x, middle - EVENT / 2, EVENT, EVENT)
      right = Math.max(right, x + EVENT + (t.missing.includes('to') ? NOTE.w : 0))
      above = below
      below = null
      row++
    }
    const of = id('Lane')
    laneSet.push(`<bpmn:lane id="${of}" name="${xml(lane.label)}">${inLane.map(i => `<bpmn:flowNodeRef>${i}</bpmn:flowNodeRef>`).join('')}</bpmn:lane>`)
    laneBoxes.push({ of, y: laneTop, h: lane.transfers.length * ROW })
  }

  const width = right + 50 - poolX
  const laneShapes = laneBoxes.map(({ of, y, h }) => `<bpmndi:BPMNShape id="${of}_di" bpmnElement="${of}" isHorizontal="true"><dc:Bounds x="${poolX + HEAD}" y="${y}" width="${width - HEAD}" height="${h}" /></bpmndi:BPMNShape>`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" exporter="easy-extrude">
${stores.join('\n')}
<bpmn:collaboration id="Collaboration_1"><bpmn:participant id="Participant_1" name="${xml(name)}" processRef="Process_1" /></bpmn:collaboration>
<bpmn:process id="Process_1" isExecutable="false">
<bpmn:laneSet id="LaneSet_1">${laneSet.join('')}</bpmn:laneSet>
${[...flowNodes, ...flows, ...notes].join('\n')}
</bpmn:process>
<bpmndi:BPMNDiagram id="Diagram_1"><bpmndi:BPMNPlane id="Plane_1" bpmnElement="Collaboration_1">
<bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true"><dc:Bounds x="${poolX}" y="${top}" width="${width}" height="${row * ROW}" /></bpmndi:BPMNShape>
${[...laneShapes, ...shapes, ...edges].join('\n')}
</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>
`
}
