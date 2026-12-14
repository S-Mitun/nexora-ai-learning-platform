-- 18R Explore tab of Labs (visuals).
-- saved_visuals       an explainer the student wants to find again: which one, at which level, with which example.
-- visual_comparisons  two things compared. Every cell holds its text, the words of the source that prove it and the
--                     source, or is null: not covered.
-- topic_diagrams      one diagram per topic, kind, level and language, made from the topic's page: checked parts and
--                     links with the words that prove them, and the Mermaid text built from them by the server.
-- The trained digit network is a file on the server, not a table. New tables only. Owner-only (RLS) with ownership
-- checks on every reference; nothing for anon.

create table public.saved_visuals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  topic_id    uuid references public.syllabus_topics (id) on delete set null,
  visual_id   text not null check (visual_id ~ '^[a-z][a-z0-9_]{1,39}$'),
  level       text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  example     text not null default '' check (example ~ '^[A-Za-z0-9_]{0,40}$'),
  formula     text not null default '' check (char_length(formula) <= 200),
  created_at  timestamptz not null default now(),
  unique (user_id, context_id, visual_id, level, example, formula)
);
create index saved_visuals_context_idx on public.saved_visuals (context_id, created_at desc);
create index saved_visuals_subject_idx on public.saved_visuals (subject_id) where subject_id is not null;
create index saved_visuals_topic_idx on public.saved_visuals (topic_id) where topic_id is not null;

create table public.visual_comparisons (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  topic_id    uuid references public.syllabus_topics (id) on delete set null,
  kind        text not null default 'versus' check (kind in ('versus', 'old_new')),
  a           text not null check (char_length(a) between 1 and 80),
  b           text not null check (char_length(b) between 1 and 80),
  level       text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  language    text not null default 'en' check (language in ('en', 'ta', 'te')),
  rows        jsonb not null check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) between 1 and 12
                                    and pg_column_size(rows) <= 65536),
  sources     jsonb not null default '[]'::jsonb
              check (jsonb_typeof(sources) = 'array' and pg_column_size(sources) <= 32768),
  level_match text check (char_length(level_match) <= 20),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index visual_comparisons_user_idx on public.visual_comparisons (user_id);
create index visual_comparisons_context_idx on public.visual_comparisons (context_id, created_at desc);
create index visual_comparisons_subject_idx on public.visual_comparisons (subject_id) where subject_id is not null;
create index visual_comparisons_topic_idx on public.visual_comparisons (topic_id) where topic_id is not null;

create table public.topic_diagrams (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id    uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id    uuid not null references public.subjects (id) on delete cascade,
  topic_id      uuid not null references public.syllabus_topics (id) on delete cascade,
  kind          text not null check (kind in ('flow', 'parts')),
  title         text not null check (char_length(title) between 1 and 300),
  level         text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  article_level text not null check (article_level in ('easy', 'moderate', 'difficult', 'advanced')),
  language      text not null default 'en' check (language in ('en', 'ta', 'te')),
  code          text not null check (char_length(code) between 10 and 5000),
  parts         jsonb not null check (jsonb_typeof(parts) = 'array' and jsonb_array_length(parts) between 3 and 14
                                      and pg_column_size(parts) <= 32768),
  links         jsonb not null default '[]'::jsonb
                check (jsonb_typeof(links) = 'array' and pg_column_size(links) <= 32768),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, topic_id, kind, level, language)
);
create index topic_diagrams_context_idx on public.topic_diagrams (context_id, updated_at desc);
create index topic_diagrams_subject_idx on public.topic_diagrams (subject_id);
create index topic_diagrams_topic_idx on public.topic_diagrams (topic_id);

alter table public.saved_visuals enable row level security;
alter table public.visual_comparisons enable row level security;
alter table public.topic_diagrams enable row level security;

create policy "saved_visuals: own" on public.saved_visuals for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid()))));

create policy "visual_comparisons: own" on public.visual_comparisons for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid()))));

create policy "topic_diagrams: own" on public.topic_diagrams for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and exists (select 1 from public.subjects s
                          where s.id = subject_id and s.user_id = (select auth.uid()))
              and exists (select 1 from public.syllabus_topics t
                          where t.id = topic_id and t.user_id = (select auth.uid())));

revoke all on public.saved_visuals, public.visual_comparisons, public.topic_diagrams from anon, public, authenticated;
grant select, insert, update, delete on public.saved_visuals, public.visual_comparisons, public.topic_diagrams
  to authenticated;

create trigger visual_comparisons_updated_at before update on public.visual_comparisons
  for each row execute function private.set_updated_at();
create trigger topic_diagrams_updated_at before update on public.topic_diagrams
  for each row execute function private.set_updated_at();
