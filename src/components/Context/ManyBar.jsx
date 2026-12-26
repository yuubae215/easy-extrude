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
 * fewest changes that get there. Nothing on it changes place with an answer: the words have one
 * place of one height, and the answers keep their order.
 *
 * Presentation only: what is computed, and when, is `ManyTrialController`'s.
 */
export function ManyBar() {
  const bar = useUIStore(s => s.context.valueBar)
  return bar?.kind === 'many' && <Bar bar={bar} />
}

/** The one place for words. It keeps its height whatever it says, so that nothing below it moves while a slider is held. Three lines and no more: on a phone the fourth slider then shows its top, so it is seen that the list goes on. */
const WORDS_HEIGHT = '54px'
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
        <b data-many-count style={{ minWidth: '96px' }}>{bar.answered ? countWords(rows, bar.open) : 'Asking…'}</b>
        <span style={{ ...small, marginLeft: '8px' }}>not saved</span>
        {moved && <button type="button" data-start-again onClick={() => callbacks.onStartTrialAgain?.()}
          style={{ ...press(true), border: 'none', padding: '4px 8px', color: COLOR.textSecondary, textDecoration: 'underline' }}>Start again</button>}
      </>
    }>
      <style>{SLIDER_CSS}</style>
      <Words bar={bar} onTake={() => callbacks.onTakeProposal?.()} onBack={() => callbacks.onChooseAnswer?.(bar.chosen)} />
      <Together bar={bar} narrow={narrow} onChoose={ref => callbacks.onChooseAnswer?.(ref)} />
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
        {bar.knobs.map(knob => (
          <Knob key={knob.ref} knob={knob} value={bar.values[knob.ref]} range={bar.ranges[knob.ref]} narrow={narrow} onValue={value => callbacks.onMoveTried?.(knob.ref, value)} />
        ))}
      </div>
    </ValueBarShell>
  )
}

/** Every answer as a button, on one line that slides sideways; the pressed one says why, and the arm takes its pose. */
function Together({ bar, narrow, onChoose }) {
  const chip = (ref, status, words) => {
    const { color } = CHECK_WORD[status], on = bar.chosen === ref
    return (
      <button key={ref} type="button" data-many-answer={ref} data-status={status} aria-pressed={on} onClick={() => onChoose(ref)}
        style={{ ...press(true), flexShrink: 0, whiteSpace: 'nowrap', minHeight: narrow ? '36px' : '26px', padding: '2px 8px', fontSize: '12px', fontVariantNumeric: 'tabular-nums', borderColor: status === 'pass' ? COLOR.border : color, background: on ? COLOR.surfaceSunken : 'transparent' }}>
        <b style={{ color, display: 'inline-block', width: '12px' }}>{MARK[status]}</b> {words}
      </button>
    )
  }
  const chips = [...bar.requirements.map(r => ({ ...r, words: <NumberWords {...requirementShort(r)} /> })), ...bar.checks.map(c => ({ ...c, words: checkShort(c) }))]
    .sort((a, b) => bar.order.indexOf(a.ref) - bar.order.indexOf(b.ref))
  return (
    <div data-many-answers style={{ flexShrink: 0, minHeight: narrow ? '36px' : '26px', display: 'flex', gap: '5px', overflowX: 'auto', scrollbarWidth: 'none', margin: '0 -14px', padding: '0 14px' }}>
      {chips.map(c => chip(c.ref, c.status, c.words))}
    </div>
  )
}

/** The number keeps its room whatever it is: the buttons after it stay where they are. */
const NumberWords = ({ name, number, unit }) => number === null ? name
  : <>{name} <span style={{ display: 'inline-block', minWidth: '6ch' }}>{number}</span> {unit}</>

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

/** Why the pressed answer is what it is, else what to change: in one place, one at a time. */
function Words({ bar, onTake, onBack }) {
  const requirement = bar.requirements.find(r => r.ref === bar.chosen)
  const check = bar.checks.find(c => c.ref === bar.chosen)
  const why = requirement ? requirementWhy(requirement) : check ? whyOf(check) : null
  const proposal = proposalWords(bar)
  const button = (mark, words, onClick, color) => (
    <button type="button" {...mark} onClick={onClick} style={{ ...press(true), flexShrink: 0, borderColor: color, fontWeight: 600 }}>{words}</button>
  )
  return (
    <div data-many-words style={{ flexShrink: 0, height: WORDS_HEIGHT, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '10px', padding: '2px 4px 2px 8px', marginBottom: '2px', background: COLOR.surfaceSunken, borderRadius: '6px' }}>
      {why !== null
        ? <div data-many-why style={{ ...small, flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto' }}>{why}</div>
        : (
          <div data-many-proposal={bar.proposal.kind} style={{ flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto', fontSize: '12px' }}>
            {proposal.says}
            {proposal.changes.map(c => <div key={c}><b>{c}</b></div>)}
          </div>
        )}
      {why !== null ? button({ 'data-why-close': '' }, 'Back', onBack, COLOR.border)
        : proposal.press && button({ 'data-take-proposal': '' }, proposal.press, onTake, COLOR.factTone)}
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
