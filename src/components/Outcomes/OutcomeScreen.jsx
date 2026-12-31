import { useEffect, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { SCREEN_CLAIM, SCREEN_TIER, stageIs, tierZIndex } from '../../view/ScreenClaim.js'
import { BASIS_WORD, expectedWords, jobWords, metWords, numberWords, STAGE_WORD, typedNumber } from '../../view/OutcomeWords.js'
import { actualOf, metIn, nameOfNumber, OUTCOME_STAGE, ratedPeople, whyNotSave } from '../../context/Outcomes.js'
import { byLikeness, projectsIn, sideBySide, typeOfRatio } from '../../context/AlikeOutcomes.js'
import { CRITERIA_CATEGORIES, CRITERIA_CATEGORY_LABELS, CRITERIA_ELEMENTS, MIX_ARCHETYPES } from '../../context/CriteriaCatalog.js'
import { meetsCriterion } from '../../context/AdmissiblePromotion.js'
import { radarShape } from '../../view/MixRadarMath.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { enterMotion } from '../../view/ChromeMath.js'
import { Mark } from '../Chrome/Mark.jsx'

/**
 * OutcomeScreen — how a project turned out, and the results of all of them (ADR-254).
 *
 * One screen with two faces, `uiStore.outcome.face`: recording a result, and the list. It reads
 * and fires callbacks; `OutcomeController` writes. What is typed stays here until it is saved, also
 * while the screen is closed, and is forgotten when another project is opened.
 */
const quiet = { fontSize: 12, lineHeight: '18px', color: COLOR.textSecondary }
const NOTHING_TYPED = Object.freeze({ docKey: null, stage: OUTCOME_STAGE.DECIDED, project: null, entered: {}, ratios: {}, why: '' })
const buttonStyle = (size, main = false) => ({
  minHeight: size, padding: '0 14px', borderRadius: 6, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
  border: `1px solid ${main ? COLOR.accent : COLOR.border}`, background: COLOR.surfaceRaised, color: COLOR.textPrimary,
})
const fieldStyle = size => ({
  width: '100%', boxSizing: 'border-box', minHeight: size, padding: '0 10px', fontSize: 16, fontFamily: 'inherit',
  color: COLOR.textPrimary, background: COLOR.surfaceSunken, border: `1px solid ${COLOR.border}`, borderRadius: 6,
})

export function OutcomeScreen() {
  const open = useUIStore(s => stageIs(s.stage, SCREEN_CLAIM.RESULTS)), outcome = useUIStore(s => s.outcome), callbacks = useUIStore(s => s.callbacks)
  const narrow = useIsNarrowViewport(), reduced = useReducedMotion(), size = hasFinePointer() ? 32 : 44
  const [typed, setTyped] = useState(NOTHING_TYPED)
  const shown = open && outcome !== null

  useEffect(() => {
    if (!shown) return
    // The keys of the 3D view wait while this is up.
    const onKey = (e) => {
      e.stopPropagation()
      if (e.key !== 'Escape') return
      if (e.target.matches?.('input, textarea')) e.target.blur()
      else callbacks.onCloseOutcomes?.()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [shown, callbacks])

  if (!shown) return null
  const recording = outcome.face === 'record', title = recording ? 'Record result' : 'Results'
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: tierZIndex(SCREEN_TIER.STAGE), background: rgba(COLOR.backdropEdge, 0.7),
      display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto', fontFamily: 'system-ui, -apple-system, sans-serif',
    }}>
      <div role="dialog" aria-label={title} style={{
        width: narrow ? '100vw' : 'min(620px, 94vw)', height: narrow ? '100dvh' : 'min(760px, 90vh)', boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', background: COLOR.surface, color: COLOR.textPrimary,
        border: narrow ? 'none' : `1px solid ${COLOR.border}`, borderRadius: narrow ? 0 : 10, overflow: 'hidden', ...enterMotion(reduced),
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 6px 6px 16px', borderBottom: `1px solid ${COLOR.border}` }}>
          <b style={{ flex: 1, fontSize: 16 }}>{title}</b>
          <button type="button" aria-label={`Close ${title}`} onClick={() => callbacks.onCloseOutcomes?.()}
            style={{ width: 44, height: 44, background: 'transparent', border: 'none', color: COLOR.textSecondary, fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        {recording
          ? <Record outcome={outcome} size={size} typed={typed.docKey === outcome.docKey ? typed : { ...NOTHING_TYPED, docKey: outcome.docKey }} setTyped={setTyped} callbacks={callbacks} />
          : <Results outcome={outcome} size={size} callbacks={callbacks} forget={() => setTyped(NOTHING_TYPED)} />}
      </div>
    </div>
  )
}

function Record({ outcome, size, typed, setTyped, callbacks }) {
  const { draft, told } = outcome, project = typed.project ?? outcome.project
  const numbers = Object.fromEntries(Object.entries(typed.entered).map(([key, text]) => [key, typedNumber(text)]))
  const wrong = draft.rows.find(r => Number.isNaN(numbers[r.key]))
  const entered = onlyNumbers(numbers)
  const ratioOf = Object.fromEntries(Object.entries(typed.ratios).map(([actor, texts]) => [actor, Object.fromEntries(Object.entries(texts).map(([c, text]) => [c, typedNumber(text)]))]))
  const wrongRatio = draft.unrated.flatMap(u => u.blank.filter(c => Number.isNaN(ratioOf[u.actor]?.[c])).map(c => typed.ratios[u.actor][c]))[0]
  const ratios = Object.fromEntries(Object.entries(ratioOf).map(([actor, of]) => [actor, onlyNumbers(of)]))
  const said = { stage: typed.stage, project, entered, ratios, why: typed.why }, ran = typed.stage === OUTCOME_STAGE.RAN
  const elements = draft.rows.filter(r => r.category), others = draft.rows.filter(r => !r.category)
  const filled = draft.rows.filter(r => actualOf(r, typed.stage, entered[r.key])).length
  const refusal = wrong ? `“${typed.entered[wrong.key]}” is not a number (${wrong.label}).` : wrongRatio !== undefined ? `“${wrongRatio}” is not a number (ratio).` : told === 'asking' && !ran ? 'Working out what the checks can tell…' : whyNotSave(draft, said)
  const set = (change) => setTyped({ ...typed, ...change })
  const row = r => <NumberRow key={r.key} row={r} ran={ran} asking={told === 'asking'} size={size} text={typed.entered[r.key] ?? ''} wrong={wrong === r}
    onText={text => set({ entered: { ...typed.entered, [r.key]: text } })} />

  return (
    <>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '12px 16px 20px' }}>
        <label style={quiet}>Project
          <input value={project} onChange={e => set({ project: e.target.value })} style={{ ...fieldStyle(size), marginTop: 2 }} />
        </label>
        <div role="group" aria-label="When the numbers were true" style={{ display: 'flex', margin: '12px 0 4px' }}>
          {Object.values(OUTCOME_STAGE).map((stage, i) => (
            <button key={stage} type="button" aria-pressed={typed.stage === stage} onClick={() => set({ stage })} style={{
              ...buttonStyle(size, typed.stage === stage), flex: 1, marginLeft: i ? -1 : 0, borderRadius: i ? '0 6px 6px 0' : '6px 0 0 6px', position: 'relative', zIndex: typed.stage === stage ? 1 : 0,
              background: typed.stage === stage ? COLOR.accentSoft : 'transparent',
            }}>{STAGE_WORD[stage]}</button>
          ))}
        </div>
        <div style={quiet}>{ran ? 'Enter what you read off the running cell. What was calculated before is shown for comparison only.' : 'What the checks can tell is filled in. Enter what you know of the rest.'}</div>
        <div style={{ ...quiet, margin: '10px 0' }} data-outcome-people>
          {draft.people.length === 0 && 'Nobody in this project has criteria yet, so the result will belong to nobody.'}
          {ratedPeople(draft, ratios).map(p => {
            const unrated = draft.unrated.find(u => u.actor === p.actor)
            return (
              <div key={p.actor}>
                <b style={{ color: COLOR.textPrimary, fontWeight: 600 }}>{p.actor}</b> · {jobWords(p.role)}{!unrated && ` · ${mixWords(p.mix)}`}
                {unrated && <RatioAsk person={p} unrated={unrated} size={size} texts={typed.ratios[p.actor] ?? {}} onTexts={texts => set({ ratios: { ...typed.ratios, [p.actor]: texts } })} />}
              </div>
            )
          })}
          <AlikeHint outcome={outcome} mixes={ratedPeople(draft, ratios).map(p => p.mix)} size={size} onShow={() => callbacks.onShowResults?.({ ratios })} />
          <div>{`${draft.values.length} decided value${draft.values.length === 1 ? '' : 's'} will be kept${draft.undecided.length ? `; ${draft.undecided.length} still undecided` : ''}.`}</div>
        </div>
        {told === 'failed' && <div role="alert" style={{ ...quiet, color: COLOR.cautionTone }}>The checks could not be worked out. You can still enter the numbers yourself.</div>}
        <div data-outcome-numbers>{elements.map(row)}</div>
        {others.length > 0 && <><h3 style={{ margin: '16px 0 4px', fontSize: 12, fontWeight: 600, color: COLOR.textSecondary }}>Other requirements</h3>{others.map(row)}</>}
        <div style={{ ...quiet, margin: '10px 0' }}>{filled} of {draft.rows.length} filled. Blanks stay blank.</div>
        <label style={quiet}>Why it settled here (optional)
          <textarea value={typed.why} onChange={e => set({ why: e.target.value })} rows={2} style={{ ...fieldStyle(size), marginTop: 2, padding: '8px 10px', resize: 'vertical' }} />
        </label>
      </div>
      <div style={{ padding: '10px 16px', borderTop: `1px solid ${COLOR.border}`, display: 'flex', alignItems: 'center', gap: 12 }}>
        <span role="status" style={{ ...quiet, flex: 1, color: wrong || wrongRatio !== undefined ? COLOR.cautionTone : COLOR.textSecondary }}>{refusal}</span>
        <button type="button" disabled={refusal !== null} onClick={() => callbacks.onSaveOutcome?.(said)}
          style={{ ...buttonStyle(size, refusal === null), flexShrink: 0, ...(refusal === null ? {} : { color: COLOR.textSecondary, cursor: 'default' }) }}>Save this result</button>
      </div>
    </>
  )
}

/** How many earlier projects cared about the same, once there are any to compare with. */
function AlikeHint({ outcome, mixes, size, onShow }) {
  const { alike, rest } = byLikeness(outcome.results, mixes, outcome.inFile), n = projectsIn(alike)
  if (alike.length + rest.length === 0) return null
  const said = mixes.some(m => typeof m === 'object' && CRITERIA_CATEGORIES.every(c => m[c] !== undefined))
  return (
    <div data-alike-hint style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: size + 4, border: `1px solid ${COLOR.border}`, borderRadius: 8, padding: '8px 12px', margin: '0 0 12px' }}>
      <span style={{ flex: 1 }}>
        {n > 0 && <b style={{ display: 'block', color: COLOR.textPrimary, fontWeight: 600 }}>{n === 1 ? '1 earlier project' : `${n} earlier projects`} cared about the same.</b>}
        {n > 0 ? 'See what was decided there, and what it came to.' : said ? 'No earlier project cared about the same yet.' : 'Fill in all four, and earlier projects that cared about the same are counted here.'}
      </span>
      {n > 0 && <button type="button" onClick={onShow} style={{ ...buttonStyle(size, true), flexShrink: 0 }}>Show</button>}
    </div>
  )
}

const onlyNumbers = (/** @type {Record<string, number|null>} */ of) => Object.fromEntries(Object.entries(of).filter(([, n]) => n !== null && !Number.isNaN(n)))

/** What matters more to this person: asked here where the project does not say it yet. */
function RatioAsk({ person, unrated, size, texts, onTexts }) {
  const whole = unrated.blank.length === CRITERIA_CATEGORIES.length
  return (
    <div role="group" aria-label={`What matters more to ${person.actor}`} style={{ margin: '6px 0 12px' }}>
      <div>What matters more to them? Bigger numbers matter more. It gives the result its shape in the list (optional).</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'end', margin: '6px 0' }}>
        {CRITERIA_CATEGORIES.map(c => (
          <label key={c} title={CRITERIA_CATEGORY_LABELS[c]} style={{ flex: 1, minWidth: 0, maxWidth: 90, textAlign: 'center' }}>{c}
            {unrated.blank.includes(c)
              ? <input inputMode="decimal" aria-label={`${CRITERIA_CATEGORY_LABELS[c]}, ${person.actor}`} value={texts[c] ?? ''} onChange={e => onTexts({ ...texts, [c]: e.target.value })} style={{ ...fieldStyle(size), padding: '0 4px', textAlign: 'center' }} />
              : <span style={{ display: 'block', minHeight: size, lineHeight: `${size}px`, fontSize: 16, color: COLOR.textPrimary }}>{person.mix[c]}</span>}
          </label>
        ))}
        <MixShape mix={person.mix} />
      </div>
      {whole && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {MIX_ARCHETYPES.map(a => {
            const on = CRITERIA_CATEGORIES.every(c => person.mix?.[c] === a.mix[c])
            return <button key={a.key} type="button" aria-pressed={on} onClick={() => onTexts(Object.fromEntries(CRITERIA_CATEGORIES.map(c => [c, String(a.mix[c])])))}
              style={{ ...buttonStyle(size, on), background: on ? COLOR.accentSoft : 'transparent' }}>{a.label}</button>
          })}
        </div>
      )}
      <div style={{ marginTop: 6 }}>{unrated.joins ? `Saving it also makes ${person.actor} an end user of the project, so Questions will ask for the rest of what they expect.` : 'It is saved as their ratio in the project too.'}</div>
    </div>
  )
}

function NumberRow({ row, ran, asking, size, text, wrong, onText }) {
  const { number, calculated } = row, fromChecks = calculated !== null
  const hint = fromChecks ? numberWords(calculated) : asking && !ran ? '…' : ''
  return (
    <div data-outcome-row={row.key} style={{ display: 'grid', gridTemplateColumns: '14px minmax(0, 1fr) 118px', gap: 8, alignItems: 'center', padding: '7px 0', borderTop: `1px solid ${COLOR.border}` }}>
      <span style={{ ...quiet, fontWeight: 600 }}>{row.category}</span>
      <span style={{ fontSize: 14, lineHeight: '19px', overflowWrap: 'anywhere' }}>
        {row.label}
        <span style={{ ...quiet, display: 'block' }}>
          {expectedWords(number).join(', ') || 'no expectation'}
          {fromChecks && (ran || text) && ` · calculated ${hint}`}
        </span>
      </span>
      <span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <input inputMode="decimal" aria-label={`${row.label}${number.unit ? `, ${number.unit}` : ''}`} aria-invalid={wrong || undefined} value={text} placeholder={ran ? '' : hint} onChange={e => onText(e.target.value)}
            style={{ ...fieldStyle(size), minWidth: 0, textAlign: 'right', ...(wrong ? { borderColor: COLOR.cautionTone } : {}) }} />
          <span style={{ ...quiet, width: 28, flexShrink: 0 }}>{number.unit}</span>
        </span>
        {!ran && !text && fromChecks && <span style={{ ...quiet, fontSize: 11, display: 'block' }}>calculated</span>}
      </span>
    </div>
  )
}

function Results({ outcome, size, callbacks, forget }) {
  const { results, inFile, kept, here, told } = outcome
  const [job, setJob] = useState(/** @type {string|null} */ (null)), [opened, setOpened] = useState(kept)
  // What was typed has been saved.
  useEffect(() => { if (kept) { forget(); setOpened(kept) } }, [kept])
  const jobs = [...new Set(results.flatMap(o => o.people.flatMap(p => p.role ?? [])))].sort()
  const ofHere = (here?.people ?? []).map(p => p.mix).filter(m => CRITERIA_CATEGORIES.every(c => m?.[c] !== undefined))
  // Held to the open project first; pressed again, a choice is off and the newest stands first.
  const [chosen, setLike] = useState(HERE), like = chosen === HERE && ofHere.length === 0 ? null : chosen
  const likes = [...(ofHere.length ? [{ key: HERE, label: 'This project' }] : []), ...MIX_ARCHETYPES]
  // With nothing but its own results there is nothing to hold them against.
  const rated = results.some(o => (chosen !== HERE || !inFile.includes(o.ref)) && o.people.some(p => p.mix))
  const wanted = jobs.includes(job) ? job : null, shown = results.filter(o => wanted === null || o.people.some(p => p.role === wanted))
  const { mine, alike, rest } = byLikeness(shown, like === HERE ? ofHere : MIX_ARCHETYPES.filter(t => t.key === like).map(t => t.mix), like === null ? [] : inFile), n = projectsIn(alike)
  const card = o => <ResultCard key={o.ref} result={o} job={wanted} open={opened === o.ref} here={inFile.includes(o.ref)} beside={inFile.includes(o.ref) ? null : here} told={told} size={size} onPress={() => setOpened(r => (r === o.ref ? null : o.ref))} onRemove={() => callbacks.onRemoveOutcome?.(o.ref)} />
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '12px 16px 24px' }}>
      {kept && (
        <div role="status" style={{ border: `1px solid ${COLOR.border}`, borderRadius: 8, padding: '10px 12px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ ...quiet, flex: 1, color: COLOR.textPrimary }}>Recorded. It stays in the project once you save the file.</span>
          <button type="button" onClick={() => callbacks.onExportCtxJson?.()} style={{ ...buttonStyle(size, true), flexShrink: 0 }}>Save project</button>
        </div>
      )}
      {results.length === 0
        ? <div style={{ fontSize: 13, lineHeight: '20px', color: COLOR.textSecondary }}>No results yet. When a project is decided, open its requirements and press “Record result”. Projects you open that already have results show up here too.</div>
        : <div style={{ ...quiet, paddingBottom: 8 }}>{results.length} result{results.length === 1 ? '' : 's'} on this device. Opening a project file adds the ones in it.</div>}
      {rated && (
        <div role="group" aria-label="Closest to" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          <span style={{ ...quiet, flexBasis: '100%' }}>Closest to</span>
          {likes.map(t => (
            <button key={t.key} type="button" aria-pressed={like === t.key} onClick={() => setLike(like === t.key ? null : t.key)}
              style={{ ...buttonStyle(size, like === t.key), padding: '0 10px', background: like === t.key ? COLOR.accentSoft : 'transparent' }}>{t.label}</button>
          ))}
        </div>
      )}
      {jobs.length > 1 && (
        <div role="group" aria-label="Whose criteria" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0' }}>
          {[null, ...jobs].map(j => (
            <button key={j ?? ''} type="button" aria-pressed={wanted === j} onClick={() => setJob(j)}
              style={{ ...buttonStyle(size, wanted === j), borderRadius: size / 2, background: wanted === j ? COLOR.accentSoft : 'transparent' }}>{j === null ? 'All' : jobWords(j)}</button>
          ))}
        </div>
      )}
      {like === null || !rated ? shown.map(card) : <>
        {mine.length > 0 && <Group title="This project">{mine.map(card)}</Group>}
        <Group title={n === 0 ? 'No project alike yet' : `${n === 1 ? '1 project' : `${n} projects`} alike`} note={n === 0 ? null : 'Examples, not advice: this list cannot say what works.'}>{alike.map(card)}</Group>
        {rest.length > 0 && <Group title="Other priorities, or none said">{rest.map(card)}</Group>}
      </>}
    </div>
  )
}

const HERE = 'here'

function Group({ title, note = null, children }) {
  return (
    <section aria-label={title} style={{ marginBottom: 14 }}>
      <h3 style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 600, color: COLOR.textSecondary }}>{title}</h3>
      {note && <div style={{ ...quiet, paddingBottom: 6 }}>{note}</div>}
      {children}
    </section>
  )
}

function ResultCard({ result, job, open, here, beside, told, size, onPress, onRemove }) {
  const [asking, setAsking] = useState(false)
  const people = job === null ? result.people : result.people.filter(p => p.role === job)
  return (
    <div data-result={result.ref} style={{ borderTop: `1px solid ${COLOR.border}` }}>
      <button type="button" aria-expanded={open} onClick={onPress} style={{ display: 'block', width: '100%', padding: '12px 0', textAlign: 'left', background: 'transparent', border: 'none', color: COLOR.textPrimary, fontFamily: 'inherit', cursor: 'pointer' }}>
        <span style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
          <b style={{ flex: 1, minWidth: 0, fontSize: 14, overflowWrap: 'anywhere' }}>{result.project}</b>
          <span aria-hidden="true" style={quiet}>{open ? '▴' : '▾'}</span>
        </span>
        <span style={{ ...quiet, display: 'block' }}>{STAGE_WORD[result.stage]} · {result.on}</span>
        {people.map(p => (
          <span key={p.actor} style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6 }}>
            {p.mix && <MixShape mix={p.mix} />}
            <span style={quiet}>
              {p.actor} · {jobWords(p.role)}<br />
              {typeOfRatio(p.mix) && <><b style={{ color: COLOR.textPrimary, fontSize: 14 }}>{typeWords(p.mix)}</b><br /></>}
              {mixWords(p.mix)}<br />
              <span style={{ color: COLOR.textPrimary }}>{metWords(metIn(result, p.actor))}</span>
            </span>
          </span>
        ))}
        {people.length === 0 && <span style={{ ...quiet, display: 'block', color: COLOR.textPrimary, marginTop: 4 }}>{metWords(metIn(result))}</span>}
      </button>
      {open && (
        <div style={{ paddingBottom: 14 }}>
          {beside ? <Beside that={result} here={beside} told={told} /> : <Compared numbers={result.numbers} />}
          {!beside && result.values.length > 0 && (
            <div style={{ ...quiet, marginTop: 10 }}>Decided: {result.values.map(v => `${v.variable} ${numberWords(v.value)}${v.unit ? ` ${v.unit}` : ''}`).join(', ')}</div>
          )}
          {result.why && <div style={{ ...quiet, marginTop: 6 }}>Why: <span style={{ color: COLOR.textPrimary }}>{result.why}</span></div>}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
            {asking ? <>
              <span style={quiet}>{here ? 'Remove it from the open project too? Undo brings it back.' : 'Remove it from this list? Opening its file brings it back.'}</span>
              <button type="button" onClick={onRemove} style={buttonStyle(size, true)}>Remove</button>
              <button type="button" onClick={() => setAsking(false)} style={buttonStyle(size)}>Keep</button>
            </> : <button type="button" onClick={() => setAsking(true)} style={buttonStyle(size)}><Mark name="trash" /> Remove…</button>}
          </div>
        </div>
      )}
    </div>
  )
}

const CATEGORY_OF = new Map(CRITERIA_ELEMENTS.map(e => [e.key, e.category]))
const cell = { padding: '6px 0 6px 8px', borderTop: `1px solid ${COLOR.border}`, verticalAlign: 'top' }

/** What was wanted beside what it came to. */
function Compared({ numbers }) {
  if (numbers.length === 0) return <div style={quiet}>No numbers were kept.</div>
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, lineHeight: '18px' }}>
      <thead><tr style={{ ...quiet, textAlign: 'right' }}><th style={{ textAlign: 'left', fontWeight: 400 }}>Number</th><th style={{ fontWeight: 400 }}>Expected</th><th style={{ fontWeight: 400 }}>Came to</th></tr></thead>
      <tbody>
        {numbers.map((n, i) => {
          const missed = n.actual && (n.expected ?? []).some(e => !meetsCriterion(e, n.actual.value))
          return (
            <tr key={i} style={{ textAlign: 'right' }}>
              <td style={{ ...cell, paddingLeft: 0, textAlign: 'left', overflowWrap: 'anywhere' }}><span style={{ color: COLOR.textSecondary }}>{CATEGORY_OF.get(n.element)}</span> {nameOfNumber(n)}</td>
              <td style={{ ...cell, color: COLOR.textSecondary }}>{expectedWords(n).map(w => <div key={w}>{w}</div>)}</td>
              <td style={{ ...cell, color: missed ? COLOR.cautionTone : COLOR.textPrimary, whiteSpace: 'nowrap' }}>
                {n.actual ? <>{numberWords(n.actual.value)} {n.unit}<div style={{ ...quiet, fontSize: 11 }}>{missed ? 'not met · ' : ''}{BASIS_WORD[n.actual.basis]}</div></> : <span style={quiet}>blank</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

const right = { ...cell, textAlign: /** @type {const} */ ('right') }
const amount = (value, unit) => `${numberWords(value)}${unit ? ` ${unit}` : ''}`

/** What was decided there and what it came to, each beside the open project's. */
function Beside({ that, here, told }) {
  const { values, onlyThere, numbers } = sideBySide(that, here)
  const head = (what) => <thead><tr style={quiet}><th style={{ textAlign: 'left', fontWeight: 400, width: '40%' }}>{what}</th><th style={{ textAlign: 'right', fontWeight: 400 }}>This project</th><th style={{ textAlign: 'right', fontWeight: 400 }}>That one</th></tr></thead>
  const cameTo = (n) => {
    const missed = n?.actual && (n.expected ?? []).some(e => !meetsCriterion(e, n.actual.value))
    return (
      <td style={{ ...right, color: missed ? COLOR.cautionTone : COLOR.textPrimary }}>
        {n?.actual ? amount(n.actual.value, n.unit) : <span style={quiet}>{n && told === 'asking' ? '…' : 'blank'}</span>}
        <div style={{ ...quiet, fontSize: 11 }}>{expectedWords(n ?? {}).map(w => <div key={w}>{w}</div>)}{n?.actual && `${missed ? 'not met · ' : ''}${BASIS_WORD[n.actual.basis]}`}</div>
      </td>
    )
  }
  const table = { width: '100%', borderCollapse: /** @type {const} */ ('collapse'), tableLayout: /** @type {const} */ ('fixed'), fontSize: 13, lineHeight: '18px', marginBottom: 12, overflowWrap: /** @type {const} */ ('anywhere') }
  return (
    <div data-beside>
      {values.length > 0 && (
        <table style={table}>{head('Decided value')}<tbody>
          {values.map(v => (
            <tr key={v.that.variable}><td style={{ ...cell, paddingLeft: 0 }}>{v.that.variable}</td><td style={right}>{amount(v.here.value, v.here.unit)}</td>
              <td style={{ ...right, fontWeight: v.here.value === v.that.value ? 400 : 700 }}>{amount(v.that.value, v.that.unit)}</td></tr>
          ))}
        </tbody></table>
      )}
      {onlyThere.length > 0 && <div style={{ ...quiet, marginBottom: 12 }}>{values.length ? 'Decided only there' : 'It decided other values than this project, so they are not set side by side'}: {onlyThere.map(v => `${v.variable} ${amount(v.value, v.unit)}`).join(', ')}</div>}
      {numbers.length > 0 && (
        <table style={{ ...table, marginBottom: 0 }}>{head('What it came to')}<tbody>
          {numbers.map((n, i) => <tr key={i}><td style={{ ...cell, paddingLeft: 0 }}><span style={{ color: COLOR.textSecondary }}>{CATEGORY_OF.get(n.that.element)}</span> {nameOfNumber(n.that)}</td>{cameTo(n.here)}{cameTo(n.that)}</tr>)}
        </tbody></table>
      )}
    </div>
  )
}

/** `Nobody gets hurt`, or `Leans to Nobody gets hurt`. */
const typeWords = mix => { const t = typeOfRatio(mix); return t && (t.exact ? t.label : `Leans to ${t.label}`) }
const mixWords = mix => (mix ? CRITERIA_CATEGORIES.map(c => `${c} ${mix[c] ?? '–'}`).join('  ') : 'No ratio was said, so there is no shape')

const BOX = Object.freeze({ cx: 22, cy: 22, r: 20 })
/** The ratio as the shape it has in the hearing, small. */
function MixShape({ mix }) {
  // The widest axis reaches the rim: it is the shape that is compared.
  const most = Math.max(...CRITERIA_CATEGORIES.map(c => mix?.[c] ?? 0))
  const { vertices } = radarShape(most > 0 ? Object.fromEntries(CRITERIA_CATEGORIES.map(c => [c, (mix[c] ?? 0) / most * 100])) : {}, BOX)
  return (
    <svg data-mix-shape width="44" height="44" aria-hidden="true" style={{ flexShrink: 0 }}>
      <polygon points={vertices.map(v => `${v.tipX},${v.tipY}`).join(' ')} fill="none" stroke={COLOR.border} />
      {most > 0 && <polygon points={vertices.map(v => `${v.x},${v.y}`).join(' ')} fill={COLOR.infoTone} fillOpacity="0.35" stroke={COLOR.infoTone} strokeWidth="1.5" />}
    </svg>
  )
}
