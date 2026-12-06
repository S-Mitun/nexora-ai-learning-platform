-- 16R copy cleanup: short, plain in-app text with no em or en dashes.
-- 1) The daily revision reminder says only what is due.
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
           case lang when 'ta' then 'மீள்பார்வைக்கு அட்டைகள் தயார்'
                     when 'te' then 'పునశ్చరణకు కార్డులు సిద్ధం'
                     else 'Cards are due for revision' end,
           case lang when 'ta' then cards || ' அட்டைகள் இன்று மீள்பார்வைக்கு உள்ளன.'
                     when 'te' then cards || ' కార్డులు ఈరోజు పునశ్చరణకు ఉన్నాయి.'
                     else cards || ' cards due today.' end,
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

-- 2) Catalogue names shown in onboarding and Curriculum: plain separators instead of dashes.
update public.catalog_sources set title = replace(title, ' — ', ': ') where title like '% — %';
update public.departments set name = replace(name, ' — ', ': ') where name like '% — %';
update public.programmes set name = replace(name, '–', '-') where name like '%–%';
update public.catalog_sources set title = replace(title, '–', '-') where title like '%–%';
