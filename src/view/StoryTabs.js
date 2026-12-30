/**
 * StoryTabs — the tabs of the guided story, under the names the real screen gives the same
 * things (#611). The labels are read from where the real screen declares them, so a tab
 * renamed there is renamed here.
 */
import { FLOOR_TAB, FLOOR_TABS } from './FloorTabs.js'
import { PROPERTIES_GROUP, PROPERTIES_GROUPS } from './PropertiesGroups.js'

const labelIn = (table, id) => {
  const row = table.find(t => t.id === id)
  if (!row) throw new Error(`StoryTabs: "${id}" is not on the real screen`)
  return row.label
}

export const STORY_TABS = Object.freeze([
  { id: 'facts',         label: labelIn(FLOOR_TABS, FLOOR_TAB.TREE) },
  { id: 'openQuestions', label: labelIn(FLOOR_TABS, FLOOR_TAB.QUESTIONS) },
  { id: 'decisions',     label: labelIn(FLOOR_TABS, FLOOR_TAB.AGENDA) },
  { id: 'trace',         label: labelIn(FLOOR_TABS, FLOOR_TAB.WHY) },
  { id: 'acceptance',    label: labelIn(PROPERTIES_GROUPS, PROPERTIES_GROUP.CHECKS) },
])
