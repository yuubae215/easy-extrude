import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { checksNaming } from '../../context/SensingCheckOffers.js'
import { floorShowsContents } from '../../view/FloorSheet.js'
import { checkShort, countWords, knobRangeWords, proposalWords, requirementShort, requirementWhy } from '../../view/ManyTrialWords.js'
import { useBottomEdge, useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { Slider, SLIDER_CSS, ValueField } from './TrialBar.jsx'
import { MARK, press, ValueBarShell } from './ValueBarShell.jsx'
import { CHECK_WORD } from '../ContextDemo/NegotiationClusterView.jsx'

/**
 * ManyBar — several values tried together under the 3D view (ADR-215): every answer at once, a
 * slider per value with the part of it where all of them say yes, and, when they do not, the
 * fewest changes that get there.
 *
 * Presentation only: what is computed, and when, is `ManyTrialController`'s.
 */
export function ManyBar() {
  const bar = useUIStore(s => s.context.valueBar)
  return bar?.kind === 'many' && <Bar bar={bar} />
}

/** What is behind an answer, at most three lines at a time: the sliders stay in sight. */
const why = { fontSize: '11px', color: COLOR.textSecondary, marginTop: '4px', maxHeight: '48px', overflowY: 'auto' }
const small = { fontSize: '11px', color: COLOR.textSecondary }

function Bar({ bar }) {
  const callbacks = useUIStore(s => s.callbacks)
  const edge      = useBottomEdge()
  const narrow    = useIsNarrowViewport()
  const rows      = [...bar.requirements, ...bar.checks]
  const moved     = bar.knobs.some(k => bar.values[k.ref] !== bar.start[k.ref])
  return (
    <ValueBarShell mark={{ 'data-many-bar': '' }} open={floorShowsContents(edge.floor)} edge={edge} title={
      <>
        <b data-many-count>{bar.answered ? countWords(rows, bar.open) : 'Asking…'}</b>
        <span style={{ ...small, marginLeft: '8px' }}>not saved</span>
        {moved && <button type="button" data-start-again onClick={() => callbacks.onStartTrialAgain?.()}
          style={{ ...press(true), border: 'none', padding: '4px 8px', color: COLOR.textSecondary, textDecoration: 'underline' }}>Start again</button>}
      </>
    }>
      <style>{SLIDER_CSS}</style>
      <Proposal bar={bar} onTake={() => callbacks.onTakeProposal?.()} />
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
        <Together bar={bar} narrow={narrow} onChoose={ref => callbacks.onChooseAnswer?.(ref)} />
        {bar.knobs.map(knob => (
          <Knob key={knob.ref} knob={knob} value={bar.values[knob.ref]} range={bar.ranges[knob.ref]} narrow={narrow} onValue={value => callbacks.onMoveTried?.(knob.ref, value)} />
        ))}
      </div>
    </ValueBarShell>
  )
}

/** Every answer as a button; the pressed one says why, and the arm takes its pose. */
function Together({ bar, narrow, onChoose }) {
  const chip = (ref, status, words) => {
    const { color } = CHECK_WORD[status], on = bar.chosen === ref
    return (
      <button key={ref} type="button" data-many-answer={ref} data-status={status} aria-pressed={on} onClick={() => onChoose(ref)}
        style={{ ...press(true), flexShrink: 0, whiteSpace: 'nowrap', minHeight: narrow ? '36px' : '26px', padding: '2px 8px', fontSize: '12px', borderColor: status === 'pass' ? COLOR.border : color, background: on ? COLOR.surfaceSunken : 'transparent' }}>
        <b style={{ color }}>{MARK[status]}</b> {words}
      </button>
    )
  }
  const requirement = bar.requirements.find(r => r.ref === bar.chosen)
  const check = bar.checks.find(c => c.ref === bar.chosen)
  // One line that slides sideways, the ones that do not say yes first: the sliders keep the room.
  const chips = [...bar.requirements.map(r => ({ ...r, words: requirementShort(r) })), ...bar.checks.map(c => ({ ...c, words: checkShort(c) }))]
    .sort((a, b) => Number(a.status === 'pass') - Number(b.status === 'pass'))
  return (
    <div style={{ flexShrink: 0 }}>
      <div data-many-answers style={{ display: 'flex', gap: '5px', overflowX: 'auto', scrollbarWidth: 'none', margin: '0 -14px', padding: '0 14px' }}>
        {chips.map(c => chip(c.ref, c.status, c.words))}
      </div>
      {requirement && <div data-many-why style={why}>{requirementWhy(requirement)}</div>}
      {check && <div data-many-why style={why}>{whyOf(check)}</div>}
    </div>
  )
}

/** The check's question and what is behind its answer; one about recorded numbers names no thing and says only its status. */
function whyOf(check) {
  const [asked] = checksNaming([check], [check.predicate.target])
  return asked ? [asked.question, ...asked.why].join(' · ') : CHECK_WORD[check.status].word
}

/** One value on one row: its name and where it works, the slider, the number. */
function Knob({ knob, value, range, narrow, onValue }) {
  const { ref, unit, description, scale } = knob
  return (
    <div data-knob={ref} title={description ?? undefined} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
      <div style={{ width: '116px', flexShrink: 0, fontSize: '12px', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
        {ref}
        <div data-knob-range style={{ ...small, overflow: 'hidden', textOverflow: 'ellipsis' }}>{knobRangeWords(range, unit)}</div>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <Slider scale={scale} ranges={range?.ranges ?? []} stale={!range?.current} value={value} noun={ref} onValue={onValue} />
      </div>
      <ValueField value={value} noun={ref} narrow={narrow} width="56px" onValue={onValue} />
    </div>
  )
}

function Proposal({ bar, onTake }) {
  const words = proposalWords(bar)
  if (!words) return null
  return (
    <div data-many-proposal={bar.proposal.kind} style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '10px', padding: '4px 4px 4px 8px', marginBottom: '6px', background: COLOR.surfaceSunken, borderRadius: '6px' }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: '12px' }}>
        {words.says}
        {words.changes.map(c => <div key={c}><b>{c}</b></div>)}
      </div>
      {words.press && <button type="button" data-take-proposal onClick={onTake} style={{ ...press(true), borderColor: COLOR.factTone, fontWeight: 600 }}>{words.press}</button>}
    </div>
  )
}

/** The way in, on the checks card over the 3D view: there where a document has values that can be moved together. */
export function TryTogetherButton() {
  const can       = useUIStore(s => s.context.canTryTogether && s.context.valueBar?.kind !== 'many')
  const callbacks = useUIStore(s => s.callbacks)
  const narrow    = useIsNarrowViewport()
  if (!can) return null
  return (
    <button type="button" data-try-together onClick={() => callbacks.onTryTogether?.()}
      style={{ ...press(true), display: 'block', margin: '5px 0 2px', minHeight: narrow ? '44px' : '28px', fontSize: narrow ? '14px' : '12px', fontWeight: 600 }}>Try values together</button>
  )
}
