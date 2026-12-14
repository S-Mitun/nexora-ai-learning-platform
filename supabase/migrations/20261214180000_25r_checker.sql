-- 25R Derivation and numerical checker (Labs) and the formula sheet (Notes).
-- checker_history  what the student checked (their lines or their sum) and the result, so they can open it again.
-- formula_sheet    the student's formulas: added by hand, or taken from one of their own pages with the page and the
--                  words on it; the meaning and unit of each symbol, and the result of comparing the units.
-- New tables only. Owner-only (RLS) with ownership checks on every reference; nothing for anon.

create table public.checker_history (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id uuid references public.subjects (id) on delete set null,
  kind       text not null check (kind in ('steps', 'number')),
  title      text not null check (char_length(title) between 1 and 200),
  input      jsonb not null check (jsonb_typeof(input) = 'object' and pg_column_size(input) <= 32768),
  result     jsonb not null check (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 131072),
  created_at timestamptz not null default now()
);
create index checker_history_user_idx on public.checker_history (user_id, created_at desc);
create index checker_history_context_idx on public.checker_history (context_id, created_at desc);
create index checker_history_subject_idx on public.checker_history (subject_id) where subject_id is not null;

create table public.formula_sheet (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  context_id  uuid not null references public.academic_contexts (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  topic_id    uuid references public.syllabus_topics (id) on delete set null,
  name        text not null default '' check (char_length(name) <= 160),
  formula     text not null check (char_length(formula) between 3 and 400),
  latex       text check (char_length(latex) <= 2000),
  words       jsonb not null default '{}'::jsonb
              check (jsonb_typeof(words) = 'object' and pg_column_size(words) <= 2048),
  symbols     jsonb not null default '[]'::jsonb
              check (jsonb_typeof(symbols) = 'array' and pg_column_size(symbols) <= 16384),
  units       jsonb not null default '{}'::jsonb
              check (jsonb_typeof(units) = 'object' and pg_column_size(units) <= 4096),
  origin      text not null check (origin in ('page', 'mine')),
  material_id uuid references public.materials (id) on delete set null,
  page_no     integer check (page_no between 1 and 5000),
  page_text   text check (char_length(page_text) <= 400),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (origin = 'mine' or (page_no is not null and page_text is not null))
);
create index formula_sheet_user_idx on public.formula_sheet (user_id, created_at desc);
create index formula_sheet_context_idx on public.formula_sheet (context_id, created_at desc);
create index formula_sheet_subject_idx on public.formula_sheet (subject_id) where subject_id is not null;
create index formula_sheet_topic_idx on public.formula_sheet (topic_id) where topic_id is not null;
create index formula_sheet_material_idx on public.formula_sheet (material_id) where material_id is not null;

alter table public.checker_history enable row level security;
alter table public.formula_sheet enable row level security;

create policy "checker_history: own" on public.checker_history for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid()))));

create policy "formula_sheet: own" on public.formula_sheet for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.academic_contexts c
                          where c.id = context_id and c.user_id = (select auth.uid()))
              and (subject_id is null or exists (select 1 from public.subjects s
                                                 where s.id = subject_id and s.user_id = (select auth.uid())))
              and (topic_id is null or exists (select 1 from public.syllabus_topics t
                                               where t.id = topic_id and t.user_id = (select auth.uid())))
              and (material_id is null or exists (select 1 from public.materials m
                                                  where m.id = material_id and m.user_id = (select auth.uid()))));

revoke all on public.checker_history, public.formula_sheet from anon, public, authenticated;
grant select, insert, delete on public.checker_history to authenticated;
grant select, insert, update, delete on public.formula_sheet to authenticated;

create trigger formula_sheet_updated_at before update on public.formula_sheet
  for each row execute function private.set_updated_at();
