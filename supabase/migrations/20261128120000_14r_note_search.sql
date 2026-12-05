-- 14R part 2: search notes by meaning. Each note is split into passages and embedded in the active embedding space
-- (11R), like the student's materials; `notes.embedded` records what was embedded (space + fingerprint of the text)
-- so a changed note is embedded again. Notes are few per student: an exact nearest-neighbour scan (no ANN index) is
-- fast and always correct. Owner-only; the search function is SECURITY INVOKER, so RLS applies.

alter table public.notes add column embedded text check (char_length(embedded) <= 80);

create table public.note_chunks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id     uuid not null references public.notes (id) on delete cascade,
  space_id    smallint not null references public.embedding_spaces (id),
  seq         integer not null check (seq between 1 and 1000),
  text        text not null check (char_length(text) between 1 and 12000),
  embedding   extensions.vector not null,
  created_at  timestamptz not null default now(),
  unique (note_id, space_id, seq)
);
create index note_chunks_user_idx on public.note_chunks (user_id);
create index note_chunks_space_idx on public.note_chunks (space_id);

alter table public.note_chunks enable row level security;
create policy "note_chunks: own" on public.note_chunks for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.notes n where n.id = note_id and n.user_id = (select auth.uid())));
revoke all on public.note_chunks from anon, public;
grant select, insert, update, delete on public.note_chunks to authenticated;

create or replace function public.match_notes(p_query text, p_space smallint, p_context_id uuid, p_k integer default 20)
returns table (note_id uuid, similarity real)
language plpgsql stable security invoker set search_path = '' as $$
declare
  d integer;
begin
  select s.dim into d from public.embedding_spaces s where s.id = p_space;
  if d is null then
    raise exception 'unknown embedding space %', p_space using errcode = '22023';
  end if;
  return query execute format($q$
    select c.note_id, max(1 - (c.embedding::extensions.vector(%1$s)
                             operator(extensions.<=>) $1::extensions.vector(%1$s)))::real as similarity
    from public.note_chunks c
    join public.notes n on n.id = c.note_id and n.context_id = $2
    where c.space_id = %2$s
    group by c.note_id
    order by similarity desc
    limit $3
  $q$, d, p_space)
  using p_query, p_context_id, least(greatest(p_k, 1), 50);
end;
$$;
revoke all on function public.match_notes(text, smallint, uuid, integer) from public, anon;
grant execute on function public.match_notes(text, smallint, uuid, integer) to authenticated;
