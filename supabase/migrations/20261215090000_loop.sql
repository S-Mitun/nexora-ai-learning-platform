-- The loop (report of 2026-12-14): find the gap, fix it, prove it alone. Only new, optional columns.
-- practice_answers.help          what Nexora showed before the answer: none, or the page the question comes from.
--                                Marks with help and marks alone are kept apart (Alone Score).
-- practice_answers.sure          "How sure are you?": 1 guessed, 2 fairly sure, 3 sure. Sure but wrong is fixed first.
-- practice_questions.reported_at the student says something is wrong with the question: it leaves the bank, the tests
--                                and every score. Nothing is deleted.
-- The tables keep their owner-only rules; no grant changes.

alter table public.practice_answers
  add column if not exists help text not null default 'none' check (help in ('none', 'page')),
  add column if not exists sure smallint check (sure between 1 and 3);

alter table public.practice_questions
  add column if not exists reported_at timestamptz,
  add column if not exists report_reason text
    check (report_reason in ('wrong_key', 'unclear', 'not_in_syllabus', 'other'));

-- Server-checked lab answers of a topic are read with the practice answers.
create index if not exists lab_experiments_checked_idx on public.lab_experiments (user_id, topic_id)
  where kind = 'question' and checked_by = 'server' and topic_id is not null;
