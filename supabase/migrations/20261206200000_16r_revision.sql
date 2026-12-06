-- 16R Revision, flashcards & spaced repetition (FSRS).
-- revision_cards     the student's flashcards: written by the AI from their materials / notes / open sources (each
--                    labelled with where it came from, with its sources), or written by the student. Each card keeps
--                    its FSRS memory state (stability, difficulty, due date, lapses).
-- revision_reviews   one row per review: the button pressed (Again / Hard / Good / Easy), the state before and after,
--                    and the gap until the next review. Feeds history, retention analytics and "difficult concepts".
-- revision_settings  per student: due reminders on/off and time (in their time zone), new cards per day, target
--                    retention.
-- Reminders: a pg_cron job (free on every Supabase plan) runs every 15 minutes and puts one "cards are due" note in
-- the inbox of each student whose reminder time has passed today and who has cards due.
-- Owner-only (RLS), with ownership checks on every reference.

create table public.revision_cards (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  topic_id    uuid references public.syllabus_topics (id) on delete set null,
  note_id     uuid references public.notes (id) on delete set null,
  origin      text not null check (origin in ('ai', 'mine')),
  grounding   text not null check (grounding in ('material', 'note', 'general', 'mine')),
  level       text not null check (level in ('easy', 'moderate', 'difficult', 'advanced')),
  kind        text not null check (kind in ('definition', 'concept', 'mechanism', 'proof', 'custom')),
  front       text not null check (char_length(front) between 3 and 1000),
  back        text not null check (char_length(back) between 1 and 3000),
  sources     jsonb not null default '[]'::jsonb
              check (jsonb_typeof(sources) = 'array' and pg_column_size(sources) <= 16384),
  language    text not null default 'en' check (language in ('en', 'ta', 'te')),
  fingerprint text not null check (char_length(fingerprint) = 16),
  -- FSRS memory state (py-fsrs Card): 1 learning, 2 review, 3 relearning
  state       smallint not null default 1 check (state between 1 and 3),
  step        smallint check (step between 0 and 20),
  stability   real check (stability > 0),
  difficulty  real check (difficulty between 1 and 10),
  due         timestamptz not null default now(),
  last_review timestamptz,
  reps        integer not null default 0 check (reps >= 0),
  lapses      integer not null default 0 check (lapses >= 0),
  suspended   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, context_id, fingerprint)
);
create index revision_cards_due_idx on public.revision_cards (user_id, due) where not suspended;
create index revision_cards_context_idx on public.revision_cards (context_id, created_at desc);
create index revision_cards_subject_idx on public.revision_cards (subject_id) where subject_id is not null;
create index revision_cards_topic_idx on public.revision_cards (topic_id) where topic_id is not null;
create index revision_cards_note_idx on public.revision_cards (note_id) where note_id is not null;

create table public.revision_reviews (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id        uuid not null references public.revision_cards (id) on delete cascade,
  rating         smallint not null check (rating between 1 and 4),  -- 1 Again, 2 Hard, 3 Good, 4 Easy
  state_before   smallint not null check (state_before between 1 and 3),
  state_after    smallint not null check (state_after between 1 and 3),
  retrievability real check (retrievability between 0 and 1),        -- chance of recall just before the review
  stability      real check (stability > 0),
  difficulty     real check (difficulty between 1 and 10),
  interval_s     bigint not null check (interval_s >= 0),             -- gap until the next review
  duration_ms    integer check (duration_ms between 0 and 3600000),
  reviewed_at    timestamptz not null default now()
);
create index revision_reviews_card_idx on public.revision_reviews (card_id, reviewed_at desc);
create index revision_reviews_user_idx on public.revision_reviews (user_id, reviewed_at desc);

create table public.revision_settings (
  user_id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  reminders_enabled boolean not null default true,
  reminder_time     time not null default '18:00',
  timezone          text not null default 'Asia/Kolkata' check (char_length(timezone) between 1 and 64),
  new_per_day       integer not null default 20 check (new_per_day between 0 and 200),
  retention         real not null default 0.9 check (retention between 0.75 and 0.97),
  last_reminded_on  date,
  updated_at        timestamptz not null default now()
);

alter table public.revision_cards enable row level security;
alter table public.revision_reviews enable row level security;
alter table public.revision_settings enable row level security;

create policy "revision_cards: own" on public.revision_cards for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid())))
              and (note_id is null or exists (select 1 from public.notes n
                                              where n.id = note_id and n.user_id = (select auth.uid()))));
create policy "revision_reviews: own" on public.revision_reviews for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.revision_cards c
                          where c.id = card_id and c.user_id = (select auth.uid())));
create policy "revision_settings: own" on public.revision_settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.revision_cards, public.revision_reviews, public.revision_settings from anon, public;
grant select, insert, update, delete on public.revision_cards, public.revision_reviews, public.revision_settings
  to authenticated;

create trigger revision_cards_updated_at before update on public.revision_cards
  for each row execute function private.set_updated_at();
create trigger revision_settings_updated_at before update on public.revision_settings
  for each row execute function private.set_updated_at();

-- The inbox gets a new kind of note.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('off_topic', 'links_ready', 'job_failed', 'articles_ready', 'revision_due'));

-- Due reminders: at most one a day per student, after their reminder time in their own time zone, only when cards
-- they have already studied are due. A time zone the database does not know is skipped (never breaks the job).
create or replace function private.revision_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sent integer;
begin
  with picked as (
    select s.user_id, count(c.id) as cards, coalesce(p.ui_language, 'en') as lang
    from public.revision_settings s
    join public.revision_cards c on c.user_id = s.user_id and not c.suspended and c.reps > 0 and c.due <= now()
    left join public.user_profiles p on p.id = s.user_id
    where s.reminders_enabled
      and s.timezone in (select name from pg_catalog.pg_timezone_names)
      and (now() at time zone s.timezone)::time >= s.reminder_time
      and (s.last_reminded_on is null or s.last_reminded_on < (now() at time zone s.timezone)::date)
    group by s.user_id, p.ui_language
  ), inserted as (
    insert into public.notifications (user_id, kind, title, body, link, data)
    select user_id, 'revision_due',
           case lang when 'ta' then 'மீள்பார்வைக்கு அட்டைகள் தயார்'
                     when 'te' then 'పునశ్చరణకు కార్డులు సిద్ధం'
                     else 'Cards are due for revision' end,
           case lang when 'ta' then cards || ' அட்டைகள் இன்று மீள்பார்வைக்கு உள்ளன — சில நிமிடங்களில் முடியும்.'
                     when 'te' then cards || ' కార్డులు ఈరోజు పునశ్చరణకు ఉన్నాయి — కొన్ని నిమిషాల్లో పూర్తవుతుంది.'
                     else cards || ' cards are due today — a few minutes keeps them from fading.' end,
           '/revision', jsonb_build_object('cards', cards)
    from picked
    returning user_id
  )
  update public.revision_settings s
  set last_reminded_on = (now() at time zone s.timezone)::date
  from inserted i where i.user_id = s.user_id;
  get diagnostics sent = row_count;
  return sent;
end;
$$;
revoke all on function private.revision_reminders() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('nexora-revision-reminders', '*/15 * * * *', 'select private.revision_reminders()');
