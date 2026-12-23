/**
 * SensingCheckOffers — the checks a selected part can be asked, joined with the
 * ones the document already asks (ADR-197 S1b). Pure.
 *
 * One row per camera and per robot hand in the scene. A row whose check exists
 * carries the verdict; one without it is an offer to add. A row is matched by what
 * the check NAMES (its predicate's refs), so a check written in the file by hand is
 * the same row as one added here — there is no "added from the screen" mark.
 *
 * Nothing is filled in: a new check asks only the relation. How many pixels are
 * enough (`minPixels`) and how deep the grip must be (`gripDepth`) are the user's.
 */

/** Per kind: the predicate key that names the device, and the value it may ask. */
const ROW_BY_KIND = Object.freeze({
  camera_sees: Object.freeze({ deviceKey: 'camera', refWord: 'seen', valueKey: 'minPixels', valueLabel: 'pixels needed across the part' }),
  hand_fits:   Object.freeze({ deviceKey: 'hand', refWord: 'grip', valueKey: 'gripDepth', valueLabel: 'grip depth needed (mm)' }),
})

/** @param {string} kind */
function rowOf(kind) {
  const row = ROW_BY_KIND[kind]
  if (!row) throw new Error(`SensingCheckOffers: undeclared check kind "${kind}" — add a row to ROW_BY_KIND`)
  return row
}

/** The kinds a part can be offered. */
export const OFFERED_CHECK_KINDS = Object.freeze(Object.keys(ROW_BY_KIND))

/**
 * The check to write when an offer is taken.
 * @param {string} kind
 * @param {string} deviceRef
 * @param {string} partRef
 * @returns {{ref: string, predicate: object}}
 */
export function sensingCheckFor(kind, deviceRef, partRef) {
  const { deviceKey, refWord } = rowOf(kind)
  return {
    ref: `a_${refWord}_${deviceRef}_${partRef}`,
    predicate: { kind, [deviceKey]: deviceRef, target: partRef },
  }
}

/**
 * @typedef {{kind: string, id: string, ref: string|null, label: string}} SensingDevice
 * @param {{partId: string, partRef: string|null, devices: SensingDevice[]}} sensing
 * @param {object[]} checks  `ContextService.projectChecks()`
 * @returns {Array<SensingDevice & {question: string, check: object|null, valueKey: string, valueLabel: string, value: number|null}>}
 */
export function sensingCheckRows(sensing, checks) {
  return sensing.devices.flatMap(d => {
    const { deviceKey, valueKey, valueLabel } = rowOf(d.kind)
    const question = d.kind === 'camera_sees' ? `Can “${d.label}” see it?` : `Can the hand of “${d.label}” grip it?`
    const asked = d.ref == null || sensing.partRef == null ? [] : (checks ?? []).filter(c =>
      c.kind === d.kind && c.predicate?.[deviceKey] === d.ref && c.predicate?.target === sensing.partRef)
    const row = check => ({ ...d, question, check, valueKey, valueLabel, value: check?.predicate?.[valueKey] ?? null })
    // Two checks about the same pair (two pixel counts, say) are two rows.
    return asked.length ? asked.map(row) : [row(null)]
  })
}
