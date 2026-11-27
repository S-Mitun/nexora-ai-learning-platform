-- 11R second review: the half-hourly sweep must not repeat work that cannot succeed.
--  * "index": only versions that have some real text (a scan whose pages are all empty produces no passages, so it
--    used to be queued again every 30 minutes for ever).
--  * both kinds: skip a material whose index job failed in the last day (a permanent embedding error would otherwise
--    be retried every 30 minutes). A new upload or link change still queues a job straight away.
create or replace function public.materials_needing_work(p_limit integer default 50)
returns table (user_id uuid, material_id uuid, need text)
language sql stable security definer set search_path = '' as $$
  with recently_failed as (
    select distinct (j.target ->> 'material_id') as material_id
    from public.processing_jobs j
    where j.kind = 'index_material' and j.status = 'failed'
      and coalesce(j.finished_at, j.created_at) > now() - interval '1 day'
  )
  (select distinct c.user_id, c.material_id, 'embed'::text
   from public.material_chunks c
   join public.materials m on m.id = c.material_id and m.deleted_at is null
        and m.current_version_id = c.material_version_id
   where c.kind = 'child'
     and exists (select 1 from public.embedding_spaces s where s.is_active)
     and not exists (select 1 from public.chunk_embeddings e
                     join public.embedding_spaces s on s.id = e.space_id and s.is_active
                     where e.chunk_id = c.id)
     and c.material_id::text not in (select f.material_id from recently_failed f where f.material_id is not null)
   limit least(greatest(p_limit, 1), 500))
  union
  (select m.user_id, m.id, 'index'::text
   from public.materials m
   where m.deleted_at is null and m.current_version_id is not null
     and exists (select 1 from public.material_pages p
                 where p.material_version_id = m.current_version_id and btrim(coalesce(p.text, '')) <> '')
     and not exists (select 1 from public.material_chunks c where c.material_version_id = m.current_version_id)
     and m.id::text not in (select f.material_id from recently_failed f where f.material_id is not null)
   limit least(greatest(p_limit, 1), 500));
$$;
revoke all on function public.materials_needing_work(integer) from public, anon, authenticated;
grant execute on function public.materials_needing_work(integer) to service_role;
