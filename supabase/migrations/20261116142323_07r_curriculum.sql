-- 07R — Canonical syllabus hierarchy (Syllabus Intelligence, part 1).
-- context (regulation) → subject (course code) → syllabus_version → unit → topic → subtopic, plus course
-- outcomes and per-topic progress. Versions are immutable once saved: editing creates a new version so
-- material mappings (08R+) can always point at the exact curriculum they were made against.

alter table public.academic_contexts add column regulation text check (char_length(regulation) <= 60);
alter table public.subjects add column description text check (char_length(description) <= 2000);
alter table public.subjects add column credits numeric(3,1) check (credits >= 0 and credits <= 40);

create table public.syllabus_versions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject_id      uuid not null references public.subjects (id) on delete cascade,
  version_no      integer not null,
  regulation      text check (char_length(regulation) <= 60),
  course_code     text check (char_length(course_code) <= 40),
  course_title    text check (char_length(course_title) <= 200),
  source          text not null check (source in ('manual', 'import', 'import_ai')),
  source_filename text check (char_length(source_filename) <= 255),
  source_text     text check (char_length(source_text) <= 200000),
  is_active       boolean not null default false,
  created_at      timestamptz not null default now(),
  unique (subject_id, version_no)
);
create unique index syllabus_versions_one_active on public.syllabus_versions (subject_id) where is_active;
create index syllabus_versions_user_idx on public.syllabus_versions (user_id);

create table public.syllabus_units (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  version_id  uuid not null references public.syllabus_versions (id) on delete cascade,
  number      smallint not null check (number between 1 and 50),
  title       text not null check (char_length(title) between 1 and 300),
  hours       smallint check (hours between 0 and 200),
  position    smallint not null,
  unique (version_id, position)
);
create index syllabus_units_version_idx on public.syllabus_units (version_id, position);
create index syllabus_units_user_idx on public.syllabus_units (user_id);

create table public.syllabus_topics (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  version_id  uuid not null references public.syllabus_versions (id) on delete cascade,
  unit_id     uuid not null references public.syllabus_units (id) on delete cascade,
  parent_id   uuid references public.syllabus_topics (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 400),
  position    smallint not null
);
create index syllabus_topics_unit_idx on public.syllabus_topics (unit_id, position);
create index syllabus_topics_version_idx on public.syllabus_topics (version_id);
create index syllabus_topics_parent_idx on public.syllabus_topics (parent_id);
create index syllabus_topics_user_idx on public.syllabus_topics (user_id);

create table public.course_outcomes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  version_id  uuid not null references public.syllabus_versions (id) on delete cascade,
  code        text not null check (char_length(code) <= 20),
  description text not null check (char_length(description) between 1 and 1000),
  position    smallint not null
);
create index course_outcomes_version_idx on public.course_outcomes (version_id, position);
create index course_outcomes_user_idx on public.course_outcomes (user_id);

create table public.topic_progress (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  topic_id   uuid not null references public.syllabus_topics (id) on delete cascade,
  status     text not null check (status in ('not_started', 'in_progress', 'completed')),
  updated_at timestamptz not null default now(),
  primary key (user_id, topic_id)
);
create index topic_progress_topic_idx on public.topic_progress (topic_id);
create trigger topic_progress_set_updated_at before update on public.topic_progress
  for each row execute function private.set_updated_at();

-- Relevance-guard input (07R part): curated vocabulary of the context; embedding added in 11R.
create table public.context_profiles (
  context_id   uuid primary key references public.academic_contexts (id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  terms        text[] not null default '{}',
  refreshed_at timestamptz not null default now()
);
create index context_profiles_user_idx on public.context_profiles (user_id);

-- RLS -------------------------------------------------------------------------------------------
alter table public.syllabus_versions enable row level security;
alter table public.syllabus_units    enable row level security;
alter table public.syllabus_topics   enable row level security;
alter table public.course_outcomes   enable row level security;
alter table public.topic_progress    enable row level security;
alter table public.context_profiles  enable row level security;

create policy "syllabus_versions: own" on public.syllabus_versions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.subjects s where s.id = subject_id and s.user_id = (select auth.uid())));
create policy "syllabus_units: own" on public.syllabus_units for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.syllabus_versions v where v.id = version_id and v.user_id = (select auth.uid())));
create policy "syllabus_topics: own" on public.syllabus_topics for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.syllabus_units u where u.id = unit_id and u.version_id = syllabus_topics.version_id
                          and u.user_id = (select auth.uid())));
create policy "course_outcomes: own" on public.course_outcomes for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.syllabus_versions v where v.id = version_id and v.user_id = (select auth.uid())));
create policy "topic_progress: own" on public.topic_progress for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.syllabus_topics t where t.id = topic_id and t.user_id = (select auth.uid())));
create policy "context_profiles: own" on public.context_profiles for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c where c.id = context_id and c.user_id = (select auth.uid())));

revoke all on public.syllabus_versions, public.syllabus_units, public.syllabus_topics, public.course_outcomes,
              public.topic_progress, public.context_profiles from anon;
-- Saved versions are immutable for users (no UPDATE/DELETE); only activation switches via RPC.
grant select, insert on public.syllabus_versions, public.syllabus_units, public.syllabus_topics,
                         public.course_outcomes to authenticated;
grant update (is_active) on public.syllabus_versions to authenticated;
grant select, insert, update on public.topic_progress, public.context_profiles to authenticated;

-- Atomic save of a whole syllabus version ----------------------------------------------------
-- p_payload: {regulation, course_code, course_title, source, source_filename, source_text, activate,
--             units:[{number,title,hours,topics:[{title, subtopics:[title,…]}]}], outcomes:[{code,description}]}
create or replace function public.save_syllabus_version(p_subject_id uuid, p_payload jsonb)
returns public.syllabus_versions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  subj public.subjects;
  ver public.syllabus_versions;
  unit_row public.syllabus_units;
  topic_row public.syllabus_topics;
  u jsonb; t jsonb; st jsonb; o jsonb;
  upos integer := 0; tpos integer; spos integer; opos integer := 0;
  topic_count integer := 0;
  activate boolean := coalesce((p_payload ->> 'activate')::boolean, true);
begin
  select * into subj from public.subjects where id = p_subject_id and user_id = uid;
  if not found then
    raise exception 'subject not found' using errcode = 'P0002';
  end if;
  if jsonb_array_length(coalesce(p_payload -> 'units', '[]'::jsonb)) = 0 then
    raise exception 'a syllabus needs at least one unit' using errcode = '22023';
  end if;

  if activate then
    update public.syllabus_versions set is_active = false where subject_id = p_subject_id and is_active;
  end if;
  insert into public.syllabus_versions (user_id, subject_id, version_no, regulation, course_code, course_title, source,
                                        source_filename, source_text, is_active)
  values (uid, p_subject_id,
          coalesce((select max(version_no) from public.syllabus_versions where subject_id = p_subject_id), 0) + 1,
          nullif(trim(p_payload ->> 'regulation'), ''), nullif(trim(p_payload ->> 'course_code'), ''),
          nullif(trim(p_payload ->> 'course_title'), ''), coalesce(p_payload ->> 'source', 'manual'),
          nullif(p_payload ->> 'source_filename', ''), left(p_payload ->> 'source_text', 200000), activate)
  returning * into ver;

  for u in select * from jsonb_array_elements(p_payload -> 'units') loop
    upos := upos + 1;
    insert into public.syllabus_units (user_id, version_id, number, title, hours, position)
    values (uid, ver.id, coalesce((u ->> 'number')::smallint, upos), left(trim(u ->> 'title'), 300),
            (u ->> 'hours')::smallint, upos)
    returning * into unit_row;
    tpos := 0;
    for t in select * from jsonb_array_elements(coalesce(u -> 'topics', '[]'::jsonb)) loop
      tpos := tpos + 1;
      topic_count := topic_count + 1;
      insert into public.syllabus_topics (user_id, version_id, unit_id, title, position)
      values (uid, ver.id, unit_row.id, left(trim(t ->> 'title'), 400), tpos)
      returning * into topic_row;
      spos := 0;
      for st in select * from jsonb_array_elements(coalesce(t -> 'subtopics', '[]'::jsonb)) loop
        spos := spos + 1;
        insert into public.syllabus_topics (user_id, version_id, unit_id, parent_id, title, position)
        values (uid, ver.id, unit_row.id, topic_row.id, left(trim(st #>> '{}'), 400), spos);
      end loop;
    end loop;
  end loop;

  for o in select * from jsonb_array_elements(coalesce(p_payload -> 'outcomes', '[]'::jsonb)) loop
    opos := opos + 1;
    insert into public.course_outcomes (user_id, version_id, code, description, position)
    values (uid, ver.id, left(coalesce(nullif(trim(o ->> 'code'), ''), 'CO' || opos), 20), left(trim(o ->> 'description'), 1000), opos);
  end loop;

  if nullif(trim(p_payload ->> 'course_code'), '') is not null and subj.code is null then
    update public.subjects set code = left(trim(p_payload ->> 'course_code'), 40) where id = subj.id;
  end if;

  insert into public.learning_events (user_id, context_id, subject_id, event_type, entity_type, entity_id, payload)
  values (uid, subj.context_id, subj.id, 'syllabus.imported', 'syllabus_version', ver.id,
          jsonb_build_object('subject', subj.name, 'version', ver.version_no, 'units', upos, 'topics', topic_count,
                             'source', ver.source));
  return ver;
end;
$$;

create or replace function public.activate_syllabus_version(p_version_id uuid)
returns public.syllabus_versions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ver public.syllabus_versions;
begin
  select * into ver from public.syllabus_versions where id = p_version_id and user_id = (select auth.uid());
  if not found then
    raise exception 'version not found' using errcode = 'P0002';
  end if;
  update public.syllabus_versions set is_active = false where subject_id = ver.subject_id and is_active and id <> ver.id;
  update public.syllabus_versions set is_active = true where id = ver.id returning * into ver;
  return ver;
end;
$$;

-- Per-subject curriculum overview for a context (active versions only).
create or replace function public.curriculum_overview(p_context_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'subject_id', s.id, 'name', s.name, 'code', s.code, 'position', s.position,
    'version_id', v.id, 'version_no', v.version_no, 'regulation', v.regulation, 'course_code', v.course_code,
    'units', (select count(*) from public.syllabus_units u where u.version_id = v.id),
    'topics', (select count(*) from public.syllabus_topics t where t.version_id = v.id and t.parent_id is null),
    'completed', (select count(*) from public.syllabus_topics t join public.topic_progress p on p.topic_id = t.id
                  where t.version_id = v.id and t.parent_id is null and p.status = 'completed'),
    'in_progress', (select count(*) from public.syllabus_topics t join public.topic_progress p on p.topic_id = t.id
                    where t.version_id = v.id and t.parent_id is null and p.status = 'in_progress'),
    'outcomes', (select count(*) from public.course_outcomes c where c.version_id = v.id)
  ) order by s.position, s.name), '[]'::jsonb)
  from public.subjects s
  left join public.syllabus_versions v on v.subject_id = s.id and v.is_active
  where s.context_id = p_context_id and s.archived_at is null;
$$;

revoke all on function public.save_syllabus_version(uuid, jsonb) from public, anon;
revoke all on function public.activate_syllabus_version(uuid) from public, anon;
revoke all on function public.curriculum_overview(uuid) from public, anon;
grant execute on function public.save_syllabus_version(uuid, jsonb) to authenticated;
grant execute on function public.activate_syllabus_version(uuid) to authenticated;
grant execute on function public.curriculum_overview(uuid) to authenticated;
