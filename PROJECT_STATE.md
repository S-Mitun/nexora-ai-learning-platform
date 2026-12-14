# PROJECT_STATE — Nexora

_Last updated: 2026-12-14. Work moved to a new laptop. **Direction (owner, 2026-12-14): one loop first**: find the weak topic (Gap Map), fix it (Run My Mistake), prove it alone. Networking and Communication gets the depth first. Plan: the report "Nexora: what to change to stand out" and `docs/reports/LOOP-gap-map-run-my-mistake.md`. Facts for the pitch: `docs/pitch/FACTS.md`._

**Waiting for the owner:** apply 7 database changes to nexora-dev (`20261214133000_u5_limits` to `20261215090000_loop`, in time order), then advisors and the isolation check · sign in once so the new screens can be checked · about 10 real course files to measure topic matching.

**Parked, saved on GitHub:** `wip/visuals` (18R), `wip/multilingual` (20R), `wip/coach` (25R), `wip/mastery` (past papers), `wip/labs` (SQL and Python labs). The U3 work on the old laptop must not be pushed to this branch.

_State before 2026-12-14: 2026-12-08 · 01R to 16R finished on `feature/nexora-development` (`6d75225`). Work continues on `feature/nexora-17r-onward` (see docs/HANDOVER.md for moving to another laptop). Approved order: upgrade pass U1 to U5 (retrain, tune, 10 hubs), then 17R to 24R, then 25R and 26R. Plan: docs/plans/upgrade-and-17R-26R-plan.md. U1 safety net done 2026-12-10 (CI, isolation check 0 leaks, model registry, NEXORA_DATA_DIR). U2 hub merge done 2026-12-10 (15 hubs to 10, old links redirect, Tamil and Telugu complete). Next: U3 search retune_

## Baseline
- Branch `feature/nexora-development` created from **MP02 `7e4ca36`** (= `origin/main`).
- The earlier MP03–MP13 attempt lives only on the local branch `claude/nexora-continuation`
  (never pushed). It was rejected: offline JSON store instead of Supabase, no cloud LLM,
  English-only, shallow modules. It is kept as reference only; code is rebuilt to the 01R–24R spec.

## Implementation inventory (MP02 baseline)
| Area | State | Notes |
|---|---|---|
| Backend FastAPI app factory, CORS, error envelope | ✅ complete | `backend/app/main.py` |
| Settings (pydantic-settings) | 🟡 partial | Placeholders for legacy `SUPABASE_ANON_KEY`/`JWT_SECRET` — replaced in 02R/03R |
| `/api/v1/health` | ✅ complete | 3 pytest tests |
| Frontend Vite + React 18 + TS + Tailwind | ✅ complete | header + health badge only |
| Design system & app shell | ✅ 05R | component kit, Radix overlays, toasts, sidebar/topbar/palette, i18n en/ta/te shell |
| Auth & profiles | ✅ 03R | JWKS ES256, Google/e-mail, add-password, /users/me — live Google E2E verified |
| Academic contexts | ✅ 04R | catalog, multi-context, onboarding wizard, preferences |
| Home / My Learning / Progress (activity) | ✅ 06R (revised per hub spec) | distinct hubs; learning_events, summary RPC, Realtime |
| Subjects & Curriculum hubs | ✅ 07R | versioned syllabus hierarchy, import parser + matching + review, topic progress |
| Materials hub | ✅ 08R | private storage, byte-level validation, dedupe, versions, Trash, manual topic mapping + review, coverage, version compare |
| Topic knowledge (08R-K) | ✅ 2026-11-17 | per-topic articles from materials + Wikipedia (+ arXiv) at **four levels** Easy / Moderate (Groq) · Difficult / Advanced (Gemini); grounded topic Q&A at the chosen level; Sarvam translation |
| Document understanding (09R) | ✅ 2026-11-17 | layout elements with boxes, outline, page furniture removed, OCR quality, language, key phrases, prompt-guard screening; "What Nexora read" view |
| Nexora's own models | ✅ level classifier v2 + mapping scorer (09R-B) | level: fine-tuned MiniLM + v1, test macro-F1 0.815, OneStopEnglish rho 0.63; mapping: XGBoost, simulated page F1 0.86, real deck (full pipeline) topic precision 1.0; weights in `D:/NexoraData/models` |
| Precise topic links (09R-B) | ✅ 2026-11-18 | mapping scorer (XGBoost) + 3-reader section reading + strict check; reasons, evidence, strength; ask-first suggestions; Where to study it redesigned |
| Durable ingestion (10R) | ✅ 2026-11-18 | processing_jobs queue + worker (SKIP LOCKED leases, retries with backoff, per-student scoped server client); Processing view; notifications inbox; relevance guard with Keep / Move / Trash; Prepare every topic (paced article builds); link-label export |
| Exact view + picture text (10R-B) | ✅ 2026-11-19 | PowerPoint/Word (or LibreOffice) PDF per version; legacy .ppt/.doc shown and read; OCR of slide/Word pictures; articles use every linked page |
| Simple student UI (10R-C) | ✅ 2026-11-19 | readable maths; no stage codes, provider names, guide panels or raw errors; unbuilt hubs show "Soon"; ta/te for the touched screens |
| Passages & vectors (11R) | ✅ 2026-11-19 | parent/child passages with pages, section path and topic tags (verified kept apart); offline multilingual-e5-small active (measured en/ta/te); HNSW per space; `match_chunks` search (RLS); re-embed sweep; shared open corpus (Wikipedia/arXiv) |
| Hybrid retrieval (12R) | ✅ 2026-11-27 | pgroonga keyword search + meaning search, fused (RRF) with no repeats (MMR); scope ladder confirmed pages → topic → subject → library (active workspace only); calibrated evidence gate; source packing for 13R; Materials search inside files; evaluation committed (`ml/retrieval_eval/report.json`) |
| AI Study Assistant (13R) | ✅ 2026-11-27 | chats with focus (subject/topic/files); from-my-materials vs learning mode; Simple/Detailed/Technical/Exam; en/ta/te (cross-language search); streamed Groq answers with checked citations opening the exact page; safety check with free-tier fallback; daily allowance; AI preferences in Settings |
| Checked topic knowledge (13R-K) | ✅ 2026-11-28 | inline citations on every sentence, claim check (strict), clickable citations, open sources (Wikipedia/arXiv) cited in the assistant's Learning mode; old topic tutor removed. Evidence-first writing built (writers copy a verbatim quote per cited sentence; quotes checked exactly; sentence checked against its quote). Evaluated: 49/49 kept citations independently confirmed (Gemini). Limits: the share of citations kept depends on Groq's free daily allowance; 2 Moderate articles (Characteristics of intelligent agents, simple reflex) need a Rebuild |
| Notes studio (14R) | ✅ 2026-11-28 | my notes, quick notes, AI notes from your materials in 7 formats (cited, en/ta/te, honest when not covered), saved assistant answers with sources, versions + restore, export .md / print PDF, subject Notes tab, Markdown tables, search by words + meaning (calibrated, "Similar meaning" label), My Learning → Saved knowledge, diagrams (Mermaid, strict + DOMPurify, loaded on demand), one note per saved answer · reviewed |
| Review 01R–14R (14R-R) | ✅ parts A–C 2026-12-06 | assistant: sources first, Materials + web (free Groq web search, cited, cached), Ask next, stop/regenerate/edit, ta/te paragraph streaming, first words ≈3 s (was 8–20 s); app: saved screens per student (instant reload), preloaded screens, parallel lookups, request timing (`Server-Timing`) · world knowledge: Materials + world knowledge default, Wikipedia (free, cited, CC BY-SA) + web, "Answer from world knowledge" button, today's date, backup free model · curriculum: 45 official sources / 714 subjects 2026-27 (JNTUH R25, Anna R2025 CSE, GATE 2027, NEET, TNPSC, CBSE 9–12, ICSE 2028, AP SSC), unsourced suggestions retired, grouped core/language/elective, live official-syllabus lookup (student ticks) |
| Practice (15R) | ✅ 2026-12-06 | tests for a subject / unit / topic at Easy–Advanced or "Right for me" (trained IRT, `ml/irt`), 9 question kinds from your materials (page cited) or General (Wikipedia, labelled), checked (quote in source, key supported, quote → other option, give-aways, solve check by a second model, duplicates by meaning, safety), en/ta/te; autosave, timer with auto hand-in; marking: exact / partial / tolerance / AI rubric with your quoted words (pending when AI busy, Mark again); results with sources; topic suggestions you confirm; question bank; mistakes by topic/kind/level + retry; subject Practice tab, topic link, Home Today; free models Groq → Gemini Flash → Ollama |
| 15R review | ✅ 2026-12-06 | full in-app test as a student (Anna Univ. IT Sem 4, 25CYC02 Networking and Communication) across every hub; topic articles ready in 7–13 s (deep version ≈ 20 s; deep writer starts at once, arXiv 6 s budget, Gemini 3.5 Flash-Lite fallback in every AI chain); Word syllabus tables read in order; syllabus documents never used as a teaching source (`curriculum/detect.py`); written-answer quotes joined with "..." marked fairly; finished tests in the activity feed · part 2: Gemini answers streamed and used-up Groq models skipped (first words ≈ 2.6 s when Groq is out), strict mode names a subject with no materials, Materials list refreshes itself, forms start with your subject, Case Study titles kept whole, official-list lookup reads PDF table headings (6 of 6 subjects), onboarding saves the regulation · [report](docs/reports/15R-review-in-app-test-article-speed.md) |
| Revision (16R) | ✅ 2026-12-06 | flashcards scheduled by FSRS (py-fsrs, target 80–95 %): AI cards per level (definition / concept / mechanism / proof) from your materials (page cited), your notes or General (Wikipedia, labelled), quote-checked and de-duplicated by core term + meaning, en/ta/te; your own cards (edit, pause, delete); Today's session with Again/Hard/Good/Easy showing the next gap, keys, read aloud, forgotten cards back in the same session; collections by subject/topic; difficult concepts; 14-day schedule; history; retention stats; reminders once a day in the bell inbox (pg_cron, your time zone); Home, My Learning, Notes and subject Revision tab · [report](docs/reports/16R-revision-fsrs.md) |
| Labs, visuals, mind maps, i18n | ⬜ missing | 17R–20R |
| Analytics, recommendations, hardening, release | ⬜ missing | 21R–24R |
| Supabase migrations in repo | ✅ 7 applied | see `docs/DATABASE_MIGRATION_HISTORY.md` |

Verified baseline checks (2026-11-16): backend `pytest` 3 passed, `ruff` clean;
frontend `vitest` 5 passed, `vite build` OK (160 kB JS).

## Live infrastructure (audited read-only)
| System | Finding |
|---|---|
| Supabase nexora-dev `gvifojdlxdfquwkbhbuk` | `public` schema empty, 0 migrations, 0 auth users, 0 storage buckets, 0 advisor findings |
| Extensions | installed: pgcrypto, uuid-ossp, pg_stat_statements, supabase_vault · available: vector 0.8.2, pgroonga, pgmq, pg_cron, ltree, pg_trgm |
| JWT signing | **ES256** asymmetric key active in JWKS (`/auth/v1/.well-known/jwks.json`) — no migration needed |
| Auth providers | `google: true`, `email: true`, signup enabled, email confirmation required (`mailer_autoconfirm: false`) |
| Publishable key | modern `sb_publishable_…` key present and enabled (plus legacy anon) |
| GitHub | `gh` authenticated as S-Mitun (`repo`, `workflow` scopes); origin = S-Mitun/nexora-ai-learning-platform |
| Local secrets | no `backend/.env`, no `frontend/.env.local` yet |

## Local assets kept outside git
- `ml/data/sciq/*.parquet` (SciQ, Hugging Face `allenai/sciq`) and
  `ml/data/assistments/skill_builder_data_corrected.csv` (ASSISTments 2009-10) — reused in 11R/12R/21R.
- `.nexora-data/blobs/**` — two NCERT PDFs (Physics Ch 4-5, Mathematics Class 12 Part 2)
  usable as real test material after 08R.
- `D:\NexoraData\{ingestion_sandbox,test_fixtures}` — external data directory.
- `D:\NexoraData\models\irt\items_2pl.npz` — 15R IRT question parameters (re-create with `ml/irt/train.py`); the
  five level numbers Nexora uses are committed in `backend/app/practice/irt_params.json`.

## Technical-debt register
| ID | Debt | Resolve in |
|---|---|---|
| TD-01 | ~~Settings use legacy Supabase names~~ resolved | 02R ✅ |
| TD-02 | ~~`.env.example` outdated~~ resolved | 02R ✅ |
| TD-03 | ~~No provider abstraction~~ resolved (LLM + embeddings; OCR/translate contracts) | 02R ✅ |
| TD-04 | ~~No E2E~~ Playwright + axe added (05R); CI pipeline pending | 24R |
| TD-05 | ~~blueprint document set missing~~ resolved | 02R ✅ |
| TD-08 | Leftover REALTIME CHECK test event (id 2) in learning_events — DELETE declined by MCP; owner can delete (SQL in 06R report) | owner action |
| TD-07 | `user_profiles.active_context_id` deprecated but not dropped (MCP declined destructive change) | owner action / 23R |
| TD-06 | Layering defined (02R); services/repositories/worker packages added in 03R–10R | 03R–10R |
| TD-09 | `npm audit` (2026-11-28): 3 moderate advisories in `react-router` / `react-router-dom` 6.x (open redirect via backslash; SSR-only constructor injection) and `i18next` (deepExtend prototype pollution, DoS). Predate 14R; the fixes are major-version upgrades (react-router 7) | 23R hardening (or earlier on request) |

## Pending user actions
- ✅ Groq + Sarvam keys and Tesseract (eng+tam+tel) configured and verified live (`docs/reports/ai-services-integration.md`).
- Optional: accept Groq Orpheus terms (English voice); set GROQ_MCP_SERVER_URL for remote MCP.
Upload materials and link them to topics (after importing the syllabus — 07R action).
Create API keys listed in `docs/reports/02R-architecture-lock.md` (Groq 07R, Sarvam 09R, Gemini 11R, Supabase secret 10R).
