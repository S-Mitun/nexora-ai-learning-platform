-- Plan 1, Task 7: the school catalogue for classes 1 to 6, CBSE (NCERT) and Tamil Nadu (SCERT), with each class's
-- official syllabus.
-- Adds rows, a table and a column; also drops and re-adds the unit and topic title checks (up to 1000 characters) and
-- replaces save_syllabus_version. No row is changed or deleted, and every statement is safe to run twice.
--
-- Found before this migration: the programme SCHOOL_PRIMARY_MIDDLE ("Classes 6-8", 04R) exists, but its subjects were
-- seeded without a board or a source and were retired in 14R, so no class 6 subject is suggested today, and nothing
-- below class 6 exists. Added here: the programme SCHOOL_PRIMARY "Classes 1-5", two sources, the subjects of each class
-- and board (class 6 under SCHOOL_PRIMARY_MIDDLE, term 6 only), the table official_syllabi and
-- syllabus_topics.official_key.
--
-- official_syllabi is filled by the load SQL that ml/school_catalog/build.py writes (run with the server key after this
-- migration). Onboarding copies a class's official syllabus into each picked subject with save_syllabus_version and
-- source 'official'; every copied topic and subtopic keeps its official key ("ncert:aejm1:3", "tn:maths:1:C-1.9:1"),
-- so content can later be shared between students on the same official topic.

-- ============================== Programme and sources ==============================
insert into public.programmes (code, level_code, name, term_kind, term_min, term_max, streams)
values ('SCHOOL_PRIMARY', 'school', 'Classes 1-5', 'class', 1, 5, '{}')
on conflict (code) do nothing;

insert into public.catalog_sources (id, title, url, academic_year, regulation, verified_on, note) values
  ('ncert_2026', 'NCERT textbooks, English medium, classes 1 to 6 (reprint 2026-27)', 'https://ncert.nic.in/textbook.php',
   '2026-27', null, '2026-12-15', 'The syllabus of a class is the contents page of its book: one topic per chapter.'),
  ('tn_scert_2025', 'Tamil Nadu SCERT: Proposed Draft Syllabus, Tamil Nadu Curriculum Framework 2025, classes 1 to 8',
   'https://tnschools.gov.in/', null, null, '2026-12-15', 'draft, Tamil Nadu State Education Policy 2025')
on conflict (id) do nothing;

-- ============================== Subjects per class and board ==============================
-- One row per subject and class range; each subject is [name] (all are part of the class's scheme, so all are core).
insert into public.catalog_subjects
  (curriculum_id, programme_id, department_id, term_from, term_to, name, code, kind, source_id)
select c.id, p.id, null, e.term_from, e.term_to, x.item ->> 0, null, 'core', e.source
from (values
  ('CBSE', 'SCHOOL_PRIMARY', 1, 5, 'ncert_2026', '[["English"],["Mathematics"]]'),
  ('CBSE', 'SCHOOL_PRIMARY', 3, 5, 'ncert_2026', '[["The World Around Us"]]'),
  ('CBSE', 'SCHOOL_PRIMARY_MIDDLE', 6, 6, 'ncert_2026', '[["English"],["Mathematics"],["Science"],["Social Science"]]'),
  ('TN_STATE', 'SCHOOL_PRIMARY', 1, 5, 'tn_scert_2025', '[["Tamil"],["English"],["Mathematics"]]'),
  ('TN_STATE', 'SCHOOL_PRIMARY', 1, 2, 'tn_scert_2025', '[["Environmental Science"]]'),
  ('TN_STATE', 'SCHOOL_PRIMARY', 3, 5, 'tn_scert_2025', '[["Science"],["Social Science"]]'),
  ('TN_STATE', 'SCHOOL_PRIMARY_MIDDLE', 6, 6, 'tn_scert_2025',
   '[["Tamil"],["English"],["Mathematics"],["Science"],["Social Science"]]')
) as e(curriculum, programme, term_from, term_to, source, subjects)
cross join lateral jsonb_array_elements(e.subjects::jsonb) as x(item)
join public.curricula c on c.code = e.curriculum
join public.programmes p on p.code = e.programme
where not exists (
  select 1 from public.catalog_subjects cs
  where cs.curriculum_id = c.id and cs.programme_id = p.id and cs.name = x.item ->> 0
    and cs.term_from = e.term_from and cs.term_to = e.term_to and cs.retired_at is null);

-- ============================== Official syllabi ==============================
-- One payload per catalog subject and class, shaped like save_syllabus_version's p_payload:
-- {course_title, units: [{number, title, topics: [{title, official_key, subtopics: [{title, official_key}]}]}],
--  outcomes: [{code, description}], resources: [{kind, text, url}]}.
-- Only chapter numbers and titles of NCERT books are stored, never their text.
create table if not exists public.official_syllabi (
  catalog_subject_id uuid not null references public.catalog_subjects (id) on delete cascade,
  class              smallint not null check (class between 1 and 12),
  payload            jsonb not null check (jsonb_typeof(payload) = 'object' and jsonb_typeof(payload -> 'units') = 'array'),
  source_id          text not null references public.catalog_sources (id) on delete restrict,
  updated_at         timestamptz not null default now(),
  primary key (catalog_subject_id, class)
);
create index if not exists official_syllabi_source_idx on public.official_syllabi (source_id);
comment on table public.official_syllabi is 'A class''s official syllabus of a catalog subject (Task 7). Read by every student; written only with the server key.';

alter table public.official_syllabi enable row level security;
drop policy if exists "catalog: read" on public.official_syllabi;
create policy "catalog: read" on public.official_syllabi for select to authenticated using (true);
revoke all on public.official_syllabi from anon, authenticated;
grant select on public.official_syllabi to authenticated;

-- ============================== Official keys on copied topics ==============================
alter table public.syllabus_topics add column if not exists official_key text
  check (char_length(official_key) <= 120 and official_key ~ '^(ncert|tn):[a-z0-9_]+(:[A-Za-z0-9._+-]+)+$');
create index if not exists syllabus_topics_official_key_idx on public.syllabus_topics (official_key)
  where official_key is not null;
comment on column public.syllabus_topics.official_key is 'The official topic this one was copied from ("ncert:aejm1:3", "tn:maths:1:C-1.9:1", a subtopic "tn:social:3:C-1.2+C-1.3:1:2"); null for a syllabus the student made or uploaded.';

-- Official titles are kept whole. A unit titled with all the competencies of its row can pass 300 characters, and a
-- numbered paragraph of the Social Science syllabus 400, so both limits become 1000. The column checks were written
-- inline (generated names): each is found by what it guards and replaced. No row changes.
do $$
declare
  chk record;
begin
  for chk in select c.conrelid::regclass as tbl, c.conname from pg_constraint c
              where c.conrelid in ('public.syllabus_units'::regclass, 'public.syllabus_topics'::regclass)
                and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%char_length(title)%'
                and pg_get_constraintdef(c.oid) not like '%1000%'
  loop
    execute format('alter table %s drop constraint %I', chk.tbl, chk.conname);
  end loop;
end $$;
alter table public.syllabus_units drop constraint if exists syllabus_units_title_len;
alter table public.syllabus_units add constraint syllabus_units_title_len check (char_length(title) between 1 and 1000);
alter table public.syllabus_topics drop constraint if exists syllabus_topics_title_len;
alter table public.syllabus_topics add constraint syllabus_topics_title_len check (char_length(title) between 1 and 1000);

-- save_syllabus_version (07R) as it was, with unit and topic titles up to 1000 characters, plus: a topic or subtopic
-- of an official syllabus keeps its official_key (a subtopic may be given as {title, official_key} or as plain text).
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
  u jsonb; t jsonb; st jsonb; o jsonb; r jsonb; item text;
  upos integer := 0; tpos integer; spos integer; opos integer := 0; ipos integer;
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
                                        source_filename, source_text, is_active, lecture, tutorial, practical, credits,
                                        theory_hours, practical_hours)
  values (uid, p_subject_id,
          coalesce((select max(version_no) from public.syllabus_versions where subject_id = p_subject_id), 0) + 1,
          nullif(trim(p_payload ->> 'regulation'), ''), nullif(trim(p_payload ->> 'course_code'), ''),
          nullif(trim(p_payload ->> 'course_title'), ''), coalesce(p_payload ->> 'source', 'manual'),
          nullif(p_payload ->> 'source_filename', ''), left(p_payload ->> 'source_text', 200000), activate,
          (p_payload ->> 'lecture')::smallint, (p_payload ->> 'tutorial')::smallint,
          (p_payload ->> 'practical')::smallint, (p_payload ->> 'credits')::numeric,
          (p_payload ->> 'theory_hours')::smallint, (p_payload ->> 'practical_hours')::smallint)
  returning * into ver;

  for u in select * from jsonb_array_elements(p_payload -> 'units') loop
    upos := upos + 1;
    insert into public.syllabus_units (user_id, version_id, number, title, hours, position, tools)
    values (uid, ver.id, coalesce((u ->> 'number')::smallint, upos), left(trim(u ->> 'title'), 1000),
            (u ->> 'hours')::smallint, upos,
            coalesce(array(select left(trim(x), 120) from jsonb_array_elements_text(coalesce(u -> 'tools', '[]'::jsonb)) x
                           where trim(x) <> '' limit 30), '{}'))
    returning * into unit_row;
    tpos := 0;
    for t in select * from jsonb_array_elements(coalesce(u -> 'topics', '[]'::jsonb)) loop
      tpos := tpos + 1;
      topic_count := topic_count + 1;
      insert into public.syllabus_topics (user_id, version_id, unit_id, title, position, official_key)
      values (uid, ver.id, unit_row.id, left(trim(t ->> 'title'), 1000), tpos,
              case when ver.source = 'official' then nullif(trim(t ->> 'official_key'), '') end)
      returning * into topic_row;
      spos := 0;
      for st in select * from jsonb_array_elements(coalesce(t -> 'subtopics', '[]'::jsonb)) loop
        spos := spos + 1;
        insert into public.syllabus_topics (user_id, version_id, unit_id, parent_id, title, position, official_key)
        values (uid, ver.id, unit_row.id, topic_row.id,
                left(trim(case when jsonb_typeof(st) = 'object' then st ->> 'title' else st #>> '{}' end), 1000), spos,
                case when ver.source = 'official' and jsonb_typeof(st) = 'object'
                     then nullif(trim(st ->> 'official_key'), '') end);
      end loop;
    end loop;
  end loop;

  for o in select * from jsonb_array_elements(coalesce(p_payload -> 'outcomes', '[]'::jsonb)) loop
    opos := opos + 1;
    insert into public.course_outcomes (user_id, version_id, code, description, position, level)
    values (uid, ver.id, left(coalesce(nullif(trim(o ->> 'code'), ''), 'CO' || opos), 20), left(trim(o ->> 'description'), 1000),
            opos, nullif(left(trim(o ->> 'level'), 10), ''));
  end loop;

  ipos := 0;
  for item in select x from jsonb_array_elements_text(coalesce(p_payload -> 'objectives', '[]'::jsonb)) x where trim(x) <> '' loop
    ipos := ipos + 1;
    insert into public.syllabus_items (user_id, version_id, kind, position, text)
    values (uid, ver.id, 'objective', ipos, left(trim(item), 1000));
  end loop;
  ipos := 0;
  for item in select x from jsonb_array_elements_text(coalesce(p_payload -> 'practicals', '[]'::jsonb)) x where trim(x) <> '' loop
    ipos := ipos + 1;
    insert into public.syllabus_items (user_id, version_id, kind, position, text)
    values (uid, ver.id, 'practical', ipos, left(trim(item), 1000));
  end loop;
  ipos := 0;
  for r in select * from jsonb_array_elements(coalesce(p_payload -> 'resources', '[]'::jsonb)) loop
    continue when coalesce(trim(r ->> 'text'), '') = '' or (r ->> 'kind') not in ('textbook', 'reference', 'web', 'tool');
    ipos := ipos + 1;
    insert into public.syllabus_items (user_id, version_id, kind, position, text, url)
    values (uid, ver.id, r ->> 'kind', ipos, left(trim(r ->> 'text'), 1000),
            case when (r ->> 'url') ~* '^https?://' then left(r ->> 'url', 1000) end);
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

revoke all on function public.save_syllabus_version(uuid, jsonb) from public, anon;
grant execute on function public.save_syllabus_version(uuid, jsonb) to authenticated;
