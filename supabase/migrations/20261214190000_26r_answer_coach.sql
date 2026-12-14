-- 26R Answer-writing coach (in Practice).
-- coach_guides    the student's own length guide for one board and mark value. Nexora has its own starting guide in
--                 the code; it is a guide, not a rule of any board, so the student can change it here.
-- coach_tasks     one exam question with its key points (each with the page and the words it comes from) and a cited
--                 model answer. The app shows the key points and the model answer only after an attempt.
-- coach_attempts  what the student wrote, kept even when it could not be marked yet (status waiting), and the marks
--                 per key point with the student's own words as evidence.
-- New tables only. Owner-only (RLS) with ownership checks on every reference; nothing for anon.

create table public.coach_guides (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  board      text not null check (board in ('anna_university', 'cbse', 'other')),
  marks      smallint not null check (marks between 1 and 30),
  words_from smallint not null check (words_from between 1 and 3000),
  words_to   smallint not null check (words_to between 1 and 3000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, board, marks),
  check (words_from <= words_to)
);

create table public.coach_tasks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id   uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id   uuid references public.subjects (id) on delete set null,
  unit_id      uuid references public.syllabus_units (id) on delete set null,
  topic_id     uuid references public.syllabus_topics (id) on delete set null,
  board        text not null check (board in ('anna_university', 'cbse', 'other')),
  marks        smallint not null check (marks between 1 and 30),
  level        text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  language     text not null default 'en' check (language in ('en', 'ta', 'te')),
  title        text not null check (char_length(title) between 1 and 200),
  question     text not null check (char_length(question) between 5 and 2000),
  question_by  text not null check (question_by in ('student', 'ai')),
  words_from   smallint not null check (words_from between 1 and 3000),
  words_to     smallint not null check (words_to between 1 and 3000),
  key_points   jsonb not null check (jsonb_typeof(key_points) = 'array' and pg_column_size(key_points) <= 32768),
  model_answer text not null check (char_length(model_answer) between 1 and 20000),
  sources      jsonb not null default '[]'::jsonb
               check (jsonb_typeof(sources) = 'array' and pg_column_size(sources) <= 32768),
  grounding    text not null check (grounding in ('material', 'mixed', 'general')),
  level_match  text check (char_length(level_match) <= 20),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (words_from <= words_to)
);
create index coach_tasks_user_idx on public.coach_tasks (user_id, created_at desc);
create index coach_tasks_context_idx on public.coach_tasks (context_id, created_at desc);
create index coach_tasks_subject_idx on public.coach_tasks (subject_id) where subject_id is not null;
create index coach_tasks_unit_idx on public.coach_tasks (unit_id) where unit_id is not null;
create index coach_tasks_topic_idx on public.coach_tasks (topic_id) where topic_id is not null;

create table public.coach_attempts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id        uuid not null references public.coach_tasks (id) on delete cascade,
  answer         text not null check (char_length(answer) between 1 and 30000),
  words          smallint not null check (words between 1 and 6000),
  status         text not null default 'waiting' check (status in ('waiting', 'marked')),
  waiting_reason text check (waiting_reason in ('busy', 'limit', 'not_set_up')),
  score          smallint check (score between 0 and 30),
  max_score      smallint not null check (max_score between 1 and 30),
  points         jsonb not null default '[]'::jsonb
                 check (jsonb_typeof(points) = 'array' and pg_column_size(points) <= 32768),
  advice         jsonb not null default '[]'::jsonb
                 check (jsonb_typeof(advice) = 'array' and pg_column_size(advice) <= 8192),
  feedback       text not null default '' check (char_length(feedback) <= 2000),
  created_at     timestamptz not null default now(),
  marked_at      timestamptz,
  check ((status = 'marked') = (score is not null)),
  check (score is null or score <= max_score)
);
create index coach_attempts_user_idx on public.coach_attempts (user_id, created_at desc);
create index coach_attempts_task_idx on public.coach_attempts (task_id, created_at desc);

alter table public.coach_guides enable row level security;
alter table public.coach_tasks enable row level security;
alter table public.coach_attempts enable row level security;

create policy "coach_guides: own" on public.coach_guides for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "coach_tasks: own" on public.coach_tasks for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (unit_id is null or exists (select 1 from public.syllabus_units u
                                              where u.id = unit_id and u.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid()))));

create policy "coach_attempts: own" on public.coach_attempts for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.coach_tasks k
                          where k.id = task_id and k.user_id = (select auth.uid())));

revoke all on public.coach_guides, public.coach_tasks, public.coach_attempts from anon, public, authenticated;
grant select, insert, update, delete on public.coach_guides, public.coach_tasks, public.coach_attempts
  to authenticated;

create trigger coach_guides_updated_at before update on public.coach_guides
  for each row execute function private.set_updated_at();
create trigger coach_tasks_updated_at before update on public.coach_tasks
  for each row execute function private.set_updated_at();
