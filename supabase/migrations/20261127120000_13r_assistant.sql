-- 13R AI Study Assistant: conversations, messages with their cited sources, AI preferences.
-- Every row belongs to one student (RLS: owner only). A conversation lives in one academic workspace and may be
-- focused on a subject, a syllabus topic and/or chosen files.

create table public.chat_sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id    uuid not null references public.academic_contexts (id) on delete cascade,
  title         text not null default 'New chat' check (char_length(title) between 1 and 120),
  mode          text not null default 'grounded' check (mode in ('grounded', 'learning')),
  level         text not null default 'detailed' check (level in ('simple', 'detailed', 'technical', 'exam')),
  language      text not null default 'en' check (language in ('en', 'ta', 'te')),
  subject_id    uuid references public.subjects (id) on delete set null,
  topic_id      uuid references public.syllabus_topics (id) on delete set null,
  material_ids  uuid[] not null default '{}' check (cardinality(material_ids) <= 20),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index chat_sessions_user_idx on public.chat_sessions (user_id, context_id, updated_at desc);
create index chat_sessions_context_idx on public.chat_sessions (context_id);
create index chat_sessions_subject_idx on public.chat_sessions (subject_id) where subject_id is not null;
create index chat_sessions_topic_idx on public.chat_sessions (topic_id) where topic_id is not null;

create table public.chat_messages (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id    uuid not null references public.chat_sessions (id) on delete cascade,
  role          text not null check (role in ('user', 'assistant')),
  content       text not null check (char_length(content) <= 20000),
  -- where an answer came from: materials | mixed (materials + general) | general | none (not found) | blocked | error
  grounding     text check (grounding in ('materials', 'mixed', 'general', 'none', 'blocked', 'error')),
  evidence      text check (evidence in ('strong', 'some', 'none')),
  scope         text check (char_length(scope) <= 40),
  question      text check (char_length(question) <= 1000),  -- the stand-alone question that was searched
  sources       jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array' and pg_column_size(sources) <= 65536),
  created_at    timestamptz not null default now()
);
create index chat_messages_session_idx on public.chat_messages (session_id, created_at);
create index chat_messages_user_day_idx on public.chat_messages (user_id, created_at) where role = 'user';

alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;

create policy "chat_sessions: own" on public.chat_sessions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid())));
create policy "chat_messages: own" on public.chat_messages for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.chat_sessions s
                          where s.id = session_id and s.user_id = (select auth.uid())));

revoke all on public.chat_sessions, public.chat_messages from anon, public;
grant select, insert, update, delete on public.chat_sessions, public.chat_messages to authenticated;

create trigger chat_sessions_updated_at before update on public.chat_sessions
  for each row execute function private.set_updated_at();

-- Settings › AI preferences (the answer language already exists as user_profiles.ai_language)
alter table public.user_profiles
  add column ai_level text not null default 'detailed' check (ai_level in ('simple', 'detailed', 'technical', 'exam')),
  add column ai_mode  text not null default 'grounded' check (ai_mode in ('grounded', 'learning'));
grant update (ai_level, ai_mode) on public.user_profiles to authenticated;  -- profile updates are column-scoped
