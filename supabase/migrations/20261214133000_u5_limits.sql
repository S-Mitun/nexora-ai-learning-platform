-- U5: answers, revision and free-tier limits.
-- provider_usage           what the AI services were asked to do for a student: one row per batch of equal calls in
--                          one request or job (provider, model, purpose, tokens when the provider reports them,
--                          outcome). Append-only: the daily AI budget is counted from it, so nobody can lower it.
-- rate_limits              the last calls of a student per limit (sliding window), shared by every server process.
--                          Written only by private.take_rate_slot; students may read their own rows, nothing else.
-- assistant_saved_answers  which checked answer already exists for a question over the same pages, level, language and
--                          mode. Only a pointer to the student's own message: no copy of the answer.
-- revision_personal        a student's own FSRS settings, fitted from their reviews and kept only when they predict
--                          the held-out reviews better than the defaults.
-- night_articles           opt in: a few topic articles are prepared each night through the job queue.

-- 1) Provider usage ----------------------------------------------------------------------------------------------
create table public.provider_usage (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  batch_id      uuid not null,                                     -- one request or one background job
  provider      text not null check (char_length(provider) between 1 and 40),
  model         text not null default '' check (char_length(model) <= 120),
  purpose       text not null check (purpose ~ '^[a-z][a-z0-9_]{0,39}$'),
  calls         integer not null default 1 check (calls between 1 and 100000),
  input_tokens  integer check (input_tokens >= 0),                 -- null: the provider does not report tokens
  output_tokens integer check (output_tokens >= 0),
  outcome       text not null check (outcome in ('ok', 'limited', 'timeout', 'error', 'stopped')),
  created_at    timestamptz not null default now()
);
create index provider_usage_user_idx on public.provider_usage (user_id, created_at desc);

alter table public.provider_usage enable row level security;
create policy "provider_usage: read own" on public.provider_usage for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "provider_usage: add own" on public.provider_usage for insert to authenticated
  with check ((select auth.uid()) = user_id);
revoke all on public.provider_usage from anon, public, authenticated;
grant select, insert on public.provider_usage to authenticated;
grant select, insert on public.provider_usage to service_role;

-- The student's AI use since a moment (midnight in India for the daily budget). Runs as the caller: own rows only.
create or replace function public.ai_usage_since(p_since timestamptz) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with u as (
    select purpose, sum(calls)::bigint as calls,
           sum(coalesce(input_tokens, 0)::bigint + coalesce(output_tokens, 0)::bigint) as tokens
    from public.provider_usage
    where user_id = (select auth.uid()) and created_at >= p_since
    group by purpose
  )
  select jsonb_build_object(
    'tokens', coalesce((select sum(tokens) from u), 0),
    'calls', coalesce((select sum(calls) from u), 0),
    'by_purpose', coalesce((select jsonb_object_agg(purpose, jsonb_build_object('calls', calls, 'tokens', tokens))
                            from u), '{}'::jsonb));
$$;
revoke all on function public.ai_usage_since(timestamptz) from public, anon;
grant execute on function public.ai_usage_since(timestamptz) to authenticated;

-- 2) Shared rate limits (sliding window) ---------------------------------------------------------------------------
create table public.rate_limits (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bucket     text not null check (bucket ~ '^[a-z][a-z0-9_.]{0,39}$'),
  window_s   integer not null check (window_s between 1 and 86400),
  hits       timestamptz[] not null default '{}' check (cardinality(hits) <= 1000),
  updated_at timestamptz not null default now(),
  primary key (user_id, bucket, window_s)  -- the window is part of the key: another window never clears this one
);
alter table public.rate_limits enable row level security;
create policy "rate_limits: read own" on public.rate_limits for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.rate_limits from anon, public, authenticated;
grant select on public.rate_limits to authenticated;

-- One step: lock the row, drop calls older than the window, then add this call or refuse it. Two requests at the same
-- moment wait for each other on the row lock, so the limit holds across processes.
create or replace function private.take_rate_slot(p_bucket text, p_limit integer, p_window_s integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := (select auth.uid());
  kept timestamptz[];
  turn timestamptz;
begin
  if me is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 1000 or p_window_s is null or p_window_s not between 1 and 86400 then
    raise exception 'limit must be 1 to 1000 and window 1 to 86400 seconds' using errcode = '22023';
  end if;
  insert into public.rate_limits (user_id, bucket, window_s) values (me, p_bucket, p_window_s)
    on conflict (user_id, bucket, window_s) do nothing;
  select r.hits into kept from public.rate_limits r
    where r.user_id = me and r.bucket = p_bucket and r.window_s = p_window_s
    for update;
  turn := clock_timestamp();  -- after the lock: the time this call really got its turn
  kept := array(select h from unnest(kept) as h where h > turn - make_interval(secs => p_window_s) order by h);
  if cardinality(kept) >= p_limit then
    update public.rate_limits set hits = kept, updated_at = turn
      where user_id = me and bucket = p_bucket and window_s = p_window_s;
    return jsonb_build_object('allowed', false, 'remaining', 0, 'retry_after', greatest(1, ceil(extract(epoch from
      kept[cardinality(kept) - p_limit + 1] + make_interval(secs => p_window_s) - turn)))::integer);
  end if;
  update public.rate_limits set hits = kept || turn, updated_at = turn
    where user_id = me and bucket = p_bucket and window_s = p_window_s;
  return jsonb_build_object('allowed', true, 'remaining', p_limit - cardinality(kept) - 1, 'retry_after', 0);
end;
$$;
revoke all on function private.take_rate_slot(text, integer, integer) from public, anon, authenticated;
grant usage on schema private to authenticated;  -- every other function in it has EXECUTE revoked
grant execute on function private.take_rate_slot(text, integer, integer) to authenticated;

-- The API calls this one: no extra rights of its own, so the security advisor stays clean.
create or replace function public.take_rate_slot(p_bucket text, p_limit integer, p_window_s integer) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select private.take_rate_slot(p_bucket, p_limit, p_window_s);
$$;
revoke all on function public.take_rate_slot(text, integer, integer) from public, anon;
grant execute on function public.take_rate_slot(text, integer, integer) to authenticated;

-- 3) Saved answers -----------------------------------------------------------------------------------------------
create table public.assistant_saved_answers (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  answer_key text not null check (answer_key ~ '^[0-9a-f]{64}$'),  -- question, pages, level, language, mode
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, answer_key)
);
create index assistant_saved_answers_message_idx on public.assistant_saved_answers (message_id);
alter table public.assistant_saved_answers enable row level security;
create policy "assistant_saved_answers: own" on public.assistant_saved_answers for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.chat_messages m
                          where m.id = message_id and m.role = 'assistant' and m.user_id = (select auth.uid())));
revoke all on public.assistant_saved_answers from anon, public;
grant select, insert, update, delete on public.assistant_saved_answers to authenticated;

-- 4) Personal revision settings ------------------------------------------------------------------------------------
create table public.revision_personal (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  parameters    double precision[] check (parameters is null or cardinality(parameters) = 21),
  kept          boolean not null default false,  -- false: the defaults predicted the held-out reviews better
  enabled       boolean not null default true,   -- the student may switch back to the defaults
  reviews       integer not null check (reviews >= 0),          -- reviews that could be learned from
  held_out      integer not null check (held_out >= 0),         -- the newest reviews, never used for fitting
  loss_default  real not null check (loss_default >= 0),        -- log-loss on the held-out reviews
  loss_personal real not null check (loss_personal >= 0),
  fitted_at     timestamptz not null default now(),
  check (not kept or (parameters is not null and loss_personal < loss_default))
);
alter table public.revision_personal enable row level security;
create policy "revision_personal: own" on public.revision_personal for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.revision_personal from anon, public, authenticated;
grant select on public.revision_personal to authenticated;
grant update (enabled) on public.revision_personal to authenticated;  -- the numbers are written by the job only
grant select, insert, update on public.revision_personal to service_role;

-- Reviews that say something about memory: the card's earlier review was at least a day before.
create or replace function public.revision_spaced_reviews() returns integer
language sql stable security invoker set search_path = '' as $$
  select count(*)::integer from (
    select r.reviewed_at - lag(r.reviewed_at) over (partition by r.card_id order by r.reviewed_at) as gap
    from public.revision_reviews r where r.user_id = (select auth.uid())) g
  where g.gap >= interval '1 day';
$$;
revoke all on function public.revision_spaced_reviews() from public, anon;
grant execute on function public.revision_spaced_reviews() to authenticated;

-- A new kind of job. The current list is kept as it is (other stages add kinds too), only this one is added.
do $$
declare
  def text;
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c
    where c.conname = 'processing_jobs_kind_check' and c.conrelid = 'public.processing_jobs'::regclass;
  if def is null then
    raise exception 'processing_jobs_kind_check not found';
  end if;
  if position('fit_revision' in def) = 0 then
    alter table public.processing_jobs drop constraint processing_jobs_kind_check;
    execute 'alter table public.processing_jobs add constraint processing_jobs_kind_check '
            || regexp_replace(def, '\]', ', ''fit_revision''::text]');
  end if;
end $$;

-- 5) Articles at night ---------------------------------------------------------------------------------------------
create table public.night_articles (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled    boolean not null default false,
  level      text not null default 'moderate' check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  language   text not null default 'en-IN' check (language in ('en-IN', 'ta-IN', 'te-IN', 'hi-IN')),
  per_night  integer not null default 4 check (per_night between 1 and 10),
  updated_at timestamptz not null default now()
);
alter table public.night_articles enable row level security;
create policy "night_articles: own" on public.night_articles for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.night_articles from anon, public;
grant select, insert, update, delete on public.night_articles to authenticated;
create trigger night_articles_updated_at before update on public.night_articles
  for each row execute function private.set_updated_at();

-- Every night at 01:00 India time: for each student who asked for it, the next topics of the active course that have no
-- article yet at their level, topics with confirmed pages first. Only queues the work: the worker checks the student's
-- AI budget before each article, and the queue's own key stops a topic from being queued twice.
create or replace function private.queue_night_articles() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  queued integer;
begin
  with wanted as (
    select n.user_id, t.id as topic_id, n.level, n.language, n.per_night,
           row_number() over (partition by n.user_id order by
             (exists (select 1 from public.material_topic_mappings m
                      where m.topic_id = t.id and m.user_id = n.user_id and m.status = 'verified')) desc,
             s.position, u.position, t.position) as place
    from public.night_articles n
    join public.academic_contexts c on c.user_id = n.user_id and c.is_active and c.archived_at is null
    join public.subjects s on s.context_id = c.id and s.user_id = n.user_id and s.archived_at is null
    join public.syllabus_versions v on v.subject_id = s.id and v.is_active
    join public.syllabus_units u on u.version_id = v.id
    join public.syllabus_topics t on t.unit_id = u.id and t.parent_id is null
    where n.enabled
      and not exists (select 1 from public.topic_articles a
                      where a.topic_id = t.id and a.level = n.level and a.language = n.language
                        and a.status in ('ready', 'generating'))
      and not exists (select 1 from public.processing_jobs j
                      where j.user_id = n.user_id and j.kind = 'build_article'
                        and j.target ->> 'topic_id' = t.id::text and j.target ->> 'level' = n.level
                        and (j.status in ('queued', 'running')
                             or (j.status = 'failed' and j.created_at > now() - interval '7 days')))
  )
  insert into public.processing_jobs (user_id, kind, target, dedupe_key, priority, stages, run_after)
  select w.user_id, 'build_article',
         jsonb_build_object('topic_id', w.topic_id, 'level', w.level, 'language', w.language, 'night', true),
         'article:' || w.topic_id || ':' || w.level || ':' || w.language, 80,
         '[{"name":"gather sources","status":"waiting"},{"name":"write","status":"waiting"},
           {"name":"check level","status":"waiting"},{"name":"save","status":"waiting"}]'::jsonb,
         now() + make_interval(mins => (2 * w.place)::integer)
  from wanted w where w.place <= w.per_night
  on conflict do nothing;
  get diagnostics queued = row_count;
  return queued;
end;
$$;
revoke all on function private.queue_night_articles() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('nexora-night-articles', '30 19 * * *', 'select private.queue_night_articles()');  -- 01:00 India
