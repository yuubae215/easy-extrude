/**
 * robotConfig — shared robot-arm configuration data (ADR-088).
 *
 * Pure module (no THREE / no DOM) so both the render side (`RobotStage`) and the
 * seed-derivation side (`view/robotSkeleton.js` → `SceneService`) read ONE
 * definition of the rest pose. Before ADR-088 the rest pose lived only in
 * `RobotStage._applyRestPose`, and the tcp seed was a hand-copied constant of its
 * forward kinematics — two places encoding one fact (§1.1 violation). Lifting the
 * pose here makes the flange's two inputs each single-source:
 *
 *   kinematics  ← public/robot/skeleton_arm.urdf   (the URDF, one source)
 *   rest pose   ← ROBOT_REST_POSE                   (this constant, one source)
 *
 * The tcp default seed is then DERIVED from the pair (deriveFlangeSeed), never
 * written down, so changing either input carries the tcp along automatically.
 */

/**
 * The legible bent-elbow UR rest pose (radians), keyed by URDF joint name. Not a
 * straight totem pole — a recognizable arm silhouette. The base is turned half round:
 * at 0 a UR arm points along the BACK of its base frame, away from the +X where the
 * work stands (yuki 2026-12-27). Joints omitted here rest at 0. Changing this now moves BOTH the rendered skeleton and the derived tcp
 * seed together (that coupling is the whole point of ADR-088).
 *
 * @type {Readonly<Record<string, number>>}
 */
export const ROBOT_REST_POSE = Object.freeze({
  shoulder_pan_joint: Math.PI,
  shoulder_lift_joint: -1.0,
  elbow_joint: 1.2,
  wrist_1_joint: -1.8,
  wrist_2_joint: -1.5708,
})

/**
 * The COMPLETE rest-pose map for a chain: every movable joint named, including
 * the ones `ROBOT_REST_POSE` omits because they rest at 0 (ADR-135 D3).
 *
 * **Why completeness is the point.** `ROBOT_REST_POSE` lists only the
 * joints that are turned; `wrist_3` is absent and reads as 0 (`shoulder_pan` was too).
 * That was harmless while the rest pose was the ONLY thing ever written. Once a
 * six-joint preview can be written, handing `ROBOT_REST_POSE` back writes only
 * those — and the previewed `wrist_3` STAYS, so "return to rest"
 * silently leaves the arm in a pose that is neither the rest pose nor any
 * solution. The omitted joints are a 0 that does not look like a state
 * (原則 #31): they have no row in the constant, so reading the constant cannot
 * show you they were missed.
 *
 * @param {readonly string[]} jointNames  every movable joint, in chain order
 * @returns {Record<string, number>} name → angle, one entry per joint
 */
export function restPoseMap(jointNames) {
  /** @type {Record<string, number>} */
  const values = {}
  for (const name of jointNames) values[name] = ROBOT_REST_POSE[name] ?? 0
  return values
}

/**
 * Which joint angles to WRITE for a given `reachSolution` payload — the pure
 * core of `RobotStage.previewSolution` (原則 #3: the decision is separated from
 * the THREE-touching write).
 *
 * Every non-drawable case funnels to the rest pose rather than to a partial
 * write, because a half-applied vector renders as an arm no solver decided on,
 * and ADR-135's goal is precisely that a drawn arm is always a solved one.
 *
 * @param {readonly number[] | null | undefined} joints  angles in `jointNames`
 *   order (`reachSolution.kind === 'solved'`), or null/undefined for rest
 *   (`undeclared`, hover cleared, no candidate)
 * @param {readonly string[]} jointNames  every movable joint, in chain order
 * @returns {Record<string, number>} the complete map to write
 */
export function jointValuesFor(joints, jointNames) {
  if (!Array.isArray(joints) || joints.length !== jointNames.length) {
    return restPoseMap(jointNames)
  }
  /** @type {Record<string, number>} */
  const values = {}
  jointNames.forEach((name, i) => { values[name] = joints[i] })
  return values
}

/**
 * Whether the CLIENT may look for an approximate configuration for this
 * candidate — the ONE gate ADR-144 D3 allows, named once so the controller and
 * `previewPayloadFor` cannot drift apart (原則 #25).
 *
 * The gate is the existing wire fact and nothing else: `core/` either DECIDED a
 * configuration (`solved`) or it did not. No "are we on GitHub Pages" flag is
 * invented — GH Pages is simply an environment where this is permanently true,
 * and a local run against a robot whose kinematics were never declared lands on
 * the same branch for the same reason (§1.1 — one source for one fact).
 *
 * `null`/`undefined` (no candidate hovered or selected, hover cleared) is NOT a
 * licence to approximate: there is no pose to approximate toward.
 *
 * @param {{kind?: string}|null|undefined} reachSolution  the wire's closed union
 * @returns {boolean}
 */
export function needsClientSolvedPreview(reachSolution) {
  return !!reachSolution && reachSolution.kind !== 'solved'
}

/**
 * What the subject's arm draws, and ON WHOSE AUTHORITY — the pure core of
 * ADR-144 D2/D4.
 *
 * Two DIFFERENT facts reach this function in two DIFFERENT shapes, and that is
 * the point: `reachSolution` is the contract's `{kind:'solved', joints}`, the
 * client's answer is `{origin:'clientAnalytic', joints}`. Neither
 * can be mistaken for the other by a reader or by a validator, and the payload
 * that comes out names which one it is so the view can draw an unverified
 * approximation as unverified (never a second writer — the visual difference is
 * applied by the single entry point, 原則 #4).
 *
 * @param {{kind?: string, joints?: readonly number[]}|null|undefined} reachSolution
 * @param {{origin?: string, joints?: readonly number[]}|null|undefined} approximation
 *   the client's answer, or null when it declined (beyond tolerance / no chain) —
 *   and it must be null whenever `needsClientSolvedPreview` is false, which is the
 *   caller's half of the gate.
 * @returns {{authority: 'solved'|'unverified', joints: readonly number[]}|null}
 *   `null` = this arm rests (nobody decided and the client could not solve one)
 *
 * **`unverified` は `approximate` の改名ではなく意味の訂正である** (ADR-147):
 * クライアントが解くようになったのは閉形式なので、**姿勢そのものは厳密**
 * (共有フィクスチャで 1e-9 以内)。厳密でないのは姿勢ではなく**誰も検証していない**
 * という一点 — 干渉・可視性・把持性・スコアはどれも `core/` しか答えられない。
 * `approximate` のままにすると「粗い」という**間違った限界**を名乗り続ける。
 */
export function previewPayloadFor(reachSolution, approximation = null) {
  if (reachSolution?.kind === 'solved') {
    return { authority: 'solved', joints: reachSolution.joints ?? null }
  }
  if (needsClientSolvedPreview(reachSolution) && Array.isArray(approximation?.joints)) {
    return { authority: 'unverified', joints: approximation.joints }
  }
  return null
}

/**
 * Which preview authorities draw the arm translucent — the arm's look, decided
 * from WHO produced the joints (ADR-144 D4, widened by ADR-158 R2).
 *
 * - `solved`     — `core/` decided this configuration for the search: solid.
 * - `unverified` — the client solved it for a candidate `core/` left
 *                  `undeclared` (ADR-147): translucent.
 * - `measured`   — `core/` placed it only to MEASURE the path (ADR-158 PR1), or
 *                  the replay interpolated / held it between judged samples:
 *                  translucent, the same look (当事者合意 2026-11-01 ② — no new
 *                  colour, ADR-100; the caption says which).
 * - `checked`    — the client's own answer to an arm check (ADR-197 D10), and the cycle played
 *                  with it (ADR-221): solid. Reach and contact are judged for this pose, and
 *                  a line beside the view says what the arm shows; see-through it was only
 *                  harder to read (当事者 2026-12-27).
 *
 * Throws on an authority nobody declared (原則 #31): a new producer of joints
 * must say how it is drawn rather than fall through to solid.
 */
export const TRANSLUCENT_BY_AUTHORITY = Object.freeze({ solved: false, unverified: true, measured: true, checked: false })

/** @param {{authority: string}|null|undefined} preview @returns {boolean} */
export function drawsTranslucent(preview) {
  if (preview == null) return false
  if (!Object.prototype.hasOwnProperty.call(TRANSLUCENT_BY_AUTHORITY, preview.authority)) {
    throw new Error(`robotConfig: 未宣言の腕の authority "${preview.authority}" — TRANSLUCENT_BY_AUTHORITY に行を足すこと (原則 #31)`)
  }
  return TRANSLUCENT_BY_AUTHORITY[preview.authority]
}

/**
 * Which joint payload each robot's skeleton should draw, given the search
 * subject (ADR-135 D3, the N-robot half).
 *
 * The rule this function EXISTS to pin: previewing a candidate is a fact about
 * the whole set, not about one arm. The subject draws the solution and **every
 * other arm rests** — otherwise an arm previously previewed stays frozen in a
 * solution for a robot the search has moved off. At N=1 that bug is invisible
 * (the only stage is always the subject), so this is checked at N=2 (原則 #31:
 * `1` and `N` are different worlds and only one of them was designed).
 *
 * Pure, so the rule is checkable without THREE: `RobotStageSet` imports
 * `RobotStage` → `urdf-loader` → a Vite `?raw` URDF, none of which the
 * `node --test` lane can load.
 *
 * @param {Iterable<string>} stageIds  every robot with a skeleton
 * @param {string|null} subjectId  the robot the search is about, or null
 * @param {{authority: string, joints: readonly number[]}|null} payload  what the
 *   subject draws and on whose authority (`previewPayloadFor`), or null for rest
 * @returns {Array<[string, {authority: string, joints: readonly number[]}|null]>}
 *   id → what that arm draws
 */
export function previewAssignments(stageIds, subjectId, payload) {
  return [...stageIds].map(id => [id, id === subjectId ? payload ?? null : null])
}
