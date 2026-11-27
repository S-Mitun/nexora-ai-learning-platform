-- 13R-K speed + reliability: an article is shown as soon as it is written; citations the AI judge has not decided
-- yet (Groq busy, free-tier limits) wait here instead of being dropped, and the worker finishes them when the free
-- tier has room. `pending` holds the article as written (with its evidence quotes), the full text of its sources and
-- the verdicts already given — never shown to the student (not in the API's column list).
alter table public.topic_articles
  add column pending jsonb check (pending is null or (jsonb_typeof(pending) = 'object'
                                                      and pg_column_size(pending) <= 1048576));

create index topic_articles_pending_idx on public.topic_articles (generated_at) where pending is not null;
