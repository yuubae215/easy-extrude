/**
 * The app's name and the line under it, as people read them. The page title, the README's
 * heading and the film's title cards are copies; `AppPurpose.test.js` checks the first two.
 *
 * The repository, the address, `window.__easyExtrude` and the creator written in exported files
 * keep the old name, `easy-extrude`: links and files that already exist point at it.
 */
export const APP_NAME = 'Tutti Cell'
export const APP_TAGLINE = 'Robot, gripper and camera, settled together.'

/**
 * What the tool is for, in one sentence — shown at the top of the Home screen
 * (S-19) before how to start (#479: first-time users could not tell what the app
 * was for; the README and the screen told different stories).
 *
 * The README's "What it's for" opens with the same sentence. This constant is the source; the
 * README is a copy that `AppPurpose.test.js` checks against it, so editing one
 * place without the other fails the build instead of drifting (§1.1 / #19).
 */
export const APP_PURPOSE =
  'Lay out a robot work cell in 3D, check what the robot can reach, the gripper can hold and the camera can see, and decide the values together until every requirement passes.'
