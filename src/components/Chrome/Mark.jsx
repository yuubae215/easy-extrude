/**
 * Mark — a small drawn sign beside a word: warning, trash, key, lock…
 *
 * Drawn, never typed. A character with the Unicode Emoji property is drawn by
 * the device: the same trash can came out grey on one phone and coloured on
 * another, and took no colour from the row it stood in (Issue #480, asked for by
 * the user on 2026-12-25). `src/EmojiCensus.test.js` keeps them out of `src/`.
 *
 * One line weight, `currentColor`, and the size of the text it stands in (`1em`),
 * so the place that uses a mark owns its colour and size and nothing else.
 */

/** Each mark's strokes, on a 16 × 16 grid. */
const MARK = Object.freeze({
  trash:    ['M2.5 4.5h11', 'M6 4.5V2.8h4v1.7', 'M4 4.5l.6 8.7h6.8l.6-8.7', 'M6.8 7v3.8', 'M9.2 7v3.8'],
  key:      ['M8 5.5a3 3 0 1 1-6 0a3 3 0 1 1 6 0', 'M7.2 7.6l6.3 6', 'M10.6 10.9l1.8-1.9', 'M12.6 12.7l1.2-1.3'],
  lock:     ['M3.5 7h9v6.5h-9z', 'M5.3 7V5a2.7 2.7 0 0 1 5.4 0v2'],
  unlock:   ['M3.5 7h9v6.5h-9z', 'M5.3 7V5a2.7 2.7 0 0 1 5.2-1'],
  camera:   ['M1.8 4.8h3L6 3h4l1.2 1.8h3v8H1.8z', 'M10.4 8.6a2.4 2.4 0 1 1-4.8 0a2.4 2.4 0 1 1 4.8 0'],
  warning:  ['M8 2.2l6.3 11.3H1.7z', 'M8 6.4v3.3', 'M8 11.6v.1'],
  blocked:  ['M14 8a6 6 0 1 1-12 0a6 6 0 1 1 12 0', 'M3.8 3.8l8.4 8.4'],
  pencil:   ['M2.5 13.5l.8-3.2 7.6-7.6 2.4 2.4-7.6 7.6z', 'M9.3 4.3l2.4 2.4'],
  waiting:  ['M4 2.2h8', 'M4 13.8h8', 'M5 2.2v2.3L8 8l-3 3.5v2.3', 'M11 2.2v2.3L8 8l3 3.5v2.3'],
  smile:    ['M14 8a6 6 0 1 1-12 0a6 6 0 1 1 12 0', 'M5.4 9.4a3 3 0 0 0 5.2 0', 'M6 6.2v.1', 'M10 6.2v.1'],
  frown:    ['M14 8a6 6 0 1 1-12 0a6 6 0 1 1 12 0', 'M5.4 11a3 3 0 0 1 5.2 0', 'M6 6.2v.1', 'M10 6.2v.1'],
  circle:   ['M13 8a5 5 0 1 1-10 0a5 5 0 1 1 10 0'],
  unsure:   ['M5.6 5.8a2.4 2.4 0 1 1 3.6 2.1c-.8.5-1.2.9-1.2 1.9', 'M8 12.4v.1'],
  play:     ['M4.5 2.8l8 5.2-8 5.2z'],
  pause:    ['M5.5 3v10', 'M10.5 3v10'],
  stepBack: ['M11.5 3l-6.5 5 6.5 5z', 'M3.5 3v10'],
  stepOn:   ['M4.5 3l6.5 5-6.5 5z', 'M12.5 3v10'],
})

/**
 * @param {object} props
 * @param {keyof typeof MARK} props.name
 * @param {string} [props.label]  what it says to a screen reader, where no word beside it does
 */
export function Mark({ name, label }) {
  const paths = MARK[name]
  if (!paths) throw new Error(`[Mark] undeclared mark "${name}" — add it to MARK.`)
  return (
    <svg width="1.15em" height="1.15em" viewBox="0 0 16 16" fill="none" stroke="currentColor"
         strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" data-mark={name}
         style={{ display: 'inline-block', verticalAlign: '-0.2em', flexShrink: 0 }}
         {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {paths.map(d => <path key={d} d={d} />)}
    </svg>
  )
}
