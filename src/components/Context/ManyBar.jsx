import { useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { armCheckPose, checksNaming } from '../../context/SensingCheckOffers.js'
import { floorShowsContents } from '../../view/FloorSheet.js'
import { checkShort, countWords, decideWords, knobRangeWords, proposalWords, requirementShort, requirementWhy, setWords, standingWords } from '../../view/ManyTrialWords.js'
import { questionParts } from '../../view/TrialBarWords.js'
import { useBottomEdge, useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { sameValues } from '../../context/ValueSets.js'
import { RowMark } from '../Outliner/RowGlyphs.jsx'
import { ROBOT_MARK } from '../../view/OutlinerRowMath.js'
import { useActingActor } from './ActorPicker.jsx'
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
  const bar = useUIStore(s => (s.stepImport ? null : s.context.valueBar))
  return bar?.kind === 'many' && <Bar bar={bar} />
}

/** The one place for words. It keeps its height whatever it says, so that nothing below it moves while a slider is held. Three lines and no more: on a phone the fourth slider then shows its top, so it is seen that the list goes on. */
const WORDS_HEIGHT = '54px'
const small = { fontSize: '11px', color: COLOR.textSecondary }

/** Is this check answered by posing the arm? Not whether it has a pose now: the mark's room must not come and go with an answer. */
const asksArm = ({ kind, predicate }) => ['can_grip', 'can_place', 'robot_reach', 'collision_free'].includes(kind) || (kind === 'camera_sees' && predicate.lookDistance != null)

/** Is this what somebody pressed to read about? */
const isChosen = (bar, kind, ref) => bar.chosen?.kind === kind && bar.chosen.ref === ref

function Bar({ bar }) {
  const callbacks = useUIStore(s => s.callbacks)
  const edge      = useBottomEdge()
  const narrow    = useIsNarrowViewport()
  const rows      = [...bar.requirements, ...bar.checks]
  const kept      = bar.sets.find(s => sameValues(s.values, bar.values))
  const moved     = bar.knobs.some(k => bar.values[k.ref] !== bar.start[k.ref])
  return (
    <ValueBarShell mark={{ 'data-many-bar': '' }} open={floorShowsContents(edge.floor)} edge={edge} title={
      <>
        <b data-many-count style={{ minWidth: '96px' }}>{bar.answered ? countWords(rows, bar.open) : 'Asking…'}</b>
        <span style={{ ...small, marginLeft: '8px', minWidth: '60px' }}>{standingWords(bar, !moved, kept?.label ?? null)}</span>
        {moved && <button type="button" data-start-again onClick={() => callbacks.onStartTrialAgain?.()}
          style={{ ...press(true), border: 'none', padding: '4px 8px', color: COLOR.textSecondary, textDecoration: 'underline' }}>Start again</button>}
      </>
    }>
      <style>{SLIDER_CSS}</style>
      <ArmShows check={bar.checks.find(c => c.ref === bar.shown)} />
      <Words bar={bar} narrow={narrow} callbacks={callbacks} onTake={() => callbacks.onTakeProposal?.()} onShow={ref => callbacks.onShowTried?.(ref)}
        onBack={() => ({ value: callbacks.onChooseValue, answer: callbacks.onChooseAnswer, set: callbacks.onTakeSet, decide: callbacks.onChooseDecide })[bar.chosen.kind]?.(bar.chosen.ref)} />
      <Sets bar={bar} kept={kept} decided={bar.decided && !moved} narrow={narrow} callbacks={callbacks} />
      <Together bar={bar} narrow={narrow} onChoose={ref => callbacks.onChooseAnswer?.(ref)} />
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
        {bar.knobs.map(knob => (
          <Knob key={knob.ref} knob={knob} value={bar.values[knob.ref]} range={bar.ranges[knob.ref]} narrow={narrow}
            chosen={isChosen(bar, 'value', knob.ref)} onChoose={() => callbacks.onChooseValue?.(knob.ref)} onValue={value => callbacks.onMoveTried?.(knob.ref, value)} />
        ))}
      </div>
    </ValueBarShell>
  )
}

/** Which pose the arm is drawn in, in one line on the 3D view right above the bar: it takes no room in the bar. */
function ArmShows({ check }) {
  const pose = check && armCheckPose(check)
  return pose && (
    <div data-arm-shows={check.ref} style={{ position: 'absolute', left: '8px', bottom: 'calc(100% + 6px)', maxWidth: 'calc(100% - 16px)', boxSizing: 'border-box', padding: '2px 8px', borderRadius: '4px',
      background: rgba(COLOR.surface, 0.85), color: COLOR.textPrimary, fontSize: '12px', pointerEvents: 'none' }}>The arm shows {pose.words}</div>
  )
}

/**
 * The kept sets side by side, each with how many answers say yes (ADR-218); pressed, everything
 * turns to its values. `Keep` stands first and `Decide` last, where a new set does not move them.
 */
function Sets({ bar, kept, decided, narrow, callbacks }) {
  const actors  = useUIStore(s => s.context.actors) ?? []
  const keyring = useUIStore(s => s.context.keyring) ?? []
  const [by]    = useActingActor(actors, keyring)
  const button  = { ...press(true), flexShrink: 0, whiteSpace: 'nowrap', minHeight: narrow ? '36px' : '26px', padding: '2px 8px', fontSize: '12px' }
  return (
    <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '4px' }}>
      <button type="button" data-keep-values disabled={!!kept} title={kept ? `These values are kept as ${kept.label}` : 'Keep these values to compare with others'}
        onClick={() => callbacks.onKeepValues?.(by || null)} style={{ ...button, ...(kept ? { color: COLOR.textSecondary, cursor: 'default' } : {}), width: '54px', fontWeight: 600 }}>{kept ? 'Kept' : 'Keep'}</button>
      <div data-value-sets style={{ flex: 1, minWidth: 0, display: 'flex', gap: '5px', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {bar.sets.length === 0 && <span style={{ ...small, alignSelf: 'center' }}>Keep values here to compare them.</span>}
        {bar.sets.map(s => (
          <button key={s.ref} type="button" data-value-set={s.label} aria-pressed={s === kept} title={s.note || `Try the values kept as ${s.label}`} onClick={() => callbacks.onTakeSet?.(s.ref)}
            style={{ ...button, borderColor: s === kept ? COLOR.textPrimary : COLOR.border, background: s === kept ? COLOR.surfaceSunken : 'transparent' }}>
            <b>{s.label}</b> <span style={{ display: 'inline-block', minWidth: '5ch', fontVariantNumeric: 'tabular-nums' }}>{s.count ? `${s.count.yes} / ${s.count.asked}` : '…'}</span>
          </button>
        ))}
      </div>
      <button type="button" data-decide-open disabled={decided} aria-pressed={isChosen(bar, 'decide', 'decide')} title={decided ? 'These values are decided' : 'Decide on the values in the bar'}
        onClick={() => callbacks.onChooseDecide?.()} style={{ ...button, width: '64px', fontWeight: 600, ...(decided ? { color: COLOR.textSecondary, cursor: 'default' } : { borderColor: COLOR.factTone }) }}>{decided ? 'Decided' : 'Decide'}</button>
    </div>
  )
}

/**
 * Deciding on what the bar shows, in the one place for words: who, when nobody is known
 * to act, then why. What says no is named before it is pressed.
 */
function DecideOnThese({ bar, narrow, onDecide }) {
  const actors  = useUIStore(s => s.context.actors) ?? []
  const keyring = useUIStore(s => s.context.keyring) ?? []
  const [by, setBy]   = useActingActor(actors, keyring)
  const [why, setWhy] = useState('')
  const ready = why.trim() !== '' && bar.told && !bar.refusal
  if (actors.length > 0 && !by && !bar.refusal) {
    return (
      <div data-decide-who style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '5px', overflowX: 'auto', scrollbarWidth: 'none' }}>
        <span style={{ flexShrink: 0, fontSize: '12px' }}>Who decides?</span>
        {actors.map(a => <button key={a.ref} type="button" onClick={() => setBy(a.ref)} style={{ ...press(true), flexShrink: 0, padding: '4px 8px', fontSize: '12px' }}>{a.ref}</button>)}
      </div>
    )
  }
  return (
    <>
      <div data-decide-why style={{ ...small, flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto' }}>
        <NoteField label="Why these values?" value={why} narrow={narrow} onChange={setWhy} />
        <div data-decide-says>{decideWords(bar)}{by && ` · by ${by}`}</div>
      </div>
      <button type="button" data-decide-now disabled={!ready} title={ready ? undefined : bar.refusal ?? (bar.told ? 'Write why first' : 'The answers are still being asked')}
        onClick={() => onDecide(by || null, why)} style={{ ...press(ready), flexShrink: 0, borderColor: ready ? COLOR.factTone : COLOR.border, fontWeight: 600 }}>Decide</button>
    </>
  )
}

/** One line to write on in the place for words. */
const NoteField = ({ label, value, narrow, onChange, onLeave = undefined }) => (
  <input aria-label={label} placeholder={label} value={value} onChange={e => onChange(e.target.value)} onBlur={onLeave}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
    // 16px on a phone, or iOS zooms the page into the field.
    style={{ width: '100%', boxSizing: 'border-box', padding: '1px 4px', background: 'transparent', color: COLOR.textPrimary, border: 'none', borderBottom: `1px solid ${COLOR.border}`, fontFamily: 'inherit', fontSize: narrow ? '16px' : '12px' }} />
)

/** What a kept set is, with a line of its own to write why. */
function KeptSet({ set, bar, narrow, onNote }) {
  const [note, setNote] = useState(set.note)
  return (
    <div data-many-set={set.label}>
      <NoteField label={`A note on ${set.label}`} value={note} narrow={narrow} onChange={setNote} onLeave={() => { if (note.trim() !== set.note) onNote(note) }} />
      <div>{setWords(set, bar)}</div>
    </div>
  )
}

/**
 * Every answer as a button, on one line that slides sideways; the pressed one says why, and the arm takes its pose.
 * Raised, or they read as labels (told by the person who uses it, 2026-12-26); the robot marks the ones with a pose, bright on the one the arm is in.
 */
function Together({ bar, narrow, onChoose }) {
  const chip = ({ ref, status, words, arm, pose }) => {
    const { color } = CHECK_WORD[status], on = isChosen(bar, 'answer', ref)
    return (
      <button key={ref} type="button" data-many-answer={ref} data-status={status} aria-pressed={on} onClick={() => onChoose(ref)}
        style={{ ...press(true), flexShrink: 0, whiteSpace: 'nowrap', minHeight: narrow ? '36px' : '26px', padding: '2px 8px', fontSize: '12px', fontVariantNumeric: 'tabular-nums', borderColor: on ? COLOR.textPrimary : status === 'pass' ? COLOR.border : color, background: on ? COLOR.surfaceSunken : COLOR.surfaceRaised }}>
        <b style={{ color, display: 'inline-block', width: '12px' }}>{MARK[status]}</b> {words}
        {arm && <span title="Shows its pose on the arm" data-arm-mark={ref === bar.shown ? 'shown' : ''} style={{ marginLeft: '6px', verticalAlign: '-2px', display: 'inline-block', visibility: pose ? 'visible' : 'hidden', opacity: ref === bar.shown ? 1 : 0.5 }}>
          <RowMark mark={ROBOT_MARK} size={14} /></span>}
      </button>
    )
  }
  const chips = [...bar.requirements.map(r => ({ ...r, words: <NumberWords {...requirementShort(r)} /> })), ...bar.checks.map(c => ({ ...c, words: checkShort(c), arm: asksArm(c), pose: armCheckPose(c) !== null }))]
    .sort((a, b) => bar.order.indexOf(a.ref) - bar.order.indexOf(b.ref))
  return (
    <div data-many-answers style={{ flexShrink: 0, minHeight: narrow ? '36px' : '26px', display: 'flex', gap: '5px', overflowX: 'auto', scrollbarWidth: 'none', margin: '0 -14px', padding: '0 14px' }}>
      {chips.map(chip)}
    </div>
  )
}

/** The number keeps its room whatever it is: the buttons after it stay where they are. */
const NumberWords = ({ name, number, unit }) => number === null ? name
  : <>{name} <span style={{ display: 'inline-block', minWidth: '6ch' }}>{number}</span> {unit}</>

/** A thing's name in a sentence; pressed, the 3D view shows which one it is. Inline, for the words keep to three lines. */
const Name = ({ thing, onShow }) => (
  <button type="button" data-show-tried={thing.ref} title={`Show ${thing.name} in 3D`} onClick={() => onShow(thing.ref)}
    style={{ padding: '3px 2px', margin: '-3px 0', border: 'none', background: 'transparent', color: COLOR.textPrimary, font: 'inherit', textDecoration: 'underline dotted', textUnderlineOffset: '3px', cursor: 'pointer' }}>{thing.name}</button>
)

/** The check's question and what is behind its answer; one about recorded numbers names no thing and says only its status. */
function Why({ check, onShow }) {
  const [asked] = checksNaming([check], [check.predicate.target])
  if (!asked) return CHECK_WORD[check.status].word
  return (
    <>
      {questionParts(asked).map((p, i) => 'words' in p ? <span key={i}>{p.words}</span> : <Name key={i} thing={p} onShow={onShow} />)}
      {asked.why.map(w => ` · ${w}`).join('')}
    </>
  )
}

/** What a value is, and the things it moves. */
function Meaning({ knob, places, onShow }) {
  return (
    <div data-many-meaning={knob.ref}>
      <div style={{ color: COLOR.textPrimary }}>{knob.description ?? `Nobody wrote what ${knob.ref} is.`}</div>
      {places.length === 0 ? 'Nothing in the 3D view stands by this value.' : <>Moves {places.map(p => <Name key={p.ref} thing={p} onShow={onShow} />)}</>}
    </div>
  )
}

/** One value on one row: its name (pressed: what it means) and where it works, the slider, the number. */
function Knob({ knob, value, range, narrow, chosen, onChoose, onValue }) {
  const { ref, unit, scale } = knob
  return (
    <div data-knob={ref} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
      <button type="button" data-knob-name={ref} aria-pressed={chosen} title="What this value is" onClick={onChoose}
        style={{ width: '116px', flexShrink: 0, minHeight: '44px', padding: 0, border: 'none', background: chosen ? COLOR.surfaceSunken : 'transparent', color: COLOR.textPrimary, fontFamily: 'inherit', fontSize: '12px', textAlign: 'left', cursor: 'pointer', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
        <span style={{ textDecoration: 'underline dotted', textUnderlineOffset: '3px' }}>{ref}</span>
        <div data-knob-range style={{ ...small, overflow: 'hidden', textOverflow: 'ellipsis' }}>{knobRangeWords(range, unit)}</div>
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <Slider scale={scale} ranges={range?.ranges ?? []} stale={!range?.current} value={value} noun={ref} onValue={onValue} />
      </div>
      <ValueField value={value} noun={ref} narrow={narrow} width="56px" onValue={onValue} />
    </div>
  )
}

/** What was pressed, the reason of an answer, the meaning of a value or a kept set, else what to change: in one place, one at a time. */
function Words({ bar, narrow, callbacks, onTake, onBack, onShow }) {
  const requirement = bar.requirements.find(r => isChosen(bar, 'answer', r.ref))
  const check = bar.checks.find(c => isChosen(bar, 'answer', c.ref))
  const knob = bar.knobs.find(k => isChosen(bar, 'value', k.ref))
  const set = bar.sets.find(s => isChosen(bar, 'set', s.ref))
  const why = set ? <KeptSet key={set.ref} set={set} bar={bar} narrow={narrow} onNote={note => callbacks.onNoteSet?.(set.ref, note)} /> : requirement ? requirementWhy(requirement) : check ? <Why check={check} onShow={onShow} />
    : knob ? <Meaning knob={knob} places={bar.places[knob.ref]} onShow={onShow} /> : null
  const deciding = isChosen(bar, 'decide', 'decide')
  const proposal = proposalWords(bar)
  const button = (mark, words, onClick, color) => (
    <button type="button" {...mark} onClick={onClick} style={{ ...press(true), flexShrink: 0, borderColor: color, fontWeight: 600 }}>{words}</button>
  )
  return (
    <div data-many-words style={{ flexShrink: 0, height: WORDS_HEIGHT, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '10px', padding: '2px 4px 2px 8px', marginBottom: '2px', background: COLOR.surfaceSunken, borderRadius: '6px' }}>
      {deciding ? <DecideOnThese bar={bar} narrow={narrow} onDecide={(by, reason) => callbacks.onDecideTogether?.(by, reason)} /> : why !== null
        ? <div data-many-why style={{ ...small, flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto' }}>{why}</div>
        : (
          <div data-many-proposal={bar.proposal.kind} style={{ flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto', fontSize: '12px' }}>
            {proposal.says}
            {proposal.changes.map(c => <div key={c}><b>{c}</b></div>)}
          </div>
        )}
      {set && button({ 'data-remove-set': set.label }, 'Remove', () => callbacks.onRemoveSet?.(set.ref), COLOR.border)}
      {deciding || why !== null ? button({ 'data-why-close': '' }, 'Back', onBack, COLOR.border)
        : proposal.saves ? button({ 'data-save-decided': '' }, proposal.press, () => callbacks.onExportCtxJson?.(), COLOR.factTone)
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
