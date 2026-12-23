/**
 * The concept model document and the code say the same words (ADR-168).
 *
 * `docs/SPATIAL_RELATION_MODEL.md` is where the vocabulary is grown by people
 * (語彙は主観で変化する — 当事者 2026-10-21); `src/domain/arrangement.js` is
 * where the machine reads it. A word added on one side only is a second source
 * that has started to drift (§1.1), so the two are compared in BOTH directions:
 *
 *   1. every declarable word of the domain appears in §3 of the document;
 *   2. every backticked word in the first column of §3 is declarable — or is
 *      one of the observed-only values the document names as such.
 *
 * The population of (2) is the document's own table, not a list kept here
 * (a list kept here would be a third copy — ADR-102).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CONTACTS, FACE_TOWARD, ABSOLUTE_TOWARD, RELATIVE_DIRS } from './domain/arrangement.js'
import { OBSERVED_CONTACT } from './domain/arrangementGeometry.js'
import { QUOTIENT_TABLE, PHRASE_TABLE } from './context/SynonymQuotient.js'

const doc = readFileSync(new URL('../docs/SPATIAL_RELATION_MODEL.md', import.meta.url), 'utf8')

/** The rows of §3's table (between its heading and the next `##`). */
function wordTableRows() {
  const start = doc.indexOf('## 3.')
  assert.ok(start >= 0, '§3 (the word table) is missing from the model document')
  const end = doc.indexOf('\n## ', start + 1)
  return doc.slice(start, end < 0 ? undefined : end)
    .split('\n')
    .filter(l => l.startsWith('| ') && !l.startsWith('| 語') && !l.startsWith('|---'))
}

const firstColumnWords = () => wordTableRows()
  .flatMap(row => [...row.split('|')[1].matchAll(/`([^`]+)`/g)].map(m => m[1]))

const DECLARABLE = [...CONTACTS, ...FACE_TOWARD, ...ABSOLUTE_TOWARD, ...RELATIVE_DIRS]

test('every declarable word of the domain is in the document\'s word table', () => {
  const words = new Set(firstColumnWords())
  const missing = DECLARABLE.filter(w => !words.has(w))
  assert.deepEqual(missing, [], `declarable in code but absent from docs/SPATIAL_RELATION_MODEL.md §3: ${missing.join(', ')}`)
})

test('every word in the document\'s word table is declarable in code', () => {
  const extra = firstColumnWords().filter(w => !DECLARABLE.includes(w))
  assert.deepEqual(extra, [], `in docs/SPATIAL_RELATION_MODEL.md §3 but not declarable in code: ${extra.join(', ')}`)
})

test('the observed-only contact values are named by the document as observed-only', () => {
  const observedOnly = Object.values(OBSERVED_CONTACT).filter(v => !CONTACTS.includes(v))
  for (const v of observedOnly) {
    assert.match(doc, new RegExp(`観測だけに在る値[^\\n]*\`${v}\``), `"${v}" is observable but the document does not say it is observed-only`)
  }
})

test('the dictionary has a class for every declarable word, and no spatial class the code cannot declare', () => {
  // 辞書を整備してから進める (当事者 2026-10-24): a word added to the domain
  // without its dictionary row fails here, at the moment it is written.
  const spatial = QUOTIENT_TABLE.filter(e => e.cat === 'spatial').map(e => e.key)
  assert.deepEqual(DECLARABLE.filter(w => !spatial.includes(w)), [], 'declarable words without a dictionary row (QUOTIENT_TABLE cat "spatial")')
  assert.deepEqual(spatial.filter(k => !DECLARABLE.includes(k)), [], 'dictionary rows for words the code cannot declare')
})

test('every phrase of the dictionary is in the document\'s phrase table, and the document names no other', () => {
  const rows = wordTableRows().filter(r => /^\| [^|`]+\(([a-z_]+)\) \|/.test(r))
  const inDoc = rows.map(r => /\(([a-z_]+)\)/.exec(r.split('|')[1])[1])
  const inCode = PHRASE_TABLE.map(c => c.key)
  assert.deepEqual(inCode.filter(k => !inDoc.includes(k)), [], 'phrases in PHRASE_TABLE but not in docs/SPATIAL_RELATION_MODEL.md §3')
  assert.deepEqual(inDoc.filter(k => !inCode.includes(k)), [], 'phrases in the document but not in PHRASE_TABLE')
})

// ── §6 — the place words (ADR-170) ───────────────────────────────────────────
// Same discipline as §3, for the words between a thing and a PLACE. The
// population is §6's own table and the dictionary's `place` category; each
// word is also pinned to what it names in code.

function placeTableWords() {
  const start = doc.indexOf('## 6.')
  assert.ok(start >= 0, '§6 (the place words) is missing from the model document')
  const end = doc.indexOf('\n## ', start + 1)
  return doc.slice(start, end < 0 ? undefined : end)
    .split('\n')
    .filter(l => l.startsWith('| ') && !l.startsWith('| 語') && !l.startsWith('|---'))
    .flatMap(row => [...row.split('|')[1].matchAll(/`([^`]+)`/g)].map(m => m[1]))
}

test('§6 and the dictionary\'s place category name the same words, both ways (ADR-170)', () => {
  const docWords  = new Set(placeTableWords())
  const dictWords = new Set(QUOTIENT_TABLE.filter(e => e.cat === 'place').map(e => e.key))
  assert.deepEqual([...dictWords].filter(w => !docWords.has(w)), [], 'in the dictionary (cat place) but not in §6')
  assert.deepEqual([...docWords].filter(w => !dictWords.has(w)), [], 'in §6 but not in the dictionary (cat place)')
})

test('each place word names something the code has (ADR-170)', async () => {
  const { ZONE_PLACE_TYPE, plateElevationOf, floorOf, overlapsZone, zoneOverlaps } = await import('./domain/zone.js')
  const { zoneOwnerOf } = await import('./context/Ownership.js')
  const { SEMANTIC_TYPES } = await import('./domain/SpatialLink.js')
  const { PLACE_TYPE_MAP } = await import('./domain/PlaceTypeRegistry.js')
  const { routeTrafficOf, TRAFFIC_KINDS, TRAFFIC_FIELDS } = await import('./domain/traffic.js')
  const named = {
    zone:      () => PLACE_TYPE_MAP.has(ZONE_PLACE_TYPE),
    contains:  () => SEMANTIC_TYPES.includes('contains'),
    elevation: () => typeof plateElevationOf === 'function',
    floor:     () => typeof floorOf === 'function',
    overlaps:  () => typeof overlapsZone === 'function' && typeof zoneOverlaps === 'function',
    owner:     () => typeof zoneOwnerOf === 'function',
    traffic:   () => typeof routeTrafficOf === 'function',
    people:    () => TRAFFIC_KINDS.includes('people'),
    things:    () => TRAFFIC_KINDS.includes('things'),
    width:     () => TRAFFIC_FIELDS.includes('width'),
  }
  for (const w of placeTableWords()) {
    assert.ok(named[w], `§6 word "${w}" has no pin to code here — say what it names`)
    assert.ok(named[w](), `§6 word "${w}" names nothing in code`)
  }
})

// ── §7 — the transfer words (ADR-178 S2) ─────────────────────────────────────
// Same discipline as §6, for the words between a robot and two places.

function transferTableWords() {
  const start = doc.indexOf('## 7.')
  assert.ok(start >= 0, '§7 (the transfer words) is missing from the model document')
  const end = doc.indexOf('\n## ', start + 1)
  return doc.slice(start, end < 0 ? undefined : end)
    .split('\n')
    .filter(l => l.startsWith('| ') && !l.startsWith('| 語') && !l.startsWith('|---'))
    .flatMap(row => [...row.split('|')[1].matchAll(/`([^`]+)`/g)].map(m => m[1]))
}

test('§7 and the dictionary\'s materialFlow category name the same words, both ways (ADR-178 S2 / ADR-181 S1)', () => {
  const docWords  = new Set(transferTableWords())
  const dictWords = new Set(QUOTIENT_TABLE.filter(e => e.cat === 'materialFlow').map(e => e.key))
  assert.deepEqual([...dictWords].filter(w => !docWords.has(w)), [], 'in the dictionary (cat materialFlow) but not in §7')
  assert.deepEqual([...docWords].filter(w => !dictWords.has(w)), [], 'in §7 but not in the dictionary (cat materialFlow)')
})

test('each material-flow word names something the code has (ADR-178 S2 / ADR-181 S1)', async () => {
  const { resolveTransfers, transferKey, TRANSFER_STEPS } = await import('./domain/transfer.js')
  const { flowNodeOf, FLOW_NODE_KINDS, FLOW_NODE_ARRANGEMENTS, FLOW_NODE_FIELDS } = await import('./domain/flowNode.js')
  const { TRANSFER_TASK_NAMES, pairPatternOfName } = await import('./domain/transferTask.js')
  const sample = resolveTransfers({ transfers: [{ from: 'a', to: 'b' }] }, [])[0]
  const named = {
    transfer:    () => typeof resolveTransfers === 'function' && typeof transferKey === 'function',
    from:        () => 'from' in sample,
    to:          () => 'to' in sample,
    // ADR-181 S3: derived names — each has a row in the name table (S4 retired
    // the declared task words; palletize / depalletize are names like the rest)
    ...Object.fromEntries(TRANSFER_TASK_NAMES.map(k => [k, () => pairPatternOfName(k) !== null])),
    flowNode:    () => flowNodeOf({ flowNode: {} }) !== null,
    ...Object.fromEntries(FLOW_NODE_KINDS.map(k => [k, () => FLOW_NODE_KINDS.includes(k)])),
    ...Object.fromEntries(FLOW_NODE_ARRANGEMENTS.map(k => [k, () => FLOW_NODE_ARRANGEMENTS.includes(k)])),
    moving:      () => FLOW_NODE_FIELDS.includes('moving'),
    steps:       () => 'steps' in sample,
    inspect:     () => TRANSFER_STEPS.includes('inspect'),
    process:     () => TRANSFER_STEPS.includes('process'),
  }
  for (const w of transferTableWords()) {
    assert.ok(named[w], `§7 word "${w}" has no pin to code here — say what it names`)
    assert.ok(named[w](), `§7 word "${w}" names nothing in code`)
  }
})

test('置く keeps folding onto the verb in the shared lookup; the work words are reached only by category (ADR-178 S2)', async () => {
  const { canonicalKey, canonicalKeyIn } = await import('./context/SynonymQuotient.js')
  assert.equal(canonicalKey('置く'), 'place')
  assert.equal(canonicalKeyIn('置き場', 'materialFlow'), 'to')
  // The edge's general word (owner 2026-12-13, DEF-089 closed) — no task name claims it.
  for (const w of ['ピックプレース', 'pick and place']) assert.equal(canonicalKeyIn(w, 'materialFlow'), 'transfer', w)
  assert.equal(canonicalKeyIn('移載', 'materialFlow'), 'transfer')
  assert.equal(canonicalKeyIn('取る所', 'materialFlow'), 'from')
})
