-- 14R review (assistant rebuild): an answer keeps the follow-up questions suggested with it, and an answer the student
-- stopped is marked as such (it keeps what was written before Stop).
alter table public.chat_messages
  add column related text[] not null default '{}' check (cardinality(related) <= 5),
  add column stopped boolean not null default false;

comment on column public.chat_messages.related is 'Up to five follow-up questions suggested with this answer (14R review).';
comment on column public.chat_messages.stopped is 'True when the student pressed Stop: the answer holds what was written until then.';
