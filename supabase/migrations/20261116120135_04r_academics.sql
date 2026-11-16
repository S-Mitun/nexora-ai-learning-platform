-- 04R — Academic identity, multi-context workspaces, learning preferences, curriculum catalog.

-- ============================== Catalog (public, read-only) ==============================
create table public.education_levels (
  code  text primary key,
  name  text not null,
  kind  text not null check (kind in ('school', 'higher', 'professional', 'independent')),
  sort  smallint not null
);

create table public.curricula (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  level_code text not null references public.education_levels (code),
  name       text not null,
  kind       text not null check (kind in ('board', 'university', 'exam', 'self')),
  region     text
);

create table public.programmes (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  level_code text not null references public.education_levels (code),
  name       text not null,
  term_kind  text not null check (term_kind in ('class', 'semester', 'year', 'none')),
  term_min   smallint,
  term_max   smallint,
  streams    text[] not null default '{}'
);

create table public.departments (
  id           uuid primary key default gen_random_uuid(),
  programme_id uuid not null references public.programmes (id) on delete cascade,
  code         text not null,
  name         text not null,
  unique (programme_id, code)
);

create table public.catalog_subjects (
  id            uuid primary key default gen_random_uuid(),
  programme_id  uuid not null references public.programmes (id) on delete cascade,
  department_id uuid references public.departments (id) on delete cascade,
  stream        text,
  term_from     smallint,
  term_to       smallint,
  name          text not null,
  code          text
);
create index catalog_subjects_programme_idx on public.catalog_subjects (programme_id, department_id);
create index curricula_level_idx on public.curricula (level_code);
create index programmes_level_idx on public.programmes (level_code);
create index departments_programme_idx on public.departments (programme_id);
create index catalog_subjects_department_idx on public.catalog_subjects (department_id);

alter table public.education_levels enable row level security;
alter table public.curricula        enable row level security;
alter table public.programmes       enable row level security;
alter table public.departments      enable row level security;
alter table public.catalog_subjects enable row level security;

create policy "catalog: read" on public.education_levels for select to authenticated using (true);
create policy "catalog: read" on public.curricula        for select to authenticated using (true);
create policy "catalog: read" on public.programmes       for select to authenticated using (true);
create policy "catalog: read" on public.departments      for select to authenticated using (true);
create policy "catalog: read" on public.catalog_subjects for select to authenticated using (true);
revoke all on public.education_levels, public.curricula, public.programmes, public.departments,
              public.catalog_subjects from anon, authenticated;
grant select on public.education_levels, public.curricula, public.programmes, public.departments,
               public.catalog_subjects to authenticated;

-- ============================== User-owned academic data ==============================
create table public.academic_contexts (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  level_code        text not null references public.education_levels (code),
  curriculum_id     uuid references public.curricula (id),
  custom_curriculum text check (char_length(custom_curriculum) <= 120),
  programme_id      uuid references public.programmes (id),
  department_id     uuid references public.departments (id),
  stream            text check (char_length(stream) <= 60),
  term              smallint check (term between 1 and 20),
  institution       text check (char_length(institution) <= 160),
  title             text not null check (char_length(title) between 1 and 160),
  is_active         boolean not null default false,
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint active_not_archived check (not (is_active and archived_at is not null))
);
create unique index academic_contexts_one_active on public.academic_contexts (user_id) where is_active;
create index academic_contexts_user_idx on public.academic_contexts (user_id, created_at desc);
create index academic_contexts_curriculum_idx on public.academic_contexts (curriculum_id);
create index academic_contexts_programme_idx on public.academic_contexts (programme_id);
create index academic_contexts_department_idx on public.academic_contexts (department_id);
create index academic_contexts_level_idx on public.academic_contexts (level_code);

create trigger academic_contexts_set_updated_at before update on public.academic_contexts
  for each row execute function private.set_updated_at();

alter table public.academic_contexts enable row level security;
create policy "contexts: own" on public.academic_contexts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.academic_contexts from anon;
grant select, insert, update, delete on public.academic_contexts to authenticated;

-- Subjects belong to one academic context (hierarchy below subjects is added in 07R).
create table public.subjects (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id         uuid not null references public.academic_contexts (id) on delete cascade,
  name               text not null check (char_length(name) between 1 and 160),
  code               text check (char_length(code) <= 40),
  catalog_subject_id uuid references public.catalog_subjects (id) on delete set null,
  color              text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  position           integer not null default 0,
  archived_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (context_id, name)
);
create index subjects_context_idx on public.subjects (context_id, position);
create index subjects_user_idx on public.subjects (user_id);
create index subjects_catalog_idx on public.subjects (catalog_subject_id);
create trigger subjects_set_updated_at before update on public.subjects
  for each row execute function private.set_updated_at();

alter table public.subjects enable row level security;
create policy "subjects: own" on public.subjects for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.academic_contexts c where c.id = context_id and c.user_id = (select auth.uid()))
  );
revoke all on public.subjects from anon;
grant select, insert, update, delete on public.subjects to authenticated;

-- Learning preferences: three categories, at least one must stay enabled.
create table public.learning_preferences (
  user_id             uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  reading_notes       boolean not null default true,
  practice_assessment boolean not null default true,
  interactive_visual  boolean not null default true,
  updated_at          timestamptz not null default now(),
  constraint at_least_one_preference check (reading_notes or practice_assessment or interactive_visual)
);
create trigger learning_preferences_set_updated_at before update on public.learning_preferences
  for each row execute function private.set_updated_at();
alter table public.learning_preferences enable row level security;
create policy "preferences: own" on public.learning_preferences for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.learning_preferences from anon;
grant select, insert, update on public.learning_preferences to authenticated;

-- New users get default preferences too.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), 120),
    left(coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'), 1024)
  )
  on conflict (id) do nothing;
  insert into public.learning_preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;
insert into public.learning_preferences (user_id) select id from auth.users on conflict do nothing;

-- ============================== Context operations (RLS-respecting RPCs) ==============================
-- Activate one of the caller's contexts; deactivates the previous one in the same transaction.
create or replace function public.activate_academic_context(p_context_id uuid)
returns public.academic_contexts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ctx public.academic_contexts;
begin
  select * into ctx from public.academic_contexts
   where id = p_context_id and user_id = (select auth.uid()) and archived_at is null;
  if not found then
    raise exception 'context not found or archived' using errcode = 'P0002';
  end if;
  update public.academic_contexts set is_active = false
   where user_id = (select auth.uid()) and is_active and id <> p_context_id;
  update public.academic_contexts set is_active = true where id = p_context_id returning * into ctx;
  return ctx;
end;
$$;

-- Create a context with its subjects atomically, make it active, mark onboarding complete.
create or replace function public.create_academic_context(
  p_level_code text,
  p_title text,
  p_curriculum_id uuid default null,
  p_custom_curriculum text default null,
  p_programme_id uuid default null,
  p_department_id uuid default null,
  p_stream text default null,
  p_term smallint default null,
  p_institution text default null,
  p_catalog_subject_ids uuid[] default '{}',
  p_custom_subjects text[] default '{}'
)
returns public.academic_contexts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ctx public.academic_contexts;
  uid uuid := (select auth.uid());
  pos integer := 0;
  s record;
  custom text;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  update public.academic_contexts set is_active = false where user_id = uid and is_active;
  insert into public.academic_contexts (user_id, level_code, curriculum_id, custom_curriculum, programme_id,
                                        department_id, stream, term, institution, title, is_active)
  values (uid, p_level_code, p_curriculum_id, nullif(trim(p_custom_curriculum), ''), p_programme_id,
          p_department_id, nullif(trim(p_stream), ''), p_term, nullif(trim(p_institution), ''), trim(p_title), true)
  returning * into ctx;

  for s in select cs.id, cs.name, cs.code from public.catalog_subjects cs
            where cs.id = any (coalesce(p_catalog_subject_ids, '{}')) order by cs.name loop
    insert into public.subjects (user_id, context_id, name, code, catalog_subject_id, position)
    values (uid, ctx.id, s.name, s.code, s.id, pos) on conflict (context_id, name) do nothing;
    pos := pos + 1;
  end loop;
  foreach custom in array coalesce(p_custom_subjects, '{}') loop
    if length(trim(custom)) > 0 then
      insert into public.subjects (user_id, context_id, name, position)
      values (uid, ctx.id, left(trim(custom), 160), pos) on conflict (context_id, name) do nothing;
      pos := pos + 1;
    end if;
  end loop;

  update public.user_profiles set onboarding_completed = true where id = uid;
  return ctx;
end;
$$;

revoke all on function public.activate_academic_context(uuid) from public, anon;
revoke all on function public.create_academic_context(text, text, uuid, text, uuid, uuid, text, smallint, text, uuid[], text[])
  from public, anon;
grant execute on function public.activate_academic_context(uuid) to authenticated;
grant execute on function public.create_academic_context(text, text, uuid, text, uuid, uuid, text, smallint, text, uuid[], text[])
  to authenticated;
