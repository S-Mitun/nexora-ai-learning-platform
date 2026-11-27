-- 13R clarity: every answer records what it was asked with — what was searched (all materials, a subject, a topic's
-- confirmed pages, chosen files; widened or not), the answer mode, language and explanation level — so the chat can
-- say it plainly next to each answer, even after the chat's settings change later.
alter table public.chat_messages
  add column asked_with jsonb check (asked_with is null or (jsonb_typeof(asked_with) = 'object'
                                                            and pg_column_size(asked_with) <= 8192));
