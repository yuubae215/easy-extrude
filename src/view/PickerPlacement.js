/**
 * PickerPlacement — where a class picker opened from the N panel sits (Issue #498).
 *
 * The N panel is a 200px drawer that moves with `transform`. A `position: fixed`
 * child of a transformed element is placed against that element, not the
 * window, and the drawer's `overflow-y: auto` clips it: a 220px picker inside a
 * 200px panel lost its left edge on a phone ("TRUCTURAL", "earch IFC class…").
 * So the picker is portalled to <body>, and its place is answered here alone:
 *
 *   - wide layout  — a floating window left of the panel (the panel stays readable)
 *   - narrow layout — a full-width bottom sheet, rows a finger can hit
 *
 * Pure: the answer is a style object and the row metrics, from the width alone.
 */

/** A touch target's least height (WCAG 2.5.5 / platform guidance — 44 CSS px). */
export const TOUCH_ROW_MIN = 44

/**
 * @param {{ narrow: boolean, width: number, maxHeight: number }} p
 *   width / maxHeight — the floating window's size on a wide layout
 * @returns {{ sheet: boolean, box: object, row: { minHeight: number, fontSize: number, nameFontSize: number } }}
 */
export function pickerPlacement({ narrow, width, maxHeight }) {
  if (narrow) {
    return {
      sheet: true,
      box: {
        position: 'fixed', left: '0', right: '0', bottom: '0',
        maxHeight: '70vh',
        borderRadius: '10px 10px 0 0',
      },
      row: { minHeight: TOUCH_ROW_MIN, fontSize: 15, nameFontSize: 12 },
    }
  }
  return {
    sheet: false,
    box: {
      position: 'fixed', top: '40px', right: '200px',
      width: `${width}px`, maxHeight: `${maxHeight}px`,
      borderRadius: '5px',
    },
    row: { minHeight: 0, fontSize: 12, nameFontSize: 10 },
  }
}
