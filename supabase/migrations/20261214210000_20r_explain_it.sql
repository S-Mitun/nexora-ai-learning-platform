-- 20R Multilingual and accessible learning, with feature 4 (Explain it, in the AI Assistant).
-- appearance_settings  how the app looks for one student: text size, spacing, movement, focus outlines. No row means
--                      the normal look. There is one light theme, so there is no theme column.
-- explain_sessions     one "Explain it" session: the student teaches a topic back, or answers a viva. Holds the key
--                      points and the passages of the student's own pages that every check is made against.
-- explain_turns        what the student said and what was checked. An answer is saved before it is checked (status
--                      waiting), so a busy AI never loses it. Only text: a spoken answer arrives as text the student
--                      has read and corrected, and the sound itself is never stored anywhere.
-- New tables only. Owner-only (RLS) with ownership checks on every reference; nothing for anon.

create table public.appearance_settings (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  text_size     text not null default 'normal' check (text_size in ('normal', 'large', 'larger', 'largest')),
  density       text not null default 'comfortable' check (density in ('comfortable', 'compact')),
  reduce_motion boolean not null default false,
  strong_focus  boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.explain_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  topic_id    uuid references public.syllabus_topics (id) on delete set null,
  kind        text not null check (kind in ('teach', 'viva')),
  title       text not null check (char_length(title) between 1 and 200),
  level       text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  language    text not null default 'en' check (language in ('en', 'ta', 'te')),
  level_match text check (char_length(level_match) <= 20),
  status      text not null default 'open' check (status in ('open', 'finished')),
  questions   smallint check (questions between 1 and 10),                     -- viva: how many will be asked
  key_points  jsonb not null default '[]'::jsonb
              check (jsonb_typeof(key_points) = 'array' and pg_column_size(key_points) <= 32768),
  passages    jsonb not null default '[]'::jsonb
              check (jsonb_typeof(passages) = 'array' and pg_column_size(passages) <= 65536),
  sources     jsonb not null default '[]'::jsonb
              check (jsonb_typeof(sources) = 'array' and pg_column_size(sources) <= 32768),
  result      jsonb check (result is null or (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 16384)),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  finished_at timestamptz,
  check ((status = 'finished') = (finished_at is not null)),
  check ((kind = 'viva') = (questions is not null))
);
create index explain_sessions_user_idx on public.explain_sessions (user_id, created_at desc);
create index explain_sessions_context_idx on public.explain_sessions (context_id, created_at desc);
create index explain_sessions_subject_idx on public.explain_sessions (subject_id) where subject_id is not null;
create index explain_sessions_topic_idx on public.explain_sessions (topic_id) where topic_id is not null;

create table public.explain_turns (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id    uuid not null references public.explain_sessions (id) on delete cascade,
  position      smallint not null check (position between 1 and 20),
  question      text check (char_length(question) between 5 and 2000),          -- viva only
  question_kind text check (question_kind in ('first', 'new', 'follow_up')),
  points        jsonb not null default '[]'::jsonb                              -- what a full answer to it holds
                check (jsonb_typeof(points) = 'array' and pg_column_size(points) <= 16384),
  answer        text check (char_length(answer) between 1 and 8000),
  spoken        boolean not null default false,                                 -- spoken, then corrected as text
  status        text not null default 'waiting' check (status in ('asked', 'waiting', 'checked')),
  checks        jsonb not null default '{}'::jsonb
                check (jsonb_typeof(checks) = 'object' and pg_column_size(checks) <= 65536),
  created_at    timestamptz not null default now(),
  answered_at   timestamptz,
  unique (session_id, position),
  check ((status = 'asked') = (answer is null)),
  check (status <> 'asked' or question is not null)
);
create index explain_turns_user_idx on public.explain_turns (user_id, created_at desc);

alter table public.appearance_settings enable row level security;
alter table public.explain_sessions enable row level security;
alter table public.explain_turns enable row level security;

create policy "appearance_settings: own" on public.appearance_settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "explain_sessions: own" on public.explain_sessions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid()))));

create policy "explain_turns: own" on public.explain_turns for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.explain_sessions e
                          where e.id = session_id and e.user_id = (select auth.uid())));

revoke all on public.appearance_settings, public.explain_sessions, public.explain_turns
  from anon, public, authenticated;
grant select, insert, update, delete on public.appearance_settings, public.explain_sessions, public.explain_turns
  to authenticated;

create trigger appearance_settings_updated_at before update on public.appearance_settings
  for each row execute function private.set_updated_at();
create trigger explain_sessions_updated_at before update on public.explain_sessions
  for each row execute function private.set_updated_at();
