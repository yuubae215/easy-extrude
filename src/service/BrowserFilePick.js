/**
 * BrowserFilePick — the one place the app asks the browser to let somebody choose
 * a file.
 *
 * Side-effectful (DOM); call it from a press only, or the browser opens nothing.
 *
 * The `<input>` is never put in the page, so while the picker is open nothing but
 * this module refers to it. It is held here until a file is chosen or the picker is
 * closed: without that the browser may collect it in between, and the choice has
 * nowhere to arrive. `src/service/BrowserFilePick.test.js` asks both that it is held
 * and that no other module makes a file input.
 */

/** The input of the picker that is open. @type {HTMLInputElement | null} */
let open = null

/**
 * @param {string | null} accept  the kinds of file to offer, or null for any
 * @param {(file: File) => void} onFile  called once, when a file is chosen
 */
export function pickFile(accept, onFile) {
  const input = document.createElement('input')
  input.type = 'file'
  if (accept) input.accept = accept
  const letGo = () => { if (open === input) open = null }
  input.addEventListener('change', () => {
    letGo()
    const file = input.files?.[0]
    if (file) onFile(file)
  })
  input.addEventListener('cancel', letGo)
  open = input
  input.click()
}
