-- Topic knowledge (core): text of every material page/slide, and one generated article per topic and language.
-- material_pages  — extracted text per page/slide of a material version (text layer, OCR, slides, paragraphs);
--                   the evidence that topic articles, the topic Q&A and later RAG (11R–13R) cite.
-- topic_articles  — Wikipedia-style article for a syllabus topic built from the student's materials + open sources
--                   (cited), cached per language; regenerated on request or when its inputs change.

create table public.material_pages (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  material_id         uuid not null references public.materials (id) on delete cascade,
  material_version_id uuid not null references public.material_versions (id) on delete cascade,
  page_no             integer not null check (page_no between 1 and 5000),
  text                text not null check (char_length(text) <= 60000),
  method              text not null check (method in ('text', 'ocr', 'slide', 'paragraphs')),
  engine              text check (char_length(engine) <= 40),
  language            text check (char_length(language) <= 12),
  injection_score     real check (injection_score between 0 and 1),
  created_at          timestamptz not null default now(),
  unique (material_version_id, page_no)
);
create index material_pages_material_idx on public.material_pages (material_id);
create index material_pages_user_idx on public.material_pages (user_id);

create table public.topic_articles (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  topic_id            uuid not null references public.syllabus_topics (id) on delete cascade,
  language            text not null default 'en-IN' check (language in ('en-IN', 'ta-IN', 'te-IN', 'hi-IN')),
  status              text not null check (status in ('generating', 'ready', 'failed')),
  content             jsonb,
  sources             jsonb not null default '[]'::jsonb,
  models              jsonb not null default '{}'::jsonb,
  inputs_hash         text check (char_length(inputs_hash) <= 80),
  error               text check (char_length(error) <= 500),
  started_at          timestamptz not null default now(),
  generated_at        timestamptz,
  unique (topic_id, language)
);
create index topic_articles_user_idx on public.topic_articles (user_id);

alter table public.material_pages enable row level security;
alter table public.topic_articles enable row level security;

create policy "material_pages: own" on public.material_pages for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.material_versions v
                          where v.id = material_version_id and v.material_id = material_pages.material_id
                            and v.user_id = (select auth.uid())));
create policy "topic_articles: own" on public.topic_articles for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.syllabus_topics t where t.id = topic_id and t.user_id = (select auth.uid())));

revoke all on public.material_pages, public.topic_articles from anon;
grant select, insert, delete on public.material_pages to authenticated;
grant select, insert, update, delete on public.topic_articles to authenticated;
