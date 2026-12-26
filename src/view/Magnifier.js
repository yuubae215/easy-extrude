/**
 * Magnifier — a round glass beside the finger that shows what the finger hides
 * (ADR-216 D3).
 *
 * It copies pixels of the drawn picture, so what is lit in the view is lit in
 * the glass and there is no second drawing to keep in step. A WebGL picture can
 * be copied only right after it is drawn: `SceneView.render()` calls `copy()`.
 *
 * Tier: Affordance (原則 #30). Nothing moves by itself.
 */
import { COLOR, Z } from '../theme/tokens.js'

const SIZE_PX = 132
const ZOOM = 2.5
/** From the finger to the middle of the glass. */
const AWAY_PX = 112
/** Kept clear at the edges of the screen; the header is at the top. */
const MARGIN_PX = 8
const HEADER_PX = 52

/**
 * The middle of the glass for a finger at (x, y): above it, or beside it where
 * there is no room above. It never covers the finger.
 * @param {{x:number,y:number}} finger
 * @param {number} width  of the screen
 */
export function glassAt({ x, y }, width) {
  const r = SIZE_PX / 2
  const top = HEADER_PX + MARGIN_PX + r
  const within = (cx) => Math.min(width - MARGIN_PX - r, Math.max(MARGIN_PX + r, cx))
  if (y - AWAY_PX >= top) return { x: within(x), y: y - AWAY_PX }
  return { x: within(x < width / 2 ? x + AWAY_PX : x - AWAY_PX), y: top }
}

export class Magnifier {
  /** @param {HTMLElement} container */
  constructor(container) {
    const el = this._el = document.createElement('div')
    el.dataset.testid = 'magnifier'
    Object.assign(el.style, {
      position: 'fixed', width: `${SIZE_PX}px`, height: `${SIZE_PX}px`, transform: 'translate(-50%, -50%)',
      pointerEvents: 'none', zIndex: String(Z.overlay), display: 'none',
    })
    const canvas = this._canvas = document.createElement('canvas')
    canvas.width = canvas.height = Math.round(SIZE_PX * Math.min(devicePixelRatio, 2))
    Object.assign(canvas.style, {
      width: '100%', height: '100%', boxSizing: 'border-box', borderRadius: '50%',
      border: `2px solid ${COLOR.measure}`, background: COLOR.backdropEdge,
    })
    const text = this._text = document.createElement('div')
    Object.assign(text.style, {
      position: 'absolute', left: '50%', bottom: '-6px', transform: 'translateX(-50%)', whiteSpace: 'pre', textAlign: 'center',
      padding: '2px 8px', borderRadius: '6px', background: COLOR.surface, color: COLOR.measure,
      border: `1px solid ${COLOR.measure}`, fontSize: '14px', fontFamily: 'monospace',
    })
    el.append(canvas, text)
    container.appendChild(el)
    /** The spot of the screen in the middle of the glass; null while it is closed. @type {{x:number,y:number}|null} */
    this.spot = null
  }

  /**
   * @param {{x:number,y:number}} finger
   * @param {{x:number,y:number}} spot   what is looked at (not under the finger while an end is dragged)
   * @param {string} text                what is looked at and the length, a line each, or '' while there is neither
   */
  show(finger, spot, text) {
    this.spot = { ...spot }
    const { x, y } = glassAt(finger, innerWidth)
    Object.assign(this._el.style, { left: `${x}px`, top: `${y}px`, display: 'block' })
    this._text.textContent = text
    this._text.style.display = text ? 'block' : 'none'
  }

  hide() {
    this.spot = null
    this._el.style.display = 'none'
  }

  /** @param {HTMLCanvasElement} picture  what was drawn just now */
  copy(picture) {
    if (!this.spot) return
    const g = this._canvas.getContext('2d')
    const out = this._canvas.width
    const box = picture.getBoundingClientRect()
    const scale = picture.width / box.width
    const side = SIZE_PX / ZOOM * scale
    g.clearRect(0, 0, out, out)
    g.drawImage(picture,
      (this.spot.x - box.left) * scale - side / 2, (this.spot.y - box.top) * scale - side / 2, side, side,
      0, 0, out, out)
    // A cross with an open middle: it says where, and does not cover what is there.
    const mid = out / 2, arm = out / 9, gap = out / 22
    g.strokeStyle = COLOR.textPrimary
    g.lineWidth = out / 90
    g.beginPath()
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      g.moveTo(mid + dx * gap, mid + dy * gap)
      g.lineTo(mid + dx * arm, mid + dy * arm)
    }
    g.stroke()
  }

  dispose() {
    this.hide()
    this._el.remove()
  }
}
