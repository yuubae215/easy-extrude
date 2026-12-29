import { COLOR } from '../../theme/tokens.js'
import { hasFinePointer } from '../../view/Viewport.js'

/**
 * The name of what a thing stands on (ADR-225). Pressed, it selects that thing in 3D
 * and brings it out from under the panel. Without `onShow` it is only a name.
 *
 * In a row the finger's own point decides (`pressedAt`, where it came down): Chrome gives
 * a tap near a button to the button, so a tap on the thing's name just above would show
 * its partner instead. Such a tap is left to the row.
 * @param {{partner: {id: string, name: string}, onShow?: (id: string) => void,
 *          pressedAt?: {current: {x: number, y: number}|null}}} props
 */
export function PartnerName({ partner, onShow, pressedAt }) {
  if (!onShow) return partner.name
  const touch = !hasFinePointer()
  return (
    <button type="button" data-partner title={`Show ${partner.name} in 3D`}
      onClick={e => {
        const at = pressedAt?.current, box = e.currentTarget.getBoundingClientRect()
        if (at && e.detail > 0 && (at.x < box.left || at.x > box.right || at.y < box.top || at.y > box.bottom)) return
        e.stopPropagation()
        onShow(partner.id)
      }}
      style={{
        // A finger's room goes below and beside, never up: the thing's own name is there.
        padding: touch ? '1px 16px 14px 0' : 0, margin: touch ? '-1px 0 -8px' : 0, verticalAlign: 'top',
        background: 'none', border: 'none', color: COLOR.infoTone, font: 'inherit', textAlign: 'left', cursor: 'pointer',
        textDecoration: 'underline dotted', textUnderlineOffset: 2, overflowWrap: 'anywhere',
      }}>
      {partner.name}
    </button>
  )
}
