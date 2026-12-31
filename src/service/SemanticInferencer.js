/**
 * SemanticInferencer — what to offer after a Solid or a robot base is moved
 * (ADR-041, ADR-168 S2-1, ADR-182, ADR-184).
 *
 * Pure computation: no DOM, no Three.js scene mutations, no I/O.
 * All inputs are read-only; no argument is mutated.
 *
 * Two kinds of suggestion:
 *
 *   arrangement  the moved Solid TOUCHES another: offered as a claim in the
 *                speaker's name — `{contact: touching, toward: <the face>}` —
 *                read by the domain's own closed form (`observeContact`), so
 *                what is offered is what the relation's status will read.
 *                Offered only while someone is speaking and both things are in
 *                the document; a claim needs a claimant (ADR-168 D5) and a
 *                subject the document has.
 *   link         the moved Solid OVERLAPS a zone (ADR-170 D1 — its foot is at the
 *                zone's height and shares area with it): belonging, offered as
 *                a `contains` SpatialLink labelled "Belongs to".
 *
 * Order (ADR-182): arrangements come first, ranked by the KIND of evidence the
 * move gave for the partner — `EVIDENCE_ORDER`, a dictionary order, not a
 * numeric score — and by partner ref within one kind; then links by region id
 * (ADR-182 Q2). Each arrangement carries its evidence as `because`. Until
 * ADR-182 the arrangements carried no rank at all (ADR-146 axis 1, replaced by
 * ADR-175/176: a ranking may live in src/), which threw away what the gesture
 * knew — that the bin was stacked on the bench, not merely touching the wall.
 *
 * The face: `observeContact` says one face, or two on an edge. On an edge the
 * face is said only when the evidence chose it (a stack lands on +z): then the
 * offer with that face comes first and the contact-only offer second
 * (Issue #477 決定 Q4). Without such evidence, saying either face would choose.
 *
 * What moves (ADR-184): a Solid, or a robot base read as its origin point —
 * the one body reader `domain/relationBody.js`, which the relation's status also
 * reads. A partner is a Solid (a point has no faces), and resting on it (+z)
 * needs a partner that offers a top (`providesSupportSurface`). An imported mesh
 * has no name in the document yet, so it is no partner (DEF-093). Beside a side
 * face, each declared viewer's reading is shown (`seenFrom` — never written).
 *
 * Until S2-1 the first kind was SpatialLinks `above` / `adjacent` with a
 * confidence — two words that each carried two facts (ADR-168 力学 1).
 *
 * @see ADR-041
 * @see docs/adr/ADR-168-a-spatial-relation-is-three-axes-and-three-slots.md
 * @see docs/adr/ADR-182-a-relation-offer-is-ranked-by-what-the-move-showed.md
 * @see docs/adr/ADR-184-a-robot-base-is-a-point-a-relation-can-name.md
 */
import { Box3 } from 'three'
import { Solid }           from '../domain/Solid.js'
import { isZone, overlapsZone, OVERLAP } from '../domain/zone.js'
import { observeContact, observeRelative, CONTACT_TOLERANCE_MM, OBSERVED_CONTACT } from '../domain/arrangementGeometry.js'
import { relationBodyOf, relationFootprintOf } from '../domain/relationBody.js'
import { providesSupportSurface } from '../domain/placement.js'
import { isViewerFrame } from '../domain/viewerFrame.js'
import { cellOfSide } from '../domain/relationCells.js'
import { PHRASE_TABLE, phraseKind } from '../context/SynonymQuotient.js'

/**
 * What the move showed about a partner, best first (ADR-182). A dictionary
 * order over kinds — two offers are compared by the kind of their evidence,
 * never by a number. The words are not written to the document; they say why
 * an offer is where it is.
 *
 *   snap          the move ended flat on the partner's face by the face snap
 *                 (ADR-185 — the snap holding when the gesture ends; it names the face)
 *   stack         the stack assist landed the moved thing on the partner's top
 *   new-contact   the move brought it into contact (not touching when grabbed)
 *   kept-contact  it was already touching when grabbed (offered, last — 決定 Q3)
 */
export const EVIDENCE_ORDER = Object.freeze(['snap', 'stack', 'new-contact', 'kept-contact'])

/**
 * Rank of an evidence kind in `EVIDENCE_ORDER`. Throws on a kind nobody declared
 * — falling through to "last" would rank a new kind silently (原則 #31).
 * @param {string} kind
 */
export function evidenceRank(kind) {
  const i = EVIDENCE_ORDER.indexOf(kind)
  if (i < 0) throw new Error(`evidence kind "${kind}" has no place in EVIDENCE_ORDER — declare it there (ADR-182)`)
  return i
}

/**
 * What one gesture collected, read by `inferSuggestions`. Owned by the grab
 * handler for the length of a gesture (G-key grab and mouse drag alike).
 * `touchingAtStart` = scene ids the moved Solid touched when grabbed (0..N);
 * `stackPartnerId` = the surface the stack assist last landed it on (0..1);
 * `snapped` = the snap target and the face it chose (0..1).
 *
 * @typedef {{touchingAtStart: Set<string>, stackPartnerId: string|null,
 *            snapped: {partnerId: string, face: string|null}|null}} MoveEvidence
 */

/**
 * Each carries `key`: the same offer on consecutive drag frames has the same
 * key, so a preview is kept rather than rebuilt (the drag states compare keys
 * and stay dependency-free).
 *
 * @typedef {{kind: 'arrangement', key: string, subjectId: string, partnerId: string,
 *            subjectRef: string, partnerRef: string, by: string|null,
 *            side: {of: string, contact: 'touching', toward?: string}, cell: string, label: string,
 *            because: 'snap'|'stack'|'new-contact'|'kept-contact',
 *            seenFrom: Array<{viewer: string, dirs: string[]}>}} ArrangementSuggestion
 * @typedef {{kind: 'link', key: string, sourceId: string, targetId: string, jointType: null,
 *            semanticType: 'contains', label: string}} LinkSuggestion
 * @typedef {ArrangementSuggestion | LinkSuggestion} Suggestion
 */

/** The words a suggested side is shown in: a combination's name if the cell has one. */
function sideLabel(side) {
  const cell = cellOfSide(side)
  const combo = PHRASE_TABLE.find(p => phraseKind(p) === 'combination' && p.cells[0] === cell)
  if (combo) return combo.en[0].toUpperCase() + combo.en.slice(1)
  if (side.toward === '-z') return 'Touching the underside of'
  return side.toward ? `Touching the ${side.toward} side of` : 'Touching'
}

/**
 * Compute the world-space AABB of a Solid from its 8 world-space corners.
 * @param {Solid} solid
 * @returns {Box3}
 */
function _solidBox(solid) {
  const box = new Box3()
  for (const c of solid.corners) box.expandByPoint(c)
  return box
}


/**
 * The scene ids of the Solids the given Solid touches now — the same closed
 * form the offers read (`observeContact`, the one 1 mm tolerance). Taken when a
 * gesture starts, so a contact the move made can be told from one it kept.
 *
 * @param {any} moved  a Solid or a robot base (ADR-184); anything else touches nothing
 * @param {Iterable<any>} sceneObjects
 * @returns {Set<string>}
 */
export function touchingSolidIds(moved, sceneObjects) {
  const out = new Set()
  const mBody = relationBodyOf(moved)
  if (!mBody) return out
  for (const entity of sceneObjects) {
    if (entity.id === moved.id || !(entity instanceof Solid)) continue
    if (observeContact(mBody, relationBodyOf(entity)).contact === OBSERVED_CONTACT.TOUCHING) out.add(entity.id)
  }
  return out
}

/** The relative directions a horizontal face can be seen as (ADR-168 D2). */
const HORIZONTAL_FACES = new Set(['+x', '-x', '+y', '-y'])

/**
 * How each declared viewer sees the subject against the partner (ADR-184 D6) —
 * shown beside a horizontal face word, never written: the claim keeps the face
 * (`touching` is said by the partner's face — ADR-168 D1). Read by the same
 * closed form a relative claim's status is read by (`observeRelative`).
 *
 * 0 viewers → [] (nothing is added; the camera is not a viewer). N viewers →
 * one entry each, by name, in name order — no viewer is picked for the person.
 * A viewer for whom no direction holds (inside the dead band) is left out.
 *
 * @param {object} subjectBody
 * @param {object} partnerBody
 * @param {Array<{name: string, position: object, rotation: object}>} viewers
 * @returns {Array<{viewer: string, dirs: string[]}>}
 */
function seenFrom(subjectBody, partnerBody, viewers) {
  return viewers
    .map(v => ({ viewer: v.name, dirs: observeRelative(subjectBody, partnerBody, v) }))
    .filter(v => v.dirs.length > 0)
}

/**
 * The declared viewers of the scene, with the pose `observeRelative` reads. A
 * viewer is a world-parented frame (a TF child is refused as a viewer — ADR-168
 * S1, `viewerFrameGap`), so its translation and rotation are its world pose.
 * @param {Iterable<any>} sceneObjects
 */
function viewersOf(sceneObjects) {
  const out = []
  for (const e of sceneObjects) {
    if (!isViewerFrame(e) || (e.parentId ?? null) !== null) continue
    const t = e.translation, q = e.rotation
    out.push({ name: e.name, position: { x: t.x, y: t.y, z: t.z }, rotation: { x: q.x, y: q.y, z: q.z, w: q.w } })
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/**
 * The kind of evidence the move gave for one partner, and the face it chose (if any).
 * @param {string} partnerId
 * @param {MoveEvidence} evidence
 * @returns {{kind: string, face: string|null}}
 */
function evidenceFor(partnerId, evidence) {
  if (evidence.snapped?.partnerId === partnerId) return { kind: 'snap', face: evidence.snapped.face ?? null }
  if (evidence.stackPartnerId === partnerId)     return { kind: 'stack', face: '+z' }
  if (evidence.touchingAtStart.has(partnerId))   return { kind: 'kept-contact', face: null }
  return { kind: 'new-contact', face: null }
}

/**
 * What to offer for the moved entity against the other scene objects.
 *
 * @param {any} moved                   entity that was just repositioned (a Solid or a robot base — ADR-184)
 * @param {Iterable<any>} sceneObjects  all scene entities (read-only)
 * @param {{
 *   existingPairs: Set<string>,          "sourceId|targetId" of existing SpatialLinks
 *   refOf: (sceneId: string) => string|null,  the document ref of a scene object (null = not in the document)
 *   speaker: string|null,                who is speaking (an actor ref) — null offers with `by: null` (ADR-183 D3)
 *   claimedPairs: Set<string>,           "subjectRef|ofRef" the speaker already claims (either order is checked)
 *   evidence: MoveEvidence,              what the gesture collected — required: an offer is about a move
 * }} ctx
 * @returns {Suggestion[]}
 */
export function inferSuggestions(moved, sceneObjects, { existingPairs, refOf, speaker, claimedPairs, evidence }) {
  if (!(evidence?.touchingAtStart instanceof Set)) {
    // No default: "touching when grabbed" unknown would make every contact read as new (原則 #31).
    throw new TypeError('inferSuggestions: evidence.touchingAtStart must be the Set taken when the gesture started')
  }
  // A Solid, or a robot base read as its origin point (ADR-184 D1/D2); nothing else moves into a relation.
  const movedBody = relationBodyOf(moved)
  if (!movedBody) return []
  // No speaker still offers (ADR-183 D3): the offer is what the move showed; who
  // claims it is asked when it is taken, not guessed here (`by: null`).
  const movedRef = refOf(moved.id)
  const mBody = movedRef ? movedBody : null
  // Read twice (viewers, then partners): an iterator would be spent by the first.
  const objects = [...sceneObjects]
  const viewers = mBody ? viewersOf(objects) : []
  const footprint = relationFootprintOf(moved)
  /** @type {ArrangementSuggestion[]} */
  const arrangements = []
  /** @type {LinkSuggestion[]} */
  const links = []

  for (const entity of objects) {
    if (entity.id === moved.id) continue

    if (entity instanceof Solid && mBody) {
      const ref = refOf(entity.id)
      if (ref && !claimedPairs.has(`${movedRef}|${ref}`) && !claimedPairs.has(`${ref}|${movedRef}`)) {
        const pBody = relationBodyOf(entity)
        const c = observeContact(mBody, pBody)
        // Resting ON a partner (+z) needs a partner that offers a top (ADR-102 —
        // the one declared answer, `providesSupportSurface`). ADR-184 D4.
        const faces = c.faces.filter(f => f !== '+z' || providesSupportSurface(entity))
        if (c.contact === OBSERVED_CONTACT.TOUCHING && faces.length > 0) {
          const { kind: because, face } = evidenceFor(entity.id, evidence)
          // Complete, declarable sides — what is offered is what gets written.
          // One face: said. An edge: the face the evidence chose first, then
          // contact only (決定 Q4); with no chosen face, contact only.
          /** @type {Array<{of: string, contact: 'touching', toward?: string}>} */
          const sides = faces.length === 1 ? [{ of: ref, contact: 'touching', toward: faces[0] }]
            : face && faces.includes(face) ? [{ of: ref, contact: 'touching', toward: face }, { of: ref, contact: 'touching' }]
            : [{ of: ref, contact: 'touching' }]
          // Shown, never written (ADR-184 D6): how each viewer sees a side face.
          const seen = sides.some(sd => HORIZONTAL_FACES.has(sd.toward)) ? seenFrom(mBody, pBody, viewers) : []
          for (const side of sides) {
            const cell = cellOfSide(side)
            arrangements.push({
              kind: 'arrangement', key: `arrangement|${entity.id}|${cell}`, subjectId: moved.id, partnerId: entity.id,
              subjectRef: movedRef, partnerRef: ref, by: speaker, side, cell, label: sideLabel(side), because,
              seenFrom: HORIZONTAL_FACES.has(side.toward) ? seen : [],
            })
          }
        }
      }
    }

    // ── belonging (ADR-170 D3 / S3) — zone (source) contains solid (target) ──
    if (isZone(entity)
        && !existingPairs.has(`${entity.id}|${moved.id}`) && !existingPairs.has(`${moved.id}|${entity.id}`)
        && overlapsZone({ thing: footprint, zone: entity }) === OVERLAP.YES) {
      links.push({
        kind: 'link', key: `link|contains|${entity.id}`, sourceId: entity.id, targetId: moved.id,
        jointType: null, semanticType: 'contains', label: 'Belongs to',
      })
    }
  }

  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  // Stable sort: a partner's face-chosen offer stays ahead of its contact-only one.
  arrangements.sort((a, b) => (evidenceRank(a.because) - evidenceRank(b.because)) || cmp(a.partnerRef, b.partnerRef))
  links.sort((a, b) => cmp(a.sourceId, b.sourceId))
  return [...arrangements, ...links]
}

/** Outer radius (mm) for approach warmth visualization — 3× the one contact tolerance. */
const APPROACH_RADIUS = CONTACT_TOLERANCE_MM * 3

/**
 * Computes continuous warmth values (0..1) for Solid entities near the moved Solid.
 * Used to show a pre-threshold "getting warmer" effect on wireframes.
 * Pure computation; no side effects.
 *
 * @param {Solid} moved
 * @param {Iterable<any>} sceneObjects
 * @returns {Array<{ targetId: string, warmth: number }>}
 */
export function computeApproachWarmth(moved, sceneObjects) {
  if (!(moved instanceof Solid)) return []
  const mBox = _solidBox(moved)
  const result = []
  for (const entity of sceneObjects) {
    if (entity.id === moved.id || !(entity instanceof Solid)) continue
    const tBox = _solidBox(entity)
    // Minimum positive gap across all six axis-aligned face pairs.
    const gaps = [
      mBox.min.z - tBox.max.z, tBox.min.z - mBox.max.z,
      mBox.min.x - tBox.max.x, tBox.min.x - mBox.max.x,
      mBox.min.y - tBox.max.y, tBox.min.y - mBox.max.y,
    ].filter(g => g > 0)
    const minGap = gaps.length ? Math.min(...gaps) : 0
    if (minGap < APPROACH_RADIUS) {
      result.push({ targetId: entity.id, warmth: Math.max(0, 1 - minGap / APPROACH_RADIUS) })
    }
  }
  return result
}

