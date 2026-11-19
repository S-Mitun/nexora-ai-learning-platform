-- 11R Chunking, embeddings and vector infrastructure.
-- embedding_spaces       one row per embedding model + dimension; exactly one is active. Vectors of different spaces
--                        are never compared (a new model = a new space + re-embedding).
-- material_chunks        every material version split into parent passages (~1200 tokens, the context an answer
--                        reads) and child passages (~300 tokens, what search matches), with pages, section path,
--                        language and the syllabus topics their pages are linked to (verified ones kept apart).
-- chunk_embeddings       the vector of each child passage in each space (HNSW index per space, cosine).
-- open_chunks (+ embeddings)  open-licence passages (Wikipedia …) shared read-only by everyone, licence per passage.
-- match_chunks / match_open_chunks  nearest passages for a query vector — SECURITY INVOKER, so RLS applies.

create extension if not exists vector with schema extensions;

create table public.embedding_spaces (
  id          smallint primary key,
  key         text not null unique check (char_length(key) <= 120),
  provider    text not null check (provider in ('gemini', 'local')),
  model       text not null check (char_length(model) <= 100),
  dim         integer not null check (dim in (384, 768)),
  is_active   boolean not null default false,
  evaluation  jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create unique index embedding_spaces_one_active on public.embedding_spaces (is_active) where is_active;
insert into public.embedding_spaces (id, key, provider, model, dim) values
  (1, 'gemini:gemini-embedding-001:768', 'gemini', 'gemini-embedding-001', 768),
  (2, 'local:intfloat/multilingual-e5-small:384', 'local', 'intfloat/multilingual-e5-small', 384),
  (3, 'gemini:gemini-embedding-2:768', 'gemini', 'gemini-embedding-2', 768);

create table public.material_chunks (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  material_id         uuid not null references public.materials (id) on delete cascade,
  material_version_id uuid not null references public.material_versions (id) on delete cascade,
  parent_id           uuid references public.material_chunks (id) on delete cascade,
  kind                text not null check (kind in ('parent', 'child')),
  seq                 integer not null check (seq between 1 and 100000),
  page_from           integer not null check (page_from between 1 and 5000),
  page_to             integer not null check (page_to between page_from and 5000),
  section_path        text[] not null default '{}' check (cardinality(section_path) <= 6),
  text                text not null check (char_length(text) between 1 and 12000),
  text_sha            text not null check (text_sha ~ '^[0-9a-f]{40}$'),
  tokens              integer not null check (tokens between 1 and 4000),
  language            text check (char_length(language) <= 10),
  topic_ids           uuid[] not null default '{}',
  verified_topic_ids  uuid[] not null default '{}',
  created_at          timestamptz not null default now(),
  unique (material_version_id, kind, seq),
  check ((kind = 'parent') = (parent_id is null))
);
create index material_chunks_version_idx on public.material_chunks (material_version_id);
create index material_chunks_material_idx on public.material_chunks (material_id);
create index material_chunks_user_idx on public.material_chunks (user_id);
create index material_chunks_parent_idx on public.material_chunks (parent_id);
create index material_chunks_topics_idx on public.material_chunks using gin (topic_ids);
create index material_chunks_sha_idx on public.material_chunks (user_id, text_sha);

create table public.chunk_embeddings (
  chunk_id    uuid not null references public.material_chunks (id) on delete cascade,
  space_id    smallint not null references public.embedding_spaces (id),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  embedding   extensions.vector not null,
  created_at  timestamptz not null default now(),
  primary key (chunk_id, space_id)
);
create index chunk_embeddings_user_idx on public.chunk_embeddings (user_id, space_id);
create index chunk_embeddings_space_idx on public.chunk_embeddings (space_id);
-- one approximate-nearest-neighbour index per space (vectors of one space share one dimension)
create index chunk_embeddings_s1_hnsw on public.chunk_embeddings
  using hnsw ((embedding::extensions.vector(768)) extensions.vector_cosine_ops) where space_id = 1;
create index chunk_embeddings_s2_hnsw on public.chunk_embeddings
  using hnsw ((embedding::extensions.vector(384)) extensions.vector_cosine_ops) where space_id = 2;
create index chunk_embeddings_s3_hnsw on public.chunk_embeddings
  using hnsw ((embedding::extensions.vector(768)) extensions.vector_cosine_ops) where space_id = 3;

create table public.open_chunks (
  id          uuid primary key default gen_random_uuid(),
  source      text not null check (source in ('wikipedia', 'wikibooks', 'openstax', 'arxiv')),
  language    text not null check (char_length(language) <= 10),
  title       text not null check (char_length(title) <= 300),
  url         text not null check (char_length(url) <= 1000),
  license     text not null check (char_length(license) <= 100),
  text        text not null check (char_length(text) between 1 and 12000),
  text_sha    text not null unique check (text_sha ~ '^[0-9a-f]{40}$'),
  created_at  timestamptz not null default now()
);
create table public.open_chunk_embeddings (
  chunk_id    uuid not null references public.open_chunks (id) on delete cascade,
  space_id    smallint not null references public.embedding_spaces (id),
  embedding   extensions.vector not null,
  primary key (chunk_id, space_id)
);
create index open_chunk_embeddings_space_idx on public.open_chunk_embeddings (space_id);
create index open_chunk_embeddings_s1_hnsw on public.open_chunk_embeddings
  using hnsw ((embedding::extensions.vector(768)) extensions.vector_cosine_ops) where space_id = 1;
create index open_chunk_embeddings_s2_hnsw on public.open_chunk_embeddings
  using hnsw ((embedding::extensions.vector(384)) extensions.vector_cosine_ops) where space_id = 2;
create index open_chunk_embeddings_s3_hnsw on public.open_chunk_embeddings
  using hnsw ((embedding::extensions.vector(768)) extensions.vector_cosine_ops) where space_id = 3;

alter table public.embedding_spaces enable row level security;
alter table public.material_chunks enable row level security;
alter table public.chunk_embeddings enable row level security;
alter table public.open_chunks enable row level security;
alter table public.open_chunk_embeddings enable row level security;

create policy "embedding_spaces: read" on public.embedding_spaces for select to authenticated using (true);
create policy "material_chunks: own" on public.material_chunks for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.material_versions v
                          where v.id = material_version_id and v.material_id = material_chunks.material_id
                            and v.user_id = (select auth.uid())));
create policy "chunk_embeddings: own" on public.chunk_embeddings for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.material_chunks c
                          where c.id = chunk_id and c.user_id = (select auth.uid())));
create policy "open_chunks: read" on public.open_chunks for select to authenticated using (true);
create policy "open_chunk_embeddings: read" on public.open_chunk_embeddings for select to authenticated using (true);

revoke all on public.embedding_spaces, public.material_chunks, public.chunk_embeddings, public.open_chunks,
  public.open_chunk_embeddings from anon;
grant select on public.embedding_spaces, public.open_chunks, public.open_chunk_embeddings to authenticated;
grant select, insert, update, delete on public.material_chunks, public.chunk_embeddings to authenticated;

-- Nearest child passages of the caller's own materials (RLS decides what is visible). The query vector arrives as
-- text ('[0.1, …]'); the space decides its dimension. Iterative scans keep filtered searches complete.
create or replace function public.match_chunks(
  p_query text, p_space smallint, p_k integer default 20,
  p_material_ids uuid[] default null, p_topic_ids uuid[] default null
) returns table (
  chunk_id uuid, parent_id uuid, material_id uuid, material_version_id uuid, page_from integer, page_to integer,
  text text, topic_ids uuid[], verified_topic_ids uuid[], similarity real
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  d integer;
begin
  select s.dim into d from public.embedding_spaces s where s.id = p_space;
  if d is null then
    raise exception 'unknown embedding space %', p_space using errcode = '22023';
  end if;
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  perform set_config('hnsw.ef_search', '100', true);
  return query execute format($q$
    select c.id, c.parent_id, c.material_id, c.material_version_id, c.page_from, c.page_to, c.text,
           c.topic_ids, c.verified_topic_ids,
           (1 - (e.embedding::extensions.vector(%1$s) operator(extensions.<=>) $1::extensions.vector(%1$s)))::real
    from public.chunk_embeddings e
    join public.material_chunks c on c.id = e.chunk_id
    join public.materials m on m.id = c.material_id and m.deleted_at is null
         and m.current_version_id = c.material_version_id
    where e.space_id = %2$s
      and ($2::uuid[] is null or c.material_id = any($2))
      and ($3::uuid[] is null or c.topic_ids && $3)
    order by e.embedding::extensions.vector(%1$s) operator(extensions.<=>) $1::extensions.vector(%1$s)
    limit $4
  $q$, d, p_space)
  using p_query, p_material_ids, p_topic_ids, least(greatest(p_k, 1), 100);
end;
$$;

create or replace function public.match_open_chunks(p_query text, p_space smallint, p_k integer default 10,
  p_language text default null)
returns table (chunk_id uuid, source text, language text, title text, url text, license text, text text,
  similarity real)
language plpgsql stable security invoker set search_path = '' as $$
declare
  d integer;
begin
  select s.dim into d from public.embedding_spaces s where s.id = p_space;
  if d is null then
    raise exception 'unknown embedding space %', p_space using errcode = '22023';
  end if;
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  return query execute format($q$
    select o.id, o.source, o.language, o.title, o.url, o.license, o.text,
           (1 - (e.embedding::extensions.vector(%1$s) operator(extensions.<=>) $1::extensions.vector(%1$s)))::real
    from public.open_chunk_embeddings e
    join public.open_chunks o on o.id = e.chunk_id
    where e.space_id = %2$s and ($2::text is null or o.language = $2)
    order by e.embedding::extensions.vector(%1$s) operator(extensions.<=>) $1::extensions.vector(%1$s)
    limit $3
  $q$, d, p_space)
  using p_query, p_language, least(greatest(p_k, 1), 50);
end;
$$;

revoke all on function public.match_chunks(text, smallint, integer, uuid[], uuid[]) from public, anon;
revoke all on function public.match_open_chunks(text, smallint, integer, text) from public, anon;
grant execute on function public.match_chunks(text, smallint, integer, uuid[], uuid[]) to authenticated;
grant execute on function public.match_open_chunks(text, smallint, integer, text) to authenticated;

-- the background job that splits and embeds a material
alter table public.processing_jobs drop constraint processing_jobs_kind_check;
alter table public.processing_jobs add constraint processing_jobs_kind_check
  check (kind in ('read_document', 'suggest_links', 'check_relevance', 'build_article', 'export_link_labels',
                  'render_original', 'index_material'));
