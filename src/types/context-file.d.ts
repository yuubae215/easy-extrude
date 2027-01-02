import type { Acceptance, ContextDSL, PredicateObject } from './context-doc'

/** A check as the code asks it. In a file its `predicate` may also be plain words: every key of those reads as `undefined`. */
export type Check = Omit<Acceptance, 'predicate'> & { predicate?: PredicateObject }

/** The requirements document in memory. The shape is generated from `schema/context-0.8.schema.json` (`pnpm gen:types`). */
export type ContextDoc = Omit<ContextDSL, 'acceptance' | 'onScreen'> & { acceptance?: Check[] }

/** The project as a file: the document, and beside it what is only on the screen (ADR-243). */
export type ProjectFile = ContextDoc & Pick<ContextDSL, 'onScreen'>
