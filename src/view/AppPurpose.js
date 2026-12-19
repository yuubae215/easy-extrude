/**
 * What the tool is for, in one sentence — shown at the top of the Home screen
 * (S-19) before how to start (#479: first-time users could not tell what the app
 * was for; the README and the screen told different stories).
 *
 * The README opens with the same sentence. This constant is the source; the
 * README is a copy that `AppPurpose.test.js` checks against it, so editing one
 * place without the other fails the build instead of drifting (§1.1 / #19).
 */
export const APP_PURPOSE =
  'Lay out a robot work cell in 3D, write down what it must satisfy, and check the layout against it.'
