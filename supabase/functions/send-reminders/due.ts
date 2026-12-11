// Which reminders should go out now. No database or network access, so it can be run on its own.
import { expand, type Recurrence } from '../../../src/lib/recurrence.ts'
import { inTz } from '../../../src/lib/tz.ts'

export const MAX_REMINDER_MINUTES = 60

export type EventRow = {
  id: string
  user_id: string
  title: string
  notes: string | null
  starts_at: string
  ends_at: string
  all_day: boolean
  cancelled: boolean
  reminder_minutes: number | null
  recurrence: Recurrence | null
  series_id: string | null
  original_start: string | null
}

export type Reminder = { eventId: string; userId: string; title: string; notes: string | null; start: Date; end: Date }

// A reminder is due from `reminder_minutes` before the start until the start itself, so a late run
// still sends it
function isDue(e: EventRow, start: Date, now: Date) {
  if (e.cancelled || e.all_day || e.reminder_minutes == null) return false
  return start > now && start.getTime() - e.reminder_minutes * 60_000 <= now.getTime()
}

const toReminder = (e: EventRow, eventId: string, start: Date, end: Date): Reminder =>
  ({ eventId, userId: e.user_id, title: e.title, notes: e.notes, start, end })

// rows:     plain events and exceptions that start soon, plus series masters with a reminder
// replaced: every exception of those masters, so their generated occurrences are skipped
export function dueReminders(
  rows: EventRow[],
  replaced: Pick<EventRow, 'series_id' | 'original_start'>[],
  timeZoneOf: (userId: string) => string,
  now: Date,
): Reminder[] {
  const skip = new Set(replaced.map((r) => `${r.series_id}@${new Date(r.original_start!).getTime()}`))
  const horizon = new Date(now.getTime() + MAX_REMINDER_MINUTES * 60_000 + 1)
  const out: Reminder[] = []
  for (const e of rows) {
    if (e.recurrence && !e.series_id) {
      const zone = timeZoneOf(e.user_id)
      const list = expand(inTz(e.starts_at, zone), inTz(e.ends_at, zone), e.recurrence, zone, now, horizon)
      for (const o of list) {
        if (skip.has(`${e.id}@${o.start.getTime()}`) || !isDue(e, o.start, now)) continue
        out.push(toReminder(e, e.id, o.start, o.end))
      }
    } else {
      const start = new Date(e.starts_at)
      if (isDue(e, start, now)) out.push(toReminder(e, e.series_id ?? e.id, start, new Date(e.ends_at)))
    }
  }
  return out
}
