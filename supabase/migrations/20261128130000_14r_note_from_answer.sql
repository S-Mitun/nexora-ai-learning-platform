-- 14R review: a saved assistant answer remembers which answer it came from, so "Save to notes" on the same answer
-- (after a reload, from another tab, or a double click) opens the existing note instead of making a copy.
-- The answer can be deleted with its chat later; the note stays (the link is cleared).

alter table public.notes
  add column from_message uuid references public.chat_messages (id) on delete set null;

create unique index notes_from_message_uidx on public.notes (from_message) where from_message is not null;

comment on column public.notes.from_message is
  'The AI Study Assistant answer this note was saved from (kind = answer); one note per answer.';
