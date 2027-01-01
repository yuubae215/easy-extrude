/**
 * DevicePresets — values of real cameras and hands, read from the maker's own
 * document (ADR-197 S1b). Offered, never applied by default (ADR-063).
 *
 * ## What a row may contain
 *
 * Only a value the named source states, in the scene's units (mm, rad, px). A
 * fact the source does not state is ABSENT, and `missing` says so on screen —
 * never filled from memory or a reseller's page. When the maker's own pages
 * disagree the NARROWER value is entered (a check then errs towards "no"), and
 * `note` says it. Only the values are written to the file: the device's name is
 * not, so which row is active is derived by comparing values.
 *
 * All sources read 2026-12-22. The first-party page of Intel for the D435 refuses
 * automated reading, and no current RG6 datasheet was found — neither is used.
 */

import { GRIPPER_KIND } from './GraspDeclarationCatalog.js'
import { HAND_BODY_KIND, HAND_LOOK } from '../domain/robotHand.js'

const READ = '2026-12-22'
/** A full angle in degrees → the half angle the declaration holds (rad, 1e-4). */
const half = (deg) => Math.round((deg * Math.PI) / 360 * 1e4) / 1e4
/** A field of view given as a width at a distance → half angle (rad, 1e-4). */
const halfAt = (width, distance) => Math.round(Math.atan(width / 2 / distance) * 1e4) / 1e4

const row = (r) => Object.freeze({ ...r, facts: Object.freeze(r.facts), source: Object.freeze({ ...r.source, read: READ }) })

/** `facts` are the keys of a frame's `camera` declaration. */
export const CAMERA_DEVICE_PRESETS = Object.freeze([
  row({
    id: 'realsense-d435', label: 'RealSense D435',
    facts: {
      fovHalfAngles: { horizontal: half(87), vertical: half(58) },
      resolution:    { width: 1280, height: 720 },
      depthRange:    { near: 300, far: 3000 },
    },
    note: 'Depth image: 87° × 58°, up to 1280 × 720. The range is the maker’s “ideal range” 0.3–3 m; it can measure beyond it.',
    missing: null,
    source: { title: 'RealSense, D430 series product page', url: 'https://www.realsenseai.com/product-family/430-series/' },
  }),
  row({
    id: 'realsense-d405', label: 'RealSense D405',
    facts: {
      fovHalfAngles: { horizontal: half(87), vertical: half(58) },
      resolution:    { width: 1280, height: 720 },
      depthRange:    { near: 70, far: 500 },
    },
    note: 'Depth image: 87° × 58°, up to 1280 × 720. The near end, 70 mm, is stated for the 480p image — at 1280 × 720 expect it to be farther.',
    missing: null,
    source: { title: 'RealSense, D405 product page', url: 'https://www.realsenseai.com/products/d405-series/' },
  }),
  row({
    id: 'zivid-2plus-m60', label: 'Zivid 2+ M60',
    facts: {
      fovHalfAngles: { horizontal: halfAt(570, 600), vertical: halfAt(460, 600) },
      depthRange:    { near: 300, far: 1100 },
    },
    note: 'Field of view worked out from 570 × 460 mm at 600 mm. Another Zivid page says 580 × 470 mm; the narrower one is used.',
    missing: 'Resolution is left empty: the page gives “5 MPx”, not width × height.',
    source: { title: 'Zivid, camera comparison page', url: 'https://www.zivid.com/en/compare-and-select-3d' },
  }),
])

const ROBOTIQ = { title: 'Robotiq 2F-85 / 2F-140 manual, 5.2 Mechanical specifications', url: 'https://blog.robotiq.com/hubfs/support-files/2F-85_2F-140_General_PDF_20210623.pdf' }
const VG10 = { title: 'OnRobot VG10 datasheet v2.6, Vacuum cups', url: 'https://onrobot.com/storage/datasheets/vg10/datasheet_vg10_v2.6_en.pdf' }
const ROBOTIQ_MISSING = 'Min opening is left empty: the manual states a smallest object only for the encompassing grip.'

/** Sums of numbers with one decimal, back to one decimal. */
const tenth = (/** @type {number} */ v) => Math.round(v * 10) / 10

/**
 * The hand itself, from the maker's drawings with the fingers OPEN, as they come down over a part (ADR-265): a box around the housing
 * and the links, and two fingers. mm from the flange, kg. `left` = what of the real hand stands outside it, said where it is taken.
 * A hand whose drawing does not state enough has none: VG10 gives no cup height, and its cups are on arms, not in the middle.
 */
const shape = (/** @type {any} */ { mass, box: [x, y, z], finger: [length, thickness, width], why, left, source }) => Object.freeze({
  read: '2027-01-01', why, left, source,
  values: { mass, position: { z: tenth(z + length) }, hand: { body: { kind: HAND_BODY_KIND.BOX, size: [x, y, tenth(z)] }, fingers: { length, thickness, width }, look: HAND_LOOK.LINKS } },
})
/** What the coupling adds between the flange and the hand: the manual's TCP, 174 and 244, over its greatest height, 162.8 and 232.8. */
const COUPLING = 11.2
const ROBOTIQ_DRAWING = { ...ROBOTIQ, title: 'Robotiq 2F-85 / 2F-140 manual, Fig. 5-1 to 5-4 and 5.2.3' }
const SIZE = 'The size of the housing and the fingers, the mass, and how the fingers move'

/** `facts` are the keys of a tcp's `hand` declaration that this device fixes. */
export const HAND_DEVICE_PRESETS_BY_KIND = Object.freeze({
  [GRIPPER_KIND.PARALLEL_JAW]: Object.freeze([
    row({ id: 'robotiq-2f85',  label: 'Robotiq 2F-85',  facts: { maxOpening: 85 },  note: 'Stroke 85 mm.',  missing: ROBOTIQ_MISSING, source: ROBOTIQ,
      shape: shape({ mass: 0.921, box: [152.4, 75, 111.3 + COUPLING], finger: [38, 7.8, 22], why: SIZE, source: ROBOTIQ_DRAWING,
        left: 'Open, with its coupling. Closing, the tips come up to 13.5 mm further out. The knuckle behind each finger, 11.4 mm out and 13.5 mm up from the housing, is left out.' }) }),
    row({ id: 'robotiq-2f140', label: 'Robotiq 2F-140', facts: { maxOpening: 140 }, note: 'Stroke 140 mm.', missing: ROBOTIQ_MISSING, source: ROBOTIQ,
      shape: shape({ mass: 1.013, box: [207, 75, 144.2 + COUPLING], finger: [65.5, 7.8, 27], why: SIZE, source: ROBOTIQ_DRAWING,
        left: 'Open, with its coupling. Closing, the tips come up to 23.1 mm further out. The knuckle behind each finger, 11.4 mm out and 13.5 mm up from the housing, is left out.' }) }),
    row({ id: 'onrobot-rg2',   label: 'OnRobot RG2',    facts: { minOpening: 0, maxOpening: 110 }, note: 'Total stroke 0–110 mm.', missing: null,
      source: { title: 'OnRobot RG2 datasheet v1.8', url: 'https://onrobot.com/storage/datasheets/rg2/datasheet_rg2_v1.8_en.pdf' },
      shape: shape({ mass: 0.78, box: [149, 36, 131.4], finger: [42.6, 7, 11.6], why: SIZE, source: { title: 'OnRobot RG2 datasheet v1.8, 1.3 and the work range', url: 'https://onrobot.com/storage/datasheets/rg2/datasheet_rg2_v1.8_en.pdf' },
        left: 'Open, without rubber tips. Closing, the tips come up to 39 mm further out. The Quick Changer on the flange is left out, for the datasheet does not give its height, and so are the joints beside the top of each finger.' }) }),
  ]),
  [GRIPPER_KIND.SUCTION]: Object.freeze([15, 30, 40].map(d => row({
    id: `onrobot-vg10-${d}`, label: `OnRobot VG10 ⌀${d}`, facts: { cupDiameter: d },
    note: `One cup, external diameter ${d} mm.`, missing: null, source: VG10,
  }))),
})

/** The keys a device's row decides: one it does not state is taken off, not kept from the last device. */
const DECIDED_KEYS = Object.freeze({
  camera: Object.freeze(['fovHalfAngles', 'fovHalfAngle', 'resolution', 'depthRange']),
  [GRIPPER_KIND.PARALLEL_JAW]: Object.freeze(['maxOpening', 'minOpening']),
  [GRIPPER_KIND.SUCTION]: Object.freeze(['cupDiameter']),
})

/**
 * @param {string} kind  a `GRIPPER_KIND` value
 */
export function handDevicePresetsFor(kind) {
  const presets = HAND_DEVICE_PRESETS_BY_KIND[kind]
  if (!presets) throw new Error(`DevicePresets: undeclared hand kind "${kind}" — add a row to HAND_DEVICE_PRESETS_BY_KIND`)
  return presets
}

/**
 * The declaration with this device's values. What the device does not decide
 * (finger clearance, the hand's shape) stays as it was.
 *
 * @param {'camera'|string} subject  'camera', or the hand's `GRIPPER_KIND`
 * @param {object} declaration
 * @param {{facts: object}} preset
 */
export function withDevice(subject, declaration, preset) {
  const next = { ...declaration }
  for (const key of DECIDED_KEYS[subject]) delete next[key]
  return { ...next, ...JSON.parse(JSON.stringify(preset.facts)) }
}

/**
 * The device whose values the declaration holds now, or null — derived, so an
 * edited field is no longer that device.
 * @param {'camera'|string} subject
 * @param {object} declaration
 * @param {ReadonlyArray<object>} presets
 */
export function matchingDevice(subject, declaration, presets) {
  const same = (a, b) => a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object'
    && Object.keys({ ...a, ...b }).every(k => a[k] === b[k]))
  return presets.find(p => DECIDED_KEYS[subject].every(k => same(declaration?.[k], p.facts[k]))) ?? null
}
