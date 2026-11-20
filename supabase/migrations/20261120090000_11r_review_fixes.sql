-- 11R review fixes.
-- 1. Passages from pages that contain instructions to an AI (09R safety check) are marked `flagged` and never returned
--    by search — 09R promised they stay out of AI answers, and 13R will answer from search results.
-- 2. Search also skips materials the relevance guard quarantined (10R: off-topic files stay out until the student
--    decides).
-- 3. The re-embed sweep also finds readable materials that have no passages at all (a new version uploaded while an
--    older one was being indexed, or files read before 11R), so they are indexed, not only embedded.

alter table public.material_chunks add column flagged boolean not null default false;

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
         and m.current_version_id = c.material_version_id and m.relevance_status <> 'quarantined'
    where e.space_id = %2$s
      and not c.flagged
      and ($2::uuid[] is null or c.material_id = any($2))
      and ($3::uuid[] is null or c.topic_ids && $3)
    order by e.embedding::extensions.vector(%1$s) operator(extensions.<=>) $1::extensions.vector(%1$s)
    limit $4
  $q$, d, p_space)
  using p_query, p_material_ids, p_topic_ids, least(greatest(p_k, 1), 100);
end;
$$;

-- (a new function: the earlier materials_missing_vectors() stays, unused — nothing is dropped)
create or replace function public.materials_needing_work(p_limit integer default 50)
returns table (user_id uuid, material_id uuid, need text)
language sql stable security definer set search_path = '' as $$
  (select distinct c.user_id, c.material_id, 'embed'::text
   from public.material_chunks c
   join public.materials m on m.id = c.material_id and m.deleted_at is null
        and m.current_version_id = c.material_version_id
   where c.kind = 'child'
     and exists (select 1 from public.embedding_spaces s where s.is_active)
     and not exists (select 1 from public.chunk_embeddings e
                     join public.embedding_spaces s on s.id = e.space_id and s.is_active
                     where e.chunk_id = c.id)
   limit least(greatest(p_limit, 1), 500))
  union
  (select m.user_id, m.id, 'index'::text
   from public.materials m
   where m.deleted_at is null and m.current_version_id is not null
     and exists (select 1 from public.material_pages p where p.material_version_id = m.current_version_id)
     and not exists (select 1 from public.material_chunks c where c.material_version_id = m.current_version_id)
   limit least(greatest(p_limit, 1), 500));
$$;
revoke all on function public.materials_needing_work(integer) from public, anon, authenticated;
grant execute on function public.materials_needing_work(integer) to service_role;
