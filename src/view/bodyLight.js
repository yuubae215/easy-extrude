/** The light of a body's cues, the same on a box and on an imported shape. */
import { Color } from 'three'
import { COLOR, dim } from '../theme/tokens.js'

/**
 * DERIVED from the tokens: selection and hover are one meaning at two strengths, so
 * they are one token at two factors, not two colours (§1.1).
 * As linear RGB, which is what `blendLayers` mixes.
 */
const rgbOf = (hex) => { const c = new Color(hex); return [c.r, c.g, c.b] }

export const RGB_VIOLATION = rgbOf(dim(COLOR.dangerTone, 0.45))
export const RGB_SELECTED  = rgbOf(dim(COLOR.accent, 0.30))
export const RGB_HOVERED   = rgbOf(dim(COLOR.accent, 0.12))
export const RGB_DARK      = [0, 0, 0]
