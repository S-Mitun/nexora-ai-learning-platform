-- Plan 1, Task 5: practice tests, revision cards and answer-coach questions carry their section.
-- Section 1 "From your syllabus": made from the syllabus, official books and open references.
-- Section 2 "Doubts from your notes": made from the student's own files.
-- The Gap Map, Progress and Pathways count Section 1 only. Additive: nothing is deleted or rewritten.

alter table public.practice_sets add column if not exists section smallint not null default 1
  check (section in (1, 2));
alter table public.revision_cards add column if not exists section smallint not null default 1
  check (section in (1, 2));
alter table public.coach_tasks add column if not exists section smallint not null default 1
  check (section in (1, 2));

-- Old work is marked by what it was made from: anything made from the student's files, or written by the student, is
-- Section 2.
-- A set: any of its questions was made from the files.
update public.practice_sets s set section = 2
  where section = 1 and exists (
    select 1 from public.practice_questions q where q.id = any (s.question_ids) and q.grounding = 'material');
update public.revision_cards set section = 2 where section = 1 and grounding in ('material', 'note', 'mine');
update public.coach_tasks set section = 2 where section = 1 and grounding in ('material', 'mixed');

-- The tutor's modes: syllabus (official and open sources only) and notes (the student's files only). The old names
-- grounded and learning stay allowed and are read as notes and syllabus; no row is rewritten.
-- The column checks were written inline, so their names are generated: find each one by the column it guards, drop it
-- and add it again with the old values plus the new ones. Skipped when the new values are already allowed.
create or replace function pg_temp.widen_check(tbl regclass, col text, allowed text[], added text[])
returns void language plpgsql as $$
declare
  chk record;
  fresh text;
begin
  select c.conname, pg_get_constraintdef(c.oid) as def into chk from pg_constraint c
    where c.conrelid = tbl and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%' || col || '%'
      and pg_get_constraintdef(c.oid) like '%''' || allowed[1] || '''%'
    limit 1;
  if chk.conname is null then
    raise exception 'no check on %.% found', tbl, col;
  end if;
  fresh := (select string_agg(quote_literal(v), ', ') from unnest(allowed || added) as v);
  if position('''' || added[1] || '''' in chk.def) = 0 then
    execute format('alter table %s drop constraint %I', tbl, chk.conname);
    execute format('alter table %s add constraint %I check (%I in (%s))', tbl, chk.conname, col, fresh);
  end if;
end $$;

select pg_temp.widen_check('public.chat_sessions', 'mode', array['grounded', 'learning'], array['syllabus', 'notes']);
select pg_temp.widen_check('public.user_profiles', 'ai_mode', array['grounded', 'learning'],
                           array['syllabus', 'notes']);
