/**
 * ProofFunctions — the proof functions this program has (ADR-262), and how far each is loaded. The ONE list: a
 * document says which function answers a check by its name, and a name that is not here is not answered.
 *
 * A function is a tool of some megabytes, so it is loaded only once a document asks it something.
 * After that it answers at once, for a check is asked a hundred times while values are tried.
 *
 * @module context/ProofFunctions
 */

/** How long a tool may take to come down, ms: a slow line first has to bring it. */
const PATIENCE = 60_000

/** @type {Record<string, () => Promise<(question: object) => any>>} name of the package → its `load` */
const LOADERS = { '@easy-extrude/proof-rapier': () => import('@easy-extrude/proof-rapier').then(m => m.load()) }

/** How far a function is. `not_here` = a document names one that this program does not have. */
export const PROOF_STATE = Object.freeze({ NOT_HERE: 'not_here', NOT_YET: 'not_yet', LOADING: 'loading', USABLE: 'usable', UNUSABLE: 'unusable' })

/** @typedef {{kind: 'loading', done: Promise<void>}|{kind: 'usable', ask: (question: object) => any}|{kind: 'unusable'}} Loaded */
/** @type {Map<string, Loaded>} one row for each that somebody has asked for */
const loaded = new Map()

/** @param {string} id @returns {string} one of `PROOF_STATE` */
export const proofState = (id) => (Object.hasOwn(LOADERS, id) ? loaded.get(id)?.kind ?? PROOF_STATE.NOT_YET : PROOF_STATE.NOT_HERE)

/** What the functions of a document's checks are called. @param {object|null|undefined} doc */
const asksFor = (doc) => [...new Set((doc?.acceptance ?? []).map(c => c?.predicate?.by?.id))].filter(id => typeof id === 'string')

/**
 * Load what the checks of this document are answered by.
 * @param {object|null|undefined} doc
 * @returns {Promise<void>|null}  null = nothing to wait for. It never rejects: one that could not be loaded is `unusable`, and is tried again by the next call
 */
export function loadProofsOf(doc) {
  const waits = asksFor(doc).filter(id => Object.hasOwn(LOADERS, id) && proofState(id) !== PROOF_STATE.USABLE).map(load)
  return waits.length ? Promise.all(waits).then(() => {}) : null
}

function load(id) {
  const now = loaded.get(id)
  if (now?.kind === PROOF_STATE.LOADING) return now.done
  let timer
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`it did not come within ${PATIENCE / 1000} s`)), PATIENCE) })
  const done = Promise.race([LOADERS[id](), late]).then(
    ask => { loaded.set(id, { kind: PROOF_STATE.USABLE, ask }) },
    e => { console.warn(`[ProofFunctions] ${id}:`, e); loaded.set(id, { kind: PROOF_STATE.UNUSABLE }) },
  ).finally(() => clearTimeout(timer))
  loaded.set(id, { kind: PROOF_STATE.LOADING, done })
  return done
}

/** Why a function that is not usable gives no answer, in words that follow “needs:”. */
const WHY_NOT = Object.freeze({
  [PROOF_STATE.NOT_HERE]: id => `the tool “${id}”, which this version of the app does not have`,
  [PROOF_STATE.NOT_YET]:  id => `the tool “${id}”, which has not been loaded`,
  [PROOF_STATE.LOADING]:  () => 'a moment: the tool that answers it is being loaded',
  [PROOF_STATE.UNUSABLE]: id => `the tool “${id}”, which could not be loaded; it is tried again with the next change`,
})

/**
 * Ask a function that is loaded.
 * @param {string} id @param {object} question
 * @returns {import('../types/one-of').OneOf<{reply: any}|{lacks: string}>}  `reply` is unread: it may be anything
 */
export function askProof(id, question) {
  const state = proofState(id)
  if (state !== PROOF_STATE.USABLE) return { lacks: WHY_NOT[state](id) }
  try {
    return { reply: /** @type {any} */ (loaded.get(id)).ask(question) }
  } catch (e) {
    return { lacks: `an answer from the tool “${id}”, which stopped: ${e?.message ?? e}` }
  }
}

/** For the tests: put functions in the list, or take one out (`null`). @returns {() => void} puts the list back */
export function withProofFunctions(/** @type {Record<string, (() => Promise<(question: object) => any>)|null>} */ others) {
  const before = { ...LOADERS }
  const set = (list) => { for (const id of Object.keys(LOADERS)) delete LOADERS[id]; Object.assign(LOADERS, list); loaded.clear() }
  set(Object.fromEntries(Object.entries({ ...before, ...others }).filter(([, l]) => l !== null)))
  return () => set(before)
}
