/**
 * Glossary — what each internal term is called **on screen**, and what it means
 * in one line (#481).
 *
 * The design vocabulary (ADR-049/104/105/165 and the Context DSL) is precise, and
 * it stays in code and docs. But a first-time user met it raw: "the floor",
 * "keys", "receipt", "criteria line", "Region ghosts", "context document". A
 * button whose words mean nothing is not pressed, which is the same as the
 * feature not existing.
 *
 * Each row maps one internal term to:
 *
 *   - `label`   — the words the screen uses instead (a label, a heading, a phrase)
 *   - `explain` — one plain sentence, used as the tooltip where the label appears
 *   - `retired` — phrasings that must no longer reach the screen. The census
 *                 `src/GlossaryCensus.test.js` scans every UI-facing string in
 *                 `src/**` for them, so a new "on the floor" fails the build
 *                 instead of drifting back in.
 *
 * Robotics terms (TCP, reach envelope, parallel jaw…) are the target users' own
 * words, so they keep their name: their row has no `retired` patterns, only an
 * `explain` for the tooltip.
 *
 * This table is the source. Prose on screen that mentions a term uses the label's
 * words; the census is what keeps the retired words out.
 */

/** @typedef {{ internal: string, label: string, explain: string, retired: RegExp[] }} GlossaryRow */

/** The terms the screen names. Keys are code-side ids; never shown. */
export const TERM = Object.freeze({
  // ── deciding together (was the parliament metaphor) ──
  REQUIREMENTS_PANEL: 'requirements-panel',
  RESOLVE_CONFLICTS:  'resolve-conflicts',
  AWAITING_DECISION:  'awaiting-decision',
  RAISE:              'raise',
  APPROVAL_RIGHT:     'approval-right',
  OWNED_VALUE:        'owned-value',
  DECIDE:             'decide',
  DECISION_RECORD:    'decision-record',
  CLOSE_UNDECIDED:    'close-undecided',
  WITHDRAW:           'withdraw',
  NO_OWNER:           'no-owner',
  CONFLICT:           'conflict',
  // ── collecting the end users' criteria ──
  AGREED_CRITERIA:    'agreed-criteria',
  END_USER:           'end-user',
  COLLECT_CRITERIA:   'collect-criteria',
  // ── Context DSL internals ──
  REQUIREMENTS_FILE:  'requirements-file',
  UNDECIDED_RANGES:   'undecided-ranges',
  ADJUST_RANGES:      'adjust-ranges',
  ALLOWED_RANGE:      'allowed-range',
  WHY_TRAIL:          'why-trail',
  TOP_REQUIREMENT:    'top-requirement',
  // ── implementation leaks ──
  SERVER_VERSION:     'server-version',
  NOT_CHECKED:        'not-checked',
  // ── things the header menus start or move (named so their icon has one owner) ──
  LAYOUT_TEMPLATE:       'layout-template',
  REQUIREMENTS_TEMPLATE: 'requirements-template',
  GUIDED_STORY:          'guided-story',
  QUEST_TOUR:            'quest-tour',
  GUIDED_INTAKE:         'guided-intake',
  SCENE_JSON:            'scene-json',
  STEP_FILE:             'step-file',
  FLOW_DIAGRAM:          'flow-diagram',
  SERVER_SCENE:          'server-scene',
  // ── the editor's own surfaces (#496) ──
  PROPERTIES_PANEL:      'properties-panel',
  GRASP_RELATION:        'grasp-relation',
  // How firmly a requirement holds its range (the DSL's negotiability — #496)
  FIRM:                  'firm',
  FLEXIBLE:              'flexible',
  // ── robotics (kept as is, explained) ──
  TCP:                'tcp',
  REACH_ENVELOPE:     'reach-envelope',
  PARALLEL_JAW:       'parallel-jaw',
  SUCTION:            'suction',
  FRUSTUM:            'frustum',
  CLEARANCE_BY_PHASE: 'clearance-by-phase',
})

/** @type {Readonly<Record<string, GlossaryRow>>} */
export const GLOSSARY = Object.freeze({
  [TERM.REQUIREMENTS_PANEL]: {
    internal: 'the floor (ContextLayer)',
    label:    'Requirements panel',
    explain:  'Where conflicts between requirements and proposed changes wait for a decision.',
    retired:  [/\bthe floor\b/i, /\bopen the floor\b/i],
  },
  [TERM.RESOLVE_CONFLICTS]: {
    internal: 'Negotiate (Context ▾)',
    label:    'Resolve conflicts',
    explain:  'Open the requirements panel: see which requirements disagree and decide between them.',
    retired:  [/\bNegotiate\b/],
  },
  [TERM.AWAITING_DECISION]: {
    internal: 'on the floor / tabled (agenda item OPEN)',
    label:    'awaiting decision',
    explain:  'Conflicts raised for a decision, plus proposed changes. Ignoring a proposal leaves the current value as it is.',
    retired:  [/\bon the floor\b/i, /\btabled conflicts?\b/i],
  },
  [TERM.RAISE]: {
    internal: 'table (verb)',
    label:    'raise',
    explain:  'Put a conflict up for a decision.',
    retired:  [/\bTable (?:a|it|this)\b/],
  },
  [TERM.APPROVAL_RIGHT]: {
    internal: 'key (ADR-104)',
    label:    'approval right',
    explain:  'Who may approve a change to a value. A guard against changing a colleague\u2019s value by accident \u2014 not a login.',
    retired:  [/\bkeys? held\b/i, /\bparty['\u2019]s key\b/i, /\bheld keys?\b/i],
  },
  [TERM.OWNED_VALUE]: {
    internal: 'claim',
    label:    'owned value',
    explain:  'A value someone has declared they are responsible for. Others can only propose a change to it.',
    retired:  [/\bowned claims?\b/i, /\bthe claim moves\b/i, /\bthe claim moved\b/i, /\bClaims nobody\b/i],
  },
  [TERM.DECIDE]: {
    internal: 'settle (agenda)',
    label:    'Decide',
    explain:  'Decide the value of this conflict. Needs approval from everyone involved. The conflict is then resolved, and the value and reason are saved.',
    retired:  [/\bSettle:/, /\bto settle what is open\b/i],
  },
  [TERM.DECISION_RECORD]: {
    internal: 'receipt / rationale',
    label:    'decision record',
    explain:  'Saved with every decision, so anyone can later see why a value changed (shown in the Why trail).',
    retired:  [/\bthe receipt\b/i, /\breceipt['\u2019]s\b/i],
  },
  [TERM.CLOSE_UNDECIDED]: {
    internal: 'Close undecided',
    label:    'Close without deciding',
    explain:  'Close this item with no decision. That outcome is recorded too.',
    retired:  [/\bClose undecided\b/i],
  },
  [TERM.WITHDRAW]: {
    internal: 'Withdraw \u2014 kept in the record',
    label:    'Withdraw',
    explain:  'Take back your proposal. It stays in the history.',
    retired:  [/\bkept in the record\b/i],
  },
  [TERM.NO_OWNER]: {
    internal: 'unowned',
    label:    'no owner',
    explain:  'Values nobody has declared responsibility for. Until someone does, a change to them can only be proposed.',
    retired:  [],
  },
  [TERM.CONFLICT]: {
    internal: 'conflict (R6)',
    label:    'conflicts',
    explain:  'Requirements that cannot all be met at once. Recomputed every time the requirements change \u2014 ignoring one does not make it go away.',
    retired:  [/\bDSM\b/, /\binto a DAG\b/, /\bnegotiation clusters?\b/i, /\bpersona projection\b/i, /\bSettle(?: jointly)?\b/],
  },
  [TERM.AGREED_CRITERIA]: {
    internal: 'criteria line (ADR-165)',
    label:    'agreed criteria',
    explain:  'The pass/fail thresholds the end users agreed on. After agreement, a change is a proposal the other end users approve.',
    retired:  [/\bcriteria line\b/i, /\bthe line is agreed\b/i, /\bmove the line\b/i, /\bline change\b/i],
  },
  [TERM.END_USER]: {
    internal: 'stands as an end user',
    label:    'end user',
    explain:  'A person who will use the cell. Their acceptance criteria are collected before design.',
    retired:  [/\bstand(?:s|ing)? as (?:an )?end users?\b/i],
  },
  [TERM.COLLECT_CRITERIA]: {
    internal: 'hear / heard / unheard (criteria hearing)',
    label:    'Collect the criteria',
    explain:  'Ask each end user for their pass/fail thresholds, then agree on them together.',
    retired:  [/\bHear the criteria\b/i, /\bHeard in full\b/i, /\bunheard\b/i, /\bStill hearing\b/i],
  },
  [TERM.REQUIREMENTS_FILE]: {
    internal: 'context document (.ctx.json)',
    label:    'requirements file',
    explain:  'The .ctx.json file that holds the whole project \u2014 what is on the screen, the requirements, the shared design variables and who owns each value. Open it to go on.',
    retired:  [/\bcontext document\b/i, /\brequirements document\b/i, /\bcontext template\b/i, /\badopt (?:a|one) (?:context )?document\b/i],
  },
  [TERM.UNDECIDED_RANGES]: {
    internal: 'Region ghosts (ADR-050 \u00a75.3)',
    label:    'Undecided ranges',
    explain:  'Show in 3D the range each undecided design variable may still take.',
    retired:  [/\bRegion ghosts?\b/i, /\buncertainty band\b/i],
  },
  [TERM.ADJUST_RANGES]: {
    internal: 'Author regions (ADR-049 Phase 3)',
    label:    'Adjust ranges in 3D',
    explain:  'Drag a design variable\u2019s allowed range directly in the 3D view.',
    retired:  [/\bAuthor regions\b/i],
  },
  [TERM.ALLOWED_RANGE]: {
    internal: 'variable domain / admissible interval',
    label:    'allowed range',
    explain:  'The values a design variable may take before it is decided.',
    retired:  [/\bvariable domain\b/i, /\bAdmissible (?:interval|region)\b/i],
  },
  [TERM.WHY_TRAIL]: {
    internal: 'What/How projection, Why tree',
    label:    'Why trail',
    explain:  'The 3D scene shows what is placed and how, not why. The Why trail traces each object back to the requirement behind it.',
    retired:  [/What\/How/, /\bWhat-node/],
  },
  [TERM.TOP_REQUIREMENT]: {
    internal: 'Why root',
    label:    'top-level requirement',
    explain:  'A requirement with nothing above it \u2014 the reason the others exist.',
    retired:  [/\bWhy roots?\b/],
  },
  [TERM.SERVER_VERSION]: {
    internal: 'BFF (server/) on :3001, pnpm dev:stack',
    label:    'server version',
    explain:  'Available only when the app runs with its server \u2014 not in the online demo.',
    retired:  [/:3001\b/, /\bpnpm\b/, /\b(?:the|on) BFF\b/i, /\bBFF (?:unavailable|compile)/i],
  },
  [TERM.NOT_CHECKED]: {
    internal: 'NOT MEASURED (ADR-127)',
    label:    'not checked',
    explain:  'Not enough is declared to check this yet. It is not assumed to pass.',
    retired:  [/\bNOT MEASURED\b/],
  },
  [TERM.LAYOUT_TEMPLATE]: {
    internal: 'layout gallery (Home, ADR-089)',
    label:    'layout template',
    explain:  'You get a 3D cell: robots, conveyors and work areas already placed, ready to rearrange.',
    retired:  [],
  },
  [TERM.REQUIREMENTS_TEMPLATE]: {
    internal: 'context template (TemplateGallery, ADR-051)',
    label:    'requirements template',
    explain:  'You get a requirements file: who needs what, and where they conflict. Some come with little or nothing in 3D.',
    retired:  [],
  },
  [TERM.GUIDED_STORY]: {
    internal: 'Context demo story (ADR-047)',
    label:    'guided story',
    explain:  'Teaches the idea: six steps on how requirements, conflicts and decisions fit together.',
    retired:  [],
  },
  [TERM.QUEST_TOUR]: {
    internal: 'tour quests (ADR-065)',
    label:    'quest tour',
    explain:  'Teaches the controls: five short tasks to add, move and shape boxes in 3D.',
    retired:  [],
  },
  [TERM.GUIDED_INTAKE]: {
    internal: 'wizard (ADR-063)',
    label:    'guided intake',
    explain:  'Fill in the requirements file one question at a time.',
    retired:  [],
  },
  [TERM.SCENE_JSON]: {
    internal: 'scene JSON export / import',
    label:    'model file',
    explain:  'Only the shapes and where they stand, as a .json file \u2014 to add to another project or hand to another tool. No requirements.',
    retired:  [/\bscene JSON\b/i],
  },
  [TERM.FLOW_DIAGRAM]: {
    internal: 'BPMN export of the declared transfers (ADR-247)',
    label:    'flow diagram',
    explain:  'What each robot moves, from where to where, as a .bpmn file. Open and change it at bpmn.io or in another BPMN editor.',
    retired:  [],
  },
  [TERM.STEP_FILE]: {
    internal: 'STEP export / import (ADR-246, ADR-217)',
    label:    'STEP file',
    explain:  'Solid shapes a CAD program can open, measure and edit. Robots go out as plain cylinders, not as the maker\u2019s shape.',
    retired:  [],
  },
  [TERM.SERVER_SCENE]: {
    internal: 'scene saved through the BFF',
    label:    'scene on the server',
    explain:  'A scene kept on the app\u2019s server \u2014 only in the server version, not in the online demo.',
    retired:  [],
  },
  [TERM.PROPERTIES_PANEL]: {
    internal: 'N panel (NPanel.jsx — the right dock)',
    label:    'Properties',
    explain:  'The panel on the right: the name, position and declarations of what you selected. Open it with the Properties button at the right (N on a keyboard).',
    // The same panel was "Item" (its heading), "N-panel" (tooltips) and "the right
    // panel" (the Outliner's prose) — four names for one thing (#496).
    retired:  [/^\s*Item\s*$/, /\bN-panel\b/, /\bthe right panel\b/i],
  },
  [TERM.GRASP_RELATION]: {
    internal: 'grasp relation (object × tcp — ADR-164 D2)',
    label:    'Grasp',
    explain:  'One object paired with the hand meant to pick it up; the search looks for ways to hold it.',
    retired:  [],
  },
  [TERM.FIRM]: {
    internal: "negotiability: 'must'",
    label:    'firm',
    explain:  'Its owner will not give this range up; in a conflict, the other side has to move.',
    // The panel printed the file's word in brackets — "(must)" (#496).
    retired:  [/\(must\)/],
  },
  [TERM.FLEXIBLE]: {
    internal: "negotiability: 'should'",
    label:    'flexible',
    explain:  'Its owner prefers this range but can move it to settle a conflict.',
    retired:  [/\(should\)/],
  },
  [TERM.TCP]: {
    internal: 'TCP',
    label:    'TCP',
    explain:  'Tool center point \u2014 the point on the hand that is placed on the grasp target.',
    retired:  [],
  },
  [TERM.REACH_ENVELOPE]: {
    internal: 'reach envelope',
    label:    'reach envelope',
    explain:  'The shell of space the arm can reach, between its minimum and maximum radius.',
    retired:  [],
  },
  [TERM.PARALLEL_JAW]: {
    internal: 'parallel jaw',
    label:    'parallel jaw',
    explain:  'A two-finger gripper whose fingers close toward each other along one axis.',
    retired:  [],
  },
  [TERM.SUCTION]: {
    internal: 'suction',
    label:    'suction',
    explain:  'A vacuum cup that holds the object by one flat face.',
    retired:  [],
  },
  [TERM.FRUSTUM]: {
    internal: 'frustum',
    label:    'frustum',
    explain:  'The pyramid of space a camera sees, cut off at the near and far distance.',
    retired:  [],
  },
  [TERM.CLEARANCE_BY_PHASE]: {
    internal: 'clearance by motion phase',
    label:    'clearance by motion phase',
    explain:  'Whether the hand stays clear of other objects while it approaches, grasps and lifts.',
    retired:  [],
  },
})

/**
 * One row. Throws on an undeclared term — a term the screen names without a row
 * would be a word nobody translated (PHILOSOPHY #31).
 *
 * @param {string} term  a `TERM` value
 * @returns {GlossaryRow}
 */
export function glossary(term) {
  const row = GLOSSARY[term]
  if (!row) throw new Error(`Glossary: 未宣言の語 "${term}" — GLOSSARY に行を足すこと (#481 / 原則 #31)`)
  return row
}

/**
 * The icon that stands for a term, wherever the screen draws one (#481 / PR #510
 * review). An icon is part of the screen vocabulary: the same thing gets the same
 * glyph on every screen, so the glyph is chosen here, once, per term — a menu row
 * (or any later surface) names its term and reads the icon from this table.
 * Values are keys of `components/Header/HeaderIcons.js` `ICON` (the markup); this
 * module stays free of markup.
 *
 * Terms without an icon have no row. One icon stands for one term
 * (`GlossaryCensus` asks), so a glyph never means two things.
 */
export const TERM_ICON = Object.freeze({
  [TERM.LAYOUT_TEMPLATE]:       'layout-plan',
  [TERM.REQUIREMENTS_TEMPLATE]: 'requirements-template',
  [TERM.GUIDED_STORY]:          'story',
  [TERM.QUEST_TOUR]:            'quest-flag',
  [TERM.GUIDED_INTAKE]:         'wizard-steps',
  [TERM.COLLECT_CRITERIA]:      'end-users',
  [TERM.RESOLVE_CONFLICTS]:     'resolve-conflicts',
  [TERM.ADJUST_RANGES]:         'adjust-range',
  [TERM.UNDECIDED_RANGES]:      'undecided-range',
  [TERM.SCENE_JSON]:            'scene-json',
  [TERM.STEP_FILE]:             'step-file',
  [TERM.FLOW_DIAGRAM]:          'flow-diagram',
  [TERM.SERVER_SCENE]:          'server',
  [TERM.REQUIREMENTS_FILE]:     'requirements-file',
})

/** A term's icon key. Throws when the term has no icon — a silent blank glyph would look undeclared (#31). */
export function termIcon(term) {
  glossary(term)
  const icon = TERM_ICON[term]
  if (!icon) throw new Error(`Glossary: "${term}" にアイコンが無い — TERM_ICON に行を足すこと (#481)`)
  return icon
}

/** The tooltip text for a term: `label — explain`. */
export function explainTerm(term) {
  const row = glossary(term)
  return `${row.label} \u2014 ${row.explain}`
}
