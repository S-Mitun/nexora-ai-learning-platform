-- 16R follow-up: shorter notifications and a GitHub-style contribution calendar.

-- 1) Contribution calendar: events per day (India time) between two dates, the share of each activity group,
--    and every year that has activity. Runs as the caller, so RLS keeps it to their own events.
create or replace function public.activity_calendar(p_context_id uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with ev as (
    select (e.occurred_at at time zone 'Asia/Kolkata')::date as day, split_part(e.event_type, '.', 1) as grp
    from public.learning_events e
    where e.context_id = p_context_id
  )
  select jsonb_build_object(
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'events', n) order by day)
      from (select day, count(*) as n from ev where day between p_from and p_to group by day) d), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('group', grp, 'events', n) order by n desc)
      from (select grp, count(*) as n from ev where day between p_from and p_to group by grp) g), '[]'::jsonb),
    'years', coalesce((
      select jsonb_agg(y order by y desc) from (select distinct extract(year from day)::int as y from ev) yy), '[]'::jsonb)
  );
$$;
revoke all on function public.activity_calendar(uuid, date, date) from public, anon;
grant execute on function public.activity_calendar(uuid, date, date) to authenticated;

-- 2) Daily revision reminder: a two-word title and the count (the app shows "3 cards due").
create or replace function private.revision_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sent integer;
begin
  with picked as (
    select s.user_id, count(c.id) as cards, coalesce(p.ui_language, 'en') as lang
    from public.revision_settings s
    join public.revision_cards c on c.user_id = s.user_id and not c.suspended and c.reps > 0 and c.due <= now()
    left join public.user_profiles p on p.id = s.user_id
    where s.reminders_enabled
      and s.timezone in (select name from pg_catalog.pg_timezone_names)
      and (now() at time zone s.timezone)::time >= s.reminder_time
      and (s.last_reminded_on is null or s.last_reminded_on < (now() at time zone s.timezone)::date)
    group by s.user_id, p.ui_language
  ), inserted as (
    insert into public.notifications (user_id, kind, title, body, link, data)
    select user_id, 'revision_due',
           case lang when 'ta' then 'அட்டைகள் தயார்'
                     when 'te' then 'కార్డులు సిద్ధం'
                     else 'Cards due' end,
           case lang when 'ta' then 'இன்று ' || cards
                     when 'te' then 'ఈరోజు ' || cards
                     else cards || ' today' end,
           '/revision', jsonb_build_object('cards', cards)
    from picked
    returning user_id
  )
  update public.revision_settings s
  set last_reminded_on = (now() at time zone s.timezone)::date
  from inserted i where i.user_id = s.user_id;
  get diagnostics sent = row_count;
  return sent;
end;
$$;
revoke all on function private.revision_reminders() from public, anon, authenticated;

-- 3) Existing notifications get the same short form as new ones (system text only; the file name moves to data).
update public.notifications
set data = data || jsonb_build_object('count', (regexp_match(title, 'found (\d+) topic'))[1]::int,
                                      'file', (regexp_match(title, '“(.*)”'))[1]),
    title = case when (regexp_match(title, 'found (\d+) topic'))[1] = '1' then '1 topic to confirm'
                 else (regexp_match(title, 'found (\d+) topic'))[1] || ' topics to confirm' end,
    body = (regexp_match(title, '“(.*)”'))[1]
where kind = 'links_ready' and title ~ '^Nexora found \d+ topic';

update public.notifications
set data = data || jsonb_build_object('file', (regexp_match(title, '^“(.*)” doesn’t look'))[1]),
    title = 'Not related to your subjects',
    body = (regexp_match(title, '^“(.*)” doesn’t look'))[1]
where kind = 'off_topic' and title ~ '^“.*” doesn’t look';

update public.notifications set title = 'A task failed' where kind = 'job_failed' and title = 'Something could not be finished';
