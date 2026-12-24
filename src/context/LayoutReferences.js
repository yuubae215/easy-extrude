/**
 * LayoutReferences — what a `$fact` / `$decision` / `$expr` marker inside
 * `specification.layout` stands for. Pure (PHILOSOPHY #3).
 *
 * One reading, three users: the compiler (the 3D scene), the validator (the
 * checks — a check judges the thing where the decided value puts it, ADR-201 D3)
 * and the Cluster tab (which things a decision places, D5). The compiler alone
 * used to resolve, so a position written as a decision was drawn in 3D and at
 * the same time "not written" to every check.
 */

import { UNKNOWN } from './ContextDslSchema.js'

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

/** The resolver of a document's own facts and decisions. */
export const resolverOf = (doc) => makeResolver(byRef(doc?.given), byRef(doc?.decisions))

/** The marker's key when the node is one, else null. */
function markerOf(node) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return null
  const keys = Object.keys(node)
  return keys.length === 1 && ['$fact', '$decision', '$expr'].includes(keys[0]) ? keys[0] : null
}

/**
 * The document's layout with its markers replaced by their values, for judging.
 * A marker that cannot be resolved (an unknown fact) stays a marker: whoever
 * needs that number then says it is missing, instead of the document failing.
 * @param {object|null|undefined} doc
 * @returns {object|undefined}
 */
export function layoutForChecks(doc) {
  const resolver = resolverOf(doc)
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk)
    if (node === null || typeof node !== 'object') return node
    if (markerOf(node)) {
      try { return resolveNode(node, resolver) } catch { return node }
    }
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]))
  }
  return walk(doc?.specification?.layout)
}

/**
 * The decisions one marker reads.
 * @param {object} node
 * @param {{has(ref: string): boolean}} decisions
 * @returns {string[]}
 */
export function decisionRefsOf(node, decisions) {
  const marker = markerOf(node)
  if (marker !== '$decision' && marker !== '$expr') return []
  const paths = marker === '$decision' ? [node.$decision] : tokenize(node.$expr).filter(t => /^[A-Za-z_]/.test(String(t)))
  return [...new Set(paths.map(p => String(p).split('.')[0]))].filter(ref => decisions.has(ref))
}

/**
 * Which layout entities each decision's value is used in (ADR-201 D5). A
 * decision nothing reads has an empty list — "nothing in 3D uses it" is an
 * answer, not a missing row.
 * @param {object|null|undefined} doc
 * @returns {Map<string, string[]>}  decision ref → entity refs, in layout order
 */
export function entitiesUsingDecisions(doc) {
  const uses = new Map((doc?.decisions ?? []).map(d => [d.ref, []]))
  for (const entity of doc?.specification?.layout?.entities ?? []) {
    const walk = (node) => {
      for (const ref of decisionRefsOf(node, uses)) {
        if (!uses.get(ref).includes(entity.ref)) uses.get(ref).push(entity.ref)
      }
      if (node !== null && typeof node === 'object') Object.values(node).forEach(walk)
    }
    walk(entity)
  }
  return uses
}

// ── Reference resolution ──────────────────────────────────────────────────────

export function makeResolver(facts, decisions) {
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

    /** An identifier of an `$expr`: a decision by its ref, otherwise a fact. */
    ident(path) {
      return decisions.has(path.split('.')[0]) ? this.decision(path) : this.fact(path)
    },

    expr(source) {
      return evaluateExpr(source, this)
    },
  }
}

/** Deep-walk a JSON node, substituting $fact / $decision / $expr markers. */
export function resolveNode(node, resolver) {
  if (Array.isArray(node)) return node.map(item => resolveNode(item, resolver))

  if (node !== null && typeof node === 'object') {
    const keys = Object.keys(node)
    if (keys.length === 1) {
      if (keys[0] === '$fact')     return resolver.fact(node.$fact)
      if (keys[0] === '$decision') return resolver.decision(node.$decision)
      if (keys[0] === '$expr')     return resolver.expr(node.$expr)
    }
    const out = {}
    for (const [key, value] of Object.entries(node)) out[key] = resolveNode(value, resolver)
    return out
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
