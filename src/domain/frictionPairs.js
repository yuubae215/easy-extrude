/**
 * frictionPairs — what the friction of two materials usually is, from published tables (ADR-237).
 *
 * A place to start, never a measurement: with oil, dust, wear and roughness the same two materials differ by a factor of
 * two and more, and the tables differ among themselves. So each row is a range as its source gives it, and what is put into
 * a document is the LOWEST of it (`frictionOf`): a grip that is worked out with too little friction holds, one with too
 * much drops the part. The number stays provisional until somebody measures it.
 *
 * What stands on these numbers is static friction. Makers of grippers say much less for metal on metal than the
 * textbooks do for clean, dry metal; both are here, by their name.
 *
 * Pure.
 *
 * @module domain/frictionPairs
 */

const SMC = Object.freeze({ name: 'SMC, gripper selection', url: 'https://ca01.smcworld.com/catalog/BEST-5-8-en/309-365-e-leh-en/spdfdata/309-365-e-leh-en_21sp.htm' })
const TOOLBOX = Object.freeze({ name: 'Engineering ToolBox', url: 'https://engineeringtoolbox.com/friction-coefficients-d_778.html' })
const EDGE = Object.freeze({ name: 'Engineers Edge', url: 'https://engineersedge.com/coeffients_of_friction.htm' })
const SCHMALZ = Object.freeze({ name: 'Schmalz, suction cups', url: 'https://www.schmalz.com/en/vacuum-knowledge/the-vacuum-system-and-its-components/system-design-calculation-example/theoretical-holding-force-of-a-suction-cup' })

/** Where the two meet: what a table row is good for. */
export const PAIR_AT = Object.freeze({ GRIP: 'Finger on the part, as makers of grippers say', CUP: 'Suction cup on the part', CLEAN: 'Clean and dry', OILY: 'Greased or oily' })

/**
 * @typedef {{id: string, at: string, words: string, from: number, to: number|null, source: {name: string, url: string}}} FrictionPair
 *   `from` / `to`: the range of the source; the same twice = it gives one number, `to` null = it says "or more"
 */
/** @type {readonly FrictionPair[]} */
export const FRICTION_PAIRS = Object.freeze([
  ['grip-metal-metal',      PAIR_AT.GRIP,  'metal finger, metal part',         0.1,  0.2,  SMC],
  ['grip-rubber-any',       PAIR_AT.GRIP,  'rubber or resin finger',           0.2,  null, SMC],
  ['cup-dry',               PAIR_AT.CUP,   'metal, glass, wood or stone, dry',  0.5,  0.5,  SCHMALZ],
  ['cup-wet',               PAIR_AT.CUP,   'wet part',                         0.2,  0.3,  SCHMALZ],
  ['cup-oily',              PAIR_AT.CUP,   'oily part',                        0.1,  0.3,  SCHMALZ],
  ['steel-steel',           PAIR_AT.CLEAN, 'steel on steel',                   0.5,  0.8,  TOOLBOX],
  ['aluminium-steel',       PAIR_AT.CLEAN, 'aluminium on steel',               0.61, 0.61, TOOLBOX],
  ['brass-steel',           PAIR_AT.CLEAN, 'brass on steel',                   0.51, 0.51, TOOLBOX],
  ['copper-steel',          PAIR_AT.CLEAN, 'copper on steel',                  0.53, 0.53, TOOLBOX],
  ['castiron-steel',        PAIR_AT.CLEAN, 'cast iron on steel',               0.4,  0.4,  TOOLBOX],
  ['glass-metal',           PAIR_AT.CLEAN, 'glass on metal',                   0.5,  0.7,  TOOLBOX],
  ['nylon-steel',           PAIR_AT.CLEAN, 'nylon on steel',                   0.4,  0.4,  TOOLBOX],
  ['acrylic-steel',         PAIR_AT.CLEAN, 'acrylic on steel',                 0.4,  0.5,  TOOLBOX],
  ['polystyrene-steel',     PAIR_AT.CLEAN, 'polystyrene on steel',             0.3,  0.35, TOOLBOX],
  ['polyethylene-steel',    PAIR_AT.CLEAN, 'polyethylene on steel',            0.2,  0.2,  TOOLBOX],
  ['ptfe-steel',            PAIR_AT.CLEAN, 'PTFE on steel',                    0.05, 0.2,  TOOLBOX],
  ['rubber-stainless',      PAIR_AT.CLEAN, 'rubber (60 A) on stainless steel', 0.64, 0.64, EDGE],
  ['rubber-cardboard',      PAIR_AT.CLEAN, 'rubber on cardboard',              0.5,  0.8,  TOOLBOX],
  ['steel-steel-greased',   PAIR_AT.OILY,  'steel on steel',                   0.16, 0.16, TOOLBOX],
  ['brass-steel-greased',   PAIR_AT.OILY,  'brass on steel',                   0.19, 0.19, TOOLBOX],
  ['castiron-steel-greased', PAIR_AT.OILY, 'cast iron on steel',               0.21, 0.21, TOOLBOX],
  ['glass-metal-greased',   PAIR_AT.OILY,  'glass on metal',                   0.2,  0.3,  TOOLBOX],
].map(([id, at, words, from, to, source]) => Object.freeze(/** @type {FrictionPair} */ ({ id, at, words, from, to, source }))))

export const pairById = (/** @type {string|null|undefined} */ id) => FRICTION_PAIRS.find(p => p.id === id) ?? null
/** What is put in for a pair: the lowest its source gives. @param {FrictionPair} pair */
export const frictionOf = (pair) => pair.from

/** The friction of two faces, from the slope at which the one begins to slide on the other: its tangent. @param {number} degrees @returns {number|null}  to 0.001; null = no slope that says anything */
export const frictionFromSlope = (degrees) => (Number.isFinite(degrees) && degrees > 0 && degrees < 80 ? Math.round(Math.tan(degrees * Math.PI / 180) * 1000) / 1000 : null)
