import { useState } from 'react'
import { COLOR } from '../../theme/tokens.js'

/**
 * Who is acting, for an act the file records by name (raising a conflict,
 * closing one undecided — ADR-104 D4, #483).
 *
 * One approval right held = that role. None or several = nobody yet: the person
 * chooses. The first actor of the file is never assumed, because the record
 * would then name someone who did nothing (PHILOSOPHY #31).
 *
 * @param {{ref: string}[]} actors
 * @param {string[]} keyring
 * @returns {[string, (ref: string) => void]} the acting actor's ref, or ''
 */
export function useActingActor(actors, keyring) {
  const [chosen, setChosen] = useState('')
  const known = ref => actors.some(a => a.ref === ref)
  const held = keyring.filter(known)
  return [known(chosen) ? chosen : held.length === 1 ? held[0] : '', setChosen]
}

/** The role chooser that goes with `useActingActor`. */
export function ActorPicker({ actors, value, onChange, label, touch = false }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={e => onChange(e.target.value)}
      style={{
        background: COLOR.surfaceSunken, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`,
        borderRadius: '3px', fontSize: '11px', padding: '2px', maxWidth: '100%',
        // 16px on a phone, or iOS zooms the page into the field.
        ...(touch ? { fontSize: '16px', minHeight: '44px' } : {}),
      }}
    >
      <option value="">{label}…</option>
      {actors.map(a => <option key={a.ref} value={a.ref}>{a.ref}</option>)}
    </select>
  )
}
