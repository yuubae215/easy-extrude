import { useEffect, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { armCheckPose, checksNaming } from '../../context/SensingCheckOffers.js'
import { floorShowsContents } from '../../view/FloorSheet.js'
import { answerGroups, checkNameInGroup } from '../../view/AnswerGroups.js'
import { checkNumber, checkShort, countWords, decideWords, followingWords, formulaWords, knobRangeWords, proposalWords, provisionalWords, requirementShort, requirementWhy, setWords, standingWords } from '../../view/ManyTrialWords.js'
import { questionParts } from '../../view/TrialBarWords.js'
import { drawnBoxWords } from '../../view/DrawnBoxWords.js'
import { useBottomEdge, useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { sameValues } from '../../context/ValueSets.js'
import { canStand, FOR_SUPPLY } from '../../context/MachineNumbers.js'
import { DRIVE } from '../../domain/robotHand.js'
import { FRICTION_PAIRS, frictionFromSlope, PAIR_AT, pairById } from '../../domain/frictionPairs.js'
import { pairRange, pairSays } from '../../view/FrictionWords.js'
import { LOW_SIDE, MOST_LEAN } from '../../context/TrayLean.js'
import { isSeed } from '../../robotics/lots.js'
import { RowMark } from '../Outliner/RowGlyphs.jsx'
import { ROBOT_MARK } from '../../view/OutlinerRowMath.js'
import { useActingActor } from './ActorPicker.jsx'
import { Slider, SLIDER_CSS, ValueField } from './TrialBar.jsx'
import { BAR_WIDTH, inColumns, MARK, press, ValueBarShell } from './ValueBarShell.jsx'
import { KpiShownWords } from './KpiShown.jsx'
import { PlanOrders, Plans, PlanSays } from './Plans.jsx'
import { askOrderWords, plansWords } from '../../view/PlanWords.js'
import { Mark } from '../Chrome/Mark.jsx'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { legWords, noCycleWords, paceWords, slipWords, touchWords } from '../../view/CycleWords.js'
import { EVIDENCE, poseClaimOf } from '../../context/PoseEvidence.js'
import { evidenceWords } from '../../view/EvidenceWords.js'
import { againWords, howWords, isAsked, shareWords, soFarWords, isYes, LYING, supplyCount, supplyWords } from '../../view/SupplyWords.js'
import { changesTitle, changeWords, whyShort, whyWords } from '../../view/WhyWords.js'
import { ConditionField } from './ApprovalFields.jsx'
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
const asksArm = ({ kind, predicate }) => ['can_grip', 'can_place', 'can_carry', 'joints_keep_up', 'robot_reach', 'collision_free'].includes(kind) || (kind === 'camera_sees' && predicate.lookDistance != null)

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
    <ValueBarShell mark={{ 'data-many-bar': '' }} width={BAR_WIDTH.MANY_VALUES} open={floorShowsContents(edge.floor)} edge={edge} title={
      <>
        <b data-many-count style={{ minWidth: '96px' }}>{bar.answered ? countWords(rows, bar.open) : 'Asking…'}</b>
        <span style={{ ...small, marginLeft: '8px', minWidth: '60px' }}>{standingWords(bar, !moved, kept?.label ?? null)}</span>
        {moved && <button type="button" data-start-again onClick={() => callbacks.onStartTrialAgain?.()}
          style={{ ...press(true), border: 'none', padding: '4px 8px', color: COLOR.textSecondary, textDecoration: 'underline' }}>Start again</button>}
      </>
    }>
      <style>{SLIDER_CSS}</style>
      <ArmShows bar={bar} callbacks={callbacks} />
      <Words bar={bar} narrow={narrow} callbacks={callbacks} onTake={() => callbacks.onTakeProposal?.()} onShow={ref => callbacks.onShowTried?.(ref)}
        onChoose={ref => callbacks.onChooseAnswer?.(ref)} onBack={() => bar.chosen.kind === 'answer' && narrow ? callbacks.onChooseGroup?.(answerGroups(bar).find(g => g.answers.some(a => a.ref === bar.chosen.ref))?.name) : ({ value: callbacks.onChooseValue, answer: callbacks.onChooseAnswer, set: callbacks.onTakeSet, supply: callbacks.onChooseSupply, decide: callbacks.onChooseDecide })[bar.chosen.kind]?.(bar.chosen.ref)} />
      <Sets bar={bar} kept={kept} decided={bar.decided && !moved} narrow={narrow} callbacks={callbacks} />
      <Together bar={bar} narrow={narrow} onChoose={ref => callbacks.onChooseAnswer?.(ref)} onGroup={name => callbacks.onChooseGroup?.(name)} onSupply={() => callbacks.onChooseSupply?.()} />
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
        {bar.plans?.shown ? <Plans bar={bar} narrow={narrow} onTake={plan => callbacks.onTakePlan?.(plan)} /> : <>
        <DrawnBox narrow={narrow} nameOf={ref => { const row = rows.find(r => r.ref === ref); return !row ? ref : row.requirement ? requirementShort(row).name : checkShort(row) }} callbacks={callbacks} />
        <div data-many-knobs style={inColumns(420)}>
          {bar.knobs.map(knob => (
            <Knob key={knob.ref} knob={knob} value={bar.values[knob.ref]} following={followingWords(bar.following, knob.ref)} range={bar.ranges[knob.ref]} narrow={narrow} fixed={bar.fixed.includes(knob.ref)} onFix={() => callbacks.onFixValue?.(knob.ref)}
              chosen={isChosen(bar, 'value', knob.ref)} onChoose={() => callbacks.onChooseValue?.(knob.ref)} onValue={value => callbacks.onMoveTried?.(knob.ref, value)} />
          ))}
        </div>
        <div style={inColumns(420)}>
          {bar.holder && <Lying key={`${bar.holder.ref} ${bar.holder.arrangement}`} bar={bar} narrow={narrow} onLying={kind => callbacks.onLyingKind?.(kind)} onLean={lean => callbacks.onTrayLean?.(lean)} onSeed={seed => callbacks.onLyingSeed?.(seed)} onPlace={index => callbacks.onPlayPlace?.(index)} onEmpty={() => callbacks.onEmptyTray?.()} onTry={(ref, value) => callbacks.onMoveTried?.(ref, value)} />}
          {bar.numbers.length + bar.drives.length > 0 && <MachineNumbers numbers={bar.numbers} drives={bar.drives} narrow={narrow} onNumber={(path, value) => callbacks.onMachineNumber?.(path, value)} onPair={(path, id) => callbacks.onFrictionPair?.(path, id)} onConfirm={path => callbacks.onConfirmNumber?.(path)} onDrive={(ref, kind) => callbacks.onDriveKind?.(ref, kind)} />}
        </div>
        </>}
      </div>
    </ValueBarShell>
  )
}

/**
 * What the arm shows, on the 3D view right above the bar, so it takes no room in it: the pose behind an
 * answer in one line, or a cycle being played with its words, the line to pull and `Close` (ADR-221).
 */
function ArmShows({ bar, callbacks }) {
  const cycle = useUIStore(s => s.context.cycle)
  const reduced = useReducedMotion()
  const check = bar.checks.find(c => c.ref === bar.shown), pose = check && armCheckPose(check)
  if (!bar.hasCycle && !pose) return null
  const moving = cycle?.kind === 'playing', timed = moving || cycle?.kind === 'held'
  const [mark, word] = reduced ? ['stepOn', timed ? 'Next step' : 'Step through one cycle'] : moving ? ['pause', 'Pause the cycle'] : ['play', timed ? 'Go on' : 'Play one cycle']
  const nameOf = ref => checkShort(bar.checks.find(c => c.ref === ref) ?? { kind: 'can_place' })
  return (
    <div style={{ position: 'absolute', left: '8px', right: '8px', bottom: 'calc(100% + 6px)', maxWidth: '532px', margin: '0 auto', display: 'flex', alignItems: 'flex-end', gap: '6px', pointerEvents: 'none', color: COLOR.textPrimary, fontSize: '12px' }}>
      {bar.hasCycle && (
        <button type="button" data-cycle-press aria-label={word} title={word} onClick={() => callbacks.onCyclePress?.()}
          style={{ ...press(true), flexShrink: 0, minWidth: '44px', background: COLOR.surfaceRaised, pointerEvents: 'auto', fontWeight: 600 }}>
          <Mark name={cycle?.kind === 'asking' ? 'waiting' : mark} />{cycle === null && ' Cycle'}
        </button>
      )}
      {cycle === null ? pose && (
        <div data-arm-shows={check.ref} style={{ ...onView, alignSelf: 'center' }}>The arm shows {pose.words}</div>
      ) : (
        <div data-cycle={cycle.kind} style={{ ...onView, flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '6px', padding: '2px 0 2px 8px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div data-cycle-says style={{ color: cycle.touch || cycle.slip ? COLOR.cautionTone : COLOR.textPrimary, fontWeight: 600 }}>
              {timed ? cycle.touch ? touchWords(cycle.touch) : cycle.slip ? slipWords(cycle.slip) : `${bar.emptying ? `Part ${bar.place + 1} · ` : ''}${legWords(cycle.phase)}` : cycle.kind === 'none' ? noCycleWords(cycle.plan, nameOf) : 'Working out the way…'}
            </div>
            {timed && (
              <>
                <div style={{ position: 'relative', height: '28px', pointerEvents: 'auto' }}>
                  <div style={{ position: 'absolute', left: 0, right: 0, top: '12px', height: '4px', borderRadius: '2px', background: COLOR.border }} />
                  <input type="range" className="ee-trial-slider" aria-label="The moment of the cycle" min={0} max={cycle.end} step={0.01} value={cycle.at} onChange={e => callbacks.onCycleScrub?.(Number(e.target.value))} />
                </div>
                <div data-cycle-pace style={{ ...small, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums' }}>{paceWords(cycle)}</div>
              </>
            )}
          </div>
          <button type="button" data-cycle-stop aria-label="Stop the cycle" title="Stop the cycle" onClick={() => callbacks.onCycleStop?.()}
            style={{ width: '44px', height: '44px', flexShrink: 0, background: 'transparent', border: 'none', color: COLOR.textSecondary, fontSize: '14px', cursor: 'pointer', pointerEvents: 'auto' }}>✕</button>
        </div>
      )}
    </div>
  )
}
/** Words that lie on the 3D view. */
const onView = { boxSizing: 'border-box', padding: '2px 8px', borderRadius: '4px', background: rgba(COLOR.surface, 0.85) }

/**
 * The kept sets side by side, each with how many answers say yes (ADR-218); pressed, everything
 * turns to its values. `Keep` and `Plans` stand first and `Decide` last, where a new set does not move them.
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
      <button type="button" data-plans-open aria-pressed={!!bar.plans?.shown} title={bar.plans?.shown ? 'Back to the values' : 'Find several plans that make every answer yes, and compare them'}
        onClick={() => callbacks.onPlans?.()} style={{ ...button, width: '56px', fontWeight: 600, ...(bar.plans?.shown ? { borderColor: COLOR.textPrimary, background: COLOR.surfaceSunken } : {}) }}>Plans</button>
      {bar.plans?.shown ? <PlanOrders bar={bar} narrow={narrow} onOrder={order => callbacks.onPlanOrder?.(order)} /> : <div data-value-sets style={{ flex: 1, minWidth: 0, display: 'flex', gap: '5px', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {bar.sets.length === 0 && <span style={{ ...small, alignSelf: 'center' }}>Keep values here to compare them.</span>}
        {bar.sets.map(s => (
          <button key={s.ref} type="button" data-value-set={s.label} aria-pressed={s === kept} title={s.note || `Try the values kept as ${s.label}`} onClick={() => callbacks.onTakeSet?.(s.ref)}
            style={{ ...button, borderColor: s === kept ? COLOR.textPrimary : COLOR.border, background: s === kept ? COLOR.surfaceSunken : 'transparent' }}>
            <b>{s.label}</b> <span style={{ display: 'inline-block', minWidth: '5ch', fontVariantNumeric: 'tabular-nums' }}>{s.count ? `${s.count.yes} / ${s.count.asked}` : '…'}</span>
          </button>
        ))}
      </div>}
      <button type="button" data-decide-open disabled={decided} aria-pressed={isChosen(bar, 'decide', 'decide')} title={decided ? 'These values are decided' : 'Decide on the values in the bar'}
        onClick={() => callbacks.onChooseDecide?.()} style={{ ...button, width: '64px', marginLeft: 'auto', fontWeight: 600, ...(decided ? { color: COLOR.textSecondary, cursor: 'default' } : { borderColor: COLOR.factTone }) }}>{decided ? 'Decided' : 'Decide'}</button>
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
  const [condition, setCondition] = useState('')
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
        {/* Side by side: what the decision gives up stays in sight under them. */}
        <div style={{ display: 'flex', gap: '8px' }}>
          <div style={{ flex: 3, minWidth: 0 }}><NoteField label="Why these values?" value={why} narrow={narrow} onChange={setWhy} /></div>
          <div style={{ flex: 2, minWidth: 0 }}><ConditionField value={condition} onChange={setCondition} placeholder="Condition" /></div>
        </div>
        <div data-decide-says>{decideWords(bar)}{by && ` · by ${by}`}</div>
      </div>
      <button type="button" data-decide-now disabled={!ready} title={ready ? undefined : bar.refusal ?? (bar.told ? 'Write why first' : 'The answers are still being asked')}
        onClick={() => onDecide(by || null, why, condition)} style={{ ...press(ready), flexShrink: 0, borderColor: ready ? COLOR.factTone : COLOR.border, fontWeight: 600 }}>Decide</button>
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
 * One answer as a button: its name in its group, and under it the mark and the number. Raised, or it reads as a label (told
 * by the person who uses it, 2026-12-26); the arm marks the ones with a pose, bright on the one the arm is in. A dashed line = it stands on numbers nobody has measured.
 */
function Answer({ row, bar, onChoose }) {
  const { ref, status } = row, { color } = CHECK_WORD[status], on = isChosen(bar, 'answer', ref)
  const provisional = bar.numbers.some(n => n.provisional && n.of.includes(ref))
  const { name, number, unit } = row.requirement ? requirementShort(row) : { name: checkNameInGroup(row), ...checkNumber(row) }
  const whole = row.requirement ? name : checkShort(row)
  return (
    <button type="button" data-many-answer={ref} data-status={status} aria-pressed={on} aria-label={`${whole}: ${CHECK_WORD[status].word}${provisional ? ', provisional' : ''}`}
      title={provisional ? `${whole}: stands on numbers nobody has measured` : whole} onClick={() => onChoose(ref)}
      style={{ ...press(true), flex: '1 0 62px', minWidth: 0, minHeight: 0, height: ANSWER_HEIGHT, padding: '1px 2px', lineHeight: 1.3, fontSize: '12px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', borderStyle: provisional ? 'dashed' : 'solid', borderColor: on ? COLOR.textPrimary : status === 'pass' ? COLOR.border : color, background: on ? COLOR.surfaceSunken : COLOR.surfaceRaised }}>
      <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
      <span data-provisional={provisional ? '' : undefined} style={{ display: 'block', fontSize: '11px' }}>
        <b style={{ color }}>{MARK[status]}</b>{number !== null && ` ${number} ${unit}`}
        {row.kind && asksArm(row) && <span data-arm-mark={ref === bar.shown ? 'shown' : ''} style={{ marginLeft: '4px', verticalAlign: '-2px', display: 'inline-block', visibility: armCheckPose(row) ? 'visible' : 'hidden', opacity: ref === bar.shown ? 1 : 0.5 }}>
          <RowMark mark={ROBOT_MARK} size={13} /></span>}
      </span>
    </button>
  )
}
const ANSWER_HEIGHT = '44px'

/**
 * Every answer, by what it is about (`AnswerGroups`). On a phone a button per group with how many say yes; pressed, its answers
 * open in the one place for words, so nothing below moves and nothing slides sideways. On a wide screen all of them stand side by side.
 */
function Together({ bar, narrow, onChoose, onGroup, onSupply }) {
  const groups = answerGroups(bar), supply = isAsked(bar.holder) && <Parts bar={bar} narrow={narrow} onSupply={onSupply} />
  if (!narrow) {
    return (
      <div data-many-answers style={{ flexShrink: 0, height: ANSWER_HEIGHT, display: 'flex', gap: '14px', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {groups.map(g => (
          <div key={g.name} role="group" aria-label={g.name} style={{ flex: `${g.answers.length} 0 auto`, display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ ...small, marginRight: '2px' }}>{g.name}</span>
            {g.answers.map(row => <Answer key={row.ref} row={row} bar={bar} onChoose={onChoose} />)}
          </div>
        ))}
        {supply}
      </div>
    )
  }
  return (
    <div data-many-answers style={{ flexShrink: 0, height: '40px', boxSizing: 'border-box', display: 'flex', borderBottom: `1px solid ${COLOR.border}` }}>
      {groups.map(g => (
        <button key={g.name} type="button" data-answer-group={g.name} data-status={g.status} data-holds={g.answers.map(a => a.ref).join(' ')} aria-expanded={isChosen(bar, 'group', g.name)}
          title={isChosen(bar, 'group', g.name) ? `Close the answers about the ${g.name.toLowerCase()}` : `The answers about the ${g.name.toLowerCase()}`} onClick={() => onGroup(g.name)} style={tab(bar.chosen?.kind === 'group' ? isChosen(bar, 'group', g.name) : g.answers.some(a => isChosen(bar, 'answer', a.ref)))}>
          {g.name} <b style={{ color: CHECK_WORD[g.status].color, whiteSpace: 'nowrap' }}>{MARK[g.status]} {g.yes}/{g.asked}</b>
        </button>
      ))}
      {supply}
    </div>
  )
}
/** A button of the row of groups, with a line under the one whose words are read. */
const tab = (on) => ({ ...press(true), flex: 1, minWidth: 0, minHeight: 0, height: '40px', padding: 0, border: 'none', borderBottom: `2px solid ${on ? COLOR.textPrimary : 'transparent'}`, borderRadius: 0, fontSize: '12px', lineHeight: 1.25, color: on ? COLOR.textPrimary : COLOR.textSecondary, fontVariantNumeric: 'tabular-nums' })

/** Each part that lies in the tray: no answer of its own, so it stands after the groups. */
function Parts({ bar, narrow, onSupply }) {
  const on = isChosen(bar, 'supply', 'supply'), count = bar.supply?.places && supplyCount(bar.supply), all = count && count.yes === count.asked
  return (
    <button type="button" data-supply-count aria-pressed={on} title="Each part that lies in the tray" onClick={onSupply}
      style={{ ...(narrow ? tab(on) : { ...press(true), flex: '0 0 92px', minHeight: 0, height: ANSWER_HEIGHT, padding: '1px 2px', fontSize: '12px', fontVariantNumeric: 'tabular-nums', background: on ? COLOR.surfaceSunken : COLOR.surfaceRaised, borderColor: on ? COLOR.textPrimary : COLOR.border }), opacity: bar.supply?.current === false ? 0.6 : 1 }}>
      Parts <b style={{ color: count ? CHECK_WORD[all ? 'pass' : 'fail'].color : undefined, whiteSpace: 'nowrap' }}>{count ? `${MARK[all ? 'pass' : 'fail']} ${count.yes}/${count.asked}` : '…'}</b>
    </button>
  )
}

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

/** What another tool says about the pose the arm is shown in (ADR-259), over the reasons of the answer, which it does not change. */
function PoseChecked({ evidence }) {
  const { says, by, tone, more } = evidenceWords(evidence)
  return (
    <div data-pose-checked={evidence.kind} role="status" style={{ marginBottom: '4px' }}>
      <div style={{ color: tone === 'caution' ? COLOR.cautionTone : COLOR.textPrimary }}>{says}{by && <div>{by}</div>}</div>
      {more.map(m => <div key={m}>{m}</div>)}
    </div>
  )
}

/** What the number of a requirement comes to, what the picture in the 3D view leaves unsaid, and why the number is asked for. */
const WhyNumber = ({ row }) => (
  <>
    <div style={{ color: COLOR.textPrimary }}>{requirementWhy(row)}</div>
    <KpiShownWords requirementRef={row.ref} />
    {row.requirement.note && <div data-requirement-note>{row.requirement.note}</div>}
  </>
)

/** What a value is, the things it moves, and how the numbers that follow it are worked out. */
function Meaning({ knob, places, formulas, onShow }) {
  return (
    <div data-many-meaning={knob.ref}>
      <div style={{ color: COLOR.textPrimary }}>{knob.description ?? `Nobody wrote what ${knob.ref} is.`}</div>
      {places.length === 0 ? 'Nothing in the 3D view stands by this value.' : <>Moves {places.map(p => <Name key={p.ref} thing={p} onShow={onShow} />)}</>}
      {formulas.map(f => <div key={f} data-formula>{f}</div>)}
    </div>
  )
}

/**
 * The box a thing may stand in, which the 3D view shows (ADR-270): how many of its places say yes, what
 * says no most often, and its sides. The sides are the ranges of the sliders under it.
 */
function DrawnBox({ narrow, nameOf, callbacks }) {
  const shown = useUIStore(s => s.context.drawnBox)
  if (!shown) return null
  const words = drawnBoxWords(shown, nameOf), button = { ...press(true), flex: 1, minHeight: narrow ? '44px' : '28px', padding: '2px 8px', fontSize: '12px', fontWeight: 600 }
  return (
    <section data-drawn-box={shown.ref} aria-label={`Where ${shown.name} may stand`} style={{ borderBottom: `1px solid ${COLOR.border}`, marginBottom: '4px', padding: '4px 0 8px', maxWidth: '640px' }}>
      <div style={{ fontSize: '12px' }}><b>Where {shown.name} may stand on {shown.on}</b></div>
      <div data-box-count style={{ fontSize: '12px', minHeight: '36px' }}>{words.count}</div>
      <div style={{ ...small, display: 'flex', alignItems: 'center', gap: '5px' }}>
        <i style={{ width: '10px', height: '10px', background: COLOR.factTone }} />all say yes<i style={{ width: '6px', height: '6px', marginLeft: '8px', background: COLOR.cautionTone }} />one says no. Press a mark to try it there.
      </div>
      <div style={{ display: 'flex', gap: '6px', margin: '6px 0' }}>
        <button type="button" data-shrink-box disabled={!shown.mayShrink} onClick={() => callbacks.onShrinkBox?.()} style={{ ...button, ...(shown.mayShrink ? { borderColor: COLOR.factTone } : { color: COLOR.textSecondary, cursor: 'default' }) }}>{shown.mayShrink === 'around' ? 'Shrink around the yeses' : 'Shrink to where all say yes'}</button>
        <button type="button" data-draw-box-again onClick={() => callbacks.onDrawBoxAgain?.()} style={button}>Draw it again</button>
      </div>
      <div data-box-sides style={{ ...small, fontVariantNumeric: 'tabular-nums' }}>{words.sides.map(s => <div key={s}>{s}</div>)}</div>
    </section>
  )
}

/** One value on one row: its name (pressed: what it means) and where it works, the slider, the number, the lock that fixes it; under it what follows by a formula, with nothing to pull. */
function Knob({ knob, value, following, range, narrow, chosen, onChoose, onValue, fixed, onFix }) {
  const { ref, unit, scale } = knob
  return (
    <div data-knob={ref}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <button type="button" data-knob-name={ref} aria-pressed={chosen} title="What this value is" onClick={onChoose}
          style={{ width: '112px', flexShrink: 0, minHeight: '44px', padding: 0, border: 'none', background: chosen ? COLOR.surfaceSunken : 'transparent', color: COLOR.textPrimary, fontFamily: 'inherit', fontSize: '12px', textAlign: 'left', cursor: 'pointer', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
          <span style={{ textDecoration: 'underline dotted', textUnderlineOffset: '3px' }}>{ref}</span>
          <div data-knob-range style={{ ...small, overflow: 'hidden', textOverflow: 'ellipsis' }}>{fixed ? 'fixed' : knobRangeWords(range, unit)}</div>
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Slider scale={scale} ranges={range?.ranges ?? []} stale={!range?.current} value={value} noun={ref} onValue={onValue} fixed={fixed} />
        </div>
        <ValueField value={value} noun={ref} narrow={narrow} width="62px" onValue={onValue} fixed={fixed} />
        <button type="button" data-fix={ref} aria-pressed={fixed} aria-label={`Fix ${ref}`} title={fixed ? `${ref} is fixed: press to let it move` : `Fix ${ref}: what is proposed leaves it as it is`} onClick={onFix}
          style={{ ...press(true), flexShrink: 0, width: '36px', minHeight: narrow ? '44px' : '30px', padding: 0, fontSize: '15px', borderColor: fixed ? COLOR.textPrimary : 'transparent', background: fixed ? COLOR.surfaceRaised : 'transparent', color: fixed ? COLOR.textPrimary : COLOR.textSecondary }}><Mark name={fixed ? 'lock' : 'unlock'} /></button>
      </div>
      {following && <div data-following={ref} title={`Follows ${ref}`} style={{ ...small, height: '16px', lineHeight: '16px', marginTop: '-6px', paddingBottom: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums' }}>↳ {following}</div>}
    </div>
  )
}

/**
 * How the parts lie in the tray, and which of them can be taken: the tray seen from above, every part in it with its
 * number. Pressed, the arm goes for that part in the 3D view, where all of them lie as well.
 */
function Lying({ bar, narrow, onLying, onSeed, onLean, onPlace, onEmpty, onTry }) {
  const { holder, supply, place, emptying } = bar
  // While the tray is emptied: those that are left, and why once that is known.
  const places = supply?.places?.map((p, i) => ({ ...p, i, gone: !!emptying?.gone.includes(i), how: emptying ? emptying.left?.find(l => l.index === i)?.how ?? null : p.how, ...(emptying?.left?.find(l => l.index === i) ?? {}) }))
  const faded = { opacity: supply?.current === false ? 0.6 : 1 }, one = places?.[place]
  return (
    <section data-lying={holder.arrangement ?? ''} aria-label="How the parts lie" style={{ borderTop: `1px solid ${COLOR.border}`, marginTop: '6px', paddingTop: '6px' }}>
      <div style={{ fontSize: '12px', fontWeight: 600 }}>How the parts lie in {holder.name}</div>
      <div role="group" aria-label="How the parts lie" style={{ display: 'flex', gap: '6px', margin: '4px 0' }}>
        {LYING.map(([of, word]) => (
          <button key={of} type="button" data-lying-kind={of} aria-pressed={holder.arrangement === of} onClick={() => onLying(of)}
            style={{ ...press(true), flex: 1, minHeight: narrow ? '40px' : '28px', padding: '2px 4px', fontSize: '12px', ...(holder.arrangement === of ? { background: COLOR.surfaceSunken, borderColor: COLOR.textPrimary, fontWeight: 600 } : {}) }}>{word}</button>
        ))}
      </div>
      {isAsked(holder) && <Seed seed={holder.seed} loose={holder.arrangement !== 'arranged'} narrow={narrow} onSeed={onSeed} />}
      {isAsked(holder) && holder.lean && <TrayLean lean={holder.lean} narrow={narrow} onLean={onLean} />}
      {!isAsked(holder) ? <div style={small}>Choose one, and it is asked for every part whether it can be taken.</div>
        : supply?.blockedBy ? <div style={small}>Not said yet: {supply.blockedBy.join(', ')}.</div>
          : !places ? <div style={small}>Asking for every part…</div>
            : (
              <div style={faded}>
                <div data-part-says style={{ ...small, minHeight: '42px' }}>{emptying ? soFarWords(emptying) : one ? `${place + 1}: ${howWords(one)}${one.again ? ` · ${againWords(one.again)}` : ''}` : 'Seen from above. Press a part, and the arm goes for it.'}</div>
                <button type="button" data-empty-tray aria-pressed={!!emptying} onClick={onEmpty}
                  style={{ ...press(true), width: '100%', minHeight: narrow ? '44px' : '28px', fontSize: '12px', fontWeight: 600 }}>{emptying ? 'Put them all back' : 'Take one after another, from the top'}</button>
                <Beside sides={supply.sides}><TrayFromAbove tray={supply.tray} picture={emptying ? null : supply.picture?.outline ?? null} places={places} place={place} onPlace={onPlace} /></Beside>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: '5px' }}>
                  {places.map((p, i) => {
                    const color = toneOf(p), on = i === place
                    return (
                      <button key={i} type="button" data-place={i} data-how={p.how} aria-pressed={on} title={p.how ? howWords(p) : undefined} onClick={() => onPlace(i)}
                        style={{ ...press(true), minHeight: '44px', padding: '2px 4px', fontSize: '12px', fontVariantNumeric: 'tabular-nums', borderColor: on ? COLOR.textPrimary : isYes(p) ? COLOR.border : color, background: on ? COLOR.surfaceSunken : COLOR.surfaceRaised, opacity: p.gone ? 0.5 : 1 }}>
                        {i + 1} {p.how && <b style={{ color }}>{MARK[isYes(p) ? 'pass' : 'fail']}</b>}
                        <div style={small}>{p.gone ? 'taken' : emptying || p.seconds === null ? '–' : `${p.seconds.toFixed(1)} s`}</div>
                        {!emptying && supply.places.some(o => o.again) && <div data-again style={small}>{p.again ? shareWords(p.again.ok / p.again.picks) : '–'}</div>}
                      </button>
                    )
                  })}
                </div>
                {!emptying && one && !isYes(one) && <WhyNot bar={bar} narrow={narrow} onTry={onTry} />}
              </div>
            )}
    </section>
  )
}

/** What stops the part that was pressed, way by way, and which value alone would do. Under the map, so that no part moves away from the finger. */
function WhyNot({ bar, narrow, onTry }) {
  const { why: told, place } = bar, words = told && whyWords(told.why), head = { fontSize: '12px', fontWeight: 600, margin: '8px 0 2px' }
  return (
    <div data-why={told ? told.changes ? 'told' : 'searching' : 'asking'} style={{ fontSize: '12px', lineHeight: 1.45, opacity: told?.current ? 1 : 0.6 }}>
      <div style={head}>Why part {place + 1} is not taken</div>
      {!words ? <div style={small}>Asking…</div> : (
        <>
          <div>{words.says}</div>
          {words.rows.map(row => <div key={row.words} data-why-row style={{ display: 'flex', gap: '8px' }}><b style={{ minWidth: '3ch', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{row.ways}</b><span>{row.words}</span></div>)}
          {words.also.map(line => <div key={line}>{line}</div>)}
          {words.seen && <div data-why-unseen><b>And the camera does not find it.</b> {words.seen}</div>}
          <div style={head}>{changesTitle(told.changes)}</div>
          {told.changes?.map(change => {
            const { press: says, but } = changeWords(change, bar)
            return (
              <button key={change.ref} type="button" data-would-do={change.ref} disabled={!told.current} onClick={() => onTry(change.ref, change.value)}
                style={{ ...press(told.current), display: 'block', width: '100%', textAlign: 'left', minHeight: narrow ? '44px' : '30px', marginTop: '5px', padding: '4px 8px', fontSize: '12px' }}>{says}{but && <div style={small}>{but}</div>}</button>
            )
          })}
        </>
      )}
    </div>
  )
}

/** How far the tray leans and which side is low, as the map shows it. */
const LOW_SIDES = Object.freeze([[LOW_SIDE.LEFT, 'left low'], [LOW_SIDE.RIGHT, 'right low'], [LOW_SIDE.TOP, 'top low'], [LOW_SIDE.BOTTOM, 'bottom low']])
function TrayLean({ lean, narrow, onLean }) {
  const [text, setText] = useState(String(lean.degrees)), [low, setLow] = useState(lean.low ?? LOW_SIDE.RIGHT)
  useEffect(() => { setText(String(lean.degrees)); if (lean.low) setLow(lean.low) }, [lean.degrees, lean.low])
  const leave = () => {
    const typed = text.trim() === '' ? NaN : Number(text)
    if (typed >= 0 && typed <= MOST_LEAN) { if (typed !== lean.degrees) onLean({ degrees: typed, low }) } else setText(String(lean.degrees))
  }
  const field = { flexShrink: 0, boxSizing: 'border-box', background: COLOR.surfaceSunken, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`, borderRadius: '4px', fontFamily: 'inherit', fontSize: narrow ? '16px' : '13px', minHeight: narrow ? '40px' : '28px', padding: '4px 6px' }
  return (
    <div data-tray-lean={lean.degrees} style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: '4px 0' }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: '12px' }}>Tray leans<div style={small}>Degrees, and the side that is low on the map</div></div>
      <input aria-label="Tray leans, degrees" inputMode="decimal" value={text} onChange={e => setText(e.target.value)} onBlur={leave} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} style={{ ...field, width: '56px', textAlign: 'right' }} />
      <select aria-label="The side that is low" value={low} onChange={e => { setLow(e.target.value); if (lean.degrees > 0) onLean({ degrees: lean.degrees, low: e.target.value }) }} style={field}>
        {LOW_SIDES.map(([side, words]) => <option key={side} value={side}>{words}</option>)}
      </select>
    </div>
  )
}

/** What is drawn by chance can be drawn again: the same number, the same heap and the same misses. */
function Seed({ seed, loose, narrow, onSeed }) {
  const [text, setText] = useState(String(seed))
  useEffect(() => setText(String(seed)), [seed])
  const leave = () => {
    const typed = text.trim() === '' ? NaN : Number(text)
    if (typed !== seed && isSeed(typed)) onSeed(typed)
    else setText(String(seed))
  }
  const height = narrow ? '40px' : '28px'
  return (
    <div data-seed={seed} style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: '4px 0' }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: '12px' }}>Seed<div style={small}>{loose ? 'The same number: the same heap, the same misses' : 'The same number: the same misses'}</div></div>
      <input aria-label="Seed" inputMode="numeric" value={text} onChange={e => setText(e.target.value)} onBlur={leave} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        style={{ width: '84px', flexShrink: 0, padding: '4px 6px', textAlign: 'right', boxSizing: 'border-box', background: COLOR.surfaceSunken, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`, borderRadius: '4px', fontFamily: 'inherit', fontSize: narrow ? '16px' : '13px', minHeight: height }} />
      <button type="button" data-next-seed disabled={!isSeed(seed + 1)} onClick={() => onSeed(seed + 1)} style={{ ...press(true), flexShrink: 0, minHeight: height, padding: '2px 10px', fontSize: '12px' }}>Next</button>
    </div>
  )
}

/** The colour of a part's answer; its own while there is none. */
const toneOf = (p) => (p.how ? CHECK_WORD[isYes(p) ? 'pass' : 'fail'].color : COLOR.border)

/** The parts as they cover each other, the highest on top. The buttons under it do the same for a finger that cannot hit one. */
function TrayFromAbove({ tray, picture, places, place, onPlace }) {
  const middle = (outline) => ['x', 'y'].map(k => outline.reduce((sum, c) => sum + c[k], 0) / outline.length)
  return (
    <svg data-tray viewBox={`${-tray.x / 2} ${-tray.y / 2} ${tray.x} ${tray.y}`} role="img" aria-label="The tray from above"
      style={{ display: 'block', flex: 1, minWidth: 0, border: `2px solid ${COLOR.border}`, borderRadius: '6px', background: COLOR.surfaceSunken }}>
      {places.filter(p => !p.gone).sort((a, b) => a.top - b.top).map(p => {
        const [x, y] = middle(p.outline), tone = toneOf(p)
        return (
          <g key={p.i} data-part={p.i} onClick={() => onPlace(p.i)} style={{ cursor: 'pointer' }}>
            <polygon points={p.outline.map(c => `${c.x},${-c.y}`).join(' ')} fill={COLOR.surfaceRaised} stroke={p.i === place ? COLOR.textPrimary : tone} strokeWidth={p.i === place ? 7 : 4} strokeLinejoin="round" />
            <text x={x} y={-y} fill={COLOR.textPrimary} fontSize={tray.x / 18} textAnchor="middle" dominantBaseline="central">{p.i + 1}</text>
          </g>
        )
      })}
      {picture && <polygon data-picture points={picture.map(c => `${c.x},${-c.y}`).join(' ')} fill="none" stroke={COLOR.infoTone} strokeWidth={3} strokeDasharray="12 8" pointerEvents="none" />}
    </svg>
  )
}

/** What stands on which side of the tray, written round the map, so that it is found in the 3D view from wherever that is seen. */
function Beside({ sides, children }) {
  const words = (side) => [sides.robot === side && 'robot', sides.place === side && 'put down here'].filter(Boolean).join(' · ')
  const along = (side) => <div data-side={side} style={{ ...small, textAlign: 'center', minHeight: '16px' }}>{words(side)}</div>
  const upright = (side) => <div data-side={side} style={{ ...small, width: '16px', flexShrink: 0, textAlign: 'center', writingMode: 'vertical-rl', transform: side === 'left' ? 'rotate(180deg)' : undefined }}>{words(side)}</div>
  return (
    <div style={{ maxWidth: '280px', margin: '2px 0' }}>
      {along('top')}
      <div style={{ display: 'flex', gap: '2px' }}>{upright('left')}{children}{upright('right')}</div>
      {along('bottom')}
    </div>
  )
}
/** What only the real machine can tell. No slider: nobody decides it. The word beside a number says if somebody measured it. */
const DRIVEN = Object.freeze([[DRIVE.PNEUMATIC, 'Air'], [DRIVE.ELECTRIC, 'Motor']])
function MachineNumbers({ numbers, drives, narrow, onNumber, onPair, onConfirm, onDrive }) {
  const left = numbers.filter(n => n.provisional).length
  return (
    <section data-machine-numbers aria-label="Numbers of the real machine" style={{ borderTop: `1px solid ${COLOR.border}`, marginTop: '6px', paddingTop: '6px' }}>
      <div style={{ fontSize: '12px', fontWeight: 600 }}>Numbers of the real machine</div>
      <div style={small}>{left ? `${left} of ${numbers.length} are provisional. Type a number to try it; press Provisional once it is the measured one.` : 'All of them are measured.'}</div>
      {drives.map(({ ref, name, kind }) => (
        <div key={ref} data-drive={ref} role="group" aria-label={`What closes ${name}`} style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '44px' }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: '12px' }}>What closes the fingers<div style={small}>{name}</div></div>
          {DRIVEN.map(([of, word]) => (
            <button key={of} type="button" aria-pressed={kind === of} onClick={() => onDrive(ref, of)}
              style={{ ...press(true), width: '64px', minHeight: narrow ? '36px' : '26px', padding: '2px 4px', fontSize: '12px', ...(kind === of ? { background: COLOR.surfaceSunken, borderColor: COLOR.textPrimary, fontWeight: 600 } : {}) }}>{word}</button>
          ))}
        </div>
      ))}
      {numbers.map(n => (
        <div key={n.path}>
          <MachineNumber number={n} narrow={narrow} onNumber={value => onNumber(n.path, value)} onConfirm={() => onConfirm(n.path)} />
          {n.isFriction && <FrictionFrom number={n} narrow={narrow} onNumber={value => onNumber(n.path, value)} onPair={id => onPair(n.path, id)} />}
        </div>
      ))}
    </section>
  )
}

/** Two ways to a friction: a row of a table, to begin with, or the slope at which the one face began to slide on the other. */
function FrictionFrom({ number, narrow, onNumber, onPair }) {
  const pair = pairById(number.pair), [slope, setSlope] = useState('')
  const leave = () => {
    const friction = slope.trim() === '' ? null : frictionFromSlope(Number(slope))
    if (friction !== null) onNumber(friction)
    setSlope('')
  }
  const field = { boxSizing: 'border-box', background: COLOR.surfaceSunken, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`, borderRadius: '4px', fontFamily: 'inherit', fontSize: narrow ? '16px' : '12px', minHeight: narrow ? '40px' : '26px', padding: '2px 6px' }
  return (
    <div data-friction-from={number.path} style={{ margin: '0 0 8px', paddingLeft: '8px', borderLeft: `2px solid ${COLOR.border}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <select aria-label={`${number.name}: usual for two materials`} value={pair?.id ?? ''} onChange={e => { if (e.target.value) onPair(e.target.value) }} style={{ ...field, flex: 1, minWidth: 0 }}>
          <option value="">Usual for two materials…</option>
          {Object.values(PAIR_AT).map(at => (
            <optgroup key={at} label={at}>{FRICTION_PAIRS.filter(p => p.at === at).map(p => <option key={p.id} value={p.id}>{`${p.words}: ${pairRange(p)}`}</option>)}</optgroup>
          ))}
        </select>
        <span style={{ fontSize: '12px', flexShrink: 0 }}>or slid at</span>
        <input aria-label={`${number.name}: slope at which it slid, degrees`} inputMode="decimal" value={slope} placeholder="°" onChange={e => setSlope(e.target.value)} onBlur={leave} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
          style={{ ...field, width: '52px', flexShrink: 0, textAlign: 'right' }} />
      </div>
      {pair && <div data-friction-source style={small}>{pairSays(pair)} <a href={pair.source.url} target="_blank" rel="noreferrer" style={{ color: COLOR.infoTone }}>{pair.source.name}</a></div>}
    </div>
  )
}

/** Written when the field is left: every answer is asked again for it. */
function MachineNumber({ number, narrow, onNumber, onConfirm }) {
  const { path, name, value, unit, note, provisional } = number
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const leave = () => {
    const typed = text.trim() === '' ? NaN : Number(text)
    if (typed === value) return
    if (canStand(number, typed)) onNumber(typed)
    else setText(String(value))
  }
  return (
    <div data-machine-number={path} style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '44px' }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: '12px' }}>{name}{note && <div style={small}>{note}</div>}</div>
      <input aria-label={name} inputMode="decimal" value={text} onChange={e => setText(e.target.value)} onBlur={leave} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        style={{ width: '64px', flexShrink: 0, padding: '4px 6px', textAlign: 'right', boxSizing: 'border-box', background: COLOR.surfaceSunken, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`, borderRadius: '4px', fontFamily: 'inherit', fontSize: narrow ? '16px' : '13px', minHeight: narrow ? '36px' : undefined }} />
      <span style={{ ...small, width: '38px', flexShrink: 0 }}>{unit}</span>
      <button type="button" data-measured={!provisional} disabled={!provisional} title={provisional ? 'Nobody has measured it. Press if the number is right.' : 'Measured'} onClick={onConfirm}
        style={{ ...press(true), flexShrink: 0, width: '84px', minHeight: narrow ? '36px' : '26px', padding: '2px 4px', fontSize: '12px', ...(provisional ? { borderColor: COLOR.cautionTone, color: COLOR.cautionTone } : { color: COLOR.textSecondary, cursor: 'default' }) }}>{provisional ? 'Provisional' : 'Measured'}</button>
    </div>
  )
}

/** What was pressed, the reason of an answer, the meaning of a value or a kept set, what stops a part of the tray, else what to change: in one place, one at a time. */
function Words({ bar, narrow, callbacks, onTake, onBack, onShow, onChoose }) {
  const group = bar.chosen?.kind === 'group' && answerGroups(bar).find(g => g.name === bar.chosen.ref)
  if (group) {
    return (
      <div data-many-words data-answers-of={group.name} role="group" aria-label={group.name} style={{ flexShrink: 0, height: WORDS_HEIGHT, marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '4px', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {group.answers.map(row => <Answer key={row.ref} row={row} bar={bar} onChoose={onChoose} />)}
      </div>
    )
  }
  const requirement = bar.requirements.find(r => isChosen(bar, 'answer', r.ref))
  const check = bar.checks.find(c => isChosen(bar, 'answer', c.ref))
  const knob = bar.knobs.find(k => isChosen(bar, 'value', k.ref))
  const set = bar.sets.find(s => isChosen(bar, 'set', s.ref))
  const said = requirement ?? check, words = said && provisionalWords(bar.numbers, said.ref)
  const doubt = words && <div data-many-provisional style={{ color: COLOR.cautionTone }}>{words}</div>
  const doubtOfSupply = provisionalWords(bar.numbers, FOR_SUPPLY)
  const why = set ? <KeptSet key={set.ref} set={set} bar={bar} narrow={narrow} onNote={note => callbacks.onNoteSet?.(set.ref, note)} /> : requirement ? <><WhyNumber row={requirement} />{doubt}</> : check ? <>{bar.evidence && <PoseChecked evidence={bar.evidence} />}<Why check={check} onShow={onShow} />{doubt}</>
    : isChosen(bar, 'supply', 'supply') ? <div data-supply-says>{bar.supply?.places ? supplyWords(bar.supply) : bar.supply?.blockedBy ? `Not said yet: ${bar.supply.blockedBy.join(', ')}.` : 'Asking for every part…'}{doubtOfSupply && <div style={{ color: COLOR.cautionTone }}>{doubtOfSupply}</div>}</div>
    : knob ? <Meaning knob={knob} places={bar.places[knob.ref]} formulas={formulaWords(bar.following, knob.ref)} onShow={onShow} /> : null
  const deciding = isChosen(bar, 'decide', 'decide'), stopped = !deciding && why === null && bar.why
  const asks = !deciding && why === null && !stopped && bar.asksOrder, plans = plansWords(bar), triedPlan = !deciding && why === null && !stopped && bar.plans?.shown && bar.plans.list.find(p => sameValues(p.values, bar.values))
  const proposal = plans === null ? proposalWords(bar) : { says: plans, changes: [], press: null }
  const button = (mark, words, onClick, color) => (
    <button type="button" {...mark} onClick={onClick} style={{ ...press(true), flexShrink: 0, borderColor: color, fontWeight: 600 }}>{words}</button>
  )
  return (
    <div data-many-words style={{ flexShrink: 0, height: WORDS_HEIGHT, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '10px', padding: '2px 4px 2px 8px', marginBottom: '2px', background: COLOR.surfaceSunken, borderRadius: '6px' }}>
      {deciding ? <DecideOnThese bar={bar} narrow={narrow} onDecide={(by, reason, condition) => callbacks.onDecideTogether?.(by, reason, condition)} /> : why !== null
        ? <div data-many-why style={{ ...small, flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto' }}>{why}</div>
        : asks ? <div data-asks-order={asks} style={{ flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto', fontSize: '12px' }}>{askOrderWords(asks)}</div>
        : triedPlan ? <PlanSays plan={triedPlan} bar={bar} />
        : stopped ? <div data-why-short style={{ flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto', fontSize: '12px', opacity: stopped.current ? 1 : 0.6 }}><b>Part {stopped.place + 1}:</b> {whyShort(stopped.why)}</div>
        : (
          <div data-many-proposal={bar.proposal.kind} style={{ flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto', fontSize: '12px' }}>
            {proposal.says}
            {proposal.changes.map(c => <div key={c}><b>{c}</b></div>)}
          </div>
        )}
      {set && button({ 'data-remove-set': set.label }, 'Remove', () => callbacks.onRemoveSet?.(set.ref), COLOR.border)}
      {check && poseClaimOf(check) !== null && button({ 'data-check-pose': '', disabled: !bar.told || bar.evidence?.kind === EVIDENCE.ASKING, title: 'Have another tool look at the pose the arm is shown in' }, 'Check pose', () => callbacks.onCheckPose?.(), COLOR.border)}
      {deciding || why !== null ? button({ 'data-why-close': '' }, 'Back', onBack, COLOR.border)
        : asks ? <>{button({ 'data-keep-order': 'yes' }, 'Yes', () => callbacks.onKeepOrder?.(true), COLOR.factTone)}{button({ 'data-keep-order': 'no' }, 'No', () => callbacks.onKeepOrder?.(false), COLOR.border)}</>
        : stopped ? button({ 'data-why-all': '' }, 'All of it', e => e.currentTarget.closest('[data-many-bar]').querySelector('[data-why]')?.scrollIntoView({ block: 'start' }), COLOR.border)
        : proposal.saves ? button({ 'data-save-decided': '' }, proposal.press, () => callbacks.onExportCtxJson?.(), COLOR.factTone)
          : proposal.press && button({ 'data-take-proposal': '' }, proposal.press, onTake, COLOR.factTone)}
    </div>
  )
}

/** The way in, on the checks card over the 3D view: there where a document has values that can be moved together. */
export function TryTogetherButton() {
  const count     = useUIStore(s => (s.context.valueBar?.kind === 'many' ? 0 : s.context.valuesToTry))
  const callbacks = useUIStore(s => s.callbacks)
  const narrow    = useIsNarrowViewport()
  if (count === 0) return null
  return (
    <button type="button" data-try-together onClick={() => callbacks.onTryTogether?.()}
      style={{ ...press(true), display: 'block', margin: '5px 0 2px', minHeight: narrow ? '44px' : '28px', fontSize: narrow ? '14px' : '12px', fontWeight: 600 }}>{count === 1 ? 'Try the value' : 'Try values together'}</button>
  )
}
