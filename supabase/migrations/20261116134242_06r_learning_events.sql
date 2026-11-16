-- 06R — Learning events: the single append-only record of genuine learning activity.
-- Home, My Learning, analytics (21R) and recommendations (22R) are computed from these rows,
-- never from invented numbers.

create table public.learning_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  event_type  text not null check (event_type ~ '^[a-z_]+\.[a-z_]+$' and char_length(event_type) <= 64),
  entity_type text check (char_length(entity_type) <= 40),
  entity_id   uuid,
  payload     jsonb not null default '{}'::jsonb check (pg_column_size(payload) <= 4096),
  occurred_at timestamptz not null default now()
);

create index learning_events_timeline_idx on public.learning_events (user_id, context_id, occurred_at desc);
create index learning_events_subject_idx on public.learning_events (subject_id, occurred_at desc);
create index learning_events_context_idx on public.learning_events (context_id);

alter table public.learning_events enable row level security;
create policy "events: read own" on public.learning_events for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "events: append own" on public.learning_events for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.academic_contexts c where c.id = context_id and c.user_id = (select auth.uid()))
    and (subject_id is null or exists (
      select 1 from public.subjects s where s.id = subject_id and s.context_id = learning_events.context_id))
  );
-- Append-only: no update/delete grants (rows disappear only with their context or account).
revoke all on public.learning_events from anon, authenticated;
grant select, insert on public.learning_events to authenticated;

-- Daily rollup (security_invoker → RLS of the caller applies).
create view public.daily_activity with (security_invoker = true) as
  select user_id, context_id, (occurred_at at time zone 'Asia/Kolkata')::date as day, event_type, count(*)::int as events
  from public.learning_events
  group by user_id, context_id, (occurred_at at time zone 'Asia/Kolkata')::date, event_type;
revoke all on public.daily_activity from anon, authenticated;
grant select on public.daily_activity to authenticated;

-- Context RPCs now record their events in the same transaction.
create or replace function public.activate_academic_context(p_context_id uuid)
returns public.academic_contexts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ctx public.academic_contexts;
  was_active boolean;
begin
  select * into ctx from public.academic_contexts
   where id = p_context_id and user_id = (select auth.uid()) and archived_at is null;
  if not found then
    raise exception 'context not found or archived' using errcode = 'P0002';
  end if;
  was_active := ctx.is_active;
  update public.academic_contexts set is_active = false
   where user_id = (select auth.uid()) and is_active and id <> p_context_id;
  update public.academic_contexts set is_active = true where id = p_context_id returning * into ctx;
  if not was_active then
    insert into public.learning_events (user_id, context_id, event_type, entity_type, entity_id, payload)
    values ((select auth.uid()), ctx.id, 'context.activated', 'academic_context', ctx.id, jsonb_build_object('title', ctx.title));
  end if;
  return ctx;
end;
$$;

create or replace function public.create_academic_context(
  p_level_code text,
  p_title text,
  p_curriculum_id uuid default null,
  p_custom_curriculum text default null,
  p_programme_id uuid default null,
  p_department_id uuid default null,
  p_stream text default null,
  p_term smallint default null,
  p_institution text default null,
  p_catalog_subject_ids uuid[] default '{}',
  p_custom_subjects text[] default '{}'
)
returns public.academic_contexts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ctx public.academic_contexts;
  uid uuid := (select auth.uid());
  pos integer := 0;
  s record;
  custom text;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  update public.academic_contexts set is_active = false where user_id = uid and is_active;
  insert into public.academic_contexts (user_id, level_code, curriculum_id, custom_curriculum, programme_id,
                                        department_id, stream, term, institution, title, is_active)
  values (uid, p_level_code, p_curriculum_id, nullif(trim(p_custom_curriculum), ''), p_programme_id,
          p_department_id, nullif(trim(p_stream), ''), p_term, nullif(trim(p_institution), ''), trim(p_title), true)
  returning * into ctx;

  for s in select cs.id, cs.name, cs.code from public.catalog_subjects cs
            where cs.id = any (coalesce(p_catalog_subject_ids, '{}')) order by cs.name loop
    insert into public.subjects (user_id, context_id, name, code, catalog_subject_id, position)
    values (uid, ctx.id, s.name, s.code, s.id, pos) on conflict (context_id, name) do nothing;
    pos := pos + 1;
  end loop;
  foreach custom in array coalesce(p_custom_subjects, '{}') loop
    if length(trim(custom)) > 0 then
      insert into public.subjects (user_id, context_id, name, position)
      values (uid, ctx.id, left(trim(custom), 160), pos) on conflict (context_id, name) do nothing;
      pos := pos + 1;
    end if;
  end loop;

  insert into public.learning_events (user_id, context_id, event_type, entity_type, entity_id, payload)
  values (uid, ctx.id, 'context.created', 'academic_context', ctx.id,
          jsonb_build_object('title', ctx.title,
                             'subjects', (select count(*) from public.subjects where context_id = ctx.id)));

  update public.user_profiles set onboarding_completed = true where id = uid;
  return ctx;
end;
$$;

-- Backfill: contexts created before 06R get their creation event (historically accurate timestamp).
insert into public.learning_events (user_id, context_id, event_type, entity_type, entity_id, payload, occurred_at)
select c.user_id, c.id, 'context.created', 'academic_context', c.id,
       jsonb_build_object('title', c.title, 'subjects', (select count(*) from public.subjects s where s.context_id = c.id)),
       c.created_at
from public.academic_contexts c
where not exists (select 1 from public.learning_events e where e.context_id = c.id and e.event_type = 'context.created');

-- Live Home refresh: stream inserts to the owner (Realtime applies RLS).
alter publication supabase_realtime add table public.learning_events;
