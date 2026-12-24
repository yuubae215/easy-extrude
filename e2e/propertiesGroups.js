/**
 * Start with every Properties group open, as someone who opened them before finds
 * them. Relations and Declarations are folded by default (ADR-192 / ADR-203), so a
 * lane that is about what is inside them asks for this before the page loads.
 */
export async function openPropertiesGroups(page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('ee_properties_groups', JSON.stringify({ shape: true, checks: true, relations: true, declarations: true }))
    } catch { /* storage denied */ }
  })
}
