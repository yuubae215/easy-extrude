/** An operation that is running, for the keys that work in it (#612). `null` = none. */
export const RUNNING = Object.freeze({
  GRAB: 'grab', GRAB_ALONG: 'grabAlong', GRAB_OFFER: 'grabOffer', GRAB_PIVOT: 'grabPivot', ROTATE: 'rotate', PULL: 'pull',
  DRAG: 'drag', RECT: 'rect', MEASURE: 'measure', LINK: 'link', FRAME: 'frame', LOOK: 'look', MOUNT: 'mount', PLACE: 'place',
})

const OUT = Object.freeze([['Enter', 'Confirm'], ['Esc', 'Cancel']])
const KINDS = Object.freeze([['1 / 2 / 3', 'Vertex / Edge / Face']])

/** Every running operation has a row, and shows only keys that do something in it (原則 #31). */
const KEYS_IN = Object.freeze({
  [RUNNING.GRAB]:       [['Move', 'Drag it'], ['X / Y / Z', 'Along one axis'], ['S', 'Stack on / off'], ['Alt', 'No snap while held'], ['V', 'Pivot'], ...OUT],
  [RUNNING.GRAB_ALONG]: [['0-9', 'Type the distance'], ['X / Y / Z', 'Another axis'], ...OUT],
  [RUNNING.GRAB_OFFER]: [['Enter', 'Confirm and take the offer'], ['Tab', 'Next offer'], ['X / Y / Z', 'Along one axis'], ['Esc', 'Cancel']],
  [RUNNING.GRAB_PIVOT]: [['Click', 'Choose the pivot'], ...KINDS, ['Esc', 'Back to the grab']],
  [RUNNING.ROTATE]:     [['Move', 'Turn it'], ['X / Y / Z', 'About one axis'], ['0-9', 'Type the angle'], ['Ctrl', 'In steps'], ...OUT],
  [RUNNING.PULL]:       [['Move', 'Pull the face'], ['0-9', 'Type how far'], ...OUT],
  [RUNNING.DRAG]:       [['Release', 'Put it down']],
  [RUNNING.RECT]:       [['Release', 'Select what is inside']],
  [RUNNING.MEASURE]:    [['Click', 'Choose what to measure'], ...KINDS, ['Enter', 'Keep'], ['Esc', 'Close']],
  [RUNNING.LINK]:       [['Click', 'Choose what to link to'], ['Esc', 'Cancel']],
  [RUNNING.FRAME]:      [['Click', 'Place the frame'], ['Esc', 'Cancel']],
  [RUNNING.LOOK]:       [['Drag', 'Draw the place to look at'], ['Esc', 'Cancel']],
  [RUNNING.MOUNT]:      [['Click', 'Choose the frame'], ['Esc', 'Cancel']],
  [RUNNING.PLACE]:      [['Click / Drag', 'Draw'], ['Enter', 'Finish the line'], ['Esc', 'Done']],
})

/**
 * What the keyboard and the mouse can do now, for the info bar (#612): the keys of the
 * operation that runs; else those that work on what is selected; with nothing selected,
 * how to begin. Pure function — no DOM, no side effects.
 *
 * @param {string} mode
 * @param {string|null} [subtype]
 * @param {{running: string|null, selected: boolean, can: Record<'grab'|'rotate'|'edit'|'duplicate'|'delete'|'stack'|'snap'|'pivot', boolean>}|null} [now]
 *   null before the first frame
 * @returns {Array<[string, string]>} Array of [key, description] pairs
 */
export function getInfoText(mode, subtype = null, now = null) {
  if (now?.running) {
    const keys = KEYS_IN[now.running]
    if (!keys) throw new Error(`infoBarText: undeclared operation "${now.running}" — add a row to KEYS_IN`)
    return keys.filter(([key]) => (key !== 'S' || now.can.stack) && (key !== 'Alt' || now.can.snap) && (key !== 'V' || now.can.pivot))
  }
  if (mode === 'object') {
    const always = [['Shift+A', 'Add'], ['M', 'Measure'], ['F', 'Show all'], ['N', 'Properties'], ['Right-drag', 'Turn the view'], ['?', 'All keys']]
    if (!now?.selected) return [['Click', 'Select'], ['Drag', 'Select several'], ...always]
    const { can } = now
    return [
      ...(can.grab ? [['G', 'Grab']] : []),
      ...(can.rotate ? [['R', 'Rotate']] : []),
      ...(can.edit ? [['Tab', 'Edit shape']] : []),
      ...(can.duplicate ? [['Shift+D', 'Duplicate']] : []),
      ...(can.delete ? [['X', 'Delete']] : []),
      ...always.map(([key, says]) => (key === 'F' ? [key, 'Look at it'] : [key, says])),
    ]
  }
  if (subtype === '2d') {
    return [
      ['Tab', 'Object Mode'],
      ['Drag', 'Draw rectangle'],
      ['Enter', 'Extrude'],
      ['Esc', 'Cancel'],
    ]
  }
  if (subtype === '2d-extrude') {
    return [
      ['Drag', 'Set height'],
      ['0-9', 'Type height'],
      ['Enter', 'Confirm'],
      ['Esc', 'Back to sketch'],
    ]
  }
  if (subtype === '1d') {
    return [
      ['Tab', 'Object Mode'],
      ['Drag endpoint', 'Reposition'],
      ['Esc', 'Object Mode'],
    ]
  }
  // Default: Edit 3D
  return [
    ['Tab', 'Object Mode'],
    ['1', 'Vertex'],
    ['2', 'Edge'],
    ['3', 'Face'],
    ['E', 'Extrude face'],
    ['Shift+Click', 'Multi-select'],
    ['N', 'Properties'],
  ]
}

/**
 * What a finger can do now, for the info bar on a touch device (Issue #490) —
 * the same `[gesture, result]` pairs as the keyboard hints above.
 *
 * Empty while an operation runs (`exitRow`): the operation's own status says
 * what to do, and its toolbar names the ways out. Pure function.
 *
 * @param {{ mode: string, selected: boolean, exitRow: boolean }} facts
 * @returns {Array<[string, string]>}
 */
export function getTouchInfoText({ mode, selected, exitRow }) {
  if (exitRow) return []
  if (mode === 'edit') return [['Back', 'Done editing']]
  return selected
    // The menu opens only on what is already selected; Grab, Duplicate … are in it.
    ? [['Hold it', 'Menu'], ['Drag', 'Orbit']]
    : [['Tap', 'Select'], ['Drag', 'Orbit'], ['2 fingers', 'Zoom / pan']]
}
