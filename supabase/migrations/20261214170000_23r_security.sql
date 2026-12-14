-- 23R: security, privacy and reliability.
-- my_sign_in()     the caller's own sign-in facts that supabase-js cannot show: is a password set, and which sessions
--                  are open (device, address, last use). Reads the auth schema, so the work is done by a private
--                  function and only ever for auth.uid().
-- user_tables()    every table that holds rows of the caller, read from the catalog, so "export my data" also covers
--                  tables that later stages add. Vector columns are left out: they are numbers made from the text.
-- data_settings    what is deleted by itself. Everything is off until the student switches it on.
-- queue_retention  a daily job per student who asked for it. The worker deletes, because files live outside the
--                  database and must go first.

-- 1) Own sign-in facts ---------------------------------------------------------------------------------------------
-- plpgsql on purpose: the auth schema belongs to Supabase. If a column there changes one day, this answers with an
-- error (the page then says the list is not available) and does not stop the migration.
create or replace function private.my_sign_in() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'has_password', coalesce((select coalesce(u.encrypted_password, '') <> '' from auth.users u
                              where u.id = (select auth.uid())), false),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'created_at', s.created_at,
               'last_used_at', coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at),
               'device', left(s.user_agent, 300), 'address', host(s.ip))
             order by coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at) desc)
      from auth.sessions s
      where s.user_id = (select auth.uid()) and (s.not_after is null or s.not_after > now())), '[]'::jsonb));
end;
$$;
revoke all on function private.my_sign_in() from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.my_sign_in() to authenticated;

create or replace function public.my_sign_in() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.my_sign_in();
$$;
revoke all on function public.my_sign_in() from public, anon;
grant execute on function public.my_sign_in() to authenticated;

-- 2) Every table with rows of the caller ------------------------------------------------------------------------------
create or replace function public.user_tables()
returns table (table_name text, owner_column text, columns text[], key_columns text[])
language sql stable security invoker set search_path = '' as $$
  select c.relname::text,
         case when c.relname = 'user_profiles' then 'id' else 'user_id' end,
         (select array_agg(a.attname::text order by a.attnum)
          from pg_catalog.pg_attribute a join pg_catalog.pg_type t on t.oid = a.atttypid
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
            and t.typname not in ('vector', 'halfvec', 'sparsevec')
            and pg_catalog.has_column_privilege(c.oid, a.attnum, 'select')),
         (select array_agg(a.attname::text order by k.place)
          from pg_catalog.pg_index i
          cross join lateral unnest(i.indkey::smallint[]) with ordinality as k(attnum, place)
          join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
          where i.indrelid = c.oid and i.indisprimary)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and (c.relname = 'user_profiles'
         or exists (select 1 from pg_catalog.pg_attribute a
                    where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped))
    and pg_catalog.has_any_column_privilege(c.oid, 'select')
  order by c.relname;
$$;
revoke all on function public.user_tables() from public, anon;
grant execute on function public.user_tables() to authenticated;

-- 3) What is deleted by itself ------------------------------------------------------------------------------------------
create table public.data_settings (
  user_id              uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  trash_notice_seen_at timestamptz,  -- when the student read what the 30-day rule does
  trash_purge_on_at    timestamptz,  -- null: files stay in Trash until the student deletes them
  chat_keep_months     smallint check (chat_keep_months in (6, 12, 24)),  -- null: chats are kept
  chat_keep_on_at      timestamptz,
  updated_at           timestamptz not null default now(),
  check (trash_purge_on_at is null or trash_notice_seen_at is not null),
  check ((chat_keep_months is null) = (chat_keep_on_at is null))
);
alter table public.data_settings enable row level security;
create policy "data_settings: own" on public.data_settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.data_settings from anon, public;
grant select, insert, update, delete on public.data_settings to authenticated;
grant select on public.data_settings to service_role;
create trigger data_settings_updated_at before update on public.data_settings
  for each row execute function private.set_updated_at();

-- New kinds of job and note, added to the lists as they are now (other stages add their own).
do $$
declare
  def text;
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c
    where c.conname = 'processing_jobs_kind_check' and c.conrelid = 'public.processing_jobs'::regclass;
  if def is null then
    raise exception 'processing_jobs_kind_check not found';
  end if;
  if position('apply_retention' in def) = 0 then
    alter table public.processing_jobs drop constraint processing_jobs_kind_check;
    execute 'alter table public.processing_jobs add constraint processing_jobs_kind_check '
            || regexp_replace(def, '\]', ', ''apply_retention''::text]');
  end if;
  select pg_get_constraintdef(c.oid) into def from pg_constraint c
    where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  if def is null then
    raise exception 'notifications_kind_check not found';
  end if;
  if position('data_deleted' in def) = 0 then
    alter table public.notifications drop constraint notifications_kind_check;
    execute 'alter table public.notifications add constraint notifications_kind_check '
            || regexp_replace(def, '\]', ', ''data_deleted''::text]');
  end if;
end $$;

-- 4) The daily job --------------------------------------------------------------------------------------------------------
-- Nothing is deleted in the first 30 days after a rule is switched on, whatever its age. Only queues: the worker reads
-- the settings again before it deletes, so switching a rule off always wins.
create or replace function private.queue_retention() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  queued integer;
begin
  insert into public.processing_jobs (user_id, kind, target, dedupe_key, priority, stages)
  select d.user_id, 'apply_retention', '{}'::jsonb, 'retention', 95,
         '[{"name":"check your settings","status":"waiting"},{"name":"old files in Trash","status":"waiting"},
           {"name":"old chats","status":"waiting"}]'::jsonb
  from public.data_settings d
  where (d.trash_purge_on_at <= now() - interval '30 days'
         and exists (select 1 from public.materials m
                     where m.user_id = d.user_id and m.deleted_at <= now() - interval '30 days'))
     or (d.chat_keep_on_at <= now() - interval '30 days'
         and exists (select 1 from public.chat_sessions s
                     where s.user_id = d.user_id
                       and s.updated_at <= now() - make_interval(months => d.chat_keep_months::integer)))
  on conflict do nothing;
  get diagnostics queued = row_count;
  return queued;
end;
$$;
revoke all on function private.queue_retention() from public, anon, authenticated;
select cron.schedule('nexora-retention', '15 21 * * *', 'select private.queue_retention()');  -- 02:45 India
