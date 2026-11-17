-- Faster topic articles: the open-source passages gathered for a topic (Wikipedia sections, arXiv abstracts) are kept
-- per topic and reused by every difficulty level and rebuild for 14 days, instead of asking Wikipedia/arXiv again.
create table public.topic_sources (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  topic_id    uuid not null unique references public.syllabus_topics (id) on delete cascade,
  wiki        jsonb not null default '[]'::jsonb,
  papers      jsonb,
  fetched_at  timestamptz not null default now()
);
create index topic_sources_user_idx on public.topic_sources (user_id);

alter table public.topic_sources enable row level security;
create policy "topic_sources: own" on public.topic_sources for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.syllabus_topics t where t.id = topic_id and t.user_id = (select auth.uid())));

revoke all on public.topic_sources from anon;
grant select, insert, update, delete on public.topic_sources to authenticated;
