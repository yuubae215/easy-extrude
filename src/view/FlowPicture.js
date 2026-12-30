/**
 * FlowPicture — where everything of the Flow picture stands, in px (ADR-248).
 *
 * A lane is a column, and things pass from top to bottom. A panel is narrow: the columns
 * share its width, and past what a name needs the picture scrolls sideways.
 *
 * Pure.
 */

/** px. A finger needs 44 (原則: touch targets). */
const SIZE = Object.freeze({
  touch: Object.freeze({ head: 44, place: 44, move: 44, gap: 20, column: 100, side: 6 }),
  mouse: Object.freeze({ head: 34, place: 34, move: 28, gap: 18, column: 92, side: 6 }),
})

/**
 * @param {import('../domain/flowGraph.js').FlowGraph} graph
 * @param {{width: number, touch: boolean}} room
 * @returns {{width: number, height: number, column: number, head: number,
 *   places: Map<string, Box>, moves: Map<string, Box>, lines: {key: string, path: string, back: boolean}[]}}
 * @typedef {{x: number, y: number, w: number, h: number}} Box
 */
export function flowPicture({ lanes, places, moves }, { width, touch }) {
  const s = SIZE[touch ? 'touch' : 'mouse']
  const column = Math.max(s.column, Math.floor(width / Math.max(1, lanes.length)))
  const ranks = Math.max(-1, ...places.map(p => p.rank)) + 1
  const most = (/** @type {{rank: number, slot: number}[]} */ of, /** @type {number} */ r) => Math.max(0, ...of.filter(o => o.rank === r).map(o => o.slot + 1))
  let y = s.head + s.gap / 2
  /** The top of each rank's places, and of the moves under them. */
  const placeTop = [], moveTop = []
  for (let r = 0; r < ranks; r++) {
    placeTop.push(y)
    y += most(places, r) * (s.place + 6) - 6 + s.gap
    moveTop.push(y)
    const n = most(moves, r)
    if (n) y += n * (s.move + 6) - 6 + s.gap
  }
  const box = (/** @type {number} */ lane, /** @type {number} */ top, /** @type {number} */ slot, /** @type {number} */ h, /** @type {number} */ inset) =>
    ({ x: lane * column + s.side + inset, y: top + slot * (h + 6), w: column - 2 * (s.side + inset), h })
  const placeBox = new Map(places.map(p => [p.id, box(p.lane, placeTop[p.rank], p.slot, s.place, 0)]))
  const moveKey = (/** @type {import('../domain/flowGraph.js').FlowMove} */ m) => `${m.lane} ${m.key}`
  const moveBox = new Map(moves.map(m => [moveKey(m), box(m.lane, moveTop[m.rank], m.slot, s.move, 8)]))

  /** Out of the bottom of one, into the top of the other; one that leads back up goes round the side. */
  const path = (/** @type {Box} */ a, /** @type {Box} */ b) => {
    const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y
    if (y2 >= y1) { const mid = y2 - s.gap / 2; return x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}V${mid}H${x2}V${y2}` }
    const side = Math.max(a.x + a.w, b.x + b.w) + 3
    return `M${a.x + a.w} ${a.y + a.h / 2}H${side}V${b.y + b.h / 2}H${b.x + b.w}`
  }
  const rankOf = new Map(places.map(p => [p.id, p.rank]))
  const lines = moves.flatMap(m => {
    const at = moveBox.get(moveKey(m)), back = rankOf.get(m.to) <= m.rank
    return [
      { key: `${moveKey(m)} in`, path: path(placeBox.get(m.from), at), back: false },
      { key: `${moveKey(m)} out`, path: path(at, placeBox.get(m.to)), back },
    ]
  })
  return { width: column * lanes.length, height: y, column, head: s.head, places: placeBox, moves: moveBox, lines }
}
