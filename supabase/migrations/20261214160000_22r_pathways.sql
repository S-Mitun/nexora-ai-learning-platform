-- 22R Learning Pathways: suggestions, the student's own pathways and the exam countdown planner.
-- pathway_suggestions  what the student did with a suggestion (opened, done, dismissed). The suggestions themselves are
--                      worked out fresh from real signals every time; a row here hides one that was done or dismissed,
--                      and keeps its score and parts as the log a trained ranker would need later.
-- learning_paths       the student's own pathways, with learning_path_steps in the order they choose.
-- exam_plans           one exam: date, minutes a day, days off, and what the last calculation found (enough time or
--                      not, what was left out).
-- exam_plan_tasks      the day by day plan. Ticked tasks stay when the plan is worked out again.
-- Owner-only (RLS), with ownership checks on every reference.

create table public.pathway_suggestions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  topic_id    uuid references public.syllabus_topics (id) on delete set null,
  key         text not null check (char_length(key) between 3 and 200),  -- kind : target : state of the signal
  kind        text not null check (kind ~ '^[a-z_]+$' and char_length(kind) <= 40),
  status      text not null check (status in ('opened', 'done', 'dismissed')),
  score       real not null default 0 check (score between 0 and 1000),
  parts       jsonb not null default '[]'::jsonb
              check (jsonb_typeof(parts) = 'array' and pg_column_size(parts) <= 4096),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, context_id, key)
);
create index pathway_suggestions_context_idx on public.pathway_suggestions (context_id);
create index pathway_suggestions_subject_idx on public.pathway_suggestions (subject_id) where subject_id is not null;
create index pathway_suggestions_topic_idx on public.pathway_suggestions (topic_id) where topic_id is not null;

create table public.learning_paths (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  title       text not null check (char_length(title) between 1 and 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index learning_paths_user_idx on public.learning_paths (user_id, context_id, created_at desc);
create index learning_paths_context_idx on public.learning_paths (context_id);
create index learning_paths_subject_idx on public.learning_paths (subject_id) where subject_id is not null;

create table public.learning_path_steps (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  path_id    uuid not null references public.learning_paths (id) on delete cascade,
  topic_id   uuid references public.syllabus_topics (id) on delete set null,
  title      text not null check (char_length(title) between 1 and 300),
  position   integer not null check (position between 0 and 1000),
  done_at    timestamptz,
  created_at timestamptz not null default now()
);
create index learning_path_steps_path_idx on public.learning_path_steps (path_id, position);
create index learning_path_steps_user_idx on public.learning_path_steps (user_id);
create index learning_path_steps_topic_idx on public.learning_path_steps (topic_id) where topic_id is not null;

create table public.exam_plans (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id    uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id    uuid not null references public.subjects (id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 200),
  exam_date     date not null,
  daily_minutes integer not null check (daily_minutes between 15 and 720),
  topic_minutes integer not null default 60 check (topic_minutes between 15 and 480),
  days_off      smallint[] not null default '{}'
                check (cardinality(days_off) <= 6 and days_off <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),  -- 0 = Monday
  off_dates     date[] not null default '{}' check (cardinality(off_dates) <= 120),
  unit_ids      uuid[] not null default '{}' check (cardinality(unit_ids) <= 50),  -- empty: the whole syllabus
  summary       jsonb not null default '{}'::jsonb
                check (jsonb_typeof(summary) = 'object' and pg_column_size(summary) <= 65536),
  planned_on    date not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index exam_plans_user_idx on public.exam_plans (user_id, context_id, exam_date);
create index exam_plans_context_idx on public.exam_plans (context_id);
create index exam_plans_subject_idx on public.exam_plans (subject_id);

create table public.exam_plan_tasks (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plan_id   uuid not null references public.exam_plans (id) on delete cascade,
  topic_id  uuid references public.syllabus_topics (id) on delete cascade,
  day       date not null,
  position  smallint not null check (position between 0 and 200),
  kind      text not null check (kind in ('study', 'rescue', 'revise', 'final')),
  minutes   integer not null check (minutes between 1 and 720),
  part      smallint not null default 1 check (part >= 1),
  parts     smallint not null default 1 check (parts >= part),
  reason    jsonb not null default '{}'::jsonb
            check (jsonb_typeof(reason) = 'object' and pg_column_size(reason) <= 2048),
  done_at   timestamptz
);
create index exam_plan_tasks_plan_idx on public.exam_plan_tasks (plan_id, day, position);
create index exam_plan_tasks_user_idx on public.exam_plan_tasks (user_id, day);
create index exam_plan_tasks_topic_idx on public.exam_plan_tasks (topic_id) where topic_id is not null;

-- RLS ---------------------------------------------------------------------------------------------
alter table public.pathway_suggestions enable row level security;
alter table public.learning_paths enable row level security;
alter table public.learning_path_steps enable row level security;
alter table public.exam_plans enable row level security;
alter table public.exam_plan_tasks enable row level security;

create policy "pathway_suggestions: own" on public.pathway_suggestions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid()))));
create policy "learning_paths: own" on public.learning_paths for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid()))));
create policy "learning_path_steps: own" on public.learning_path_steps for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.learning_paths p
                          where p.id = path_id and p.user_id = (select auth.uid()))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid()))));
create policy "exam_plans: own" on public.exam_plans for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and exists (select 1 from public.subjects s
                          where s.id = subject_id and s.user_id = (select auth.uid())));
create policy "exam_plan_tasks: own" on public.exam_plan_tasks for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.exam_plans p
                          where p.id = plan_id and p.user_id = (select auth.uid()))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid()))));

revoke all on public.pathway_suggestions, public.learning_paths, public.learning_path_steps, public.exam_plans,
              public.exam_plan_tasks from anon, public;
grant select, insert, update, delete on public.pathway_suggestions, public.learning_paths, public.learning_path_steps,
  public.exam_plans, public.exam_plan_tasks to authenticated;

create trigger pathway_suggestions_updated_at before update on public.pathway_suggestions
  for each row execute function private.set_updated_at();
create trigger learning_paths_updated_at before update on public.learning_paths
  for each row execute function private.set_updated_at();
create trigger exam_plans_updated_at before update on public.exam_plans
  for each row execute function private.set_updated_at();

-- Put a newly calculated plan in place in one step: ticked tasks stay, all others are replaced, and the result of the
-- calculation is saved with them. Runs as the caller, so RLS limits it to their own plan.
-- p_tasks: [{topic_id, day, position, kind, minutes, part, parts, reason}]
create or replace function public.replace_exam_plan_tasks(p_plan_id uuid, p_planned_on date, p_summary jsonb,
                                                          p_tasks jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  made integer;
begin
  update public.exam_plans set planned_on = p_planned_on, summary = p_summary where id = p_plan_id;
  if not found then
    raise exception 'plan not found' using errcode = 'P0001';
  end if;
  delete from public.exam_plan_tasks where plan_id = p_plan_id and done_at is null;
  insert into public.exam_plan_tasks (plan_id, topic_id, day, position, kind, minutes, part, parts, reason)
  select p_plan_id, x.topic_id, x.day, x.position, x.kind, x.minutes, x.part, x.parts, coalesce(x.reason, '{}'::jsonb)
  from jsonb_to_recordset(p_tasks) as x (topic_id uuid, day date, position smallint, kind text, minutes integer,
                                         part smallint, parts smallint, reason jsonb);
  get diagnostics made = row_count;
  return made;
end;
$$;
revoke all on function public.replace_exam_plan_tasks(uuid, date, jsonb, jsonb) from public, anon;
grant execute on function public.replace_exam_plan_tasks(uuid, date, jsonb, jsonb) to authenticated;
