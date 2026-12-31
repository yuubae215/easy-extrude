/**
 * BootFailure — how the boot ended, and what the screen says when the editor
 * could not open (Issue #482, screen S-22, STATE_TRANSITIONS §起動の結末).
 *
 * The outcome is decided once, by the boot gate in `src/main.js`, and never
 * changes afterwards (a reload is the only exit). Two of the three outcomes are
 * failures, and they must not be told apart by guessing:
 *
 *   - NO_3D        the browser refused a WebGL 2 context → the user's
 *                  environment; say what to change.
 *   - EDITOR_ERROR the boot threw while 3D IS available → our bug; say so,
 *                  never blame the browser, and still say *something* (#11).
 *
 * Copy is for the person at the screen (#481): no exception text, no internal
 * names. The only technical word is "WebGL 2", offered as a search term.
 */
import { APP_NAME } from './AppPurpose.js'

export const BOOT_OUTCOME = Object.freeze({
  STARTED:      'started',
  NO_3D:        'no-3d',
  EDITOR_ERROR: 'editor-error',
})

export const ISSUES_URL = 'https://github.com/yuubae215/easy-extrude/issues'

/**
 * The words on the notice for a failed boot.
 *
 * @param {string} outcome a failing `BOOT_OUTCOME`
 * @param {{ touch: boolean }} device touch = no fine pointer (phone / tablet):
 *   the desktop "graphics acceleration" setting does not exist there.
 * @returns {{ title: string, body: string, actions: string[], footnote: string|null, reportUrl: string|null }}
 * @throws {Error} for STARTED (nothing to say) or an undeclared outcome — a new
 *   outcome must bring its own copy, not fall into another's (PHILOSOPHY #31).
 */
export function bootFailureCopy(outcome, { touch }) {
  switch (outcome) {
    case BOOT_OUTCOME.NO_3D:
      return {
        title: 'This browser can’t show 3D right now',
        body: `${APP_NAME} draws its workspace in 3D, and this browser or device did not allow it, `
            + 'so the editor could not open. Nothing was changed or lost.',
        actions: touch
          ? [
              'Update your browser and your device’s system software, then open this page again.',
              'Open this page in another browser, such as Chrome, Safari or Firefox.',
              'If you can, open it on a computer instead.',
            ]
          : [
              'Turn on hardware acceleration in your browser settings (in Chrome or Edge: '
                + 'Settings › System › “Use graphics acceleration when available”), then restart the browser.',
              'Open this page in another browser, such as an up-to-date Chrome, Edge, Firefox or Safari.',
              'On a work computer or a virtual machine, 3D graphics may be turned off for you — '
                + 'ask whoever manages the computer.',
            ],
        footnote: 'Technical name for what is missing: WebGL 2.',
        reportUrl: null,
      }
    case BOOT_OUTCOME.EDITOR_ERROR:
      return {
        title: 'The editor couldn’t open',
        body: `Something went wrong while ${APP_NAME} was starting. This is a problem in the app, `
            + 'not in your browser. Nothing was changed or lost.',
        actions: [
          'Reload the page.',
          'If it happens again, please report it — say what you opened and which browser you use.',
        ],
        footnote: null,
        reportUrl: ISSUES_URL,
      }
    default:
      throw new Error(`[BootFailure] no notice for boot outcome "${outcome}" — declare its copy here`)
  }
}
