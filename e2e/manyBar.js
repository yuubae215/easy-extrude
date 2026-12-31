/** Press an answer of the bar that tries values together: on a phone its group is opened first (`AnswerGroups`). */
export async function tapAnswer(page, ref) {
  const answer = page.locator(`[data-many-answer="${ref}"]`)
  if (await answer.count() === 0) await page.locator(`[data-answer-group][data-holds~="${ref}"]`).tap()
  await answer.tap()
}

/** Back from the reasons to the answers of the group, and that closed too: the proposal has the place for words again. */
export async function closeAnswers(page) {
  const back = page.locator('[data-why-close]')
  if (await back.count()) await back.tap()
  const open = page.locator('[data-answer-group][aria-expanded="true"]')
  if (await open.count()) await open.tap()
}

/** `pass`, `fail` or `blocked`, whether its group is open or not. */
export const statusOf = (ref) => `const b = s.context.valueBar; return [...b.requirements, ...b.checks].find(r => r.ref === '${ref}')?.status`
