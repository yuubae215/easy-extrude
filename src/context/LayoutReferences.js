/**
 * LayoutReferences — what a `$fact` / `$decision` / `$variable` / `$expr` marker
 * inside `specification.layout` stands for. Pure (PHILOSOPHY #3).
 *
 * One reading, three users: the compiler (the 3D scene), the validator (the
 * checks — a check judges the thing where the decided value puts it, ADR-201 D3)
 * and the Cluster tab (which things a decision places, D5). The compiler alone
 * used to resolve, so a position written as a decision was drawn in 3D and at
 * the same time "not written" to every check.
 */

import { pictureCheckOf } from './WristCamera.js'
import { UNKNOWN, CONFLICT_REF_PREFIX } from './ContextDslSchema.js'
import { bodyRefOf, carriesSource, isPlacedOnFrame, solidsInWorld, withWhatHangs } from '../domain/placedOnFrame.js'
import { isTurned, quatOfTurns } from '../domain/turnedRotation.js'

/** Navigate an object along a path segment array; undefined if missing. */
export function navigate(obj, segments) {
  let node = obj
  for (const seg of segments) {
    if (node == null || typeof node !== 'object') return undefined
    node = node[seg]
  }
  return node
}

const byRef = (list) => new Map((list ?? []).map(e => [e.ref, e]))

/** The resolver of a document's own facts, decisions and variables. */
export const resolverOf = (/** @type {ContextDoc} */ doc) => makeResolver(byRef(doc?.given), byRef(doc?.decisions), byRef(doc?.variables))

/** Every marker a layout number can be written as. */
const MARKERS = Object.freeze(['$fact', '$decision', '$variable', '$expr'])

/**
 * A `$variable` nobody has decided yet (ADR-206 D1). Not a broken reference: the
 * document is valid and the thing it places has no position until a value is
 * decided, so whoever draws leaves the thing out and whoever judges says it is
 * not written.
 */
export class UndecidedVariable extends Error {
  constructor(ref) {
    super(`$variable "${ref}" has no decided value yet`)
    this.variable = ref
  }
}

/**
 * The decision that gives a variable its value, or null while there is none: one
 * that resolves the variable's conflict, or a joint one that names it. The last
 * one wins, as `decisionFor` reads a conflict's.
 * @param {Iterable<object>} decisions
 * @param {string} variable
 */
export function decisionOnVariable(decisions, variable) {
  return [...decisions].findLast(d =>
    d.nominals ? d.nominals[variable] !== undefined
      : d.resolves === `${CONFLICT_REF_PREFIX}${variable}` && d.nominal != null) ?? null
}

const UNDECIDED = '$undecided'

/**
 * The variable a position (or any map of numbers) of `layoutForChecks` waits for, or null.
 * @param {object|null|undefined} node
 * @returns {string|null}
 */
export const undecidedVariableIn = (node) =>
  Object.values(node ?? {}).find(v => v?.[UNDECIDED] !== undefined)?.[UNDECIDED] ?? null

/** The marker's key when the node is one, else null. */
export function markerOf(node) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return null
  const keys = Object.keys(node)
  return keys.length === 1 && MARKERS.includes(keys[0]) ? keys[0] : null
}

/**
 * The document's layout with its markers replaced by their values, for judging.
 * A marker that cannot be resolved (an unknown fact) stays a marker: whoever
 * needs that number then says it is missing, instead of the document failing.
 * One that waits for a variable becomes `{ $undecided: <variable> }`, so that the
 * answer can name what to decide (`undecidedVariableIn`). A body placed from a frame
 * comes out where it stands in the world (ADR-231), as every check reads a body.
 * @param {ContextDoc|null|undefined} doc
 * @returns {object|undefined}
 */
export const layoutForChecks = (doc) => solidsInWorld(valuesForChecks(doc?.specification?.layout, doc))

/**
 * A check's own numbers, read the same way (ADR-215 D3): how far away a picture is taken
 * is decided like where a thing stands, so it can be written as a marker too.
 * @param {object} predicate
 * @param {ContextDoc} doc
 * @returns {object}
 */
export function predicateForChecks(predicate, doc) {
  const asked = valuesForChecks(predicate, doc), picture = pictureUnder(predicate, doc), carry = carryUnder(predicate, doc)
  return { ...asked, ...(picture ? { picture: valuesForChecks(picture, doc) } : {}), ...(carry ? { carry: predicateForChecks(carry, doc) } : {}) }
}

/** The checks on a way that `can_carry` finds. */
export const ON_THE_WAY = Object.freeze(['stays_held', 'joints_keep_up'])

/** What a check `ON_THE_WAY` asks about: the carrying of the same part by the same robot to the same place, read from the check that asks for it (ADR-228). @returns {object|null} */
export const carryUnder = (predicate, /** @type {ContextDoc} */ doc) => (ON_THE_WAY.includes(predicate?.kind) && (doc?.acceptance ?? []).find(({ predicate: c }) =>
  c?.kind === 'can_carry' && c.robot === predicate.robot && c.target === predicate.target && c.place === predicate.place)?.predicate) || null

/** The check that asks how the part is held on the way of this carrying, or null. @param {object} carry  its predicate @returns {object|null} */
export const heldCheckOf = (carry, /** @type {ContextDoc} */ doc) => (doc?.acceptance ?? []).find(c => c.predicate?.kind === 'stays_held' && carryUnder(c.predicate, doc) === carry) ?? null

/** What `can_carry` asks about besides itself: the picture its cycle begins and ends with, read from the check that asks for it (ADR-223). @returns {object|null} */
export const pictureUnder = (predicate, /** @type {ContextDoc} */ doc) => (predicate?.kind === 'can_carry' && pictureCheckOf(doc, predicate.robot)?.predicate) || null

/** Markers replaced by their values, and nothing else: a body placed from a frame is still said from there. @param {any} node @param {ContextDoc} doc */
export function valuesForChecks(node, doc) {
  const resolver = resolverOf(doc)
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk)
    if (node === null || typeof node !== 'object') return node
    if (markerOf(node)) {
      try { return resolveNode(node, resolver) } catch (e) { return e instanceof UndecidedVariable ? { [UNDECIDED]: e.variable } : node }
    }
    const read = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]))
    if (isTurned(read.rotation)) {
      const waits = read.rotation.turns.map(t => undecidedVariableIn(t)).find(Boolean)
      // Which way it faces waits for a value: so does all that is asked about where it is.
      if (waits) return { ...read, position: { x: { [UNDECIDED]: waits } } }
      if (read.rotation.turns.every(t => typeof t.by === 'number')) read.rotation = quatOfTurns(read.rotation)
    }
    return read
  }
  return walk(node)
}

/** The names one marker reads, without their paths; `[]` for a fact marker or none. */
function namesIn(node) {
  const marker = markerOf(node)
  if (marker === '$expr') return pathsInExpr(node.$expr).map(headOf)
  return marker === '$decision' || marker === '$variable' ? [headOf(node[marker])] : []
}
/**
 * The names an expression reads, whether or not it can be worked out here. A requirement may
 * name a function only a solver knows, `motion_time(v_x, v_y)`: what it reads is still told
 * (Issue 619). Reading it as arithmetic threw, and a button that asked did nothing.
 * @param {string} source
 */
const pathsInExpr = (source) => source.match(/[A-Za-z_][\w.]*/g) ?? []
const headOf = (path) => String(path).split('.')[0]

/**
 * The decisions one marker reads — by name, or through a variable they decide.
 * @param {object} node
 * @param {Map<string, object>} decisions  ref → decision
 * @returns {string[]}
 */
export function decisionRefsOf(node, decisions) {
  return [...new Set(namesIn(node).flatMap(name =>
    decisions.has(name) ? [name] : [decisionOnVariable(decisions.values(), name)?.ref ?? []].flat()))]
}

/**
 * Every variable whose value the markers under a node read, decided or not, by its own name
 * or through a decision on it (ADR-215 D3).
 * @param {any} node
 * @param {ContextDoc} doc
 * @returns {Set<string>}
 */
export function variablesReadIn(node, doc) {
  const decisions = byRef(doc.decisions), variables = byRef(doc.variables)
  return new Set(markersIn(node).flatMap(namesIn).flatMap(name =>
    decisions.has(name) ? variablesDecidedBy(decisions.get(name)) : variables.has(name) ? [name] : []))
}

/** Every fact the markers under a node read, as they name it. @param {any} node @returns {string[]} */
export function factPathsIn(node) {
  return [...new Set(markersIn(node).flatMap(m => ('$fact' in m ? [m.$fact]
    : '$expr' in m ? pathsInExpr(m.$expr).filter(t => t.includes('.')) : [])))]
}

/**
 * A thing without how fast it goes, how hard it holds and how heavy it is (ADR-228): its place, its
 * shape and every pose about it stay the same whatever those are.
 */
export function withoutLoads(/** @type {any} */ { motion: _motion, mass: _mass, flowNode: _flowNode, hand, camera, ...others }) {
  const { minVisible: _minVisible, ...sees } = camera ?? {}, rest = camera ? { ...others, camera: sees } : others   // read by the overview of the tray alone
  if (!hand) return rest
  const { hold: _hold, drive: _drive, spread: _spread, ...shape } = hand
  return { ...rest, hand: shape }
}

/** The variables a decision gives a value. @returns {string[]} */
export const variablesDecidedBy = (/** @type {import('../types/context-doc').Decision} */ { nominals, resolves }) => (nominals ? Object.keys(nominals)
  : String(resolves).startsWith(CONFLICT_REF_PREFIX) ? [String(resolves).slice(CONFLICT_REF_PREFIX.length)] : [])

/** The variables one marker reads, decided or not. */
export const variableRefsOf = (node, variables) => [...new Set(namesIn(node))].filter(name => variables.has(name))

/** Every marker under a node, in document order. */
function markersIn(node) {
  if (node === null || typeof node !== 'object') return []
  return markerOf(node) ? [node] : Object.values(node).flatMap(markersIn)
}

/**
 * The layout entities whose place or shape a variable's value decides, in layout order (ADR-206):
 * those that read it, and the bodies placed from (ADR-231) or carried by (ADR-239) what reads it.
 * Empty says nothing in 3D uses it.
 * @param {ContextDoc|null|undefined} doc
 * @param {string} variable
 * @returns {object[]}
 */
export function entitiesUsingVariable(doc, variable) {
  const entities = doc?.specification?.layout?.entities ?? []
  const reads = new Set(entities.filter(entity => markersIn(withoutLoads(entity)).some(m => namesIn(m).includes(variable))).map(e => e.ref))
  const layout = doc?.specification?.layout, joints = (layout?.constraints ?? []).filter(carriesSource)
  const moved = withWhatHangs(entities, reads, joints), carried = new Set(joints.map(c => bodyRefOf(layout, c.source)))
  return entities.filter(e => reads.has(e.ref) || ((isPlacedOnFrame(e) || carried.has(e.ref)) && moved.has(e.ref)))
}

/**
 * The values the layout reads through variables: what has to be the same for the
 * drawn scene to still be the document's.
 * @returns {string} comparable; equal strings place everything alike
 */
export function variableValuesInLayout(/** @type {ContextDoc} */ doc) {
  const decisions = doc?.decisions ?? []
  const names = new Set(markersIn(doc?.specification?.layout).flatMap(namesIn))
  return JSON.stringify((doc?.variables ?? []).filter(v => names.has(v.ref)).map(v => {
    const d = decisionOnVariable(decisions, v.ref)
    return [v.ref, d?.nominals?.[v.ref] ?? d?.nominal ?? null]
  }))
}

/**
 * The layout that can be drawn: markers replaced by their values, and the things
 * whose position waits for a variable left out, with what hangs on them.
 * @param {object} layout
 * @param {ReturnType<typeof makeResolver>} resolver
 * @returns {{layout: object, undecided: string[]}}  `undecided` — the refs left out
 * @throws {Error} on any other unresolvable reference
 */
export function drawableLayout(layout, resolver) {
  const undecided = new Set()
  const entities = []
  for (const entity of layout.entities ?? []) {
    try { entities.push(resolveNode(entity, resolver)) } catch (e) {
      if (!(e instanceof UndecidedVariable)) throw e
      undecided.add(entity.ref)
    }
  }
  if (undecided.size === 0) return { layout: resolveNode(layout, resolver), undecided: [] }
  // What is mounted on a thing that is left out has nowhere to stand either.
  for (const ref of withWhatHangs(layout.entities, undecided, (layout.constraints ?? []).filter(carriesSource))) undecided.add(ref)
  const named = (item) => Object.values(item).some(v => typeof v === 'string' && undecided.has(v))
  const rest = { ...layout, entities: [] }
  for (const list of ['constraints', 'unclaimedRelations']) {
    if (rest[list]) rest[list] = rest[list].filter(item => !named(item))
  }
  return {
    layout: { ...resolveNode(rest, resolver), entities: entities.filter(e => !undecided.has(e.ref)) },
    undecided: [...undecided],
  }
}

/**
 * Which layout entities each decision's value is used in (ADR-201 D5). A
 * decision nothing reads has an empty list — "nothing in 3D uses it" is an
 * answer, not a missing row.
 * @param {ContextDoc|null|undefined} doc
 * @returns {Map<string, string[]>}  decision ref → entity refs, in layout order
 */
export function entitiesUsingDecisions(doc) {
  const decisions = byRef(doc?.decisions)
  const uses = new Map([...decisions.keys()].map(ref => [ref, []]))
  for (const entity of doc?.specification?.layout?.entities ?? []) {
    for (const ref of new Set(markersIn(entity).flatMap(m => decisionRefsOf(m, decisions)))) uses.get(ref).push(entity.ref)
  }
  return uses
}

// ── Reference resolution ──────────────────────────────────────────────────────

export function makeResolver(facts, decisions, variables = new Map()) {
  return {
    fact(path) {
      const [factRef, ...rest] = path.split('.')
      const fact = facts.get(factRef)
      if (!fact) throw new Error(`$fact "${path}": fact "${factRef}" not found in given[]`)

      const value = rest.length ? navigate(fact, rest) : fact
      if (value === undefined) throw new Error(`$fact "${path}": path does not exist on fact "${factRef}"`)
      if (value === UNKNOWN) {
        throw new Error(`$fact "${path}" is "unknown" — 未確認の事実は仕様に流せない。先に確認するか Decision を記録すること`)
      }
      if (value !== null && typeof value === 'object' && 'interval' in value) {
        throw new Error(`$fact "${path}" is an interval — interval は $decision 経由でのみ確定できる (ADR-046 invariant 2)`)
      }
      if (typeof value !== 'number' && typeof value !== 'string' && typeof value !== 'boolean') {
        throw new Error(`$fact "${path}" must resolve to a scalar, got ${typeof value}`)
      }
      return value
    },

    // `d_x` is the whole nominal, verbatim. `d_x.y` is one axis of a decided
    // position, or one variable of a joint decision (ADR-201 D4).
    decision(path) {
      const [ref, ...rest] = path.split('.')
      const decision = decisions.get(ref)
      if (!decision) throw new Error(`$decision "${path}" not found in decisions[]`)
      if (rest.length === 0) {
        if (!('nominal' in decision)) throw new Error(`$decision "${path}" has no nominal value`)
        return decision.nominal
      }
      const value = navigate(decision.nominals ?? decision.nominal, rest)
      if (typeof value !== 'number') throw new Error(`$decision "${path}": the decided value has no number "${rest.join('.')}"`)
      return value
    },

    // The value a decision gives the variable (ADR-206 D1); `v_x.y` is one axis.
    variable(path) {
      const [ref, ...rest] = path.split('.')
      if (!variables.has(ref)) throw new Error(`$variable "${path}" not found in variables[]`)
      const decision = decisionOnVariable(decisions.values(), ref)
      if (!decision) throw new UndecidedVariable(ref)
      const value = navigate(decision.nominals ? decision.nominals[ref] : decision.nominal, rest)
      if (typeof value !== 'number') throw new Error(`$variable "${path}": the decided value is not a number there`)
      return value
    },

    /** An identifier of an `$expr`: a decision, a variable, otherwise a fact. */
    ident(path) {
      const head = headOf(path)
      return decisions.has(head) ? this.decision(path) : variables.has(head) ? this.variable(path) : this.fact(path)
    },

    expr(source) {
      return evaluateExpr(source, this)
    },
  }
}

/** Deep-walk a JSON node, substituting its markers. */
export function resolveNode(node, resolver) {
  if (Array.isArray(node)) return node.map(item => resolveNode(item, resolver))

  if (node !== null && typeof node === 'object') {
    const keys = Object.keys(node)
    if (keys.length === 1) {
      if (keys[0] === '$fact')     return resolver.fact(node.$fact)
      if (keys[0] === '$decision') return resolver.decision(node.$decision)
      if (keys[0] === '$variable') return resolver.variable(node.$variable)
      if (keys[0] === '$expr')     return resolver.expr(node.$expr)
    }
    const out = {}
    for (const [key, value] of Object.entries(node)) out[key] = resolveNode(value, resolver)
    return isTurned(out) && 'from' in out ? quatOfTurns(out) : out
  }

  return node
}

// ── Safe arithmetic expression evaluator (no eval) ────────────────────────────
//
// Grammar:  expr   := term (('+' | '-') term)*
//           term   := factor (('*' | '/') factor)*
//           factor := NUMBER | IDENT_PATH | '(' expr ')' | '-' factor
//
// IDENT_PATH (e.g. f_bench.attrs.height.value) resolves through resolver.ident().

function evaluateExpr(source, resolver) {
  const tokens = tokenize(source)
  let pos = 0

  const peek = () => tokens[pos]
  const next = () => tokens[pos++]

  function expr() {
    let value = term()
    while (peek() === '+' || peek() === '-') {
      const op = next()
      const rhs = term()
      value = op === '+' ? value + rhs : value - rhs
    }
    return value
  }

  function term() {
    let value = factor()
    while (peek() === '*' || peek() === '/') {
      const op = next()
      const rhs = factor()
      value = op === '*' ? value * rhs : value / rhs
    }
    return value
  }

  function factor() {
    const token = next()
    if (token === undefined) throw new Error(`$expr "${source}": unexpected end of expression`)
    if (token === '(') {
      const value = expr()
      if (next() !== ')') throw new Error(`$expr "${source}": missing ")"`)
      return value
    }
    if (token === '-') return -factor()
    if (typeof token === 'number') return token
    // identifier path → a fact or a decision (must be numeric)
    const value = resolver.ident(token)
    if (typeof value !== 'number') {
      throw new Error(`$expr "${source}": "${token}" resolved to non-number`)
    }
    return value
  }

  const value = expr()
  if (pos !== tokens.length) throw new Error(`$expr "${source}": unexpected token "${tokens[pos]}"`)
  return value
}

function tokenize(source) {
  const tokens = []
  const re = /\s*(\d+\.?\d*|[A-Za-z_][\w.]*|[+\-*/()])/y
  let lastIndex = 0
  while (lastIndex < source.length) {
    re.lastIndex = lastIndex
    const match = re.exec(source)
    if (!match) throw new Error(`$expr "${source}": invalid character at position ${lastIndex}`)
    const raw = match[1]
    tokens.push(/^\d/.test(raw) ? Number(raw) : raw)
    lastIndex = re.lastIndex
  }
  return tokens
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
