import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { tryWords } from '../../view/TrialBarWords.js'

/**
 * TryValueButton — the way from a check that waits for an undecided value to the bar that tries
 * one (ADR-209 D1). Drawn next to the answer that waits, in the checks card on the 3D view and in
 * Properties: a sentence that names the variable alone sent people through two panels (#483).
 *
 * @param {{ waitsFor: {ref: string, unit?: string}, named?: boolean }} props
 *   `named` — say which variable, when more than one button is on the same card
 */
export function TryValueButton({ waitsFor, named = false }) {
  const callbacks = useUIStore(s => s.callbacks)
  const narrow = useIsNarrowViewport()
  const tried = useUIStore(s => s.context.valueBar?.conflict?.variable === waitsFor.ref || s.context.trial?.variable === waitsFor.ref)
  if (tried) return null   // the bar, or the Floor row, is trying it on screen already
  return (
    <button
      type="button"
      data-try-value={waitsFor.ref}
      onClick={() => callbacks.onTryVariable?.(waitsFor.ref)}
      style={{
        display: 'block', margin: '5px 0 2px', padding: '5px 12px', cursor: 'pointer',
        minHeight: narrow ? '44px' : '28px', fontFamily: 'inherit', fontSize: narrow ? '14px' : '12px', fontWeight: 'bold',
        // Filled, but in no state's colour: it reports nothing, it is what to press (ADR-100 G1).
        background: COLOR.textPrimary, border: 'none', borderRadius: '6px', color: COLOR.surface,
      }}
    >
      {tryWords(waitsFor, named)}
    </button>
  )
}
