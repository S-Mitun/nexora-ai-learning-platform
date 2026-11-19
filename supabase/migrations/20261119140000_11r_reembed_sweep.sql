-- 11R: which materials still have passages without a vector in the active embedding space (after reading problems,
-- rate limits, or when the active model changes). Server-only: the worker calls it and then queues one embedding job
-- per material, acting for that material's student.
create or replace function public.materials_missing_vectors(p_limit integer default 50)
returns table (user_id uuid, material_id uuid)
language sql stable security definer set search_path = '' as $$
  select distinct c.user_id, c.material_id
  from public.material_chunks c
  join public.materials m on m.id = c.material_id and m.deleted_at is null
       and m.current_version_id = c.material_version_id
  where c.kind = 'child'
    and exists (select 1 from public.embedding_spaces s where s.is_active)
    and not exists (select 1 from public.chunk_embeddings e
                    join public.embedding_spaces s on s.id = e.space_id and s.is_active
                    where e.chunk_id = c.id)
  limit least(greatest(p_limit, 1), 500);
$$;
revoke all on function public.materials_missing_vectors(integer) from public, anon, authenticated;
grant execute on function public.materials_missing_vectors(integer) to service_role;
