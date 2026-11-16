-- 07R fix — keep the WHOLE syllabus, not only units/topics/outcomes.
-- Adds L-T-P-C credits and total hours per version, tools per unit, Bloom level per course outcome, and
-- one ordered list table for objectives, lab experiments, textbooks, reference books, web resources and
-- course-level tools. Like the rest of a syllabus version, these rows are immutable for users.

alter table public.syllabus_versions
  add column lecture         smallint check (lecture between 0 and 12),
  add column tutorial        smallint check (tutorial between 0 and 12),
  add column practical       smallint check (practical between 0 and 20),
  add column credits         numeric(3,1) check (credits between 0 and 20),
  add column theory_hours    smallint check (theory_hours between 0 and 400),
  add column practical_hours smallint check (practical_hours between 0 and 400);

alter table public.syllabus_units
  add column tools text[] not null default '{}' check (cardinality(tools) <= 30);

alter table public.course_outcomes
  add column level text check (char_length(level) <= 10);

create table public.syllabus_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  version_id  uuid not null references public.syllabus_versions (id) on delete cascade,
  kind        text not null check (kind in ('objective', 'practical', 'textbook', 'reference', 'web', 'tool')),
  position    smallint not null,
  text        text not null check (char_length(text) between 1 and 1000),
  url         text check (char_length(url) <= 1000 and url ~* '^https?://'),
  unique (version_id, kind, position)
);
create index syllabus_items_user_idx on public.syllabus_items (user_id);

alter table public.syllabus_items enable row level security;
create policy "syllabus_items: own" on public.syllabus_items for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.syllabus_versions v where v.id = version_id and v.user_id = (select auth.uid())));
revoke all on public.syllabus_items from anon;
grant select, insert on public.syllabus_items to authenticated;

-- Atomic save now stores every part of the syllabus.
-- p_payload adds: lecture, tutorial, practical, credits, theory_hours, practical_hours,
--   units[].tools [text], outcomes[].level, objectives [text], practicals [text],
--   resources [{kind: textbook|reference|web|tool, text, url}]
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
    values (uid, ver.id, coalesce((u ->> 'number')::smallint, upos), left(trim(u ->> 'title'), 300),
            (u ->> 'hours')::smallint, upos,
            coalesce(array(select left(trim(x), 120) from jsonb_array_elements_text(coalesce(u -> 'tools', '[]'::jsonb)) x
                           where trim(x) <> '' limit 30), '{}'))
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
