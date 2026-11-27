-- 14R Notes studio: knowledge the student created or saved — their own notes, quick notes, AI notes written from their
-- materials (with citations), and assistant answers saved with their sources. Every change keeps the previous version.
-- Owner-only (RLS); a note lives in one academic workspace and may belong to a subject and a syllabus topic.

create table public.notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  topic_id    uuid references public.syllabus_topics (id) on delete set null,
  title       text not null check (char_length(title) between 1 and 200),
  body        text not null default '' check (char_length(body) <= 100000),
  kind        text not null default 'mine' check (kind in ('mine', 'quick', 'ai', 'answer')),
  format      text check (format in ('detailed', 'revision', 'summary', 'glossary', 'formulas', 'comparison',
                                     'examples')),
  language    text not null default 'en' check (language in ('en', 'ta', 'te')),
  sources     jsonb not null default '[]'::jsonb
              check (jsonb_typeof(sources) = 'array' and pg_column_size(sources) <= 65536),
  pinned      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index notes_user_context_idx on public.notes (user_id, context_id, updated_at desc);
create index notes_context_idx on public.notes (context_id);
create index notes_subject_idx on public.notes (subject_id) where subject_id is not null;
create index notes_topic_idx on public.notes (topic_id) where topic_id is not null;

create table public.note_versions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id     uuid not null references public.notes (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 200),
  body        text not null check (char_length(body) <= 100000),
  created_at  timestamptz not null default now()
);
create index note_versions_note_idx on public.note_versions (note_id, created_at desc);
create index note_versions_user_idx on public.note_versions (user_id);

alter table public.notes enable row level security;
alter table public.note_versions enable row level security;

create policy "notes: own" on public.notes for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid())));
create policy "note_versions: own" on public.note_versions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.notes n where n.id = note_id and n.user_id = (select auth.uid())));

revoke all on public.notes, public.note_versions from anon, public;
grant select, insert, update, delete on public.notes, public.note_versions to authenticated;

create trigger notes_updated_at before update on public.notes
  for each row execute function private.set_updated_at();
