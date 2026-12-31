import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { rowWords, standingWords } from '../../view/EquipmentWords.js'
import { hasFinePointer } from '../../view/Viewport.js'

/** What the open project says this thing is; undefined = the project does not know it. @param {string|null|undefined} id  scene id */
export const useEquipmentOf = id => useUIStore(s => s.equipment.project.find(e => e.id === id))

/** EquipmentLine: which row of the equipment list this arm, hand or camera is, and the way there (ADR-258). */
export function EquipmentLine({ id }) {
  const item = useEquipmentOf(id), callbacks = useUIStore(s => s.callbacks)
  if (!item) return null
  const { text, caution } = standingWords(item)
  return (
    <div data-equipment-of={item.ref} style={{ fontSize: '10px', lineHeight: '14px', color: COLOR.textSecondary, marginBottom: '8px' }}>
      {item.is && <div style={{ color: COLOR.textPrimary }}>{rowWords(item.is)}</div>}
      <div style={caution ? { color: COLOR.cautionTone } : undefined}>{text}</div>
      <button type="button" onClick={() => callbacks.onShowEquipment?.()}
        style={{ marginTop: '4px', minHeight: hasFinePointer() ? '24px' : '44px', padding: '0 10px', background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '4px', color: COLOR.textPrimary, fontSize: '11px', fontFamily: 'inherit', cursor: 'pointer' }}>
        Equipment list…
      </button>
    </div>
  )
}
