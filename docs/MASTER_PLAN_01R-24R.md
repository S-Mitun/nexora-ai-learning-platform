<!-- Approved 01R–24R plan, kept in the repo so stage amendments are versioned. Amendments are marked "➕ Hub amendments". -->
# NEXORA — 01R–24R Implementation Plan, Architecture & Review Report

## Context
You rejected the previous MP03–MP13 build. It ran offline only: no real Supabase, no cloud LLM, English only and shallow modules. The new source of truth is `nexora-development-plan.md` (pages 65–122, "01R–24R definitive engineering blueprint"). Every stage is built on the real infrastructure: nexora-dev Supabase, GitHub `S-Mitun/nexora-ai-learning-platform` and your Google OAuth client. Each stage ends with a verified commit and push, plus a plain-language report.

**Your decisions:**
- **Baseline:** restart from **MP02 (`7e4ca36`)**.
- **AI stack:** **Groq + Gemini + Sarvam, with local fallback.**
- **Git:** **push after every stage** to `feature/nexora-development`, with no extra push or merge at the end.
- **Off-context items:** **flag them, notify you and quarantine them**; you then choose Remove, Move or Keep.

---

## Part 1 — Review report

### 1A. Previous implementation (`claude/nexora-continuation`, MP03–MP13): why it falls short
| Blueprint requirement | Previous state |
|---|---|
| Real Supabase identity and data (03R) | Emulated with local JSON files; 0 migrations applied; Google OAuth never exercised |
| Cloud LLM, answer modes, response language (13R) | Ollama not installed, so only extractive fallback; one mode; English only |
| Multilingual NLP and OCR (09R, 20R) | English MiniLM only; no language detection; no Tamil/Telugu; no OCR provider |
| Subjects → chapters → topics (07R) | Missing (only context labels) |
| Library: folders, versions, previews, trash (08R) | Missing |
| Parent-child chunks, embedding versioning, reranker (11R, 12R) | Missing; dense retrieval lost to BM25 |
| Flashcards and FSRS (16R), mind maps (19R), visual studio (18R), i18n (20R), progress page (21R) | Missing |
| Assessment (15R) | Cloze MCQ only |
| Labs (17R) | 6 small physics/math sims; no CS, data science, deep learning, chemistry or engineering labs; no assessment |
| Off-context detection | Missing |
| Blueprint docs and tracker (01R, 02R) | Missing; nothing pushed |

**Carried forward as knowledge only (code is rewritten):**
- JWKS verification approach.
- Page-aligned chunking and heading carry-over lessons.
- CORS-outermost middleware order.
- Datasets already on disk in `ml/data/` (git-ignored): SciQ and ASSISTments, so no re-download is needed.

The old branch stays local and unpushed for reference.

### 1B. Live infrastructure audit (read-only, done today)
- **Supabase nexora-dev** (`gvifojdlxdfquwkbhbuk`, scoped via `.mcp.json`):
  - `public` schema is empty; 0 migrations; 0 auth users.
  - Security advisors report nothing.
  - Installed extensions: pgcrypto, uuid-ossp, pg_stat_statements, vault.
  - Available but not installed: **vector 0.8.2, pgroonga** (full-text search for Tamil/Telugu), **pgmq**, **pg_cron**, ltree, pg_trgm.
- **GitHub:**
  - `gh` is logged in as S-Mitun with `repo` and `workflow` scopes.
  - `origin` points to the correct repo.
  - Local branches: main, claude/nexora-continuation, and 2 backup branches.
- **Secrets:** there is no `backend/.env` or `frontend/.env.local` yet.
- **Google OAuth client:** not yet inspected (to be done in 03R via the browser).
- **To verify in 01R:** storage buckets, the JWT signing algorithm (whether ES256 asymmetric keys are already active) and the Auth URL configuration.

---

## Part 2 — Target architecture

```
┌──────────────────────── React 18 + Vite + TS (light-blue design system, i18n en/ta/te) ───────────────────────┐
│ Home · My Learning · Subjects · Materials · AI Study Assistant · Notes · Practice · Revision · Virtual Labs ·  │
│ Visual Learning · Mind Maps · Progress · Settings      (TanStack Query, react-router, zod, i18next, Playwright)│
└──────┬───────────────────────────────┬───────────────────────────────────┬────────────────────────────────────┘
       │ supabase-js (PKCE, session,   │ Bearer <user JWT>  REST + SSE      │ Realtime (job/material status)
       │ Storage signed uploads)       ▼                                    │
       │                ┌──────────── FastAPI /api/v1 (thin routers) ────────────────┐
       │                │ auth dep (JWKS ES256, iss/aud/exp/sub) · context dep (active│
       │                │ academic context) · rate-limit · request-id · sec headers   │
       │                ├────────────── domain services ──────────────────────────────┤
       │                │ academics · subjects/curriculum · materials · relevance-guard│
       │                │ rag (retrieve→rerank→pack→generate→cite) · chat · notes ·    │
       │                │ assessment · flashcards(FSRS) · labs · visuals · mindmaps ·  │
       │                │ analytics · recommender · i18n/translation                   │
       │                ├────────────── provider layer (swappable) ───────────────────┤
       │                │ LLM: Groq gpt-oss-120b/20b → fallback Ollama                 │
       │                │ Embeddings: Gemini embedding → fallback multilingual-e5-small│
       │                │ OCR/Indic: Sarvam Vision/Translate/Saaras → fallback Tesseract│
       │                │ NLP: lingua langdetect · spaCy · indic-nlp · YAKE · rapidfuzz│
       │                │ Rerank: bge-reranker-v2-m3 (local, flag)                     │
       │                └───────┬─────────────────────────────┬───────────────────────┘
       ▼                        │ PostgREST + user JWT (RLS)  │ enqueue
┌────────────── Supabase nexora-dev ──────────────────┐   ┌───▼──────────── Worker process (python -m app.worker) ─┐
│ Auth (Google + email) · Postgres + RLS everywhere   │◄──┤ claims jobs (SKIP LOCKED RPC, secret key, server-only) │
│ pgvector HNSW · pgroonga FTS · Storage (private)    │   │ validate→extract→normalize→langdetect→classify/       │
│ Realtime · pg_cron (cleanup, FSRS due, rollups)     │   │ relevance→chunk(parent/child)→embed→index; per-stage  │
└─────────────────────────────────────────────────────┘   │ retry, resumable, survives restarts                   │
                                                           └────────────────────────────────────────────────────────┘
```

### Core data model
Every row carries `user_id = auth.uid()` and is protected by RLS. Rows scoped to a workspace also carry `context_id`.
- **Identity and academics:** user_profiles (preferred language, UI language), learning_preferences, academic_contexts (level, board/university, programme, department, year, semester, active/archived).
- **Curriculum catalog:** education_levels, boards, programmes. These are public read-only seeds.
- **Subject hierarchy:** subjects → units → topics (adjacency list plus ltree path).
- **Materials:**
  - folders, materials, material_versions, material_topics, processing_jobs/job_stages, notifications.
  - document_elements (page/slide, bbox, type, section path, language, OCR confidence).
  - chunks: parent and child, linked to topic.
  - chunk_embeddings (embedding_space_id, vector) and embedding_spaces (model, dimension, version, active).
- **Study artefacts:** chat_sessions/messages/citations, notes/note_versions/note_sources, question_bank/assessments/attempts/answers, flashcards/reviews (FSRS state), lab_sessions, visual_sessions, mind_maps/nodes/edges, comparisons.
- **Analytics:** learning_events (append-only), daily rollups, topic_mastery, recommendations (state: shown, dismissed, done), provider_usage (cost and quota).

### Core pipelines
1. **Ingestion** (10R): each stage is idempotent and retryable on its own.
2. **RAG** (12R–13R):
   1. Condense the follow-up into a standalone query.
   2. Detect its language and translate it if needed.
   3. Apply filters: context, subject, selected materials.
   4. Run dense + pgroonga search, fuse with RRF and rerank.
   5. Apply the evidence gate (calibrated threshold).
   6. Build a token-budgeted context with MMR deduplication.
   7. Generate with Groq: sources are passed as delimited *data*, numbered `[S#]`.
   8. Validate citations, map them to `[Doc: title, P. n]` and stream the answer.
   9. Save the conversation and log a learning event.
3. **Learning loop** (15R–22R): attempts, reviews, labs and chats produce events. Rollups feed the mastery model (XGBoost knowledge tracing) and FSRS retention, which drive explainable recommendations.

### Context relevance guard (your "unrelated items" requirement)
- **Context profile:** each academic context has an embedding centroid built from its subject, unit and topic names plus the summaries of accepted materials. It is recomputed when the curriculum changes.
- **On ingest (09R/10R):**
  - The material is classified with topic similarity, keyphrase overlap and an LLM zero-shot check that cites evidence.
  - If its score falls below the calibrated threshold: status becomes `quarantined`, it is excluded from RAG, notes, practice and maps, and a notification plus banner appear.
  - The banner offers **Remove**, **Move to <best-matching workspace>** or **Keep**.
- **On context switch, level change or curriculum change:**
  - Every view, query and retrieval filters by the active `context_id`.
  - Existing items are re-scored against the new profile and mismatches are listed for review.
  - Nothing is deleted without your confirmation.
- **In chat:** an off-context question gets a "This looks unrelated to <subject>" notice and the Learning-mode label; it never invents a citation.

### Language and level switching
- The UI language (en/ta/te) is stored in `user_profiles` and applies immediately.
- The AI response language can be set per chat or by default.
- Changing the level or curriculum creates or activates a different academic context. History is kept and the old workspace stays read-only in the switcher.

---

## Part 3 — Execution protocol (every stage)
1. **Pre-checks:** `git status`, branch, last commits, remote; read `PROJECT_STATE.md` and `MASTER_PROMPT_TRACKER.md`.
2. **Database changes:**
   - Write the migration to `supabase/migrations/<ts>_<stage>.sql`.
   - Apply it to nexora-dev with Supabase MCP `apply_migration`.
   - Run `get_advisors` (security and performance) and fix all findings.
   - Regenerate the TypeScript types.
3. **Implement** backend, frontend and tests. No mock data in finished features.
4. **Verify:**
   - Backend: `pytest` and `ruff`.
   - Frontend: `vitest`, `tsc` and `eslint`.
   - `vite build`.
   - Playwright journeys for that stage, plus a real-browser check in the preview pane.
5. **Git:**
   - Inspect the diff and run `git diff --check`; scan for secrets with gitleaks (or a regex fallback).
   - Stage named paths only.
   - Commit with a Conventional Commit message ending in the Co-Authored-By trailer, then `git push origin feature/nexora-development`.
   - Confirm the remote hash matches.
   - Never use force-push, `reset --hard` or `clean`, and never merge to main.
6. **Report:**
   - `docs/reports/NNR-<name>.md` covers what it is in plain words, the pipeline diagram, files, database changes, test results, commit hash, push status, limitations, and anything you need to do.
   - The chat gets a 10-line summary.
   - Update `PROJECT_STATE.md` and the tracker.
7. **Failure handling:** if a stage cannot be fully verified, it is reported as incomplete, never committed as "done".


### ➕ Plain-language rule for advanced features (applies to every stage, 2026-11-16)
1. Every hub opens with its one-line purpose and a collapsible **"How this works"** section (3 plain steps).
2. Advanced options sit under **"More options"** with safe defaults (progressive disclosure).
3. Show words, not raw numbers: confidence → *High / Medium / Low*; technical terms (FSRS, embeddings, RRF) get everyday names, with the technical term in a tooltip.
4. Each hub has a **unique empty state** that names the next action.
5. Every AI output says where it came from (*your materials* or *general knowledge*) and can be traced to the source.
6. One shared `HelpHint` component for all of this; all strings are translated (en/ta/te).
7. `docs/HUB_TRACKER.md` is updated at the end of every stage.

### ➕ CORE RULE — Four difficulty levels everywhere (2026-11-17)
Every learning experience in Nexora exists at **four levels**. The student picks the level, and every hub respects it:

| Level | Meaning | How content is produced |
|---|---|---|
| **Easy** | Beginner, basic understanding — no prior knowledge, analogies, intuition first, every term defined | Groq (fast) |
| **Moderate** | The student's actual course level (e.g. B.E. IT Sem 3) — exam-ready depth | Groq (fast) |
| **Difficult** | Beyond the course, high contextual understanding — full technical depth, complexity, variants, edge cases | Gemini, every source (heavier) |
| **Advanced** | Expert, very high intellectual understanding — formal definitions, proofs/derivations, tight bounds, research directions | Gemini, heaviest workload: deeper (medium) thinking, two halves written in parallel, more sources + research papers (arXiv) |

Applied per hub (each stage below must implement its row and test all four levels):

| Hub | Easy | Moderate | Difficult | Advanced |
|---|---|---|---|---|
| Topic article (08R-K ✅) | beginner article | course-level article | technical article | research-level article |
| AI tutor / Ask (08R-K ✅, 13R) | simple explanation | course-level answer | complete technical answer | expert answer with proofs |
| Notes (14R) | key-idea notes | exam notes | detailed technical notes | research notes with derivations |
| Practice / quiz (15R) | recall and recognition | course-exam questions | multi-step application/analysis | proofs, design, open-ended |
| Revision (16R) | definition cards | concept cards | mechanism/trace cards | proof/derivation cards |
| Virtual labs (17R) | guided walkthrough | standard experiment | free exploration with challenges | research-style investigation (vary assumptions, measure bounds) |
| Visual learning (18R) | simplified animation | standard visual | detailed step tracer | formal/parametric view |
| Mind maps (19R) | core concepts | course map | full graph with prerequisites | graph with research links |
| Pathways (22R) | levels as stages: Easy → Moderate → Difficult → Advanced, promoted by evidence (mastery per level) | | | |
| Progress (21R) | mastery is tracked *per level*, so the student sees where they are on the ladder | | | |

Questions and cards carry their level, and analytics, recommendations and pathways use it. The level is shown in words, never as a number.

**➕ Added 2026-11-18 (user rule — applies to every stage from 10R):**
1. **For every subject, syllabus, curriculum board and education level**, not one demo topic. Four-level articles,
   quick-then-deep rebuilds and precise topic links are generic. 10R's job queue also **(re)builds every topic × 4 levels
   in the background**, paced to the Groq/Gemini free-tier limits, plus on-demand building. Each stage is tested on at
   least two subjects.
2. **The material's level drives each hub's level.** The 09R level classifier tags every material page Easy / Moderate /
   Difficult / Advanced. The AI tutor (13R), notes (14R), practice (15R), revision (16R), labs (17R), visuals (18R) and
   mind maps (19R) choose the student's pages **by level**:
   - Easy draws mostly on easy/moderate pages;
   - Advanced draws on difficult/advanced pages;
   - each falls back to the nearest level and says so;
   - a level is offered only "if it can be done", that is, when the materials or open sources support it.

### ➕ CORE RULE — Nexora's own trained models (2026-11-17)
Groq, Gemini and Sarvam are pretrained models used through their APIs; they cannot be retrained by us. Nexora's
**own** models are trained on real data, and their training is a stage deliverable. Each model must:
- be trained for **≥ 5 epochs or boosting rounds**, tracking training and **validation loss** every epoch, with early
  stopping on validation loss and a held-out test set;
- commit a training report (`ml/<model>/report.json`: loss curves, metrics, data card, seed) and the
  reproducible training script;
- ship only if it beats a simple baseline on the test set; model weights stay outside git.

| Stage | Model | Training | Data | Target metric |
|---|---|---|---|---|
| 09R | **Level classifier** (Easy / Moderate / Difficult / Advanced) — checks every generated article/answer/question is at the requested level; also tags material pages by level | small neural network (MLP on readability + embedding features), **backpropagation, Adam / gradient descent, cross-entropy loss**, ≥ 5 epochs | OneStopEnglish (CC BY-SA 4.0), Simple English vs English Wikipedia (CC BY-SA), arXiv abstracts (CC0), Nexora's own level-labelled articles | macro-F1 ≥ 0.75; generated text at the wrong level is regenerated |
| 10R → **built in 09R-B** ✅ | **Topic-mapping scorer** (does page X teach topic T?) | **gradient boosting** (LightGBM/XGBoost, log-loss), ≥ 5 boosting rounds with early stopping, then isotonic calibration | mapping evaluation set (manually verified examples) | precision/recall per topic, calibrated confidence |
| 11R | Embedding fine-tune (optional, kept only if it helps) | contrastive loss, backpropagation, ≥ 5 epochs | topic ↔ passage pairs from verified mappings | recall@k vs. the base embedding |
| 15R | **Question difficulty** (IRT 1PL/2PL) | maximum likelihood by **gradient descent** on student attempts; difficulty → Easy/Moderate/Difficult/Advanced bands | Nexora attempts + SciQ seed | calibration error, level agreement |
| 21R | **Knowledge tracing / mastery per level** | **gradient boosting (XGBoost)** vs. **deep knowledge tracing (LSTM, backpropagation through time)**, each ≥ 5 epochs or boosting rounds; the better one ships | ASSISTments 2009-10 (on disk) + Nexora events | AUC, log-loss on held-out students |
| 22R | Recommendation ranking | gradient-boosted ranker (LambdaMART), ≥ 5 rounds | logged recommendations and outcomes | NDCG, completion rate |

---

## Part 4 — Stage-by-stage plan

Each entry lists deliverables, then **[DB]** migration, **[You]** anything you must do, **[DL]** downloads I perform, and the commit message.

### Phase A — Recovery and core infrastructure

#### 01R — Repository intelligence and recovery
Deliverables:
- Create `feature/nexora-development` from `7e4ca36`.
- Audit the MP02 tree, origin/main and the live Supabase project (buckets, auth settings, JWT keys via browser).
- Write `CLAUDE.md` (git and secret policy), `PROJECT_STATE.md`, `MASTER_PROMPT_TRACKER.md` (24 stages with dependencies), a technical-debt register and `.gitignore` hardening.

Commit: `docs(audit): 01R repository intelligence and recovery baseline`

#### 02R — Product and system architecture lock
Deliverables:
- `docs/`: PRODUCT_REQUIREMENTS, SYSTEM_ARCHITECTURE, DATABASE_DESIGN (full ERD), AI_RAG_ARCHITECTURE, SECURITY_ARCHITECTURE, API_CONTRACTS, UI_UX_SPECIFICATION, DEVELOPMENT_ROADMAP, API_INTEGRATIONS, DATABASE_MIGRATION_HISTORY, SECURITY_REGISTER, TESTING_REPORT.
- Backend restructure: core, api, services, providers, repositories, worker.
- Provider interfaces (LLM, Embedding, OCR, Translate, Rerank) with fallbacks.
- Complete `.env.example` and a settings validator.

Commit: `docs(architecture): 02R product blueprint and architecture lock`

#### 03R — Supabase identity and account security
**[DB]**
- `user_profiles` table.
- `handle_new_user` trigger and `set_updated_at`.
- RLS.

Backend:
- JWKS ES256 verification (iss, aud=authenticated, exp, sub).
- Every route protected.
- `/api/v1/users/me`.

Frontend:
- Google sign-in, email sign-up and sign-in, verify email, reset password.
- Add a password to a Google account (`updateUser`, same UUID).
- PKCE callback; session refresh.

**[You]** — three things only you can do:
1. Paste the Google **Client Secret** into Supabase → Auth → Providers → Google. I can't type secrets. I open the page and verify after.
2. Copy the `sb_secret_…` key into `backend/.env` (worker only).
3. Approve the dashboard changes I make in the browser:
   - Google client: authorized origin `http://localhost:5173`, redirect `https://gvifojdlxdfquwkbhbuk.supabase.co/auth/v1/callback`.
   - Supabase: Site URL `http://localhost:5173`, redirect allow-list `http://localhost:5173/auth/callback`.
   - If the project is still on HS256, switching it to asymmetric ES256 keys needs your explicit OK.

I fetch the publishable key through MCP and put it in `frontend/.env.local`.

Verification: a real Google sign-in in the browser (you click through Google's own sign-in).

Commit: `feat(auth): 03R Supabase identity, Google OAuth and ES256 verification`

#### 04R — Academic identity, multi-tenancy, onboarding
**[DB]**
- Catalog seeds:
  - School: CBSE/NCERT, TN State Board, AP and TS boards, classes 6–12.
  - Higher education: UG/PG engineering (Anna Univ, JNTU, AICTE model), science, commerce and arts programmes, departments, semesters.
  - Professional and independent study.
- `academic_contexts`: one active per user, partial unique index.
- `learning_preferences`: 3 categories (Reading & Notes / Practice & Assessment / Interactive & Visual), all on by default, at most 2 can be off (enforced by DB CHECK and API).

Frontend:
- Onboarding wizard (level → board/university → programme → department → year/semester → subjects → language → preferences).
- Context switcher; archived history; context-scoped API dependency.

Commit: `feat(academics): 04R academic identity, multi-context onboarding`

### Phase B — Experience and resources

#### 05R — Design system and application shell
- Tokens (#F3F8FF identity) and component kit: Button, Card, Dialog, Menu, Toast, Tabs, Skeleton, Empty/Error states, command-palette search.
- Sidebar with 13 modules; responsive mobile/desktop; keyboard navigation and WCAG AA.
- i18next scaffold (en/ta/te keys from day one); Playwright setup.

Commit: `feat(ui): 05R design system and application shell`

#### 06R — Home and My Learning
**[DB]** `learning_events` plus rollup views.
- Home shows: recent activity, continue-learning, recent materials and chats, subjects, saved notes, pending practice, revision due, real statistics, recommendations slot.
- Empty states until real data exists; Realtime refresh.

Commit: `feat(workspace): 06R personalised home and My Learning`

#### 07R — Subjects, curriculum and knowledge organization
**[DB]** subjects, units, topics (ltree), tags, resource-topic links.
- User-created subjects.
- Syllabus import: paste or upload a syllabus; the LLM parses it into a tree and you confirm it.
- Search and filter; subject progress from events.
- Context profile builder, which is the first half of the relevance guard.

Commit: `feat(subjects): 07R curriculum hierarchy and context profiles`

#### 08R — Materials hub: library, storage, versions and manual topic mapping
**[DB]**
- Private bucket `materials` with path `{uid}/{context}/{material}/{version}` and storage RLS.
- ~~folders~~ (replaced by subject → unit → topic organisation, see amendment), materials, material_versions; checksum dedupe; soft delete with 30-day trash and restore (pg_cron purge).

Frontend:
- Drag-and-drop multi-upload with progress (signed upload URLs).
- Previews: PDF.js and images.
- Version history and live indexing status.
- Upload types: PDF, DOCX, PPTX, images. `.doc`/`.ppt` convert through LibreOffice if installed, otherwise they are rejected with a clear message.


**➕ Hub amendments — Materials hub (#5), 2026-11-16:**
- *Changed:* no separate folder tree. Materials are organised by **subject → unit → topic**, plus an **Unmapped / needs review** shelf, so there is only one way of classifying things.
- Views: All · By subject · By unit · By topic · Unmapped. Search by file name, subject and topic (searching inside documents comes in 12R). Preview PDFs and images with jump-to-page. Version history.
- **[DB]** `material_topic_mappings` is many-to-many: material version ↔ syllabus topic, page/slide range, method (manual / automatic / corrected), confidence, status (suggested / verified / rejected / needs review), syllabus version, and an audit trail. 08R ships **manual mapping** (the student picks topics and page ranges); automatic suggestions come in 10R.
- Curriculum hub goes live with **Mapping verification**, **Coverage analysis** (topics with and without resources), and **syllabus version compare** (units/topics added, removed or renamed — the gap carried over from 07R).
- Cross-hub:
  - Subject workspace → Materials tab.
  - My Learning → Materials overview (count per subject, unmapped count).
  - Home → "Upload material" quick action, and *Continue learning* reopens the last document at its page (`material.opened` event).
- Plain language: status words *Uploaded → Reading → Ready → Needs your review*.

Commit: `feat(materials): 08R secure material library and versioning`

#### 08R-K — Topic Knowledge Base: topic articles & topic Q&A (CORE — built 2026-11-17)
The core idea of Nexora: **every syllabus topic has its own deep, understandable knowledge**. It is an encyclopedia-depth
article on that topic alone, split into its parts, built from the student's uploaded materials and open sources.
It is the base that the tutor, notes, practice, revision, labs and mind maps all build on.
- **Material text:** every page/slide of every material is read on upload and stored in `material_pages`:
  - PDF text layer, with OCR (Sarvam Vision → Tesseract → RapidOCR) for pages without one;
  - PPTX slides with tables and notes;
  - DOCX sections and images.
- **Evidence for a topic:**
  1. pages linked to the topic (confirmed first);
  2. other pages of the subject that mention the topic (marked *suggested*), screened for injected instructions;
  3. **Wikipedia** for the topic and each subtopic. The AI proposes exact titles and Wikipedia verifies them; one request per article; CC BY-SA, linked.
- **Article (background job, cached per topic and language):**
  - **quick version** in ~15–30 s from Groq — two halves written in parallel on gpt-oss-120b and gpt-oss-20b (separate token budgets);
  - then a **deep version** from Gemini (every passage, long output), with model fallback (3.8/3.7/3.6/3.5-flash, 3.1-pro, 2.5-pro) and retries when Gemini is busy.
  - **Contents:** summary; sections (overview, how it works, key ideas, variants, strengths and limits, formulas/complexity, history); **the topic in parts** (every syllabus subtopic and other sub-areas, each a mini-article); key terms; worked example; common mistakes; applications; check-yourself questions; what *your* materials say.
  - Every block cites `[M#]` (material · page/slide, clickable) or `[W#]` (Wikipedia), or is labelled *general knowledge*. Missing subtopics are reported.
- **Languages:** Tamil/Telugu/Hindi by Sarvam translation (cached). The article is marked out of date when material links change.
- **Ask about this topic:**
  - the question is moderated (gpt-oss-safeguard);
  - the answer comes from the topic's material pages and the article (Groq), with the pages used;
  - otherwise it is labelled general knowledge.
- **Export:** PDF (print) and Markdown include the full article and sources.
- **[DB]** `material_pages`, `topic_articles` (RLS owner-only).
- **Levels (built 2026-11-17):** every article and every topic answer exists at Easy / Moderate / Difficult / Advanced (`topic_articles.level`); Advanced adds arXiv research papers ([R#], CC0) and Gemini deeper thinking, written as two halves at once.

Upgrades by later stages:
| Stage | Upgrade |
|---|---|
| 09R | better extraction (outlines, figures via Gemini/Groq vision) |
| 10R | automatic topic links, so more [M#] evidence per topic; the background worker replaces the in-process jobs |
| 11R–12R | meaning-based (embedding) retrieval instead of keyword matching; open-corpus index (Wikibooks, OpenStax, Wikidata) |
| 13R | the full tutor uses the articles as grounding |
| 14R–16R | notes, practice and revision generated from the articles |
| 19R | concept graph linking articles |
| 20R | reviewed Tamil/Telugu terminology |

Commit: `feat(knowledge): 08R-K topic articles, material page text and topic Q&A`

### Phase C — Document intelligence, NLP, RAG

#### 09R — Document understanding and NLP engine
Extraction:
- PDF, DOCX, PPTX: Docling (layout, tables, reading order, slide notes), with a PyMuPDF fast path.
- Scans, handwriting, Tamil/Telugu: Sarvam Vision OCR → Tesseract (eng+tam+tel) fallback, with OCR confidence.

NLP:
- lingua language detection; spaCy sentence splitting and NER; indic-nlp normalisation.
- YAKE keyphrases; topic classification against the 07R tree; summaries.
- Injection scanning for embedded instructions.

**[DB]** document_elements (page, slide and bbox traceability).

**[You]** Create a **Sarvam API key** (dashboard.sarvam.ai, free credits) and **install Tesseract** with the tam/tel language packs (Windows installer; I give the exact link).

**[DL]** Docling layout models (about 500 MB, from Hugging Face), spaCy `en_core_web_sm`.


**➕ Hub amendments, 2026-11-16:**
- Extracts each document's own outline (chapters and headings with pages). This is the evidence for topic matching in 10R; nothing is assigned in 09R.
- Document preview shows the extracted text per page or slide next to the original.
- OCR quality is shown in words (*read clearly / partly / poorly*); numbers appear in a tooltip.

Commit: `feat(nlp): 09R multimodal document understanding`

**✔ As built (2026-11-17)** — see `docs/reports/09R-document-understanding.md`:
- **Layout reader without Docling, spaCy or lingua** (saves ~1 GB of downloads):
  - pypdfium2 line boxes + font sizes → headings ranked by size, paragraphs, list items, page-furniture removal, boxes;
  - python-pptx / python-docx structure → titles, bullets, tables, alt text, speaker notes, heading styles;
  - OCR chain for scans.
- **Language:** from the writing system (exact for en/ta/te/hi), confirmed by Sarvam text-lid.
- **Keyphrases:** TF-IDF phrases. NER is deferred (no consumer before 19R).
- **Level classifier trained** (core rule) and used for page levels and for checking topic articles. Easy/Moderate articles that read ≥ 2 levels off are rewritten once.

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Materials are read with the OCR chain **Sarvam Vision → Tesseract (eng+tam+tel) → RapidOCR** already used for syllabi.
- **Gemini** reads whole PDFs natively for the outline and figures; **Groq vision** (`qwen/qwen3.8-27b`) describes diagrams, marked as descriptions.
- **Sarvam text-lid** detects the language per page.
- **Groq prompt-guard** screens the extracted text and stores an injection score.
- Sarvam `image` blocks (model descriptions of pictures) are kept apart from page text.
- Tesseract and Sarvam keys are already configured, so 09R's manual prerequisites are done.


#### 10R — Asynchronous ingestion infrastructure
**✔ As built (2026-11-18, report `docs/reports/10R-durable-jobs-relevance.md`):** `processing_jobs` queue (steps stored on the job, so no separate job_stages table) + `claim_next_job()` with leases; worker runs in the API process by default or alone via `python -m app.worker`; per-student scoped server client; retries 30 s / 2 min / 10 min; Processing view; notifications inbox; relevance guard (Keep / Move / Trash); Prepare every topic (paced build_article jobs); link-label export. Deferred: retraining on real labels (needs more and negative labels), 30-day automatic purge (23R), re-check on curriculum change.
**✔ Brought forward in 09R-B (2026-11-18):** the mapping scorer (XGBoost + isotonic), section reading by three voting language models, the strict check, ask-first suggestions with reasons/evidence/strength, and the real-material evaluation set. 10R still owns: the durable job queue + worker, per-stage processing view, relevance guard (quarantine), and **retraining the scorer on the student's confirmed/rejected links** (real labels).
**[DB]** processing_jobs and job_stages, `claim_next_job()` RPC (SKIP LOCKED), notifications.
- Separate worker process (`launch.json` entry).
- Per-stage retry with backoff; stale-lease recovery.
- Re-index on new version; cascade delete across storage, elements, chunks and vectors.
- **Relevance guard enforcement:** quarantine plus notification plus the Remove/Move/Keep flow.


**➕ Hub amendments — mapping jobs, 2026-11-16:**
- New pipeline stage `map_topics`: document outline + keyphrases + embeddings are compared with the syllabus topics, giving per-topic suggestions with page ranges and a **calibrated** confidence.
  - Wrong curriculum version → warn, never auto-assign.
  - Insufficient evidence → Unmapped.
  - Several plausible topics → ask the student.
  - A topic is auto-marked "likely" only above a threshold measured on the evaluation set.
- A syllabus version change re-evaluates the affected mappings.
- **Mapping evaluation set** (manually verified examples) measures:
  - subject accuracy;
  - unit- and topic-level precision/recall;
  - page alignment;
  - wrong-curriculum detection;
  - unmapped detection.

  The metrics JSON is committed.
- Materials hub gets a **Document processing** view (per-file stage progress), and the notifications inbox goes live (relevance guard and mapping-review requests).

Commit: `feat(ingestion): 10R durable staged ingestion and relevance guard`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- The worker uses the **Supabase secret key** (server-only).
- The mapping job:
  1. candidates from outline + keyphrases + **Gemini embeddings**;
  2. verification by **Groq gpt-oss-120b**, strict JSON with quoted evidence and pages;
  3. calibrated thresholds from the evaluation set.
- Relevance guard: embedding similarity to the context profile, plus a Groq zero-shot check that cites evidence.
- Busy-model fallback (Gemini 503) and per-provider retry and backoff.
- The worker also fills the shared **open corpus** for syllabus topics (§2 of the knowledge-base plan).


#### 11R — Chunking, embeddings and vector infrastructure
**✔ As built (2026-11-19, report `docs/reports/11R-chunks-embeddings.md`):** parent (~1200) / child (~300) passages from the 09R layout with pages, section path and topic ids (verified kept apart); `embedding_spaces` with one active; HNSW per space; `match_chunks` / `match_open_chunks` (SECURITY INVOKER); `index_material` job (after reading, re-tag after link changes) + half-hourly re-embed sweep; vector reuse by text fingerprint; shared open corpus. **Evaluation:** gemini-embedding-2 is the most accurate (en/ta/te recall@5 0.987/0.953/0.927) but the free tier allows ~1000 embeddings per model per day (every passage and search needs one), so the offline multilingual-e5-small (0.977/0.903/0.883, no cap) is active; switching with a paid key is one update + the re-embed sweep. Review fixes (2026-11-20): flagged/quarantined passages never returned, every link change re-tags, sweep also indexes files without passages; free in-app leaked-password check (HIBP k-anonymity). The `pgroonga` keyword index and hybrid ranking stay in 12R.
**[DB]** `vector` extension; chunks (parent ~1200 tokens, child ~300); embedding_spaces; chunk_embeddings with HNSW index.
- Batch embedding with cache; re-embed job when the model changes.
- **Gemini embedding** (model id validated at runtime against the models API; output dimension fixed per space) versus local `multilingual-e5-small`, compared on en/ta/te recall. The winner becomes the active space.

**[You]** Create a **Gemini API key** (aistudio.google.com, free tier).

**[DL]**
- IndicQA (ai4bharat, ta/te) from Hugging Face.
- SciQ: already on disk.
- multilingual-e5-small model (about 470 MB).


**➕ Hub amendments, 2026-11-16:**
- Chunks inherit their material's topic mappings (topic id + page range). Verified mappings are trusted; suggestions are tagged as unverified, so retrieval can tell them apart.

Commit: `feat(vectors): 11R parent-child chunking and versioned embeddings`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Embedding evaluation: **gemini-embedding-001 vs gemini-embedding-2 vs multilingual-e5-small** on en/ta/te recall. The winner becomes the active space.
- The open-corpus chunks (Wikipedia en/ta/te, Wikibooks, OpenStax — licence stored per chunk) are embedded in the same space, in a shared read-only table.
- Chunks keep topic ids and page ranges from mapping.


#### 12R — Advanced RAG and evaluation
**[DB]** `pgroonga` full-text index; `match_chunks` and `keyword_chunks` SECURITY INVOKER RPCs.
- Hybrid retrieval with RRF, then the bge-reranker-v2-m3 reranker (behind a flag, kept only if eval shows a gain).
- MMR deduplication, metadata filters (subject, materials, topic), context packing.
- Evaluation harness:
  - Recall@k, MRR, nDCG.
  - Citation page accuracy.
  - Abstention on unanswerable questions (SQuAD v2 dev).
  - Cross-user isolation; empty retrieval.
- Calibrated evidence threshold, with results committed as JSON.

**[DL]** SQuAD v2 dev; bge-reranker-v2-m3 (about 1.1 GB, optional).


**➕ Hub amendments, 2026-11-16:**
- Default retrieval scope follows the syllabus: programme → curriculum version → subject → unit → topic → verified mapped pages. The student can explicitly widen it to the whole subject or the whole personal library.
- The evaluation adds tests for cross-subject contamination and wrong-curriculum leakage.
- Powers searching inside documents from the Materials hub search box.

**✔ As built (2026-11-27, report `docs/reports/12R-hybrid-retrieval.md`):** pgroonga keyword search + meaning search (`keyword_chunks`, `match_chunks_scoped`, SECURITY INVOKER, students only), RRF fusion, MMR (duplicates never shown), scope ladder confirmed pages → topic → subject → library within the active workspace, calibrated evidence gate (meaning score + 0.15 × keyword coverage; some ≥ 0.93, strong ≥ 0.975), source packing for 13R, Materials "Found inside your materials". Measured: hybrid beats meaning-only in en/ta/te (MRR 0.956/0.789/0.845 vs 0.936/0.749/0.752); deck citation page accuracy @3 0.96; absent questions flagged 5/5. Keyword ranking by distinct words matched (raw counts made English worse). Not done: reranker (1.1 GB download needs approval); SQuAD v2 replaced by IndicQA's unanswerable questions; cross-lingual translation in 20R; open corpus joins in 13R.

Commit: `feat(rag): 12R hybrid multilingual retrieval with evaluation`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Retrieval scope order: verified pages of the topic → suggested mappings → subject materials → **open corpus**.
- Results are labelled `[M]` material / `[O]` open dataset.
- Optional rerank: local bge, or Groq gpt-oss-20b as a judge on the evaluation set; kept only if it helps.
- The evaluation adds open-corpus contamination tests and Tamil/Telugu queries (Sarvam translate for cross-lingual).


### Phase D — Conversational AI and study content

#### 13R — AI Study Assistant (flagship)
- Three-pane UI: left = materials and history, centre = chat, right = sources and PDF page viewer.
- Modes:
  - **Source-grounded:** abstains when evidence is missing.
  - **Learning:** supplemental knowledge, explicitly labelled.
  - **Research:** shown as "coming later", disabled.
- Single or multiple documents; follow-up condensation; SSE streaming via **Groq**.
- Rename and delete chats; save to notes; explanation level; response language.
- Prompt-injection defence; citation validator.

**[You]** Create a **Groq API key** (console.groq.com, free tier).


**➕ Hub amendments — AI Study Assistant hub (#6), 2026-11-16:**
- **Context picker:**
  - subject + **syllabus topic** + documents;
  - opening the assistant from a subject or topic pre-fills the context;
  - the context is shown as removable chips.
- Explanation controls: **Simple · Detailed · Technical · Exam-oriented**.
- Conversation actions: Save answer → Notes · Generate notes · **Create practice** (activates in 15R).
- Cross-hub:
  - Subject workspace → AI Assistant tab.
  - Home → "Ask AI" quick action; conversations appear in Recent activity.
  - **Settings › AI preferences** (default explanation level, answer mode and AI language) — gap from the Settings hub.
- Plain language:
  - every answer is labelled *From your materials* or *General knowledge (not from your materials)*;
  - citation chips read "Book name · page 42".

**✔ As built (2026-11-27, report `docs/reports/13R-study-assistant.md`):** chats (rename/delete) with focus on subject / topic / files (pre-filled from subject and topic pages); *From my materials only* (no evidence → honest "not found", no AI call) and *Learning mode* (general knowledge under "Beyond your materials"); Simple / Detailed / Technical / Exam-oriented; en/ta/te answers (written in English, translated per paragraph with citations kept) and cross-language search (ta/te question → English search when needed); follow-up rewriting; SSE streaming from gpt-oss-120b (gpt-oss-20b when rate-limited); citation check; sources panel and chips opening the exact page; safety check with free-tier fallback; 150 questions/day; Settings › AI preferences. Not done: web research mode, save-to-notes (14R), practice (15R), voice (20R), open corpus as cited general sources (13R-K).

Commit: `feat(assistant): 13R grounded multi-document study assistant`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- **Answers:** Groq gpt-oss-120b (streaming), with Gemini flash as a long-context fallback.
- **Indian languages:** sarvam-105b, or Sarvam translation with a glossary lock.
- **Safety:** student messages are checked by **gpt-oss-safeguard-20b**; retrieved passages are screened by **prompt-guard**.
- **Voice:** voice input via Sarvam Saaras / Groq Whisper (`/ai/transcribe`); answers read aloud by Sarvam Bulbul (`/ai/speak`).
- **Research mode** = Groq built-in `browser_search`, always labelled *general knowledge, not from your materials*.
- **Optional remote MCP** through Groq's Responses API (`GROQ_MCP_SERVER_URL`).

**✔ 13R-K as built (2026-11-28, report `docs/reports/13R-K-claim-checked-knowledge.md`): done** — evidence-first writing (a verbatim quote per cited sentence, checked exactly; sentence checked against its quote; judge gpt-oss-120b → gpt-oss-20b) gave 49/49 independently confirmed kept citations. History of the attempts: Built: inline per-sentence citations, claim check (word check + gpt-oss-120b judge, retries), clickable citations, citations kept through translation, open sources cited in the assistant's Learning mode, old topic tutor removed. Evaluation (6 runs, independent judge): lenient checking keeps 76–87% supported citations, strict checking keeps 3 of 64 — the bar is not met. Next: evidence-first writing (a verbatim quote per cited sentence, checked exactly).

#### 14R — Notes studio
- Templates by subject type (an engineering topic gets definition, principle, algorithm, complexity, pros/cons and applications).
- Depth and format options: detailed, revision, summary, glossary, formula sheet, comparison table, worked examples.
- Editor: TipTap with KaTeX.
- Per-paragraph source links; versions; organised by subject/topic; export to MD and PDF.


**➕ Hub amendments — Notes hub (#7), 2026-11-16:**
- Sections: All notes · AI-generated · My notes · **Quick note** (one click) · collections by subject / unit / topic.
- Editor: tables, equations, diagrams (sanitised Mermaid), version history, export to **PDF** and Markdown, **semantic search** across notes (11R embeddings).
- Actions:
  - "Turn into revision cards" (activates in 16R);
  - answers saved from the assistant arrive with their source references.
- Cross-hub: Subject workspace → Notes tab; My Learning → Saved knowledge (notes per subject).
- Rule shown in the UI: *Materials = original resources; Notes = knowledge you created or saved.*

Commit: `feat(notes): 14R source-linked notes studio`

**✔ As built (2026-11-28, report `docs/reports/14R-notes-studio.md`):** my notes (Markdown editor with Write/Preview, Ctrl+S, unsaved guard), quick note, AI notes from the materials in 7 formats (cited [S#], en/ta/te, honest "not enough material"), saved assistant answers with sources, versions (30) + restore, pin, subject/topic filing, export .md / print PDF, Markdown tables, subject Notes tab, search by words + meaning (note passages embedded in the active space, fused with RRF, calibrated clear-relation rule), My Learning → Saved knowledge. Diagrams: sanitised Mermaid (strict mode + DOMPurify, loaded on demand, Notes only; download approved 2026-11-28). One note per saved answer. Differences from the plan: a Markdown editor instead of TipTap (no new dependency); subject-type templates are the 7 formats; revision cards come with 16R.

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Notes generated from the **topic dossier** (13R-K) keep the `[M]/[O]/[AI]` citations.
- Translation by Sarvam with a glossary lock; export to PDF/Markdown.


#### 15R — Practice and assessment engine
- 9 question types; structured-JSON generation pipeline.
- Quality checks:
  - Answer grounding validated against the source.
  - Distractor checks.
  - Embedding-based deduplication.
  - Difficulty and Bloom-level calibration.
- Grading: objective questions auto-graded; numerical answers with tolerance; written answers graded by the LLM against a rubric with cited evidence.
- Every question is labelled "from your material" or "general".
- Attempts and history.


**➕ Hub amendments — Practice hub (#8), 2026-11-16:**
- Practice dashboard · Topic practice · **Unit tests** · **Subject tests** · Question bank · formats: MCQ (single/multi), short/long answer, numerical, application.
- Options: difficulty, number of questions, **optional time limit**, format; each question is labelled source-based or general.
- Results with explanations and citations · **Mistake analysis** (wrong and frequently missed questions).
- Cross-hub:
  - Home → *Today's activities* lists unfinished practice.
  - Subject workspace → Practice tab.
  - Practice accuracy **suggests** topic-status updates; it never overwrites the student's own mark.
- Plain language: difficulty is *Easy / Medium / Hard*; Bloom levels appear only in a tooltip.

Commit: `feat(practice): 15R adaptive assessment engine`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Question generation: Groq gpt-oss-120b, strict JSON schema.
- Written-answer grading: gpt-oss reasoning against a rubric with cited evidence.
- Generated questions are screened by safeguard moderation.
- SciQ seed questions are used non-commercially and labelled with their source.


#### 16R — Revision and flashcards
- FSRS scheduling (`fsrs` library).
- Auto cards from notes and chunks (definition, formula, concept-question) plus user cards.
- Review sessions; difficult and forgotten tracking; due reminders (pg_cron).


**➕ Hub amendments — Revision hub (#9), 2026-11-16:**
- Sections:
  - Today's revision;
  - collections by subject/topic;
  - AI cards and my cards;
  - **Difficult concepts**;
  - **Revision schedule** (calendar);
  - **Review history**;
  - **Retention analytics**.
- Reminders:
  - feeds Home → *Learning reminders* and *Today's activities*;
  - adds **Settings › Notifications** (reminder time, on/off; in-app first).
- Plain language: FSRS is called a *smart review schedule*, and each button shows its effect, e.g. "Good → next review in 3 days".
- Rule shown in the UI: *Practice checks what you can apply; Revision keeps what you learned from fading.*

Commit: `feat(revision): 16R FSRS flashcards and spaced repetition`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Cards are created from dossier key points and definitions.
- Read-aloud review mode (Sarvam Bulbul) in en/ta/te.


### Phase E — Interactive, visual, multilingual

#### 17R — Virtual lab framework
- Registry schema: params, validation, compute, renderer, steps, observations, assessment, outcomes.
- Session persistence.
- Labs with real computation:
  - Physics: projectile, pendulum, lens optics, DC circuits.
  - Chemistry: 3D molecules from PubChem, stoichiometry and kinetics.
  - Maths: graph transformations, geometry.
  - CS: sorting, searching, BST/heap.
  - Data science: PCA, regression, k-means.
  - Deep learning: convolution, tiny autoencoder.
  - Engineering: logic gates, RC circuit.
- No LLM-generated code ever executes.


**➕ Hub amendments — Virtual Labs hub (#10), 2026-11-16:**
- Lab dashboard grouped as Physics · Chemistry · Mathematics · Computer Science · Data Science · AI & Deep Learning · Engineering, plus **My experiments**, **Lab history**, **Results & observations**.
- Labs are tagged to syllabus topics, so the Subject workspace → Virtual Labs tab shows only relevant labs.
- Every lab has a panel: *What you will learn · How to use it · What to observe*.
- Home → "Start a lab" quick action goes live.

Commit: `feat(labs): 17R reusable virtual lab framework`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Labs stay deterministic.
- Groq `code_interpreter` runs only on Groq's servers, for explanations — never student-visible arbitrary code, and never inside Nexora.


#### 18R — Visual learning studio
- Separate registry.
- Algorithm step tracer; neural-network and autoencoder architecture views.
- CNN pipeline on real MNIST digits (input → convolution → feature maps → pooling → flatten → prediction from a small trained model).
- PCA, clustering and regression on Iris/Wine; maths graphs; sanitised Mermaid diagrams; before/after views.

**[DL]** MNIST subset (Hugging Face). I train the small CNN locally; the weights are git-ignored.


**➕ Hub amendments — Visual Learning hub (#11), 2026-11-16:**
- Sections:
  - concept visualisations;
  - visualisers for algorithms, mathematics, data science and deep learning;
  - scientific diagrams;
  - interactive charts;
  - **Comparison view (old vs new)** — *moved here from 19R*, as the hub spec places comparisons in Visual Learning;
  - saved visualisations.
- Distinction enforced: Visual Learning **explains** (step / play / pause); Labs let you **experiment** (change parameters, measure). The registry prevents reusing the same simulation in both.
- Subject workspace → Visual Learning tab.

Commit: `feat(visual): 18R computational visualization studio`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Diagrams are produced as sanitised Mermaid from dossier content.
- Optional Gemini image models produce illustrations, always marked *AI-generated illustration*.


#### 19R — Mind maps & knowledge graphs
- Concept graph from keyphrases plus grounded LLM relation extraction (each node and edge carries chunk ids).
- React Flow editor: expand, edit, rearrange, save, export to PNG/JSON/MD.
- ~~Comparison studio~~ → moved to 18R Visual Learning (Comparison view); same rule: every cell cited and marked source-based or general.


**➕ Hub amendments — Mind Maps hub (#12), 2026-11-16:**
- *Changed:* the comparative studio moves to 18R.
- Sections:
  - AI maps · My maps;
  - subject / unit / topic maps;
  - **knowledge graph with prerequisite edges** (these feed Learning Pathways in 22R);
  - source connections · edit & organise · export.
- Concept panel: explanation, related notes, source pages, related practice and labs (cross-hub links).
- Subject workspace → Mind Maps tab.

Commit: `feat(maps): 19R knowledge maps and comparative learning`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Concept graph: **Wikidata (CC0)** and **ConceptNet (CC BY-SA)** relations, plus Groq relation extraction with evidence ids.
- Prerequisite edges feed the dossier's "before / after" and 22R pathways.


#### 20R — Multilingual and accessible learning
- Full UI in en/ta/te: generated with Sarvam Translate, then reviewed; terminology glossary lock.
- Persistent preference; Tamil/Telugu AI answers; cross-lingual retrieval; code-mixed input (transliteration).
- Multilingual notes, cards and assessments.
- Optional voice: Saaras speech-to-text, Bulbul text-to-speech.
- Quality evaluation on FLORES-200 (chrF) and IndicQA.

**[DL]** FLORES-200 devtest (ta/te).


**➕ Hub amendments, 2026-11-16:**
- Localise **all hubs** (10 since U2) (every label, empty state and help text) in en/ta/te.
- **Settings › Appearance:**
  - keeps the light-blue identity;
  - adds text size, comfortable/compact density, reduced motion and stronger focus outlines;
  - deliberately no dark theme (PROJECT_RULES §4).
- In-app "What does this mean?" glossary, translated.

Commit: `feat(i18n): 20R English/Tamil/Telugu multilingual intelligence`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Full Sarvam suite:
  - UI and content translation, transliteration (type Tamil/Telugu in English letters);
  - Saaras speech input and Bulbul read-aloud;
  - **document translation** jobs;
  - **pronunciation dictionaries** for technical terms.
- Optional Groq Orpheus English voice, once its terms are accepted in the Groq console.
- Quality: FLORES-200 chrF.


### Phase F — Intelligence, security, release

#### 21R — Learning analytics
- Event rollups: subject progress, topic mastery (**XGBoost knowledge-tracing** retrained on ASSISTments, already on disk, with features shared between training and serving), FSRS retention, knowledge gaps, trends.
- Progress page built with Recharts.
- No invented numbers: empty or insufficient data is labelled as such.


**➕ Hub amendments — Progress hub (#14), 2026-11-16:**
- Sections:
  - overall progress · subject progress;
  - **syllabus coverage** by unit/topic · topic mastery (evidence-based);
  - assessment, revision and **lab** analytics;
  - learning activity (built in 06R);
  - **knowledge gaps** · **improvement trends**.
- Filters and historical comparisons.
- Home keeps only its snapshot; Subject workspace → Progress tab is filled with evidence.
- Plain language: mastery is *Not yet / Getting there / Confident / Mastered* with "based on N answers". No percentage is shown without its evidence count.

Commit: `feat(analytics): 21R event-driven learning analytics and mastery`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- No generative AI in the numbers.
- Gemini/Groq are used only to phrase *explanations* of the analytics, labelled as such.


#### 22R — Learning Pathways hub, personalisation and recommendations
- Candidate generators:
  - Weak topic → explanation, notes, visual or practice.
  - Strong topic → advanced questions.
  - Revision due.
  - New material → suggestions.
- Ranking: preference weighting and language.
- Explainable ("because…"), dismissible, no repeats of completed items.


**➕ Hub amendments — Learning Pathways hub (#13), 2026-11-16:**
- Builds the hub:
  - recommended pathways;
  - **curriculum pathway** (syllabus order);
  - **topic dependencies** (from the 19R graph);
  - beginner → advanced routes;
  - personalised routes (preferences);
  - completed and pending topics;
  - **custom pathways** (student-made study plans).
- Every suggestion has a **"Why this?"** explanation.
- Cross-hub: Home's *Recommended next step* moves from rules to this engine; My Learning → Learning pathways card goes live.

Commit: `feat(recommend): 22R explainable adaptive recommendations`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- Each "Why this?" is written by Groq gpt-oss-20b from the real signals: mastery, graph, dossier gaps.


#### 23R — Security, privacy, reliability, performance
Live audit:
- JWT, RLS and context isolation (multi-user tests).
- Storage policies.
- Supabase advisors at 0 findings.

AI security:
- Malicious-PDF injection suite.
- Output sanitisation.
- Per-user AI budgets.
- `provider_usage` cost tracking.

Reliability and performance:
- Rate limits; timeouts and retries; indexes; caching.
- Gitleaks.
- Log redaction.
- Retention and deletion rules.
- Data export and erase.


**➕ Hub amendments, 2026-11-16:**
- **Settings › Security:**
  - change password;
  - **active sessions**;
  - **sign out everywhere**.
- **Settings › Connected accounts:**
  - Google identity details;
  - link/unlink with safeguards.
- **Settings › Data management:**
  - export;
  - retention;
  - delete account.
- Tests:
  - data isolation for every hub;
  - **independent performance** (each hub's first load calls only its own endpoints, within a request and size budget);
  - mapping accuracy and cross-subject contamination.

Commit: `security(platform): 23R hardening, privacy and performance`

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- `provider_usage` cost/quota tracking for **Groq, Sarvam, Gemini**, with per-user AI budgets and rate limits on `/ai/*`.
- The secret key is used by the worker only; key rotation is documented.
- `scripts/check_ai_services.py` is part of the release checklist.


#### 24R — End-to-end integration and release engineering
Tests:
- Full journeys in Playwright against nexora-dev.
- RLS with 2 test accounts (created on the dev project: `nexora.qa.a@…`/`.b@…`).
- OAuth.
- File processing, RAG eval, Tamil/Telugu checks, labs.
- Performance (k6/locust smoke); failure recovery.

Release engineering:
- CI (GitHub Actions); Dockerfiles and compose.
- Staging and production env templates.
- Migration runbook, backup/restore and rollback docs.
- Final release report.

No production deployment.


**➕ Hub amendments, 2026-11-16:**
- **Hub acceptance checklist:** every section of all hubs (10 since U2) in `docs/HUB_SPECIFICATIONS.md`, verified in the browser on desktop and mobile, each with its unique empty state.
- **Cross-hub journeys:** material → topic → assistant → note → practice → revision → progress; state persists after logout/login.
- Final "no duplicate functionality" review.

Commit: `build(release): 24R end-to-end validation and release engineering`

---

**➕ AI-services & knowledge-base amendments, 2026-11-17** (see `docs/KNOWLEDGE_BASE_PLAN.md`; providers verified live; every stage below also *upgrades the topic articles built in 08R-K*):
- CI runs the provider tests with mocks; the live self-test is a manual release gate.
- The end-to-end journey includes: upload → OCR → mapping → topic dossier in en/ta → read-aloud.


## Part 5 — Keys and installs (when I'll stop and ask you)
| When | What you do | Where it goes |
|---|---|---|
| 03R | Paste Google Client Secret into the Supabase Google provider; copy `sb_secret_…` | Supabase dashboard; `backend/.env` |
| 09R | Sarvam API key; install Tesseract + tam/tel | `backend/.env` |
| 11R | Gemini API key | `backend/.env` |
| 13R | Groq API key | `backend/.env` |
| Optional | `HF_TOKEN` (only for gated datasets); Ollama + `llama3.2:3b` (offline fallback); LibreOffice (.doc/.ppt) | `backend/.env` / local |

Rules:
- Until a key arrives, that feature runs on its local fallback and the report says so.
- No billing is enabled anywhere.
- Secrets are never committed, logged or echoed in chat.

## Part 6 — Verification (overall)
- Every stage: all test suites, the build, Playwright, a preview-pane browser check, and Supabase advisors with no findings.
- RAG: a committed evaluation JSON (recall@k, MRR, nDCG, citation accuracy, abstention) for en/ta/te.
- Final (24R): the complete journey on real nexora-dev:
  1. Google login.
  2. Onboarding.
  3. Upload a Tamil plus an English PDF.
  4. Off-context PDF gets quarantined.
  5. Cited Tamil answer.
  6. Notes, quiz, flashcards.
  7. Lab.
  8. Mind map.
  9. Progress and recommendations.
  10. Second user sees nothing of the first.

## Critical files (new structure)
- **Backend:**
  - `backend/app/{core,api/v1,services,providers,repositories,worker,nlp,rag}/`
  - `backend/app/providers/{llm,embeddings,ocr,translate,rerank}.py`
  - `backend/app/worker/__main__.py`
- **Frontend:** `frontend/src/{app,components/ui,features/<module>,i18n,lib/supabase.ts,services/api.ts}`
- **Database:** `supabase/migrations/*`
- **ML and evaluation:** `ml/{retrieval_eval,mastery,vision,i18n_eval}/`
- **Docs and tracking:** `docs/*.md`, `docs/reports/NNR-*.md`, `CLAUDE.md`, `PROJECT_STATE.md`, `MASTER_PROMPT_TRACKER.md`
