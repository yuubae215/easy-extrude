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
  touch: Object.freeze({ head: 44, place: 44, move: 44, gap: 20, column: 108, side: 11 }),
  mouse: Object.freeze({ head: 34, place: 34, move: 28, gap: 18, column: 100, side: 11 }),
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

  /** Is this the lowest of what stands in its lane and rank? */
  const lowest = (/** @type {typeof places|typeof moves} */ of, /** @type {{lane: number, rank: number, slot: number}} */ o) =>
    !of.some(p => p.lane === o.lane && p.rank === o.rank && p.slot > o.slot)
  /**
   * Out of the bottom of one, into the top of the other. What stands above or below another in
   * the same block is left by the right side and reached by the left, along the edge of its lane:
   * a line through its neighbour would read as one thing after the other. What leads back up
   * goes round the side.
   * @param {Box} a @param {{lane: number, free: boolean}} from  free = nothing in the way below it
   * @param {Box} b @param {{lane: number, slot: number, top: number}} to  top = of its block
   */
  const path = (a, from, b, to) => {
    const x2 = b.x + b.w / 2, mid = to.top - s.gap / 2
    if (to.top < a.y + a.h) {
      const side = Math.max(a.x + a.w, b.x + b.w) + 3
      return `M${a.x + a.w} ${a.y + a.h / 2}H${side}V${b.y + b.h / 2}H${b.x + b.w}`
    }
    const x1 = from.free ? a.x + a.w / 2 : (from.lane + 1) * column - 3
    const start = from.free ? `M${x1} ${a.y + a.h}` : `M${a.x + a.w} ${a.y + a.h / 2}H${x1}`
    if (to.slot > 0) return `${start}V${mid}H${to.lane * column + 3}V${b.y + b.h / 2}H${b.x}`
    return x1 === x2 ? `${start}V${b.y}` : `${start}V${mid}H${x2}V${b.y}`
  }
  const placeOf = new Map(places.map(p => [p.id, p]))
  const lines = moves.flatMap(m => {
    const at = moveBox.get(moveKey(m)), from = placeOf.get(m.from), to = placeOf.get(m.to)
    return [
      { key: `${moveKey(m)} in`, back: false,
        path: path(placeBox.get(m.from), { lane: from.lane, free: lowest(places, from) }, at, { lane: m.lane, slot: m.slot, top: moveTop[m.rank] }) },
      { key: `${moveKey(m)} out`, back: to.rank <= m.rank,
        path: path(at, { lane: m.lane, free: lowest(moves, m) && to.rank === m.rank + 1 }, placeBox.get(m.to), { lane: to.lane, slot: to.slot, top: placeTop[to.rank] }) },
    ]
  })
  return { width: column * lanes.length, height: y, column, head: s.head, places: placeBox, moves: moveBox, lines }
}
