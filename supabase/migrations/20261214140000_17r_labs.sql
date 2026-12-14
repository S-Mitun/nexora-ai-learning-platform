-- 17R Virtual Labs.
-- topic_labs       one row per topic, level and language the AI lab designer was asked about: a checked LabSpec (data
--                  only, never code) with the pages it came from, or the honest answer that no simulation fits.
-- lab_experiments  the lab notebook: what the student predicted, what the engine computed, and their own explanation;
--                  also answers to lab questions and finished SQL or Python exercises.
-- lab_events       append-only record of what was done in a lab (opened, predicted, observed, answered).
-- New tables only. Owner-only (RLS) with ownership checks on every reference; nothing for anon.

create table public.topic_labs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  topic_id    uuid not null references public.syllabus_topics (id) on delete cascade,
  level       text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  language    text not null default 'en' check (language in ('en', 'ta', 'te')),
  outcome     text not null check (outcome in ('model', 'process', 'none')),
  title       text not null check (char_length(title) between 1 and 200),
  reason      text check (char_length(reason) <= 500),
  spec        jsonb check (spec is null or (jsonb_typeof(spec) = 'object' and pg_column_size(spec) <= 65536)),
  sources     jsonb not null default '[]'::jsonb
              check (jsonb_typeof(sources) = 'array' and pg_column_size(sources) <= 32768),
  grounding   text not null check (grounding in ('material', 'general')),
  level_match text check (char_length(level_match) <= 20),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, topic_id, level, language),
  check ((outcome = 'none') = (spec is null)),
  check (outcome <> 'none' or reason is not null)
);
create index topic_labs_context_idx on public.topic_labs (context_id, updated_at desc);
create index topic_labs_subject_idx on public.topic_labs (subject_id);
create index topic_labs_topic_idx on public.topic_labs (topic_id);

create table public.lab_experiments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id   uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id   uuid references public.subjects (id) on delete set null,
  topic_id     uuid references public.syllabus_topics (id) on delete set null,
  topic_lab_id uuid references public.topic_labs (id) on delete set null,
  lab_key      text not null check (lab_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  kind         text not null check (kind in ('experiment', 'question', 'code')),
  level        text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  help         text check (help in ('full', 'partial', 'own')),  -- questions: how much of the working was shown
  title        text not null check (char_length(title) between 1 and 200),
  settings     jsonb not null default '{}'::jsonb
               check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 16384),
  prediction   jsonb check (prediction is null or pg_column_size(prediction) <= 4096),
  result       jsonb not null default '{}'::jsonb
               check (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 16384),
  correct      boolean,
  checked_by   text not null default 'browser' check (checked_by in ('browser', 'server')),
  explanation  text check (char_length(explanation) <= 4000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index lab_experiments_user_idx on public.lab_experiments (user_id, created_at desc);
create index lab_experiments_context_idx on public.lab_experiments (context_id, created_at desc);
create index lab_experiments_subject_idx on public.lab_experiments (subject_id) where subject_id is not null;
create index lab_experiments_topic_idx on public.lab_experiments (topic_id) where topic_id is not null;
create index lab_experiments_topic_lab_idx on public.lab_experiments (topic_lab_id) where topic_lab_id is not null;

create table public.lab_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  lab_key     text not null check (lab_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  event       text not null check (event in ('opened', 'predicted', 'observed', 'answered', 'saved', 'designed')),
  level       text check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  payload     jsonb not null default '{}'::jsonb
              check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 4096),
  occurred_at timestamptz not null default now()
);
create index lab_events_user_idx on public.lab_events (user_id, occurred_at desc);
create index lab_events_context_idx on public.lab_events (context_id, occurred_at desc);
create index lab_events_subject_idx on public.lab_events (subject_id) where subject_id is not null;

alter table public.topic_labs enable row level security;
alter table public.lab_experiments enable row level security;
alter table public.lab_events enable row level security;

create policy "topic_labs: own" on public.topic_labs for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and exists (select 1 from public.subjects s
                          where s.id = subject_id and s.user_id = (select auth.uid()))
              and exists (select 1 from public.syllabus_topics t
                          where t.id = topic_id and t.user_id = (select auth.uid())));

create policy "lab_experiments: own" on public.lab_experiments for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid())))
              and (topic_lab_id is null or exists (select 1 from public.topic_labs l
                                                   where l.id = topic_lab_id and l.user_id = (select auth.uid()))));

create policy "lab_events: read own" on public.lab_events for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "lab_events: append own" on public.lab_events for insert to authenticated
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid()))));

revoke all on public.topic_labs, public.lab_experiments, public.lab_events from anon, public, authenticated;
grant select, insert, update, delete on public.topic_labs, public.lab_experiments to authenticated;
grant select, insert on public.lab_events to authenticated;

create trigger topic_labs_updated_at before update on public.topic_labs
  for each row execute function private.set_updated_at();
create trigger lab_experiments_updated_at before update on public.lab_experiments
  for each row execute function private.set_updated_at();
