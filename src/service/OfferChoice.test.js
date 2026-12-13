import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  OFFER_CAP, becauseWords, seenFromWords, offerChoice, selectedOffer, selectOffer, stepOffer,
  offerPhase, takeOffer, withoutClaimed, followOffers, dismissalKey, DismissalMemory,
} from './OfferChoice.js'

const rel = (partnerRef, cell = 'touching:+z', because = 'new-contact') => ({
  kind: 'arrangement', key: `arrangement|${partnerRef}|${cell}`, subjectRef: 'bin', partnerRef, cell, by: null, because,
})
const link = { kind: 'link', key: 'link|contains|zone', sourceId: 'zone', targetId: 'bin', semanticType: 'contains' }

test('at most 3 offers are shown, the first selected', () => {
  const c = offerChoice([rel('a'), rel('b'), rel('c'), rel('d')])
  assert.equal(OFFER_CAP, 3)
  assert.deepEqual(c.offers.map(o => o.partnerRef), ['a', 'b', 'c'])
  assert.equal(selectedOffer(c).partnerRef, 'a')
})

test('no offers → hidden (null), and every step on hidden stays hidden', () => {
  assert.equal(offerChoice([]), null)
  assert.equal(offerPhase(null, 'ann'), 'hidden')
  assert.equal(stepOffer(null, 1), null)
  assert.equal(selectOffer(null, 0), null)
  assert.deepEqual(takeOffer(null, 'ann'), { ok: false, reason: 'hidden' })
})

test('pick by number; a number past the list changes nothing', () => {
  const c = offerChoice([rel('a'), rel('b')])
  assert.equal(selectedOffer(selectOffer(c, 1)).partnerRef, 'b')
  assert.equal(selectOffer(c, 2), c)
  assert.equal(selectOffer(c, -1), c)
})

test('step wraps both ways (Tab / → forward, ← back)', () => {
  const c = offerChoice([rel('a'), rel('b'), rel('c')])
  assert.equal(selectedOffer(stepOffer(c, -1)).partnerRef, 'c')
  assert.equal(selectedOffer(stepOffer(stepOffer(c, -1), -1)).partnerRef, 'b')
  assert.equal(selectedOffer(stepOffer(c, 3)).partnerRef, 'a')
})

test('a kept key selects (and pins) that offer; gone, the first is selected unpinned', () => {
  const c = offerChoice([rel('a'), rel('b'), rel('c')], 'arrangement|c|touching:+z')
  assert.equal(c.selected, 2)
  assert.equal(c.pinned, true)
  const gone = offerChoice([rel('a')], 'arrangement|c|touching:+z')
  assert.equal(gone.selected, 0)
  assert.equal(gone.pinned, false)
})

test('with no pick the selection follows the ranking; a pick is kept as the ranking moves (ADR-182 × S2)', () => {
  // the tray still on the bench (kept), then it also meets the bin (new — ranks first)
  const kept = rel('worktable', 'touching:+z'), fresh = rel('part_bin', 'touching:+y')
  const first = followOffers(null, [kept]).choice
  const moved = followOffers(first, [fresh, kept])
  assert.equal(selectedOffer(moved.choice).partnerRef, 'part_bin')
  const picked = selectOffer(moved.choice, 1)
  const later = followOffers(picked, [fresh, kept])
  assert.equal(selectedOffer(later.choice).partnerRef, 'worktable')
  assert.equal(later.change, 'update')
})

test('a relation with nobody speaking needs a speaker — taking it is refused (the forbidden transition)', () => {
  const c = offerChoice([rel('a'), link])
  assert.equal(offerPhase(c, null), 'needs-speaker')
  assert.deepEqual(takeOffer(c, null), { ok: false, reason: 'needs-speaker' })
  // a link needs no claimant
  assert.equal(offerPhase(selectOffer(c, 1), null), 'ready')
  assert.equal(takeOffer(selectOffer(c, 1), null).offer, link)
})

test('a relation is taken in the name of whoever is speaking when it is taken', () => {
  const t = takeOffer(offerChoice([rel('a')]), 'ben')
  assert.equal(t.ok, true)
  assert.equal(t.offer.by, 'ben')
})

test('choosing a speaker drops the relations that speaker already claims, keeping the selection', () => {
  const c = selectOffer(offerChoice([rel('a'), rel('b'), link]), 1)
  const after = withoutClaimed(c, new Set(['a|bin']))
  assert.deepEqual(after.offers.map(o => o.key), ['arrangement|b|touching:+z', 'link|contains|zone'])
  assert.equal(selectedOffer(after).partnerRef, 'b')
  assert.equal(withoutClaimed(offerChoice([rel('a')]), new Set(['bin|a'])), null)
})

test('follow: show on first offers and on any change of list or selection, update when unchanged, hide when gone', () => {
  const first = followOffers(null, [rel('a'), rel('b')])
  assert.equal(first.change, 'show')
  assert.equal(followOffers(first.choice, [rel('a'), rel('b')]).change, 'update')
  const stepped = stepOffer(first.choice, 1)
  const again = followOffers(stepped, [rel('a'), rel('b')])
  assert.equal(again.change, 'update')
  assert.equal(again.choice, stepped)
  const reordered = followOffers(stepped, [rel('b'), rel('a')])
  assert.equal(reordered.change, 'show')
  assert.equal(selectedOffer(reordered.choice).partnerRef, 'b')
  assert.deepEqual(followOffers(stepped, []), { choice: null, change: 'hide' })
  assert.deepEqual(followOffers(null, []), { choice: null, change: 'none' })
})

test('evidence words: one per kind, unknown kind throws', () => {
  for (const k of ['snap', 'stack', 'new-contact', 'kept-contact']) assert.equal(typeof becauseWords(k), 'string')
  assert.throws(() => becauseWords('magic'))
})

test('viewer words (ADR-184 D6): 0 viewers add nothing; N are each named, none picked', () => {
  assert.equal(seenFromWords([]), null)
  assert.equal(seenFromWords(undefined), null)
  assert.equal(seenFromWords([{ viewer: 'operator', dirs: ['left'] }]), 'left as seen from operator')
  assert.equal(
    seenFromWords([{ viewer: 'operator', dirs: ['front', 'left'] }, { viewer: 'reviewer', dirs: ['right'] }]),
    'front and left as seen from operator; right as seen from reviewer')
})

test('dismissal identity is (subject, partner, cell); a link is not remembered', () => {
  assert.equal(dismissalKey(rel('a')), 'bin|a|touching:+z')
  assert.notEqual(dismissalKey(rel('a')), dismissalKey(rel('a', 'touching')))
  assert.equal(dismissalKey(link), null)
})

test('dismissal memory: closed offers are filtered until the two are seen apart', () => {
  const m = new DismissalMemory()
  m.remember([rel('a'), rel('b'), link])
  assert.equal(m.size, 2)
  assert.deepEqual(m.filter([rel('a'), rel('a', 'touching'), rel('c'), link]).map(o => o.key),
    ['arrangement|a|touching', 'arrangement|c|touching:+z', 'link|contains|zone'])
  assert.equal(m.releaseApart((s, p) => p === 'b'), 1)   // a moved apart, b still touching
  assert.deepEqual(m.filter([rel('a'), rel('b')]).map(o => o.partnerRef), ['a'])
})
