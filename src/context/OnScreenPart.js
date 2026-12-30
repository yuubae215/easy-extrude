/**
 * OnScreenPart — what is on the screen and in no document, as the requirements file
 * keeps it (ADR-243).
 *
 * The document says what the layout is; a measurement, a STEP shape or a box nobody
 * wrote requirements for is on the screen only. The file holds both, apart: `onScreen`
 * is in the scene file's own words, an imported shape packed (ADR-244), and is no part of the document — no rule, check or
 * trace reads it. It is taken off on opening and put on anew on saving, so an open
 * document never holds a copy of what the screen owns.
 *
 * Pure: no THREE objects, no DOM, no I/O.
 *
 * @typedef {{ version: string, objects: object[], links: object[], unclaimedRelations?: object[], unread?: number }} OnScreen
 * @module context/OnScreenPart
 */
import { SCENE_JSON_VERSION } from '../layout/LayoutDslSchema.js'
import { parseImportJson } from '../service/SceneImporter.js'
import { packed, unpacked } from './PackedShape.js'

/**
 * The part of a serialized scene that the document does not hold.
 * @param {{objects?: object[], links?: object[], unclaimedRelations?: object[]}} scene  `serializeScene` output
 * @param {{ ids: Iterable<string>, docLinkIds: Iterable<string> }} doc
 *   the scene ids that are only on the screen, and the links the document draws
 * @returns {OnScreen|null}  null = the document says it all
 */
export function onScreenPart(scene, { ids, docLinkIds }) {
  const only = new Set(ids), drawn = new Set(docLinkIds)
  const objects = (scene.objects ?? []).filter(o => only.has(o.id))
  const links = (scene.links ?? []).filter(l => !drawn.has(l.id))
  const unclaimed = (scene.unclaimedRelations ?? []).filter(u => only.has(u.subject) || only.has(u.of))
  if (objects.length + links.length + unclaimed.length === 0) return null
  return { version: SCENE_JSON_VERSION, objects: objects.map(packed), links, ...(unclaimed.length > 0 ? { unclaimedRelations: unclaimed } : {}) }
}

/**
 * A requirements file, taken apart. The document is the same object when the file has
 * no such part.
 * @param {import('../types/context-file').ProjectFile} file
 * @returns {{ doc: import('../types/context-file').ContextDoc, onScreen: OnScreen|null }}
 * @throws {Error} on a part that cannot be read — before anything is opened
 */
export function splitFile(file) {
  if (file?.onScreen === undefined) return { doc: file, onScreen: null }
  const { onScreen, ...doc } = file
  try {
    const objects = Array.isArray(onScreen?.objects) ? onScreen.objects.map(unpacked) : onScreen?.objects
    return { doc, onScreen: parseImportJson(JSON.stringify({ ...onScreen, objects })) }
  } catch (err) {
    throw new Error(`The part "onScreen" of the file cannot be read: ${/** @type {Error} */ (err).message}`)
  }
}

/** Does a file taken apart hold no document at all — a project nobody has written requirements for (ADR-244 D3)? */
export const isWithoutDocument = ({ doc, onScreen }) => onScreen !== null && Object.keys(doc).every(key => key === 'version')

/** Is this the model alone, as `exportScene` writes it — a file that opens no project? */
export const isModelFile = (file) => Array.isArray(file?.objects) && !String(file?.version ?? '').startsWith('context/')

/**
 * The scene the document draws, with what was only on the screen beside it. Where both
 * name one thing the document's stands; a link whose end is not there is left out.
 * @param {object} scene  `compileLayout` output
 * @param {OnScreen} onScreen
 * @returns {{ scene: object, ids: Set<string> }}  `ids`: the things that came from the part
 */
export function withOnScreen(scene, onScreen) {
  const drawn = new Set(scene.objects.map(o => o.id)), linked = new Set((scene.links ?? []).map(l => l.id))
  const objects = onScreen.objects.filter(o => !drawn.has(o.id))
  const ids = new Set(objects.map(o => o.id))
  const there = id => drawn.has(id) || ids.has(id)
  const links = onScreen.links.filter(l => !linked.has(l.id) && there(l.sourceId) && there(l.targetId))
  const unclaimed = [...(scene.unclaimedRelations ?? []), ...(onScreen.unclaimedRelations ?? [])]
  return {
    scene: {
      ...scene, objects: [...scene.objects, ...objects], links: [...(scene.links ?? []), ...links],
      ...(unclaimed.length > 0 ? { unclaimedRelations: unclaimed } : {}),
      ...(onScreen.unread ? { unread: onScreen.unread } : {}),
    },
    ids,
  }
}
