-- 11R: gemini-embedding-2 finished its measurement on the next day's free quota (ml/embedding_eval/report.json).
-- It is the most accurate model; the offline multilingual-e5-small stays ACTIVE because Gemini's free tier embeds only
-- ~1000 texts per model per day (every uploaded passage and every search needs one). With a paid key, switching is:
--   update embedding_spaces set is_active = (id = 3);  — the worker's sweep then re-embeds every passage.
update public.embedding_spaces
   set evaluation = jsonb_build_object(
         'date', '2026-11-20', 'report', 'ml/embedding_eval/report.json',
         'recall_at_5', jsonb_build_object('en', 0.9867, 'ta', 0.9533, 'te', 0.9267),
         'mrr', jsonb_build_object('en', 0.957, 'ta', 0.8384, 'te', 0.8305),
         'note', 'most accurate; not active — free tier ~1000 embeddings per model per day')
 where id = 3;
