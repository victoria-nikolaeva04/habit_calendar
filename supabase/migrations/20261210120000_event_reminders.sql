-- Email reminders for events. null = no reminder, otherwise how many minutes before the start.
alter table public.events
  add column reminder_minutes int
    check (reminder_minutes in (15, 30, 60));

-- "Which events want a reminder soon?"
create index events_reminder_idx on public.events (starts_at)
  where reminder_minutes is not null;

-- One row per reminder already sent, so the job never sends it twice. event_id is the event, or the
-- series master for a repeating event. A moved event has a new start, so it is reminded again.
create table public.sent_reminders (
  event_id uuid not null references public.events (id) on delete cascade,
  occurrence_start timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (event_id, occurrence_start)
);

-- No policies: only the send-reminders function (service role) uses this table.
alter table public.sent_reminders enable row level security;
grant select, insert, delete on public.sent_reminders to service_role;
grant select on public.events, public.profiles to service_role;

-- Same as before, plus reminder_minutes
create or replace function public.split_series(
  p_series uuid,
  p_split_at timestamptz,
  p_old_rule jsonb,
  p_old_ends_at timestamptz,
  p_new jsonb,
  p_drop_exceptions boolean
) returns uuid
language plpgsql security invoker
as $$
declare
  v_new uuid;
begin
  if p_new is not null then
    insert into public.events (title, notes, starts_at, ends_at, all_day, color, reminder_minutes, recurrence, recurrence_ends_at)
    select n.title, n.notes, n.starts_at, n.ends_at, n.all_day, n.color, n.reminder_minutes, n.recurrence, n.recurrence_ends_at
    from jsonb_populate_record(null::public.events, p_new) as n
    returning id into v_new;
  end if;

  if p_new is null or p_drop_exceptions then
    delete from public.events where series_id = p_series and original_start >= p_split_at;
  else
    update public.events e
    set series_id = v_new, title = n.title, notes = n.notes, color = n.color, all_day = n.all_day,
        reminder_minutes = n.reminder_minutes
    from jsonb_populate_record(null::public.events, p_new) as n
    where e.series_id = p_series and e.original_start >= p_split_at;
  end if;

  if p_old_rule is null then
    delete from public.events where id = p_series and series_id is null;
  else
    update public.events
    set recurrence = p_old_rule, recurrence_ends_at = p_old_ends_at
    where id = p_series and series_id is null;
  end if;

  return v_new;
end
$$;

-- Call the send-reminders function every minute. The URL and shared secret come from Vault (see README);
-- until both are there, the job does nothing.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('send-event-reminders', '* * * * *', $job$
  select net.http_post(
    url := u.decrypted_secret || '/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from vault.decrypted_secrets u, vault.decrypted_secrets s
  where u.name = 'project_url' and s.name = 'reminder_cron_secret'
$job$);
