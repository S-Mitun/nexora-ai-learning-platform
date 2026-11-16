# Database Design — Nexora (Supabase Postgres)

Conventions: `id uuid primary key default gen_random_uuid()`, `user_id uuid not null references
auth.users(id) on delete cascade`, `created_at/updated_at timestamptz default now()` with the shared
`set_updated_at()` trigger. **RLS is enabled on every table.** Owner policies use
`(select auth.uid()) = user_id` (initplan-friendly). Catalog tables are read-only for
`authenticated`. Functions set `search_path = ''`.

## Entity overview
```
auth.users 1─1 user_profiles 1─1 learning_preferences
     │1
     ├─* academic_contexts ─┬─* subjects ─* units ─* topics (ltree path, parent_id)
     │                      ├─* folders
     │                      ├─* materials ─* material_versions
     │                      │       ├─* document_elements
     │                      │       ├─* chunks (parent/child) ─* chunk_embeddings ─ embedding_spaces
     │                      │       ├─* material_topics ─ topics
     │                      │       └─* processing_jobs ─* job_stages
     │                      ├─* chat_sessions ─* chat_messages
     │                      ├─* notes ─* note_versions
     │                      ├─* question_bank ; assessments ─* assessment_items ; attempts ─* attempt_answers
     │                      ├─* flashcards ─* flashcard_reviews
     │                      ├─* lab_sessions ; visual_sessions ; mind_maps ; comparisons
     │                      └─* context_profiles (relevance guard)
     ├─* notifications ; learning_events ; topic_mastery ; recommendations ; provider_usage
catalog: education_levels ─* curricula ─* programmes ─* departments ; catalog_subjects
```

## Tables by stage
### 03R Identity
| Table | Key columns |
|---|---|
| `user_profiles` | `id` (= auth.users.id) · email · full_name · avatar_url · `ui_language` (en/ta/te) · `ai_language` · `onboarding_completed` (active context = `academic_contexts.is_active`) |

Trigger `handle_new_user()` (SECURITY DEFINER) inserts the profile on `auth.users` insert.

### 04R Academic identity
| Table | Key columns |
|---|---|
| `education_levels` | `code` pk (school, ug, pg, diploma, professional, independent) · name · sort |
| `curricula` | level_code · code · name · kind (board/university/body) · region |
| `programmes` | curriculum_id? · level_code · code · name · term_kind (class/year/semester) · term_count |
| `departments` | programme_id · code · name |
| `catalog_subjects` | curriculum_id? · programme_id? · department_id? · term · code · name |
| `academic_contexts` | user_id · level_code · curriculum_id? · programme_id? · department_id? · term? · title · `is_active` · `archived_at` — unique partial index `(user_id) where is_active` |
| `learning_preferences` | `user_id` pk · reading_notes · practice_assessment · interactive_visual — `check (at least one true)` |

### 06R Events
| `learning_events` | bigint identity id · user_id · context_id · subject_id? · topic_id? · `event_type` · entity_type · entity_id · payload jsonb · occurred_at |

### 07R Curriculum (implemented — see migration 6)
`syllabus_versions` (subject, version_no, regulation, course_code, source, source_text, is_active — immutable) → `syllabus_units` (number, title, hours) → `syllabus_topics` (unit, parent_id for subtopics) · `course_outcomes` · `topic_progress` (user, topic, status) · `context_profiles` (terms; embedding in 11R). 08R adds `material_topic_mappings` (many-to-many: material, topic, page/slide range, method, confidence, verification status, version).

| Table | Key columns |
|---|---|
| `subjects` | created in 04R (onboarding needs them): user_id · context_id · name · code · color · position · catalog_subject_id? · archived_at |
| `units` | user_id · subject_id · name · position |
| `topics` | user_id · subject_id · unit_id? · parent_id? · name · `path ltree` · position · keywords text[] |
| `context_profiles` | context_id pk · user_id · keywords text[] · `embedding vector` (11R) · space_id · refreshed_at |

### 08R Materials
| Table | Key columns |
|---|---|
| `folders` | user_id · context_id · parent_id? · name |
| `materials` | user_id · context_id · subject_id? · folder_id? · title · kind (pdf/docx/pptx/image/…) · `status` (uploaded/processing/ready/failed) · `relevance_status` (pending/accepted/quarantined/kept) · relevance_score · language · page_count · current_version_id · `deleted_at` |
| `material_versions` | material_id · user_id · version · storage_path · size_bytes · `sha256` · mime · original_filename — unique `(user_id, context_id?, sha256)` via materials |
| `material_topics` | material_id · topic_id · user_id · score |

### 09R–11R Understanding, ingestion, vectors
| Table | Key columns |
|---|---|
| `document_elements` | user_id · material_id · version_id · seq · page · slide · element_type (heading/paragraph/table/formula/list/caption/note) · section_path text[] · text · lang · bbox jsonb · ocr_confidence |
| `processing_jobs` | user_id · material_id · version_id · kind (ingest/reindex/reembed) · status · current_stage · attempts · lease_until · worker_id · last_error |
| `job_stages` | job_id · stage · status · attempts · started_at · finished_at · error · output jsonb |
| `notifications` | user_id · context_id? · kind · title · body · entity_type · entity_id · action_state · read_at |
| `embedding_spaces` | provider · model · dim · version · is_active (global, read-only to users) |
| `chunks` | user_id · context_id · material_id · version_id · parent_id? · level (parent/child) · seq · page_start · page_end · slide · section_path · text · token_count · lang · content_hash · topic_id? |
| `chunk_embeddings` | chunk_id · space_id · user_id · `embedding vector` — partial HNSW expression index per space: `((embedding::vector(768)) vector_cosine_ops) where space_id = …` |

Keyword search: `pgroonga` index on `chunks.text` (works for Tamil/Telugu scripts).

### 13R–16R Study artefacts
| Table | Key columns |
|---|---|
| `chat_sessions` | user_id · context_id · title · mode (grounded/learning) · language · level · material_ids uuid[] · subject_id? |
| `chat_messages` | session_id · user_id · role · content · citations jsonb · meta jsonb |
| `notes` / `note_versions` | user_id · context_id · subject_id? · topic_id? · title · kind · depth · language · content_md · source_refs jsonb · origin |
| `question_bank` | user_id · context_id · subject_id? · topic_id? · qtype · stem · options jsonb · answer jsonb · explanation · difficulty · bloom · source_kind (material/general) · citations jsonb · content_hash |
| `assessments` / `assessment_items` | config jsonb · status · question order |
| `attempts` / `attempt_answers` | score · max_score · response jsonb · is_correct · awarded · feedback |
| `flashcards` | user_id · context_id · card_type · front · back · source_refs · FSRS state (due, stability, difficulty, reps, lapses, state, last_review) |
| `flashcard_reviews` | card_id · rating (1–4) · reviewed_at · state snapshot |

### 17R–19R Interactive
`lab_sessions`, `visual_sessions` (lab_key · params · results · observations · assessment · completed_at),
`mind_maps` (graph jsonb: nodes/edges with chunk refs), `comparisons` (items · table jsonb with cell citations).

### 21R–23R Intelligence & operations
`topic_mastery` (user_id · topic_id · p_mastery · evidence · model_version), `daily_activity` rollup,
`recommendations` (kind · target · reason · score · status shown/dismissed/done · expires_at),
`provider_usage` (provider · model · operation · tokens_in · tokens_out · est_cost).

## Lifecycle rules
- Deleting a material: soft delete → 30 days in trash → pg_cron purge removes storage objects,
  versions, elements, chunks, embeddings.
- Deleting an academic context: archive only (data kept) unless the user erases it explicitly.
- Account erase: cascades from `auth.users` plus storage prefix removal.
