// The reminder email. Also used by scripts/send-test-email.mjs.
type Details = { title: string; notes: string | null; start: Date; end: Date; timeZone: string; timeFormat: string }

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function reminderEmail({ title, notes, start, end, timeZone, timeFormat }: Details) {
  const time: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', hour12: timeFormat !== '24h', timeZone }
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone })
  const clock = new Intl.DateTimeFormat('en-US', time)
  const when = `${day.format(start)}, ${clock.format(start)} – ${
    day.format(start) === day.format(end) ? '' : `${day.format(end)}, `}${clock.format(end)} (${timeZone})`
  return {
    subject: `Reminder: ${title} at ${clock.format(start)}`,
    text: [title, when, notes].filter(Boolean).join('\n\n'),
    html: `<h2>${escapeHtml(title)}</h2><p>${escapeHtml(when)}</p>${
      notes ? `<p style="white-space:pre-wrap">${escapeHtml(notes)}</p>` : ''}`,
  }
}
