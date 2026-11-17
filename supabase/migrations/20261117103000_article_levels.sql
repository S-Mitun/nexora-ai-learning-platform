-- Difficulty levels (core): every topic article exists per level — easy, moderate, difficult, advanced.
-- Existing articles were written at the student's own level, so they become 'moderate'.
-- The uniqueness rule widens from (topic, language) to (topic, language, level); no rows are removed.

alter table public.topic_articles
  add column level text not null default 'moderate' check (level in ('easy', 'moderate', 'difficult', 'advanced'));

alter table public.topic_articles drop constraint topic_articles_topic_id_language_key;
alter table public.topic_articles add constraint topic_articles_topic_language_level_key unique (topic_id, language, level);
