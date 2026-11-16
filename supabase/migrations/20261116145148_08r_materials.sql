-- 08R — Materials hub: private storage, materials + versions, many-to-many topic mappings with audit.

-- Private bucket: paths are {user_id}/{context_id}/{material_id}/v{n}/{file}; never public.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('materials', 'materials', false, 52428800, array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword', 'application/vnd.ms-powerpoint',
  'image/png', 'image/jpeg', 'image/webp', 'text/plain'])
on conflict (id) do nothing;

create policy "materials bucket: owner read" on storage.objects for select to authenticated
  using (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "materials bucket: owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "materials bucket: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Materials ----------------------------------------------------------------------------------------
create table public.materials (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id         uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id         uuid references public.subjects (id) on delete set null,
  title              text not null check (char_length(title) between 1 and 200),
  description        text check (char_length(description) <= 2000),
  kind               text not null check (kind in ('pdf', 'docx', 'pptx', 'doc', 'ppt', 'image', 'txt')),
  status             text not null default 'uploaded'
                       check (status in ('uploaded', 'processing', 'ready', 'failed', 'needs_conversion')),
  relevance_status   text not null default 'pending' check (relevance_status in ('pending', 'accepted', 'quarantined', 'kept')),
  language           text,
  current_version_id uuid,
  deleted_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index materials_context_idx on public.materials (context_id, created_at desc);
create index materials_subject_idx on public.materials (subject_id);
create index materials_user_idx on public.materials (user_id);
create trigger materials_set_updated_at before update on public.materials
  for each row execute function private.set_updated_at();

create table public.material_versions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  material_id       uuid not null references public.materials (id) on delete cascade,
  version_no        integer not null check (version_no >= 1),
  storage_path      text not null unique,
  original_filename text not null check (char_length(original_filename) <= 255),
  mime              text not null,
  size_bytes        bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  sha256            text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  page_count        integer check (page_count >= 0),
  created_at        timestamptz not null default now(),
  unique (material_id, version_no)
);
create index material_versions_material_idx on public.material_versions (material_id, version_no desc);
create index material_versions_hash_idx on public.material_versions (user_id, sha256);

alter table public.materials add constraint materials_current_version_fk
  foreign key (current_version_id) references public.material_versions (id) on delete set null;
create index materials_current_version_idx on public.materials (current_version_id);

-- Many-to-many material ↔ syllabus topic, with exact location, method, confidence and review status.
create table public.material_topic_mappings (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  material_id         uuid not null references public.materials (id) on delete cascade,
  material_version_id uuid references public.material_versions (id) on delete set null,
  topic_id            uuid not null references public.syllabus_topics (id) on delete cascade,
  syllabus_version_id uuid not null references public.syllabus_versions (id) on delete cascade,
  location_kind       text not null default 'page' check (location_kind in ('page', 'slide', 'whole')),
  location_from       integer check (location_from >= 1),
  location_to         integer check (location_to >= 1),
  method              text not null check (method in ('manual', 'automatic', 'corrected')),
  confidence          numeric(4,3) check (confidence between 0 and 1),
  status              text not null check (status in ('suggested', 'verified', 'rejected', 'needs_review')),
  note                text check (char_length(note) <= 500),
  verified_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint location_order check (location_to is null or location_from is null or location_to >= location_from),
  unique (material_id, topic_id)
);
create index mtm_material_idx on public.material_topic_mappings (material_id);
create index mtm_topic_idx on public.material_topic_mappings (topic_id);
create index mtm_status_idx on public.material_topic_mappings (user_id, status);
create index mtm_version_idx on public.material_topic_mappings (material_version_id);
create index mtm_syllabus_idx on public.material_topic_mappings (syllabus_version_id);
create trigger mtm_set_updated_at before update on public.material_topic_mappings
  for each row execute function private.set_updated_at();

-- Append-only audit of every mapping decision (who/what/when/before/after).
create table public.material_mapping_history (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mapping_id  uuid references public.material_topic_mappings (id) on delete set null,
  material_id uuid not null references public.materials (id) on delete cascade,
  topic_id    uuid,
  action      text not null check (action in ('created', 'updated', 'verified', 'rejected', 'removed')),
  before      jsonb,
  after       jsonb,
  created_at  timestamptz not null default now()
);
create index mmh_material_idx on public.material_mapping_history (material_id, created_at desc);
create index mmh_mapping_idx on public.material_mapping_history (mapping_id);
create index mmh_user_idx on public.material_mapping_history (user_id);

-- RLS ---------------------------------------------------------------------------------------------
alter table public.materials enable row level security;
alter table public.material_versions enable row level security;
alter table public.material_topic_mappings enable row level security;
alter table public.material_mapping_history enable row level security;

create policy "materials: own" on public.materials for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.academic_contexts c where c.id = context_id and c.user_id = (select auth.uid()))
    and (subject_id is null or exists (select 1 from public.subjects s where s.id = subject_id and s.context_id = materials.context_id))
  );
create policy "material_versions: own" on public.material_versions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.materials m where m.id = material_id and m.user_id = (select auth.uid()))
              and storage_path like ((select auth.uid())::text || '/%'));
-- A mapping may only point at a topic of the same academic context as the material.
create policy "mappings: own, same context" on public.material_topic_mappings for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.materials m
      join public.syllabus_topics t on t.id = topic_id
      join public.syllabus_versions v on v.id = t.version_id and v.id = syllabus_version_id
      join public.subjects s on s.id = v.subject_id
      where m.id = material_id and m.user_id = (select auth.uid()) and s.context_id = m.context_id)
  );
create policy "mapping_history: read own" on public.material_mapping_history for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "mapping_history: append own" on public.material_mapping_history for insert to authenticated
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.materials m where m.id = material_id and m.user_id = (select auth.uid())));

revoke all on public.materials, public.material_versions, public.material_topic_mappings,
              public.material_mapping_history from anon;
grant select, insert, update, delete on public.materials, public.material_topic_mappings to authenticated;
grant select, insert, delete on public.material_versions to authenticated;
grant select, insert on public.material_mapping_history to authenticated;

-- Aggregates -----------------------------------------------------------------------------------------
-- Per-subject materials overview (+ unmapped) for My Learning / Materials hub.
create or replace function public.materials_overview(p_context_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with live as (
    select m.* from public.materials m where m.context_id = p_context_id and m.deleted_at is null
  ), mapped as (
    select distinct mtm.material_id from public.material_topic_mappings mtm
    join live on live.id = mtm.material_id where mtm.status <> 'rejected'
  )
  select jsonb_build_object(
    'total', (select count(*) from live),
    'unmapped', (select count(*) from live where id not in (select material_id from mapped)),
    'no_subject', (select count(*) from live where subject_id is null),
    'needs_review', (select count(*) from public.material_topic_mappings mtm join live on live.id = mtm.material_id
                     where mtm.status in ('suggested', 'needs_review')),
    'subjects', coalesce((
      select jsonb_agg(jsonb_build_object('subject_id', s.id, 'name', s.name,
        'materials', (select count(*) from live where live.subject_id = s.id),
        'unmapped', (select count(*) from live where live.subject_id = s.id and live.id not in (select material_id from mapped))
      ) order by s.position, s.name)
      from public.subjects s where s.context_id = p_context_id and s.archived_at is null), '[]'::jsonb)
  );
$$;

-- Topic coverage for a subject's current syllabus: how many live materials are verified per topic.
create or replace function public.topic_coverage(p_subject_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'topic_id', t.id, 'title', t.title, 'unit_number', u.number, 'unit_title', u.title,
    'verified', (select count(*) from public.material_topic_mappings mtm join public.materials m on m.id = mtm.material_id
                 where mtm.topic_id = t.id and mtm.status = 'verified' and m.deleted_at is null),
    'pending', (select count(*) from public.material_topic_mappings mtm join public.materials m on m.id = mtm.material_id
                where mtm.topic_id = t.id and mtm.status in ('suggested', 'needs_review') and m.deleted_at is null)
  ) order by u.position, t.position), '[]'::jsonb)
  from public.syllabus_versions v
  join public.syllabus_units u on u.version_id = v.id
  join public.syllabus_topics t on t.unit_id = u.id and t.parent_id is null
  where v.subject_id = p_subject_id and v.is_active;
$$;

revoke all on function public.materials_overview(uuid) from public, anon;
revoke all on function public.topic_coverage(uuid) from public, anon;
grant execute on function public.materials_overview(uuid) to authenticated;
grant execute on function public.topic_coverage(uuid) to authenticated;
