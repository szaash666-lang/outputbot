// Pure browser-compatible ESM for structured long-horizon context compaction,
// idempotent revision deduplication, and pinned progress milestones.
import { describe } from './actions.mjs'
import { containsSecretOrSensitive } from './workflows.mjs'

export const RECENT_HISTORY_LIMIT = 12
export const MAX_SUMMARY_ITEMS = 36
export const MAX_COMPACTED_MILESTONES = 16
export const MAX_MILESTONE_NOTE_LEN = 180

const CONTROL_CHAR_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029]/g

function cleanText(value, maxLen = MAX_MILESTONE_NOTE_LEN) {
  if (typeof value !== 'string') return ''
  return value.replace(CONTROL_CHAR_RE, '').replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

function normalizeMilestoneKey(note) {
  return note.toLowerCase()
}

function sanitizeMilestoneEntry(entry, { maxNoteLen = MAX_MILESTONE_NOTE_LEN } = {}) {
  if (typeof entry === 'string') {
    const note = cleanText(entry, maxNoteLen)
    if (!note || containsSecretOrSensitive(note)) return null
    return { step: null, action: '', note }
  }
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  const note = cleanText(entry.note, maxNoteLen)
  if (!note || containsSecretOrSensitive(note)) return null
  const actionText = cleanText(
    typeof entry.action === 'string' ? entry.action : entry.name ? describe(entry) : '',
    80,
  )
  const safeAction = actionText && !containsSecretOrSensitive(actionText) ? actionText : ''
  const step = Number.isInteger(entry.step) && entry.step > 0 ? entry.step : null
  return { step, action: safeAction, note }
}

function formatMilestone(item) {
  const prefix = item.step != null ? `#${item.step} ` : ''
  return item.action ? `${prefix}${item.action} [${item.note}]` : `${prefix}${item.note}`
}

// Keep exact revision precedence order while deduplicating repeated identical
// revisions (retaining the latest occurrence so precedence semantics never shift).
export function normalizeRevisions(revisions) {
  const cleaned = revisions.map((item) => item.trim()).filter(Boolean)
  return [...new Set(cleaned.reverse())].reverse()
}

// Extract and merge sanitized progress milestones from evicted history steps.
// Idempotent across repeated compactions: identical notes appear at most once,
// and when over maxMilestones, keeps the earliest anchor plus the most recent ones.
export function compactHistoryMilestones({
  history = [],
  priorMilestones = [],
  keepRecent = 0,
  stepOffset = 0,
  maxMilestones = MAX_COMPACTED_MILESTONES,
  maxNoteLen = MAX_MILESTONE_NOTE_LEN,
} = {}) {
  const list = Array.isArray(history) ? history : []
  const evictCount = keepRecent > 0 ? Math.max(0, list.length - keepRecent) : list.length
  const evicted = list.slice(0, evictCount)

  const candidates = []
  if (Array.isArray(priorMilestones)) {
    for (const prev of priorMilestones) {
      const clean = sanitizeMilestoneEntry(prev, { maxNoteLen })
      if (clean) candidates.push(clean)
    }
  }

  for (let i = 0; i < evicted.length; i++) {
    const item = evicted[i]
    if (!item || typeof item.note !== 'string' || !item.note.trim()) continue
    // describe(type) includes the entire input, even when the planner saw a redacted label.
    const action = item.name === 'type' ? '' : describe(item)
    const clean = sanitizeMilestoneEntry(
      { step: stepOffset + i + 1, action, note: item.note },
      { maxNoteLen },
    )
    if (clean) candidates.push(clean)
  }

  if (!candidates.length) return []

  // Deduplicate by normalized note, keeping the earliest record for stability.
  const seen = new Set()
  const unique = []
  for (const item of candidates) {
    const key = normalizeMilestoneKey(item.note)
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(item)
  }

  const cap = Number.isInteger(maxMilestones) && maxMilestones > 0 ? maxMilestones : MAX_COMPACTED_MILESTONES
  if (unique.length <= cap) return unique
  if (cap === 1) return [unique.at(-1)]
  // Pin the earliest anchor milestone and retain the newest (cap - 1) milestones.
  return [unique[0], ...unique.slice(-(cap - 1))]
}

// Build the planner history payload. Preserves completedActions and earlierActionsSummary
// backward-compatibility while surfacing compactedMilestones when evicted steps or
// prior mid-task revisions carried progress notes.
export function buildCompactedHistoryPayload(
  history,
  {
    milestones = [],
    stepOffset = 0,
    recentLimit = RECENT_HISTORY_LIMIT,
    summaryLimit = MAX_SUMMARY_ITEMS,
    maxMilestones = MAX_COMPACTED_MILESTONES,
  } = {},
) {
  const list = Array.isArray(history) ? history : []
  const omittedCount = Math.max(0, list.length - recentLimit - summaryLimit)

  const merged = compactHistoryMilestones({
    history: list.slice(0, omittedCount),
    priorMilestones: milestones,
    keepRecent: 0,
    stepOffset,
    maxMilestones,
  })

  // Avoid duplicating notes that are already present in the visible window.
  const visibleWindow = list.slice(omittedCount)
  const visibleNotes = new Set()
  for (const item of visibleWindow) {
    const note = cleanText(item?.note)
    if (note) visibleNotes.add(normalizeMilestoneKey(note))
  }
  const compactedMilestones = merged
    .filter((item) => !visibleNotes.has(normalizeMilestoneKey(item.note)))
    .map(formatMilestone)

  if (list.length <= recentLimit) {
    return {
      ...(compactedMilestones.length ? { compactedMilestones } : {}),
      completedActions: list,
    }
  }

  const earlier = list.slice(0, -recentLimit)
  const kept = earlier.slice(-summaryLimit)
  const offset = earlier.length - kept.length
  const earlierActionsSummary = [
    ...(offset > 0 ? [`(${offset} earlier steps omitted)`] : []),
    ...kept.map((item, i) => `${offset + i + 1}. ${describe(item)}${item.note ? ' [' + item.note + ']' : ''}`),
  ]

  return {
    ...(compactedMilestones.length ? { compactedMilestones } : {}),
    earlierActionsSummary,
    completedActions: list.slice(-recentLimit),
    totalCompletedActions: list.length,
  }
}
