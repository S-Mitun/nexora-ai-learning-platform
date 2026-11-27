-- 12R evaluation result: ranking keyword hits by *how many different question words* they contain (longer words
-- count more), with pgroonga's match count only breaking ties, beats ranking by match count alone in English, Tamil and
-- Telugu (ml/retrieval_eval/report.json). Raw counts favoured long passages repeating one common word.
-- Same signature; the score is coverage × 1000 + match count.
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
  perform set_config('enable_seqscan', 'off', true);  -- pgroonga's match count is only computed through its index
  return query
    select c.id, c.parent_id, c.material_id, m.title, m.kind, m.subject_id, c.page_from, c.page_to, c.text,
           c.topic_ids, c.verified_topic_ids,
           ((select coalesce(sum(char_length(t)), 0) from unnest(p_terms[1:16]) as t
             where c.text operator(extensions.&@) t) * 1000
            + extensions.pgroonga_score(c.tableoid, c.ctid))::real
    from public.material_chunks c
    join public.materials m on m.id = c.material_id and m.deleted_at is null
         and m.current_version_id = c.material_version_id and m.relevance_status <> 'quarantined'
    where c.text operator(extensions.&@|) p_terms[1:16]  -- any of the words; terms are data, never query syntax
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
