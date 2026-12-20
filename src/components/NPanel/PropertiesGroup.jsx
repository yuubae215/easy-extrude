import { useState } from 'react'
import { COLOR } from '../../theme/tokens.js'
import {
  GROUPS_KEY, propertiesGroup, parseGroupsOpen, serializeGroupsOpen, withGroupToggled,
} from '../../view/PropertiesGroups.js'

/**
 * The Properties panel's folded state (#496), read once from localStorage and
 * written back on every fold. One owner: the panel holds it and hands each
 * group its flag (原則 #4).
 *
 * @returns {[Record<string, boolean>, (id: string) => void]}
 */
export function usePropertiesGroups() {
  const [open, setOpen] = useState(() => {
    try { return parseGroupsOpen(localStorage.getItem(GROUPS_KEY)) } catch { return parseGroupsOpen(null) }
  })
  const toggle = (id) => setOpen(prev => {
    const next = withGroupToggled(prev, id)
    try { localStorage.setItem(GROUPS_KEY, serializeGroupsOpen(next)) } catch { /* session only */ }
    return next
  })
  return [open, toggle]
}

/**
 * A group's header and, while it is open, its sections. Closed, the header
 * still lists what is inside, so a folded group is not a hidden one (原則 #11).
 */
export function PropertiesGroup({ id, open, onToggle, children }) {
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
          <span style={{ color: COLOR.textSecondary, fontWeight: 'normal', fontSize: '10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {group.contents}
          </span>
        )}
      </button>
      {open && children}
    </div>
  )
}
