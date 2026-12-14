-- 19R Mind maps and knowledge graph (inside the Pathways hub since U2).
-- concept_maps           one map of a topic, unit or subject: nodes and edges as JSON. 'ai' maps are made by Nexora
--                        (syllabus structure, key phrases and relations the AI found; each AI node and edge keeps the
--                        passage ids and the exact words that prove it). 'mine' maps are the student's own, or their
--                        edited copy of an AI map.
-- concept_map_versions   every saved state of a map. Written only by a trigger, so a student (or a second browser
--                        tab) can never overwrite or change an earlier version. The newest 50 are kept.
-- topic_prerequisites    "learn B before A" between two syllabus topics, with the reason, the confidence in words, the
--                        quoted evidence, and the student's decision (confirmed or removed). 22R pathways use these.
-- prerequisite_labels    the student's answers on the labelling screen, one per pair of topics. They are kept apart
--                        from the edges because they are the training data of a future prerequisite model.
-- Owner-only (RLS), with ownership checks on every reference.

create table public.concept_maps (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  unit_id     uuid references public.syllabus_units (id) on delete set null,
  topic_id    uuid references public.syllabus_topics (id) on delete set null,
  copied_from uuid references public.concept_maps (id) on delete set null,
  scope       text not null check (scope in ('topic', 'unit', 'subject', 'free')),
  origin      text not null check (origin in ('ai', 'mine')),
  grounding   text not null check (grounding in ('material', 'general', 'syllabus', 'mine')),
  level       text not null default 'moderate' check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  title       text not null check (char_length(title) between 1 and 200),
  graph       jsonb not null default '{"nodes": [], "edges": []}'::jsonb
              check (coalesce(jsonb_typeof(graph -> 'nodes'), '') = 'array'
                     and coalesce(jsonb_typeof(graph -> 'edges'), '') = 'array'
                     and pg_column_size(graph) <= 1048576),
  report      jsonb not null default '{}'::jsonb
              check (jsonb_typeof(report) = 'object' and pg_column_size(report) <= 16384),
  node_count  integer not null default 0 check (node_count between 0 and 400),
  edge_count  integer not null default 0 check (edge_count between 0 and 1000),
  rev         integer not null default 1 check (rev >= 1),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index concept_maps_user_idx on public.concept_maps (user_id, context_id, updated_at desc);
create index concept_maps_context_idx on public.concept_maps (context_id);
create index concept_maps_subject_idx on public.concept_maps (subject_id) where subject_id is not null;
create index concept_maps_unit_idx on public.concept_maps (unit_id) where unit_id is not null;
create index concept_maps_topic_idx on public.concept_maps (topic_id) where topic_id is not null;
create index concept_maps_copied_idx on public.concept_maps (copied_from) where copied_from is not null;

create table public.concept_map_versions (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references auth.users (id) on delete cascade,
  map_id   uuid not null references public.concept_maps (id) on delete cascade,
  rev      integer not null check (rev >= 1),
  title    text not null check (char_length(title) between 1 and 200),
  graph    jsonb not null,
  saved_at timestamptz not null default now(),
  unique (map_id, rev)
);
create index concept_map_versions_user_idx on public.concept_map_versions (user_id);

create table public.topic_prerequisites (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id     uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id     uuid not null references public.subjects (id) on delete cascade,
  topic_id       uuid not null references public.syllabus_topics (id) on delete cascade,  -- the later topic
  needs_topic_id uuid not null references public.syllabus_topics (id) on delete cascade,  -- learn this one first
  basis          text not null check (basis in ('order', 'shared_words', 'quote', 'quote_and_order', 'student')),
  confidence     text not null check (confidence in ('low', 'medium', 'high')),
  shared         text check (char_length(shared) <= 200),  -- the words the two topics share (basis shared_words)
  evidence       jsonb not null default '[]'::jsonb
                 check (jsonb_typeof(evidence) = 'array' and pg_column_size(evidence) <= 16384),
  status         text not null default 'suggested' check (status in ('suggested', 'confirmed', 'removed')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, topic_id, needs_topic_id),
  check (topic_id <> needs_topic_id)
);
create index topic_prerequisites_subject_idx on public.topic_prerequisites (subject_id);
create index topic_prerequisites_context_idx on public.topic_prerequisites (context_id);
create index topic_prerequisites_topic_idx on public.topic_prerequisites (topic_id);
create index topic_prerequisites_needs_idx on public.topic_prerequisites (needs_topic_id);

create table public.prerequisite_labels (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id       uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id       uuid not null references public.subjects (id) on delete cascade,
  topic_id         uuid not null references public.syllabus_topics (id) on delete cascade,
  needs_topic_id   uuid not null references public.syllabus_topics (id) on delete cascade,
  decision         text not null check (decision in ('confirm', 'remove', 'reverse')),
  shown_basis      text not null check (char_length(shown_basis) <= 40),       -- what the student was shown
  shown_confidence text not null check (shown_confidence in ('low', 'medium', 'high')),
  labelled_at      timestamptz not null default now(),
  unique (user_id, topic_id, needs_topic_id),
  check (topic_id <> needs_topic_id)
);
create index prerequisite_labels_context_idx on public.prerequisite_labels (context_id);
create index prerequisite_labels_subject_idx on public.prerequisite_labels (subject_id);
create index prerequisite_labels_topic_idx on public.prerequisite_labels (topic_id);
create index prerequisite_labels_needs_idx on public.prerequisite_labels (needs_topic_id);

-- RLS ---------------------------------------------------------------------------------------------
alter table public.concept_maps enable row level security;
alter table public.concept_map_versions enable row level security;
alter table public.topic_prerequisites enable row level security;
alter table public.prerequisite_labels enable row level security;

create policy "concept_maps: own" on public.concept_maps for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (unit_id is null or exists (select 1 from public.syllabus_units u
                                              where u.id = unit_id and u.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid()))));
create policy "concept_map_versions: read own" on public.concept_map_versions for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "topic_prerequisites: own" on public.topic_prerequisites for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and exists (select 1 from public.subjects s
                          where s.id = subject_id and s.user_id = (select auth.uid()))
              and exists (select 1 from public.syllabus_topics t
                          where t.id = topic_id and t.user_id = (select auth.uid()))
              and exists (select 1 from public.syllabus_topics n
                          where n.id = needs_topic_id and n.user_id = (select auth.uid())));
create policy "prerequisite_labels: own" on public.prerequisite_labels for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and exists (select 1 from public.subjects s
                          where s.id = subject_id and s.user_id = (select auth.uid()))
              and exists (select 1 from public.syllabus_topics t
                          where t.id = topic_id and t.user_id = (select auth.uid()))
              and exists (select 1 from public.syllabus_topics n
                          where n.id = needs_topic_id and n.user_id = (select auth.uid())));

revoke all on public.concept_maps, public.concept_map_versions, public.topic_prerequisites,
              public.prerequisite_labels from anon, authenticated, public;
grant select, insert, update, delete on public.concept_maps, public.topic_prerequisites, public.prerequisite_labels
  to authenticated;
grant select on public.concept_map_versions to authenticated;  -- written only by the trigger below

create trigger concept_maps_updated_at before update on public.concept_maps
  for each row execute function private.set_updated_at();
create trigger topic_prerequisites_updated_at before update on public.topic_prerequisites
  for each row execute function private.set_updated_at();

-- Versions: the drawing may change only together with the next version number, and each state is copied aside.
create or replace function private.check_concept_map_rev() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.rev <> old.rev and new.rev <> old.rev + 1 then
    raise exception 'a map version can only go up by one' using errcode = 'P0001';
  end if;
  if new.graph is distinct from old.graph and new.rev = old.rev then
    raise exception 'a changed map needs a new version' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.check_concept_map_rev() from public, anon, authenticated;
create trigger concept_maps_check_rev before update on public.concept_maps
  for each row execute function private.check_concept_map_rev();

-- A copy may only name a map of the same student. A policy on concept_maps cannot look into concept_maps itself (it would
-- call itself without end), so a trigger checks it. A map that does not exist and a map of someone else give the same
-- answer. When the first map is deleted the reference is set to null, which is always allowed.
create or replace function private.check_concept_map_copy() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.copied_from is not null and not exists (
    select 1 from public.concept_maps m where m.id = new.copied_from and m.user_id = new.user_id
  ) then
    raise exception 'the copied map was not found' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.check_concept_map_copy() from public, anon, authenticated;
create trigger concept_maps_check_copy before insert or update of copied_from, user_id on public.concept_maps
  for each row execute function private.check_concept_map_copy();

create or replace function private.keep_concept_map_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.rev = old.rev then
      return null;
    end if;
  end if;
  insert into public.concept_map_versions (user_id, map_id, rev, title, graph)
  values (new.user_id, new.id, new.rev, new.title, new.graph)
  on conflict (map_id, rev) do nothing;
  delete from public.concept_map_versions v where v.map_id = new.id and v.rev <= new.rev - 50;
  return null;
end;
$$;
revoke all on function private.keep_concept_map_version() from public, anon, authenticated;
create trigger concept_maps_keep_version after insert or update on public.concept_maps
  for each row execute function private.keep_concept_map_version();
