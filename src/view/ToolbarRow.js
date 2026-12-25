/**
 * ToolbarRow — the shape of the phone's operation row: always six slots, and
 * each place keeps one role in every state (ADR-204, 原則 #15).
 *
 *   | first                  | tools (4)              | last                       |
 *   | leave: Back / Cancel   | what the state offers  | go on: Confirm / Done / Extrude |
 *   | home: Add              | Grab Rotate Delete Stack | home: Edit               |
 *
 * The row used to be 4, 5 or 6 slots wide depending on the state, so the same
 * button changed its size and its place (Confirm at the 5th of 5, the 6th of 6,
 * the 4th of 4). A caller names a role, never an index, so a state with fewer
 * buttons cannot move the ones it has: what it leaves out stays as an empty slot.
 *
 * Six is the widest state (a Grab of a box: Cancel, three axes, Snap, Confirm).
 * Asked at: `src/view/ToolbarRow.test.js` (every state of `UIStateManager`).
 */

const TOOL_SLOTS = 4
export const TOOLBAR_SLOTS = TOOL_SLOTS + 2

const EMPTY = Object.freeze({ spacer: true })

/**
 * @param {{ first?: object|null, tools?: Array<object|null>, last?: object|null }} roles
 *   a missing role or a `null` tool is an empty slot
 * @returns {object[]} exactly `TOOLBAR_SLOTS` button descriptors
 * @throws {Error} more tools than the row has room for
 */
export function toolbarRow({ first = null, tools = [], last = null }) {
  if (tools.length > TOOL_SLOTS) {
    throw new Error(`[ToolbarRow] ${tools.length} tools, but the row has room for ${TOOL_SLOTS}`)
  }
  const middle = Array.from({ length: TOOL_SLOTS }, (_, i) => tools[i] ?? EMPTY)
  return [first ?? EMPTY, ...middle, last ?? EMPTY]
}
