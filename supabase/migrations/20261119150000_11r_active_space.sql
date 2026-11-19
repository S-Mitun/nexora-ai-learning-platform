-- 11R decision (ml/embedding_eval/report.json): the active embedding space is the offline multilingual-e5-small.
-- Measured on 300 questions per language (passage retrieval over ~300-token passages):
--   English recall@5 0.977 · Tamil 0.903 · Telugu 0.883 (MRR 0.936 / 0.749 / 0.752).
-- gemini-embedding-2 scored 0.987 on English, but Gemini's free tier embeds only ~1000 texts per model per day:
-- it could not finish the Tamil/Telugu measurement and could not keep up with indexing a student's library.
-- The offline model has no quota and keeps the student's text on this computer while embedding.
update public.embedding_spaces set is_active = false where id <> 2 and is_active;
update public.embedding_spaces
   set is_active = true,
       evaluation = jsonb_build_object(
         'date', '2026-11-19', 'report', 'ml/embedding_eval/report.json',
         'recall_at_5', jsonb_build_object('en', 0.9767, 'ta', 0.9033, 'te', 0.8833),
         'mrr', jsonb_build_object('en', 0.9363, 'ta', 0.749, 'te', 0.7519),
         'why', 'best model measured on all three languages; no daily quota; text stays local while embedding')
 where id = 2;
