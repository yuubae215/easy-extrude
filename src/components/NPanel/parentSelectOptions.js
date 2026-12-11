/**
 * The options of the N panel's Parent dropdown (ADR-028).
 *
 * A frame with no parent (a robot's base, a world-parented frame) has no
 * option whose value is its parent id. A <select> whose value matches no
 * option shows its FIRST option — the panel then claimed the frame hangs
 * under whatever object happened to be listed first. "No parent" is a state
 * that did not look like one (原則 #31), so it gets an option of its own.
 *
 * The option is not selectable: re-parenting to the world is not an
 * operation the service offers (`SceneService.reparentFrame` needs a parent).
 *
 * @param {{id: string, name: string}[]} parentOptions
 * @param {string|null|undefined} currentParentId
 * @returns {{value: string, label: string, disabled: boolean}[]}
 */
export const NO_PARENT_LABEL = '— none (world) —'
export const UNLISTED_PARENT_LABEL = '— (parent not selectable) —'

export function parentSelectOptions(parentOptions, currentParentId) {
  const rows = (parentOptions ?? []).map(o => ({ value: o.id, label: o.name, disabled: false }))
  if (currentParentId == null) {
    return [{ value: '', label: NO_PARENT_LABEL, disabled: true }, ...rows]
  }
  // A parent the list leaves out (e.g. an imported mesh) is still the parent:
  // name it rather than let the first row stand in for it.
  if (!rows.some(r => r.value === currentParentId)) {
    return [{ value: currentParentId, label: UNLISTED_PARENT_LABEL, disabled: true }, ...rows]
  }
  return rows
}
