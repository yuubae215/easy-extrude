/**
 * InputWords — sentences that name a gesture, in the words of the input the
 * device has (Issue #490 / 原則 #13).
 *
 * A phone used to be told `Shift+A → Robot`, `Esc cancel`, `Click to …` — keys
 * and a cursor it does not have. Every such sentence is one row here with two
 * wordings, so neither can be written without the other. The coarse wording
 * names what is on the screen (a toolbar button by its label) or the finger's
 * own gesture (tap / drag / hold).
 *
 * The question is the INPUT, not the width (`hasFinePointer`, not
 * `isNarrowViewport`): a narrow desktop window still has a keyboard.
 *
 * Asked at: `src/InputWordsCensus.test.js` — a screen string outside this table
 * that names a key, a hover or a scroll wheel fails there unless it is declared
 * to be seen only with a mouse and a keyboard. The bare word "click" is not
 * asked: on a button it reads the same for a finger.
 */
import { hasFinePointer } from './Viewport.js'

const row = (fine, coarse) => Object.freeze({ fine, coarse })

export const INPUT_WORDS = Object.freeze({
  // Where to add a thing. On a desktop the panel's `+ Add` makes a box at once,
  // so the menu that holds Robot / Camera is reached by the key. On touch both the
  // panel's `+ Add` and the narrow layout's toolbar button open that menu — the
  // panel is there on a tablet, where no toolbar is drawn while idle.
  ADD_ROBOT:        row('Shift+A → Robot', '+ Add → Robot'),
  ADD_CAMERA:       row('Shift+A → Camera', '+ Add → Camera'),
  ADD_SOLID:        row('Shift+A', '+ Add → Box'),

  PANEL_ADD:        row('+ Add  [Shift+A]', '+ Add'),

  // How a running operation ends.
  CONFIRM_CANCEL:   row('Enter confirm  Esc cancel', 'Drag, then Confirm'),
  // A face drag ends when the finger lifts (FaceExtrudeHandler confirms on pointerup).
  FACE_DRAG_END:    row('Enter confirm  Esc cancel', 'Lift your finger to finish'),
  CANCEL:           row('ESC cancel', 'Cancel button to stop'),
  PLACE_CANCEL:     row('  ESC cancel', 'Done button to stop'),
  PLACE_AGAIN:      row('Draw another, or ESC to finish.', 'Draw another, or tap Done.'),

  // Placing and drawing.
  PLACE_POINT:      row('Click to place', 'Tap to place'),
  PLACE_FRAME:      row('Click to place frame — Esc to cancel', 'Tap a surface to place the frame'),
  PLACE_TO_LOOK_AT: row('Drag across the place to look at on the part, or click its middle — Esc to cancel', 'Drag across the place to look at, or tap its middle'),
  DRAW_LOOK_AREA:   row('Drag across the place to look at on the part — Esc to cancel', 'Drag across the place to look at. Two fingers turn the view'),
  PICK_LINK_TARGET: row('Click target entity  [Esc: cancel]', 'Tap what to link it to'),
  PICK_MOUNT_FRAME: row('Click target frame (or empty space to cancel)', 'Tap the frame to mount it on'),
  MEASURE_FIRST:        row('Click a corner, an edge or a face · 1 2 3 keep to one of them', 'Tap a corner, edge or face · hold to see it larger'),
  MEASURE_FIRST_VERTEX: row('Click a corner, a middle or the center of a circle', 'Tap a corner or a circle · hold to see it larger'),
  MEASURE_FIRST_EDGE:   row('Click an edge · a round one gives its diameter', 'Tap an edge · hold to see it larger'),
  MEASURE_FIRST_FACE:   row('Click the first flat face', 'Tap a flat face · hold to see it larger'),
  MEASURE_SECOND_POINT: row('Click the second point', 'Tap the second point · hold to see it larger'),
  MEASURE_SECOND_FACE:  row('Click the second face · right-drag to turn the view', 'Tap the second face · drag to turn the view'),
  MEASURE_READY:        row('Enter keeps it · click the next one', 'Keep saves it · tap the next one'),
  MEASURE_READY_ROUND:  row('Enter keeps it · click the center to measure from it', 'Keep saves it · tap the center to measure from it'),
  MEASURE_READY_ENDS:   row('Enter keeps it · drag an end to move it · click the next one', 'Keep saves it · drag an end to move it'),
  MEASURE_DONE:         row('ESC done', 'Done to finish'),
  SKETCH_DRAW:      row('Click and drag to draw rectangle', 'Drag to draw a rectangle'),
  SKETCH_REDRAW:    row('Drag to redraw · Enter to extrude', 'Tap Extrude · drag to redraw'),
  SKETCH_DRAWN:     row('Press Enter to extrude · Drag to redraw', 'Tap Extrude · drag to redraw'),

  // Edit Mode · 3D. On touch the sub-element kinds are toolbar buttons, and a
  // finger on a face pulls it out by itself (no E key). With a keyboard the info
  // bar draws 1 / 2 / 3 as keys; written here as "1 Vertex  2 Edge  3 Face" they
  // read as counts (#498).
  EDIT_FACE:        row('Click a face, then E to pull it out', 'Drag a face to pull it out'),
  EDIT_VERTEX:      row('Click a corner to select', 'Tap a corner to select'),
  EDIT_EDGE:        row('Click the middle of an edge to select', 'Tap the middle of an edge to select'),
  PICK_ELEMENT:     row('Click to select', 'Tap to select'),
  FACE_SELECTED:    row('E to extrude', 'Drag to pull it out'),

  // Grab.
  STACK_OFF:        row('Free (S: stack)', 'No stack'),
  FACE_SNAP_OFF:    row('Alt: no snap', 'Snap button: no snap'),

  // Panels.
  SEE_APPROACH:     row('hover to see it', 'touch and hold to see it'),
  GHOST_PICK:       row('hover to preview · click to place', 'tap to place'),
})

/**
 * @param {keyof typeof INPUT_WORDS} key
 * @param {boolean} [finePointer]  `hasFinePointer()`
 * @returns {string}
 * @throws {Error} an undeclared key — a sentence with one wording is the defect
 */
export function inputWords(key, finePointer = hasFinePointer()) {
  const words = Object.hasOwn(INPUT_WORDS, key) ? INPUT_WORDS[key] : null
  if (!words) throw new Error(`[InputWords] undeclared key "${key}" — add a row with both wordings`)
  return finePointer ? words.fine : words.coarse
}
