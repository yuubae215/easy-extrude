/**
 * HelpFigures — small drawings for the few operations that words say badly (ADR-251 D2).
 *
 * Only what is a gesture, or a relation between two things: a press on a named button needs
 * no drawing. Drawn from shapes, not photographed: a screenshot is old the day a panel moves.
 * One to three panels side by side, each with what it says under it, worded and drawn for a
 * finger or for a mouse.
 *
 * Pure: shapes in the units of `PANEL`; `components/Help/HelpFigure.jsx` gives them colour.
 */

/** The size of one panel; a wide one is as wide as two. */
export const PANEL = Object.freeze({ w: 112, h: 88 })

/**
 * @typedef {{kind: 'box', x: number, y: number, s: number, h: number, lit?: boolean, faint?: boolean}
 *   | {kind: 'finger', x: number, y: number}
 *   | {kind: 'mouse', x: number, y: number, press: 'right'|'left'|'wheel'}
 *   | {kind: 'arrow', d: string}
 *   | {kind: 'joint', d: string}
 *   | {kind: 'measure', d: string, x: number, y: number, text: string}
 *   | {kind: 'cylinder', x: number, y: number, r: number, h: number}
 *   | {kind: 'dot', x: number, y: number}
 *   | {kind: 'lane', x: number, w: number, text: string}
 *   | {kind: 'place'|'carry', x: number, y: number, text: string, lit?: boolean}} Shape
 *   box: x, y = its nearest bottom corner, s = how far it goes to each side, h = its height;
 *   lit = the top face, or the place, is the one worked on
 * @typedef {{says: string, wide?: boolean, shapes: Shape[]}} Panel
 */

/** @type {Readonly<Record<string, (touch: boolean) => Panel[]>>} */
export const HELP_FIGURES = Object.freeze({
  view: touch => (touch
    ? [
      { says: 'One finger: turn', shapes: [{ kind: 'box', x: 56, y: 56, s: 20, h: 20 }, { kind: 'arrow', d: 'M46 74Q66 80 84 66' }, { kind: 'finger', x: 38, y: 71 }] },
      { says: 'Two fingers: move', shapes: [{ kind: 'box', x: 56, y: 43, s: 17, h: 17 }, { kind: 'arrow', d: 'M43 57H74' }, { kind: 'arrow', d: 'M43 74H74' }, { kind: 'finger', x: 34, y: 57 }, { kind: 'finger', x: 34, y: 74 }] },
      { says: 'Pinch: zoom', shapes: [{ kind: 'box', x: 56, y: 60, s: 20, h: 20 }, { kind: 'arrow', d: 'M33 65L17 77' }, { kind: 'arrow', d: 'M79 23L95 11' }, { kind: 'finger', x: 38, y: 61 }, { kind: 'finger', x: 74, y: 27 }] },
    ]
    : [
      { says: 'Right button: turn', shapes: [{ kind: 'box', x: 40, y: 58, s: 20, h: 20 }, { kind: 'mouse', x: 88, y: 34, press: 'right' }, { kind: 'arrow', d: 'M22 66Q44 82 64 66' }] },
      { says: 'Wheel: zoom', shapes: [{ kind: 'box', x: 40, y: 58, s: 20, h: 20 }, { kind: 'mouse', x: 88, y: 34, press: 'wheel' }, { kind: 'arrow', d: 'M18 64L7 74' }, { kind: 'arrow', d: 'M62 20L73 10' }] },
    ]),
  pull: touch => [
    { says: touch ? 'Press a face' : 'Select a face', shapes: [{ kind: 'box', x: 56, y: 78, s: 26, h: 22, lit: true }, touch ? { kind: 'finger', x: 56, y: 43 } : { kind: 'mouse', x: 96, y: 26, press: 'left' }] },
    { says: touch ? 'Drag it' : 'Pull it out', shapes: [{ kind: 'box', x: 56, y: 82, s: 26, h: 42, lit: true }, { kind: 'arrow', d: 'M94 60V24' }] },
  ],
  measure: touch => [
    { says: touch ? 'Press one, then the other' : 'Click one, then the other', shapes: [
      { kind: 'box', x: 28, y: 76, s: 18, h: 18 }, { kind: 'box', x: 84, y: 76, s: 18, h: 18 },
      { kind: 'measure', d: 'M28 40L84 40', x: 56, y: 32, text: '620' }, { kind: 'dot', x: 28, y: 40 }, { kind: 'dot', x: 84, y: 40 }] },
    { says: 'A round edge: its diameter', shapes: [{ kind: 'cylinder', x: 56, y: 40, r: 28, h: 30 }, { kind: 'measure', d: 'M28 40H84', x: 56, y: 22, text: '⌀ 80' }] },
  ],
  link: touch => [
    { says: touch ? '[Link to…], then press the other' : '[Link to…], then click the other', shapes: [
      { kind: 'box', x: 28, y: 70, s: 18, h: 18, lit: true }, { kind: 'box', x: 84, y: 70, s: 18, h: 18 }, { kind: 'joint', d: 'M28 43Q56 14 84 43' },
      touch ? { kind: 'finger', x: 84, y: 43 } : { kind: 'dot', x: 84, y: 43 }] },
    { says: 'Moved as one', shapes: [
      { kind: 'box', x: 24, y: 44, s: 14, h: 14, faint: true }, { kind: 'box', x: 56, y: 44, s: 14, h: 14, faint: true },
      { kind: 'arrow', d: 'M22 64L38 76' }, { kind: 'box', x: 60, y: 80, s: 14, h: 14 }, { kind: 'box', x: 92, y: 80, s: 14, h: 14 }] },
  ],
  'flow-next': touch => [
    { says: `${touch ? 'Press' : 'Click'} the place where the first one puts them: the next one takes from it`, wide: true, shapes: [
      { kind: 'lane', x: 0, w: 112, text: 'robot' }, { kind: 'lane', x: 112, w: 112, text: 'person' },
      { kind: 'arrow', d: 'M56 32V41' }, { kind: 'arrow', d: 'M56 58V67' }, { kind: 'arrow', d: 'M96 76H168V60' },
      { kind: 'place', x: 56, y: 24, text: 'conveyor' }, { kind: 'carry', x: 56, y: 50, text: 'carry' }, { kind: 'place', x: 56, y: 76, text: 'pallet', lit: true }, { kind: 'carry', x: 168, y: 50, text: 'carry' },
      ...(touch ? [{ kind: /** @type {const} */ ('finger'), x: 86, y: 77 }] : [])] },
  ],
})
