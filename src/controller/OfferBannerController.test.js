import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OfferBannerController } from './OfferBannerController.js'
import { DismissalMemory } from '../service/OfferChoice.js'

const rel = (partnerRef, cell = 'touching:+z') => ({
  kind: 'arrangement', key: `arrangement|${partnerRef}|${cell}`, subjectRef: 'bin', partnerRef, cell,
  by: null, because: 'stack', label: 'resting on', sourceName: 'Bin', targetName: partnerRef,
})

function harness({ speaker = 'ann', claimed = new Set() } = {}) {
  const shown = []
  const taken = []
  const speakers = {
    speaker,
    setSpeaker(ref) { this.speaker = ref },
    claimedPairs: () => claimed,
    choices: () => [{ ref: 'ann', label: 'ann' }, { ref: 'ben', label: 'ben' }],
    dismissals: new DismissalMemory(),
  }
  const banner = new OfferBannerController({
    uiView: { showOfferBanner: m => shown.push(m), hideOfferBanner: () => shown.push(null) },
    speakers,
    onTake: (offer, record) => taken.push({ offer, record }),
  })
  return { banner, shown, taken, speakers }
}
const key = (k) => ({ key: k, preventDefault() {} })

test('open shows up to 3, the first selected, with the evidence in words', () => {
  const { banner, shown } = harness()
  banner.open([rel('a'), rel('b'), rel('c'), rel('d')], { id: 'move' })
  const m = shown.at(-1)
  assert.equal(m.offers.length, 3)
  assert.equal(m.selected, 0)
  assert.equal(m.phase, 'ready')
  assert.equal(m.offers[0].because, 'landed on it')
})

test('opening with nothing to offer stays hidden', () => {
  const { banner } = harness()
  banner.open([], { id: 'move' })
  assert.equal(banner.isOpen, false)
})

test('2 picks the second; Enter takes it on the move it was offered on, in the speaker\'s name', () => {
  const { banner, taken } = harness()
  const record = { id: 'move' }
  banner.open([rel('a'), rel('b')], record)
  assert.equal(banner.onKeyDown(key('2')), true)
  assert.equal(banner.onKeyDown(key('Enter')), true)
  assert.equal(taken.length, 1)
  assert.equal(taken[0].offer.partnerRef, 'b')
  assert.equal(taken[0].offer.by, 'ann')
  assert.equal(taken[0].record, record)
  assert.equal(banner.isOpen, false)
})

test('← twice from the first of 3 selects the second', () => {
  const { banner, shown } = harness()
  banner.open([rel('a'), rel('b'), rel('c')], null)
  banner.onKeyDown(key('ArrowLeft'))
  banner.onKeyDown(key('ArrowLeft'))
  assert.equal(shown.at(-1).selected, 1)
})

test('nobody speaking: Enter is refused and the banner stays; choosing a speaker makes it takeable', () => {
  const { banner, taken, shown, speakers } = harness({ speaker: null })
  banner.open([rel('a')], null)
  assert.equal(banner.phase, 'needs-speaker')
  banner.onKeyDown(key('Enter'))
  assert.equal(taken.length, 0)
  assert.equal(banner.isOpen, true)
  banner.chooseSpeaker('ben')
  assert.equal(speakers.speaker, 'ben')
  assert.equal(shown.at(-1).phase, 'ready')
  banner.take()
  assert.equal(taken[0].offer.by, 'ben')
})

test('choosing a speaker who already claims the only pair closes the banner', () => {
  const { banner } = harness({ speaker: null, claimed: new Set(['bin|a']) })
  banner.open([rel('a')], null)
  banner.chooseSpeaker('ben')
  assert.equal(banner.isOpen, false)
})

test('Esc closes and remembers what was shown; close() remembers nothing', () => {
  const a = harness()
  a.banner.open([rel('a'), rel('b')], null)
  a.banner.onKeyDown(key('Escape'))
  assert.equal(a.banner.isOpen, false)
  assert.equal(a.speakers.dismissals.size, 2)

  const b = harness()
  b.banner.open([rel('a')], null)
  b.banner.close()
  assert.equal(b.speakers.dismissals.size, 0)
})

test('keys are not taken while closed, nor with a modifier (Ctrl+Z is undo)', () => {
  const { banner } = harness()
  assert.equal(banner.onKeyDown(key('Enter')), false)
  banner.open([rel('a')], null)
  assert.equal(banner.onKeyDown({ key: 'z', ctrlKey: true }), false)
  assert.equal(banner.onKeyDown(key('g')), false)
})
