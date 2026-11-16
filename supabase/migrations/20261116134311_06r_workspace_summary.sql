-- 06R — Aggregates for Home / My Learning, computed from learning_events under the caller's RLS.
-- Days are bucketed in India Standard Time (the product's primary audience).

create or replace function public.workspace_summary(p_context_id uuid, p_days integer default 84)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with ev as (
    select e.*, (e.occurred_at at time zone 'Asia/Kolkata')::date as day
    from public.learning_events e
    where e.context_id = p_context_id
  ),
  today as (select (now() at time zone 'Asia/Kolkata')::date as d)
  select jsonb_build_object(
    'events_total', (select count(*) from ev),
    'events_7d', (select count(*) from ev, today where ev.day > today.d - 7),
    'active_days_30', (select count(distinct day) from ev, today where ev.day > today.d - 30),
    'last_activity_at', (select max(occurred_at) from ev),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'events', n) order by day)
      from (select day, count(*) as n from ev, today
            where ev.day > today.d - least(greatest(p_days, 7), 366) group by day) d), '[]'::jsonb),
    'by_type', coalesce((
      select jsonb_agg(jsonb_build_object('event_type', event_type, 'events', n) order by n desc)
      from (select event_type, count(*) as n from ev group by event_type) t), '[]'::jsonb),
    'subjects', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'events', coalesce(a.n, 0),
                                          'last_activity_at', a.last_at) order by s.position, s.name)
      from public.subjects s
      left join (select subject_id, count(*) as n, max(occurred_at) as last_at
                 from ev where subject_id is not null group by subject_id) a on a.subject_id = s.id
      where s.context_id = p_context_id and s.archived_at is null), '[]'::jsonb)
  );
$$;

revoke all on function public.workspace_summary(uuid, integer) from public, anon;
grant execute on function public.workspace_summary(uuid, integer) to authenticated;
