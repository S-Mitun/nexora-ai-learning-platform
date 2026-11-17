-- 09R Document understanding & NLP.
-- material_pages      + OCR confidence, keyphrases, reading level (Nexora's level classifier), code-mixed flag
-- document_elements   layout of every page/slide: heading / paragraph / list item / table / figure / notes, in reading
--                     order, with its box on the page (fractions 0–1, top-left origin) and the heading path above it
-- document_analyses   one summary per material version: outline, keyphrases, languages, level, OCR quality, screening

alter table public.material_pages
  add column ocr_confidence   real check (ocr_confidence between 0 and 1),
  add column keyphrases       text[] not null default '{}' check (cardinality(keyphrases) <= 10),
  add column level            text check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  add column level_confidence real check (level_confidence between 0 and 1),
  add column mixed_script     boolean not null default false;

create table public.document_elements (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  material_id         uuid not null references public.materials (id) on delete cascade,
  material_version_id uuid not null references public.material_versions (id) on delete cascade,
  page_no             integer not null check (page_no between 1 and 5000),
  seq                 integer not null check (seq between 1 and 5000),
  kind                text not null check (kind in ('heading', 'paragraph', 'list_item', 'table', 'figure', 'notes')),
  text                text not null check (char_length(text) between 1 and 8000),
  heading_level       smallint check (heading_level between 1 and 6),
  bbox                real[] check (bbox is null or cardinality(bbox) = 4),
  section_path        text[] not null default '{}' check (cardinality(section_path) <= 6),
  unique (material_version_id, page_no, seq)
);
create index document_elements_material_idx on public.document_elements (material_id);
create index document_elements_user_idx on public.document_elements (user_id);

create table public.document_analyses (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  material_id         uuid not null references public.materials (id) on delete cascade,
  material_version_id uuid not null unique references public.material_versions (id) on delete cascade,
  status              text not null check (status in ('reading', 'ready', 'failed')),
  summary             jsonb not null default '{}'::jsonb,
  error               text check (char_length(error) <= 500),
  started_at          timestamptz not null default now(),
  analysed_at         timestamptz
);
create index document_analyses_material_idx on public.document_analyses (material_id);
create index document_analyses_user_idx on public.document_analyses (user_id);

alter table public.document_elements enable row level security;
alter table public.document_analyses enable row level security;

create policy "document_elements: own" on public.document_elements for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.material_versions v
                          where v.id = material_version_id and v.material_id = document_elements.material_id
                            and v.user_id = (select auth.uid())));
create policy "document_analyses: own" on public.document_analyses for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.material_versions v
                          where v.id = material_version_id and v.material_id = document_analyses.material_id
                            and v.user_id = (select auth.uid())));

revoke all on public.document_elements, public.document_analyses from anon;
grant select, insert, delete on public.document_elements to authenticated;
grant select, insert, update, delete on public.document_analyses to authenticated;
