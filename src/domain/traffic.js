/**
 * traffic — what passes along a Route: people or things (ADR-197 D11).
 *
 * A Route is a channel of movement and says nothing about WHAT moves: a corridor and
 * a conveyor's line are both Routes. `traffic: { kind?, width? }` on the line says it.
 *
 *   absent / kind absent — nobody said; never read as "no people"
 *   kind 'people'        — people walk here, `width` mm wide, centred on the line
 *   kind 'things'        — a conveyor's line, an AGV's
 *
 * Where people walk is a column over the floor strip: the height is not asked, so an
 * arm above a person's head counts as being where people are.
 *
 * Pure: no THREE, no DOM.
 *
 * @module domain/traffic
 */

/** What passes — closed. */
export const TRAFFIC_KIND = Object.freeze({ PEOPLE: 'people', THINGS: 'things' })

/** @type {readonly string[]} */
export const TRAFFIC_KINDS = Object.freeze(Object.values(TRAFFIC_KIND))
/** @type {readonly string[]} */
export const TRAFFIC_FIELDS = Object.freeze(['kind', 'width'])

/** What a Route's use is, for whoever asks where people are. */
export const ROUTE_USE = Object.freeze({ ...TRAFFIC_KIND, UNSAID: 'unsaid' })

/** Whether a placeType makes a line a Route — the only place type that carries traffic. */
export function isRoutePlaceType(placeType) { return placeType === 'Route' }

/**
 * What is wrong with a `traffic` value, as reasons — empty when it is well formed.
 * @param {unknown} value
 * @returns {string[]}
 */
export function trafficIssues(value) {
  if (value == null) return []
  if (typeof value !== 'object' || Array.isArray(value)) return ['traffic must be an object { kind?, width? }']
  const v = /** @type {Record<string, unknown>} */ (value)
  const issues = Object.keys(v).filter(k => !TRAFFIC_FIELDS.includes(k))
    .map(k => `traffic has no field "${k}" (it says ${TRAFFIC_FIELDS.join(', ')})`)
  if (v.kind != null && !TRAFFIC_KINDS.includes(/** @type {string} */ (v.kind))) issues.push(`traffic.kind "${v.kind}" is not one of ${TRAFFIC_KINDS.join(', ')}`)
  if (v.width != null && !(typeof v.width === 'number' && Number.isFinite(v.width) && v.width > 0)) issues.push('traffic.width must be a number > 0 (mm)')
  return issues
}

/**
 * The declaration as stored: only the fields declared, frozen; `null` when none is.
 * @param {unknown} value
 * @returns {Readonly<{kind?: string, width?: number}>|null}
 * @throws with the reasons when it is malformed
 */
export function normalizeTraffic(value) {
  const issues = trafficIssues(value)
  if (issues.length > 0) throw new Error(issues.join('; '))
  const v = /** @type {Record<string, any>} */ (value ?? {})
  const said = TRAFFIC_FIELDS.filter(f => v[f] != null).map(f => [f, v[f]])
  return said.length ? Object.freeze(Object.fromEntries(said)) : null
}

/**
 * The one reader: what the line says, or `null` when it is not a Route.
 * @param {{placeType?: string|null, traffic?: object|null}|null|undefined} line
 * @returns {{use: string, kind: string|null, width: number|null}|null}
 */
export function routeTrafficOf(line) {
  if (!isRoutePlaceType(line?.placeType)) return null
  const kind = line.traffic?.kind ?? null
  return { use: kind ?? ROUTE_USE.UNSAID, kind, width: line.traffic?.width ?? null }
}

/**
 * A Route as the arm's check hears of it when the document does not hold it: where people
 * walk must enter before the check can answer; one nobody said it of is only named.
 * @returns {{name: string, writable: true, unsaid?: true}|null}
 */
export function routeOnScreen(line) {
  const use = routeTrafficOf(line)?.use
  if (use === ROUTE_USE.PEOPLE) return { name: line.name, writable: true }
  if (use === ROUTE_USE.UNSAID) return { name: line.name, writable: true, unsaid: true }
  return null
}

/** The declaration with one field set, or cleared with `null`. Throws on an unknown word. */
export function withTrafficField(current, field, value) {
  if (!TRAFFIC_FIELDS.includes(field)) throw new Error(`traffic has no field "${field}"`)
  return normalizeTraffic({ ...(current ?? {}), [field]: value })
}

/**
 * The floor a line this wide covers, as one rectangle per segment. Each reaches half a
 * width past both of its ends, so a bend has no gap at its outer corner.
 * @param {Array<{x: number, y: number}>} points
 * @param {number} width
 * @returns {Array<{x: number, y: number, along: {x: number, y: number}, halfLength: number, halfWidth: number}>}
 */
export function floorStrips(points, width) {
  const strips = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length === 0) continue
    strips.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, along: { x: (b.x - a.x) / length, y: (b.y - a.y) / length },
      halfLength: (length + width) / 2, halfWidth: width / 2 })
  }
  return strips
}
