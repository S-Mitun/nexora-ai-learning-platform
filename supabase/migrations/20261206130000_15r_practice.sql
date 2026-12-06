-- 15R Practice & assessment engine.
-- practice_questions  the student's question bank: 9 types, generated from their materials (or labelled "general"
--                     when written from open sources), each with its level, Bloom level, answer key, explanation,
--                     sources and IRT difficulty. The answer key is only sent to the browser after the set is submitted.
-- practice_sets       a topic / unit / subject test (or a retry of mistakes, or a hand-picked set from the bank):
--                     ordered questions, optional time limit, score.
-- practice_answers    one answer per question in a set: the response, the grade (auto, or AI against a rubric with
--                     evidence) and feedback.
-- Owner-only (RLS), with ownership checks on every reference.

create table public.practice_questions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id     uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id     uuid references public.subjects (id) on delete set null,
  unit_id        uuid references public.syllabus_units (id) on delete set null,
  topic_id       uuid references public.syllabus_topics (id) on delete set null,
  type           text not null check (type in ('single', 'multi', 'true_false', 'fill_blank', 'matching',
                                               'ordering', 'numerical', 'short', 'long')),
  level          text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  bloom          text not null check (bloom in ('remember', 'understand', 'apply', 'analyse', 'evaluate', 'create')),
  stem           text not null check (char_length(stem) between 5 and 4000),
  data           jsonb not null default '{}'::jsonb
                 check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 16384),
  answer         jsonb not null check (jsonb_typeof(answer) = 'object' and pg_column_size(answer) <= 16384),
  explanation    text not null default '' check (char_length(explanation) <= 4000),
  sources        jsonb not null default '[]'::jsonb
                 check (jsonb_typeof(sources) = 'array' and pg_column_size(sources) <= 16384),
  grounding      text not null check (grounding in ('material', 'general')),
  checked        text not null default 'quote' check (checked in ('quote', 'solved')),
  language       text not null default 'en' check (language in ('en', 'ta', 'te')),
  difficulty     real not null default 0 check (difficulty between -6 and 6),
  discrimination real not null default 1 check (discrimination between 0.05 and 5),
  fingerprint    text not null check (char_length(fingerprint) = 16),
  created_at     timestamptz not null default now(),
  unique (user_id, context_id, fingerprint)
);
create index practice_questions_context_idx on public.practice_questions (context_id, created_at desc);
create index practice_questions_subject_idx on public.practice_questions (subject_id) where subject_id is not null;
create index practice_questions_unit_idx on public.practice_questions (unit_id) where unit_id is not null;
create index practice_questions_topic_idx on public.practice_questions (topic_id) where topic_id is not null;

create table public.practice_sets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id   uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id   uuid references public.subjects (id) on delete set null,
  unit_id      uuid references public.syllabus_units (id) on delete set null,
  topic_id     uuid references public.syllabus_topics (id) on delete set null,
  scope        text not null check (scope in ('topic', 'unit', 'subject', 'mistakes', 'bank')),
  title        text not null check (char_length(title) between 1 and 200),
  level        text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  question_ids uuid[] not null check (cardinality(question_ids) between 1 and 40),
  time_limit_s integer check (time_limit_s between 60 and 10800),
  status       text not null default 'ready' check (status in ('ready', 'submitted')),
  started_at   timestamptz,
  submitted_at timestamptz,
  score        real check (score >= 0),
  max_score    real check (max_score >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index practice_sets_user_context_idx on public.practice_sets (user_id, context_id, created_at desc);
create index practice_sets_context_idx on public.practice_sets (context_id);
create index practice_sets_subject_idx on public.practice_sets (subject_id) where subject_id is not null;
create index practice_sets_unit_idx on public.practice_sets (unit_id) where unit_id is not null;
create index practice_sets_topic_idx on public.practice_sets (topic_id) where topic_id is not null;

create table public.practice_answers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  set_id      uuid not null references public.practice_sets (id) on delete cascade,
  question_id uuid not null references public.practice_questions (id) on delete cascade,
  response    jsonb check (pg_column_size(response) <= 32768),  -- null: not answered
  score       real check (score between 0 and 1),
  correct     boolean,
  graded_by   text not null default 'pending' check (graded_by in ('pending', 'auto', 'ai')),
  feedback    jsonb not null default '{}'::jsonb
              check (jsonb_typeof(feedback) = 'object' and pg_column_size(feedback) <= 16384),
  seconds     integer check (seconds between 0 and 36000),
  answered_at timestamptz not null default now(),
  graded_at   timestamptz,
  unique (set_id, question_id)
);
create index practice_answers_question_idx on public.practice_answers (question_id);
create index practice_answers_user_idx on public.practice_answers (user_id, graded_at desc);

alter table public.practice_questions enable row level security;
alter table public.practice_sets enable row level security;
alter table public.practice_answers enable row level security;

create policy "practice_questions: own" on public.practice_questions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid())))
              and (unit_id is null or exists (select 1 from public.syllabus_units u
                                              where u.id = unit_id and u.user_id = (select auth.uid()))));
create policy "practice_sets: own" on public.practice_sets for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid())))
              and (unit_id is null or exists (select 1 from public.syllabus_units u
                                              where u.id = unit_id and u.user_id = (select auth.uid()))));
create policy "practice_answers: own" on public.practice_answers for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.practice_sets s where s.id = set_id and s.user_id = (select auth.uid()))
              and exists (select 1 from public.practice_questions q
                          where q.id = question_id and q.user_id = (select auth.uid())));

revoke all on public.practice_questions, public.practice_sets, public.practice_answers from anon, public;
grant select, insert, update, delete on public.practice_questions, public.practice_sets, public.practice_answers
  to authenticated;

create trigger practice_sets_updated_at before update on public.practice_sets
  for each row execute function private.set_updated_at();
