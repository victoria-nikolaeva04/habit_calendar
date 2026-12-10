// Sends one test email through Resend.
// Usage: node --env-file=.env.local scripts/send-test-email.mjs you@example.com
import { Resend } from 'resend'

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

const { data, error } = await resend.emails.send({
  // Resend's shared test sender: delivers only to your Resend account's own address.
  from: 'Habit Calendar <onboarding@resend.dev>',
  to,
  subject: 'Habit Calendar test email',
  html: '<h1>It works</h1><p>Your Resend API key is set up for Habit Calendar.</p>',
  text: 'It works. Your Resend API key is set up for Habit Calendar.',
})

if (error) {
  console.error('Send failed:', error.name, error.message)
  process.exit(1)
}

console.log('Sent. Email id:', data.id)
