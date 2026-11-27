-- 12R hybrid retrieval: keyword search (pgroonga — works for English, Tamil, Telugu and any other script) next to
-- search by meaning, both with the same scope filters, so the backend can fuse them (RRF).
--
-- Scope filters (all optional, combined with AND):
--   p_context_id    — only materials of this academic workspace (stops wrong-curriculum / other-level leakage)
--   p_subject_ids   — only materials of these subjects
--   p_material_ids  — only these materials
--   p_topic_ids     — only passages tagged with one of these syllabus topics
--   p_verified_only — with p_topic_ids: only passages whose link to the topic the student confirmed
-- Both functions are SECURITY INVOKER: Row Level Security keeps every student to their own passages. They are
-- deliberately NOT granted to service_role (which bypasses RLS) — retrieval always runs as the student.

create extension if not exists pgroonga with schema extensions;

-- one full-text index over passage text (child and parent rows; the functions read child rows only)
create index if not exists material_chunks_text_groonga on public.material_chunks
  using pgroonga (text extensions.pgroonga_text_full_text_search_ops_v2);

-- the subject filter joins materials by subject
create index if not exists materials_context_subject_idx on public.materials (context_id, subject_id)
  where deleted_at is null;

create or replace function public.match_chunks_scoped(
  p_query text, p_space smallint, p_k integer default 30,
  p_material_ids uuid[] default null, p_topic_ids uuid[] default null, p_subject_ids uuid[] default null,
  p_context_id uuid default null, p_verified_only boolean default false
) returns table (
  chunk_id uuid, parent_id uuid, material_id uuid, title text, kind text, subject_id uuid,
  page_from integer, page_to integer, text text, topic_ids uuid[], verified_topic_ids uuid[], score real
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  d integer;
begin
  select s.dim into d from public.embedding_spaces s where s.id = p_space;
  if d is null then
    raise exception 'unknown embedding space %', p_space using errcode = '22023';
  end if;
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);  -- filters never starve the result list
  perform set_config('hnsw.ef_search', '100', true);
  return query execute format($q$
    select c.id, c.parent_id, c.material_id, m.title, m.kind, m.subject_id, c.page_from, c.page_to, c.text,
           c.topic_ids, c.verified_topic_ids,
           (1 - (e.embedding::extensions.vector(%1$s) operator(extensions.<=>) $1::extensions.vector(%1$s)))::real
    from public.chunk_embeddings e
    join public.material_chunks c on c.id = e.chunk_id and c.kind = 'child' and not c.flagged
    join public.materials m on m.id = c.material_id and m.deleted_at is null
         and m.current_version_id = c.material_version_id and m.relevance_status <> 'quarantined'
    where e.space_id = %2$s
      and ($2::uuid[] is null or c.material_id = any($2))
      and ($3::uuid[] is null or (case when $6 then c.verified_topic_ids else c.topic_ids end) && $3)
      and ($4::uuid[] is null or m.subject_id = any($4))
      and ($5::uuid is null or m.context_id = $5)
    order by e.embedding::extensions.vector(%1$s) operator(extensions.<=>) $1::extensions.vector(%1$s)
    limit $7
  $q$, d, p_space)
  using p_query, p_material_ids, p_topic_ids, p_subject_ids, p_context_id, coalesce(p_verified_only, false),
        least(greatest(p_k, 1), 100);
end;
$$;

create or replace function public.keyword_chunks(
  p_terms text[], p_k integer default 30,
  p_material_ids uuid[] default null, p_topic_ids uuid[] default null, p_subject_ids uuid[] default null,
  p_context_id uuid default null, p_verified_only boolean default false
) returns table (
  chunk_id uuid, parent_id uuid, material_id uuid, title text, kind text, subject_id uuid,
  page_from integer, page_to integer, text text, topic_ids uuid[], verified_topic_ids uuid[], score real
)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_terms is null or cardinality(p_terms) = 0 then
    return;
  end if;
  -- pgroonga's relevance score is only computed through its index; small tables would otherwise be scanned
  perform set_config('enable_seqscan', 'off', true);
  return query
    select c.id, c.parent_id, c.material_id, m.title, m.kind, m.subject_id, c.page_from, c.page_to, c.text,
           c.topic_ids, c.verified_topic_ids, extensions.pgroonga_score(c.tableoid, c.ctid)::real
    from public.material_chunks c
    join public.materials m on m.id = c.material_id and m.deleted_at is null
         and m.current_version_id = c.material_version_id and m.relevance_status <> 'quarantined'
    where c.text operator(extensions.&@|) p_terms[1:16]  -- any of the words (OR); terms are data, never query syntax
      and c.kind = 'child' and not c.flagged
      and (p_material_ids is null or c.material_id = any(p_material_ids))
      and (p_topic_ids is null
           or (case when coalesce(p_verified_only, false) then c.verified_topic_ids else c.topic_ids end) && p_topic_ids)
      and (p_subject_ids is null or m.subject_id = any(p_subject_ids))
      and (p_context_id is null or m.context_id = p_context_id)
    order by 12 desc, c.id
    limit least(greatest(p_k, 1), 100);
end;
$$;

revoke all on function public.match_chunks_scoped(text, smallint, integer, uuid[], uuid[], uuid[], uuid, boolean)
  from public, anon;
revoke all on function public.keyword_chunks(text[], integer, uuid[], uuid[], uuid[], uuid, boolean) from public, anon;
grant execute on function public.match_chunks_scoped(text, smallint, integer, uuid[], uuid[], uuid[], uuid, boolean)
  to authenticated;
grant execute on function public.keyword_chunks(text[], integer, uuid[], uuid[], uuid[], uuid, boolean) to authenticated;
