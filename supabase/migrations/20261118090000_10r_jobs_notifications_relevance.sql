-- 10R Durable jobs, notifications and the relevance guard.
-- processing_jobs   every background task (read a document, find topic links, check relevance, build an article) is a
--                   row: it survives restarts, retries with backoff, reports progress per stage, and is claimed by
--                   exactly one worker (claim_next_job: FOR UPDATE SKIP LOCKED + a lease that a dead worker loses).
-- notifications     the student's inbox (off-topic material, links ready, a job that needs attention).
-- materials         + relevance score/reason/time: the relevance guard's verdict, shown in words.

create table public.processing_jobs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('read_document', 'suggest_links', 'check_relevance', 'build_article',
                                             'export_link_labels')),
  target       jsonb not null default '{}'::jsonb,
  dedupe_key   text not null check (char_length(dedupe_key) <= 300),
  priority     smallint not null default 50 check (priority between 0 and 100),  -- lower runs first
  status       text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  stages       jsonb not null default '[]'::jsonb,
  attempts     smallint not null default 0,
  max_attempts smallint not null default 4 check (max_attempts between 1 and 10),
  run_after    timestamptz not null default now(),
  lease_until  timestamptz,
  worker       text check (char_length(worker) <= 80),
  error        text check (char_length(error) <= 600),
  result       jsonb,
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
-- one waiting/running job per (student, kind, target): enqueueing twice is harmless
create unique index processing_jobs_active_key on public.processing_jobs (user_id, kind, dedupe_key)
  where status in ('queued', 'running');
create index processing_jobs_ready_idx on public.processing_jobs (priority, run_after) where status = 'queued';
create index processing_jobs_user_idx on public.processing_jobs (user_id, created_at desc);

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('off_topic', 'links_ready', 'job_failed', 'articles_ready')),
  title       text not null check (char_length(title) between 1 and 200),
  body        text check (char_length(body) <= 1000),
  link        text check (char_length(link) <= 300),
  data        jsonb not null default '{}'::jsonb,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.materials
  add column relevance_score      real check (relevance_score between 0 and 1),
  add column relevance_reason     text check (char_length(relevance_reason) <= 600),
  add column relevance_checked_at timestamptz;

alter table public.processing_jobs enable row level security;
alter table public.notifications enable row level security;
create policy "processing_jobs: own" on public.processing_jobs for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "processing_jobs: enqueue own" on public.processing_jobs for insert to authenticated
  with check ((select auth.uid()) = user_id and status = 'queued' and attempts = 0);
create policy "processing_jobs: cancel own" on public.processing_jobs for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and status in ('queued', 'cancelled'));
create policy "notifications: own" on public.notifications for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.processing_jobs, public.notifications from anon;
grant select, insert, update on public.processing_jobs to authenticated;
grant select, insert, update, delete on public.notifications to authenticated;

-- Claim the next runnable job for a worker. Runs only for the server (service role): the worker then acts for the
-- job's student with every query scoped to that student's user_id.
create or replace function public.claim_next_job(p_worker text, p_lease_seconds integer default 120,
                                                  p_kinds text[] default null)
returns setof public.processing_jobs
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- a running job whose worker stopped renewing its lease goes back to the queue
  update public.processing_jobs
     set status = 'queued', worker = null, lease_until = null
   where status = 'running' and lease_until < now();
  return query
  update public.processing_jobs j
     set status = 'running', worker = p_worker, attempts = j.attempts + 1,
         started_at = coalesce(j.started_at, now()), lease_until = now() + make_interval(secs => p_lease_seconds)
   where j.id = (
     select id from public.processing_jobs
      where status = 'queued' and run_after <= now() and (p_kinds is null or kind = any (p_kinds))
      order by priority, run_after, created_at
      limit 1
      for update skip locked)
  returning j.*;
end;
$$;
revoke all on function public.claim_next_job(text, integer, text[]) from public, anon, authenticated;
grant execute on function public.claim_next_job(text, integer, text[]) to service_role;
