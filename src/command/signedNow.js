/**
 * An approval as it is given: with the time of this moment, unless it has one (ADR-256). Called when
 * the command is made, not when it runs, so Undo and Redo leave the time it was given.
 * @template {{at?: string}} T
 * @param {T} said
 * @returns {T & {at: string}}
 */
export const signedNow = (said) => ({ ...said, at: said.at ?? new Date().toISOString() })
