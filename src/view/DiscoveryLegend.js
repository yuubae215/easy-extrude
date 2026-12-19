/**
 * DiscoveryLegend — what the header's discovery counters (`≈ ⚑ ◇`, and `◌`
 * before any requirements exist) stand for (#481).
 *
 * The header prints the counters as glyphs only (compact), so the glyphs need a
 * legend wherever they can be read. There are two readers:
 *
 *   - `DiscoveryCounters` — the button's tooltip (a mouse can hover it)
 *   - `ContextLegend` — a printed row in the requirements panel, which is what
 *     tapping the counters opens. Touch has no hover (PHILOSOPHY #13), so this
 *     row is where a phone user can read the glyphs.
 *
 * Both read this table, so the two legends cannot drift apart (§1.1). The words
 * come from the glossary; this table only pairs each glyph with its term.
 *
 * The panel legend is static: it does not read the counts. Counting stays
 * outside the panel (ADR-105 — `DiscoveryOutsideTheFloor.test.js`).
 */
import { glossary, TERM } from './Glossary.js'

/** The three counters, in header order. `key` is the field of `context.discovery`. */
export const DISCOVERY_LEGEND = Object.freeze([
  { key: 'conflicts', glyph: '≈', term: TERM.CONFLICT },
  { key: 'agenda',    glyph: '⚑', term: TERM.AWAITING_DECISION },
  { key: 'unowned',   glyph: '◇', term: TERM.NO_OWNER },
].map(row => Object.freeze({ ...row, label: glossary(row.term).label, explain: glossary(row.term).explain })))

/** The glyph shown instead of the counters while no requirements file is open. */
export const UNEXAMINED_GLYPH = '◌'

/** The tooltip legend: one line per glyph, `≈ conflicts — …`. */
export function legendLines() {
  return DISCOVERY_LEGEND.map(r => `${r.glyph} ${r.label} — ${r.explain}`).join('\n')
}
