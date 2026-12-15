-- Plan 1, Task 4: separate sources for the two sections. Additive only: every old value stays allowed.
-- Section 1 ("From your syllabus") can now be grounded in an official book ("official"); open_chunks can hold book
-- passages (ncert, tn_scert) with their place in the book; syllabus_versions can come from an official source.

-- The column checks were written inline, so their names are generated: find each one by the column it guards,
-- drop it and add it again with the old values plus the new one. Skipped when the new value is already allowed.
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

select pg_temp.widen_check('public.practice_questions', 'grounding', array['material', 'general'], array['official']);
select pg_temp.widen_check('public.topic_labs', 'grounding', array['material', 'general'], array['official']);
select pg_temp.widen_check('public.revision_cards', 'grounding', array['material', 'note', 'general', 'mine'],
                           array['official']);
select pg_temp.widen_check('public.concept_maps', 'grounding', array['material', 'general', 'syllabus', 'mine'],
                           array['official']);
select pg_temp.widen_check('public.coach_tasks', 'grounding', array['material', 'mixed', 'general'],
                           array['official']);
select pg_temp.widen_check('public.open_chunks', 'source', array['wikipedia', 'wikibooks', 'openstax', 'arxiv'],
                           array['ncert', 'tn_scert']);
select pg_temp.widen_check('public.syllabus_versions', 'source', array['manual', 'import', 'import_ai'],
                           array['official']);

-- Where a book passage sits: {board, class, subject, chapter, page}. Null for Wikipedia, OpenStax and the rest.
alter table public.open_chunks add column if not exists book jsonb;
