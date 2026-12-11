// Sends one sample event reminder through Resend, using the same template as the real reminders.
// Usage: node --experimental-strip-types --env-file=.env.local scripts/send-test-email.mjs you@example.com
import { Resend } from 'resend'
import { reminderEmail } from '../supabase/functions/send-reminders/email.ts'

const to = process.argv[2]
const apiKey = process.env.RESEND_API_KEY

if (!apiKey) {
  console.error('RESEND_API_KEY is missing. Run with --env-file=.env.local')
  process.exit(1)
}
if (!to) {
  console.error('Pass the recipient address as the first argument.')
  process.exit(1)
}

const resend = new Resend(apiKey)
const start = new Date(Date.now() + 30 * 60_000)

const { data, error } = await resend.emails.send({
  // Resend's shared test sender: delivers only to your Resend account's own address.
  from: 'Habit Calendar <onboarding@resend.dev>',
  to,
  ...reminderEmail({
    title: 'Test event',
    notes: 'This is a sample reminder from Habit Calendar.',
    start,
    end: new Date(start.getTime() + 60 * 60_000),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    timeFormat: '12h',
  }),
})

if (error) {
  console.error('Send failed:', error.name, error.message)
  process.exit(1)
}

console.log('Sent. Email id:', data.id)
