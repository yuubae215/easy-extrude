import { useEffect, useRef, useState } from 'react'
import { COLOR } from '../../theme/tokens.js'
import { intakeExamples } from '../../context/IntakeExamples.js'
import { Mark } from '../Chrome/Mark.jsx'

/** What the form was opened with: an example's entry, or nothing. */
const OWN = Object.freeze({ id: 'own', label: null, entry: null })

const FONT = 'system-ui, -apple-system, sans-serif'

/**
 * GuidedEntry — a guided-intake step's way in: pick an example, correct it, add
 * it (Issue #480). The blank form used to stand here at once, and starting from
 * an empty project meant naming and inventing everything in it.
 *
 * The form itself is the SAME one the Expert tab shows (ADR-063 — one submit
 * predicate, one commit path); an example only supplies the values it starts
 * from. "Write my own" opens it blank, and the
 * form's Cancel comes back to the list. Which one is open is a draft, like the
 * form's text: it lives here, and leaving the step drops it.
 *
 * @param {object} props
 * @param {'actor'|'variable'|'requirement'} props.kind
 * @param {{actors: object[], variables: object[], requirements: object[]}} props.lists
 * @param {boolean} props.startOpen  a forked template brings its own example chips, inside the form
 * @param {(entry: object) => void} props.onAdd
 * @param {(p: {initial: object|null, onAdd: (entry: object) => void, onCancel: () => void}) => import('react').ReactNode} props.renderForm
 */
export function GuidedEntry({ kind, lists, startOpen, onAdd, renderForm }) {
  const [open, setOpen] = useState(startOpen ? OWN : null)
  const formRef = useRef(null)
  const examples = intakeExamples(kind, lists)

  // On a phone the list is as tall as the panel; bring what the tap opened into view.
  useEffect(() => { if (open?.entry) formRef.current?.scrollIntoView({ block: 'start' }) }, [open])

  if (!open) {
    return (
      <div data-guided-examples={kind}>
        {examples.length > 0
          ? <p style={{ margin: '0 0 5px', fontSize: '11px', color: COLOR.textSecondary }}>You can change what you pick before it is added.</p>
          : <p style={{ margin: '0 0 5px', fontSize: '11px', color: COLOR.textSecondary }}>{NO_EXAMPLES[kind]}</p>}
        {examples.map(x => (
          <button key={x.id} type="button" data-guided-example={x.id} onClick={() => setOpen(x)} style={{
            display: 'block', width: '100%', boxSizing: 'border-box', textAlign: 'left', cursor: 'pointer',
            background: COLOR.surfaceRaised, border: `1px solid ${COLOR.border}`, borderRadius: '6px',
            padding: '7px 10px', marginBottom: '5px', fontFamily: FONT, fontSize: '12px', color: COLOR.textPrimary,
          }}>
            {x.label}
            <span style={{ display: 'block', marginTop: '2px', fontSize: '11px', lineHeight: 1.4, color: COLOR.textSecondary }}>{x.detail}</span>
          </button>
        ))}
        <TextButton onClick={() => setOpen(OWN)}><Mark name="pencil" /> Write my own</TextButton>
      </div>
    )
  }

  return (
    <div ref={formRef} data-guided-form={open.id}>
      {open.entry && (
        <p style={{ margin: '0 0 6px', fontSize: '11px', lineHeight: 1.4, color: COLOR.cautionTone }}>
          {open.label}: these are example values. Change what differs in your cell, then add it.
        </p>
      )}
      {renderForm({ initial: open.entry, onAdd: entry => { onAdd(entry); setOpen(null) }, onCancel: () => setOpen(null) })}
    </div>
  )
}

/** Why a step has no example to pick (0 is said, not left blank — PHILOSOPHY #31). */
const NO_EXAMPLES = Object.freeze({
  actor:       'Every example is already added.',
  variable:    'Every example is already added.',
  requirement: 'No example left for what you are deciding. Go back to add another thing to decide, or write your own.',
})

function TextButton({ onClick, children }) {
  return (
    <button type="button" onClick={onClick} style={{
      background: 'transparent', border: 'none', cursor: 'pointer', color: COLOR.infoTone,
      padding: '4px 0', marginBottom: '4px', fontFamily: FONT, fontSize: '11px',
    }}>{children}</button>
  )
}
