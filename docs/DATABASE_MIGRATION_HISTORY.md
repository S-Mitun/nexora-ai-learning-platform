# Database Migration History — nexora-dev (`gvifojdlxdfquwkbhbuk`)

Every migration is committed under `supabase/migrations/` **and** applied to nexora-dev through
Supabase MCP `apply_migration` with the same name. After each, security and performance advisors
are run and findings fixed.

| # | Migration | Stage | Applied | Advisors |
|---|---|---|---|---|
| — | (none — remote schema empty at 01R audit) | 01R | — | 0 findings |
| 1 | `20261116114308_03r_identity` — private schema, user_profiles, signup/email triggers, RLS, column grants | 03R | ✅ 2026-11-16 | security 0 · performance 0 |
| 2 | `20261116120135_04r_academics` — catalog tables, academic_contexts (one active), subjects, learning_preferences, create/activate RPCs (SECURITY INVOKER) | 04R | ✅ 2026-11-16 | security: 1 auth WARN (leaked-password protection) · perf: unused-index INFO |
| 3 | `20261116120255_04r_catalog_seed` — 8 levels, 23 curricula, 17 programmes, 29 departments, 179 subjects; deprecates `user_profiles.active_context_id` (write revoked) | 04R | ✅ 2026-11-16 | — |
| — | `drop column user_profiles.active_context_id` — declined by MCP destructive-change confirmation; pending owner (TD-07) | 04R | ❌ not applied | — |
| 4 | `20261116134242_06r_learning_events` — append-only learning_events (RLS read/append own), daily_activity view (security_invoker), context RPCs log events, backfill, Realtime publication | 06R | ✅ 2026-11-16 | no new findings |
| 5 | `20261116134311_06r_workspace_summary` — SECURITY INVOKER aggregate RPC for Home / My Learning | 06R | ✅ 2026-11-16 | no new findings |
| 6 | `20261116142323_07r_curriculum` — regulation, syllabus_versions/units/topics, course_outcomes, topic_progress, context_profiles; RPCs save/activate version + curriculum_overview (SECURITY INVOKER) | 07R | ✅ 2026-11-16 | no new findings |
| 7 | `20261116145148_08r_materials` — private `materials` bucket + owner-prefix storage policies; materials, material_versions, material_topic_mappings, material_mapping_history (RLS ownership chains, same-context topic check); RPCs materials_overview, topic_coverage (SECURITY INVOKER) | 08R | ✅ 2026-11-16 | security: no new findings · perf: unused-index INFO on new empty tables |
| 8 | `20261116170512_07r_syllabus_details` — syllabus credits/hours, unit tools, CO level, `syllabus_items`; save RPC updated | 07R fix | ✅ 2026-11-16 | no new findings |
| 9 | `20261117071500_topic_knowledge` — `material_pages`, `topic_articles` (RLS owner-only) | 08R-K | ✅ 2026-11-17 | no new findings |
| 10 | `20261117103000_article_levels` — `topic_articles.level` (easy/moderate/difficult/advanced), unique per topic+language+level | 08R-K levels | ✅ 2026-11-17 | no new findings |
| 12 | `20261117190000_topic_sources_cache` — `topic_sources` per-topic open-source passages, reused 14 days (RLS owner-only) | 09R-B | ✅ 2026-11-17 | no new findings |
| 13 | `20261117210000_precise_topic_links` — mappings gain `reason`, `evidence` (≤ 40), `strength`; `materials.link_mode` | 09R-B | ✅ 2026-11-17 | no new findings |
| 11 | `20261117150000_09r_document_understanding` — `material_pages` + OCR confidence, keyphrases, level, code-mixed flag; `document_elements` (layout, boxes, heading path); `document_analyses` (summary per version); RLS owner-only with version-ownership check | 09R | ✅ 2026-11-17 | security: no new findings (leaked-password WARN is the known dashboard setting) · perf: unused-index INFO on new tables |
| 14 | `20261118090000_10r_jobs_notifications_relevance` — `processing_jobs` (durable queue, steps, leases, retries; dedupe index), `notifications`, `materials.relevance_score/_reason/_checked_at`, `claim_next_job()` (SKIP LOCKED, server role only); RLS owner-only | 10R | ✅ 2026-11-18 | security: only the known leaked-password dashboard WARN · perf: unused-index INFO |
| 15 | `20261119090000_exact_view_renditions` — `material_versions.rendition_path/_status/_engine/_error`; job kind `render_original` | 10R-B | ✅ 2026-11-19 | security: only the known leaked-password dashboard WARN |
| 16 | `20261119110000_slide_images` — `material_versions.rendition_images` (slide pictures of the exact view) | 10R-B | ✅ 2026-11-19 | no new findings |
| 17 | `20261119130000_11r_chunks_embeddings` — `vector` extension (extensions schema); `embedding_spaces` (one active); `material_chunks` (parent/child, pages, section path, topic ids + verified topic ids); `chunk_embeddings` (HNSW per space, cosine); shared read-only `open_chunks` + embeddings; `match_chunks` / `match_open_chunks` (SECURITY INVOKER, iterative scans); job kind `index_material` | 11R | ✅ 2026-11-19 | security: only the known leaked-password WARN · perf: unused-index INFO |
| 18 | `20261119140000_11r_reembed_sweep` — `materials_missing_vectors()` (SECURITY DEFINER, service role only) for the worker's re-embed sweep | 11R | ✅ 2026-11-19 | no new findings |
| 19 | `20261119150000_11r_active_space` — active embedding space = offline multilingual-e5-small (space 2), measured scores stored with it | 11R | ✅ 2026-11-19 | no new findings |
| 20 | `20261120090000_11r_review_fixes` — `material_chunks.flagged`; `match_chunks` skips flagged passages and quarantined materials; `materials_needing_work()` (sweep also indexes readable files without passages) | 11R review | ✅ 2026-11-20 | security: only the known leaked-password WARN (mitigated in-app, SEC-12) |
| 21 | `20261120100000_11r_gemini2_scores` — gemini-embedding-2's measured scores stored with its inactive space | 11R | ✅ 2026-11-20 | no new findings |
| 22 | `20261127090000_11r_sweep_backoff` — `materials_needing_work()` replaced (same signature): indexing needs real page text; a file whose index job failed in the last day is skipped | 11R review 2 | ✅ 2026-11-27 | security: only the known leaked-password WARN (mitigated in-app, SEC-12) · perf: unused-index INFO |
| 23 | `20261127100000_12r_hybrid_retrieval` — `pgroonga` extension (extensions schema); full-text index on `material_chunks.text`; `materials (context_id, subject_id)` index; `match_chunks_scoped` + `keyword_chunks` (SECURITY INVOKER, authenticated only; filters: workspace, subject, materials, topic, confirmed-only) | 12R | ✅ 2026-11-27 | security: only the known leaked-password WARN (SEC-12) · perf: unused-index INFO (new indexes, tiny dev data) |
| 24 | `20261127110000_12r_keyword_coverage` — `keyword_chunks` ranks by distinct question words matched (longer words weigh more), match count breaks ties (measured better in en/ta/te) | 12R | ✅ 2026-11-27 | no new findings |
| 25 | `20261127120000_13r_assistant` — `chat_sessions` (workspace, focus, mode, level, language), `chat_messages` (answer, grounding label, evidence, sources JSON, searched question), owner RLS with ownership checks, indexes, `updated_at` trigger; `user_profiles.ai_level` / `ai_mode` with column-scoped update grant | 13R | ✅ 2026-11-27 | security: only the known leaked-password WARN (SEC-12) · perf: unused-index INFO for the new tables |
