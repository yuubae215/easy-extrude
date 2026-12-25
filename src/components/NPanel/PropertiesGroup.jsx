import { useEffect, useRef, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import {
  GROUPS_KEY, propertiesGroup, parseGroupsOpen, serializeGroupsOpen, withGroupToggled, groupOfDeclaration,
} from '../../view/PropertiesGroups.js'
import { Mark } from '../Chrome/Mark.jsx'

/**
 * The Properties panel's folded state (#496), read once from localStorage and
 * written back on every fold. One owner: the panel holds it and hands each
 * group its flag (原則 #4).
 *
 * A ▸ link to a declaration (`declarationReveal`) also opens the group its editor
 * is in and scrolls to it — selecting the owner alone left the editor folded away
 * (原則 #34). A group opened this way stays open until its header is pressed or the
 * page reloads, and is never written to storage. It is not tied to the selection:
 * declaring on a scene with no document rebuilds the object under a new id, and
 * the editor must not fold away under the person using it. A request may also name
 * a group itself (`revealPropertiesGroup` — "Add a check" lands on Checks).
 *
 * @param {{current: HTMLElement|null}} panelRef  the scrolling panel
 * @returns {[Record<string, boolean>, (id: string) => void]}
 */
export function usePropertiesGroups(panelRef) {
  const [open, setOpen] = useState(() => {
    try { return parseGroupsOpen(localStorage.getItem(GROUPS_KEY)) } catch { return parseGroupsOpen(null) }
  })
  const reveal    = useUIStore(s => s.declarationReveal)
  const selection = useUIStore(s => s.selection)
  const subject   = JSON.stringify([selection.kind, selection.members])
  const [revealed, setRevealed] = useState(() => new Set())   // groups a link opened
  const seenTick   = useRef(reveal?.tick ?? 0)
  const pendingRef = useRef(null)                  // { declaration, subject } | null

  useEffect(() => {
    if (!reveal || reveal.tick === seenTick.current) return
    seenTick.current   = reveal.tick
    pendingRef.current = { declaration: reveal.declaration, group: reveal.group, subject }
    const group = reveal.group ?? groupOfDeclaration(reveal.declaration)
    if (group) setRevealed(prev => new Set(prev).add(group))
  }, [reveal, subject])

  // After every render until the editor is drawn: the owner's body and the opened
  // group arrive in later renders than the request.
  useEffect(() => {
    const pending = pendingRef.current
    if (!pending) return
    // Something else was selected first: the request is over, not late.
    if (pending.subject !== subject) { pendingRef.current = null; return }
    const editor = pending.group
      ? panelRef.current?.querySelector(`[data-properties-group="${pending.group}"]`)
      : [...(panelRef.current?.querySelectorAll('[data-declaration]') ?? [])]
        .find(el => el.dataset.declaration === pending.declaration)
    if (!editor) return
    pendingRef.current = null
    editor.scrollIntoView({ block: 'start' })
  })

  const shown = { ...open, ...Object.fromEntries([...revealed].map(g => [g, true])) }
  const toggle = (id) => {
    // Pressing a header is the person's own folding, whatever a link had opened.
    // Only this group's row changes, so a link's opening elsewhere is not stored.
    const next = { ...open, [id]: withGroupToggled(shown, id)[id] }
    setRevealed(prev => { const rest = new Set(prev); rest.delete(id); return rest })
    pendingRef.current = null
    try { localStorage.setItem(GROUPS_KEY, serializeGroupsOpen(next)) } catch { /* session only */ }
    setOpen(next)
  }
  return [shown, toggle]
}

/**
 * A group's header and, while it is open, its sections. Closed, the header
 * still lists what is inside, so a folded group is not a hidden one (原則 #11);
 * `attention` takes that place when something inside needs the person.
 */
export function PropertiesGroup({ id, contents, attention = null, open, onToggle, children }) {
  const group = propertiesGroup(id)
  return (
    <div data-properties-group={id} data-open={open ? 'true' : 'false'}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(id)}
        style={{
          display: 'flex', alignItems: 'baseline', gap: '6px', width: '100%',
          padding: '7px 10px', boxSizing: 'border-box',
          background: COLOR.surfaceRaised, border: 'none', borderBottom: `1px solid ${COLOR.border}`,
          color: COLOR.textPrimary, fontFamily: 'sans-serif', fontSize: '12px', fontWeight: 'bold',
          textAlign: 'left', cursor: 'pointer',
        }}
      >
        <span aria-hidden="true" style={{ width: '10px', color: COLOR.textSecondary }}>{open ? '▾' : '▸'}</span>
        <span style={{ flexShrink: 0 }}>{group.label}</span>
        {!open && (
          <span data-group-attention={attention ? '' : undefined} style={{ color: attention ? COLOR.cautionTone : COLOR.textSecondary, fontWeight: 'normal', fontSize: '10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: attention ? 'normal' : 'nowrap' }}>
            {attention ? <><Mark name="warning" /> {attention}</> : contents}
          </span>
        )}
      </button>
      {open && children}
    </div>
  )
}
