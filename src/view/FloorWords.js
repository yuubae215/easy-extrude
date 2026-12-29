/**
 * FloorWords — why a typed height was not taken: the thing's floor stopped it
 * (ADR-170 S4). Says where it stopped and how to go below on this device.
 *
 * Pure.
 *
 * @param {number} floorZ  the floor that stopped it, mm
 * @param {boolean} finePointer  a mouse and keyboard (`hasFinePointer`), else the phone's buttons
 * @returns {string}
 */
export function stoppedAtFloorText(floorZ, finePointer) {
  const how = finePointer ? 'press G, then S, then Z' : 'tap Stack to turn it off, then Grab and Along Z'
  return `Its bottom stops at its zone floor (Z = ${Math.round(floorZ)} mm). To go below: ${how}`
}
