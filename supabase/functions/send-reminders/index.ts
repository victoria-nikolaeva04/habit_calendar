// Emails the reminders that are due. Called every minute by the send-event-reminders cron job.
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { dueReminders, MAX_REMINDER_MINUTES, type EventRow } from './due.ts'
import { reminderEmail } from './email.ts'

const env = (name: string) => {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const PAGE = 1000 // the API returns at most this many rows at once

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the query builder type is very deep
async function all<T>(query: () => any): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query().order('id').range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...data)
    if (data.length < PAGE) return out
  }
}

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return new Response('Unauthorized', { status: 401 })

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
  const resend = new Resend(env('RESEND_API_KEY'))
  const from = Deno.env.get('REMINDER_FROM') ?? 'Habit Calendar <onboarding@resend.dev>'

  const now = new Date()
  const horizon = new Date(now.getTime() + MAX_REMINDER_MINUTES * 60_000)

  // Plain events and changed occurrences that start soon
  const soon = await all<EventRow>(() => db.from('events').select('*')
    .not('reminder_minutes', 'is', null).is('recurrence', null).eq('cancelled', false)
    .gt('starts_at', now.toISOString()).lte('starts_at', horizon.toISOString()))
  // Repeating events that could have an occurrence coming up
  const masters = await all<EventRow>(() => db.from('events').select('*')
    .not('reminder_minutes', 'is', null).not('recurrence', 'is', null)
    .lte('starts_at', horizon.toISOString())
    .or(`recurrence_ends_at.is.null,recurrence_ends_at.gt.${now.toISOString()}`))
  const replaced: EventRow[] = []
  for (let i = 0; i < masters.length; i += 100) {
    const ids = masters.slice(i, i + 100).map((m) => m.id)
    replaced.push(...await all<EventRow>(() => db.from('events').select('*').in('series_id', ids)))
  }

  const rows = [...soon, ...masters]
  const userIds = [...new Set(rows.map((r) => r.user_id))]
  const profiles = new Map<string, { timezone: string; time_format: string }>()
  for (let i = 0; i < userIds.length; i += 100) {
    const { data, error } = await db.from('profiles').select('id, timezone, time_format')
      .in('id', userIds.slice(i, i + 100))
    if (error) throw error
    for (const p of data) profiles.set(p.id, p)
  }
  // The app saves the zone from a list, but fall back to UTC rather than fail on a bad value
  const timeZoneOf = (userId: string) => {
    const zone = profiles.get(userId)?.timezone ?? 'UTC'
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone })
      return zone
    } catch {
      return 'UTC'
    }
  }

  let sent = 0
  let failed = 0
  for (const r of dueReminders(rows, replaced, timeZoneOf, now)) {
    const key = { event_id: r.eventId, occurrence_start: r.start.toISOString() }
    // Claim it first: if the row already exists, this reminder was handled
    const { error: claimError } = await db.from('sent_reminders').insert(key)
    if (claimError) {
      if (claimError.code !== '23505') { console.error(claimError.message); failed++ }
      continue
    }
    try {
      const { data: user, error: userError } = await db.auth.admin.getUserById(r.userId)
      if (userError) throw userError
      if (!user.user.email) continue
      const { error } = await resend.emails.send({
        from,
        to: user.user.email,
        ...reminderEmail({
          ...r, timeZone: timeZoneOf(r.userId), timeFormat: profiles.get(r.userId)?.time_format ?? '12h',
        }),
      })
      if (error) throw new Error(error.message)
      sent++
    } catch (err) {
      failed++
      console.error(`Reminder for event ${r.eventId} failed: ${(err as Error).message}`)
      await db.from('sent_reminders').delete().match(key) // try again on the next run
    }
  }

  return Response.json({ sent, failed })
})
