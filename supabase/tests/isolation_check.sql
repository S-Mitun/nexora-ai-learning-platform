-- U1 / S1: student isolation check over every table in `public`, generated from the catalog.
--
-- A made-up student B (owns nothing) and the anon role try to read, change, add and delete rows in every table.
-- Shared catalogue tables may be read, never changed. Everything runs inside one transaction that is rolled back,
-- so no row is ever changed or left behind. Also lints every policy: it must use `(select auth.uid())`, not a bare
-- `auth.uid()` (S3, evaluated once per statement instead of once per row).
--
-- Run: psql -f, or Supabase MCP execute_sql. Result: two summary rows plus one row per problem.
-- Through the MCP, replace the last select with a `raise exception` of the rows so nothing can ever commit.

begin;

create temp table iso_result (tbl text, actor text, action text, outcome text) on commit drop;
grant all on iso_result to authenticated, anon;

do $$
declare
  shared constant text[] := array['catalog_sources', 'catalog_subjects', 'curricula', 'departments',
                                  'education_levels', 'programmes', 'embedding_spaces', 'open_chunks',
                                  'open_chunk_embeddings', 'official_syllabi'];
  student_b constant text := '00000000-0000-4000-8000-0000000000b0';
  owner_a constant uuid := '00000000-0000-4000-8000-0000000000a0';
  t record;
  actor text;
  col text;
  n bigint;
  checked int := 0;
begin
  foreach actor in array array['student_b', 'anon'] loop
    for t in
      select c.relname,
             exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id'
                     and not a.attisdropped) as has_user,
             (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum > 0
              and not a.attisdropped and a.attidentity = '' and a.attgenerated = ''
              order by a.attnum limit 1) as first_col  -- a column that may be set to itself
      from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relkind in ('r', 'p')
      order by c.relname
    loop
      checked := checked + 1;
      if actor = 'student_b' then
        perform set_config('request.jwt.claims',
                           json_build_object('sub', student_b, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
      else
        perform set_config('request.jwt.claims', '{"role":"anon"}', true);
        perform set_config('role', 'anon', true);
      end if;
      col := t.first_col;

      -- read
      begin
        execute format('select count(*) from public.%I', t.relname) into n;
        if n > 0 and not (actor = 'student_b' and t.relname = any (shared)) then
          insert into iso_result values (t.relname, actor, 'select', format('LEAK: %s rows visible', n));
        end if;
      exception
        when insufficient_privilege then null;
        when others then
          insert into iso_result values (t.relname, actor, 'error', format('CHECK: %s (%s)', sqlerrm, sqlstate));
      end;

      -- change
      begin
        execute format('update public.%I set %I = %I', t.relname, col, col);
        get diagnostics n = row_count;
        if n > 0 then
          insert into iso_result values (t.relname, actor, 'update', format('LEAK: %s rows changed', n));
        end if;
      exception
        when insufficient_privilege then null;
        when others then
          insert into iso_result values (t.relname, actor, 'error', format('CHECK: %s (%s)', sqlerrm, sqlstate));
      end;

      -- delete
      begin
        execute format('delete from public.%I', t.relname);
        get diagnostics n = row_count;
        if n > 0 then
          insert into iso_result values (t.relname, actor, 'delete', format('LEAK: %s rows deleted', n));
        end if;
      exception
        when insufficient_privilege then null;
        when others then
          insert into iso_result values (t.relname, actor, 'error', format('CHECK: %s (%s)', sqlerrm, sqlstate));
      end;

      -- add a row owned by somebody else (or any row, for tables without user_id)
      begin
        if t.has_user then
          execute format('insert into public.%I (user_id) values ($1)', t.relname) using owner_a;
        else
          execute format('insert into public.%I default values', t.relname);
        end if;
        insert into iso_result values (t.relname, actor, 'insert', 'LEAK: row added');
      exception
        when insufficient_privilege then null;  -- 42501: RLS with-check or no grant
        when others then
          insert into iso_result values (t.relname, actor, 'insert',
                                         format('CHECK: %s (%s) before any RLS refusal', sqlerrm, sqlstate));
      end;

      perform set_config('role', 'none', true);
    end loop;
  end loop;
  insert into iso_result values ('*', 'summary', 'checked', format('%s table x actor runs', checked));
end $$;

-- S3: policies must wrap auth.uid() / auth.jwt() in a select
insert into iso_result
select tablename, 'policy:' || policyname, 'lint', 'bare auth call (wrap it in a select)'
from pg_policies
where schemaname = 'public'
  and (regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                      '\(\s*select\s+auth\.(uid|jwt|role)\(\)', '', 'gi') ~* 'auth\.(uid|jwt|role)\(\)');

insert into iso_result select '*', 'summary', 'policies', count(*)::text from pg_policies where schemaname = 'public';

select * from iso_result order by tbl, actor, action;

rollback;
