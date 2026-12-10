# Master Prompt Tracker — 01R to 24R

Status: ✅ done · 🟡 partial (see report) · ⬜ not started
Branch: `feature/nexora-development` (from MP02 `7e4ca36`)

| Stage | Title | Depends on | Status | Commit | Report |
|---|---|---|---|---|---|
| 01R | Repository intelligence & project recovery | — | ✅ | `09ad395` | [01R](docs/reports/01R-repository-intelligence.md) |
| 02R | Product intelligence & architecture lock | 01R | ✅ | `8ef3060` | [02R](docs/reports/02R-architecture-lock.md) |
| 03R | Supabase identity, authentication & account security | 02R | ✅ | `597b827` + verification | [03R](docs/reports/03R-identity-authentication.md) |
| 04R | Academic identity, multi-tenancy & onboarding | 03R | ✅ | `a59327b` | [04R](docs/reports/04R-academic-identity.md) |
| 05R | Design system & application shell | 02R | ✅ | `0c01a18` | [05R](docs/reports/05R-design-system-shell.md) |
| 06R | Personalised Home & My Learning | 04R, 05R | ✅ | `e190e15` | [06R](docs/reports/06R-home-my-learning.md) |
| 07R | Subjects, curriculum & syllabus intelligence | 04R | ✅ | `91454d3` | [07R](docs/reports/07R-curriculum-syllabus.md) |
| 08R | Materials hub: library, storage, versions, manual topic mapping | 07R | ✅ | `9a882ab` | [08R](docs/reports/08R-materials-hub.md) |
| 08R-K | **Topic Knowledge Base (core): topic articles, material page text, topic Q&A** | 07R, 08R | ✅ | see report | [08R-K](docs/reports/08R-K-topic-knowledge.md) |
| 09R | Multimodal document understanding & NLP (+ trained level classifier) | 08R | ✅ | see report | [09R](docs/reports/09R-document-understanding.md) |
| 09R-B | **Precise topic links (trained mapping scorer + section reading + check), quick detailed articles, exact viewers, level model v2** | 09R | ✅ | see report | [09R-B](docs/reports/09R-B-links-speed-viewers-models.md) |
| 10R | Asynchronous ingestion infrastructure + relevance guard (mapping scorer already built in 09R-B) | 09R | ✅ | `7abf066` | [10R](docs/reports/10R-durable-jobs-relevance.md) |
| 10R-B | **Exact slide/Word view (PDF by PowerPoint/Word or LibreOffice), text inside pictures, fuller articles from linked pages, fixes across 01R–10R** | 10R | ✅ | see report | [10R-B](docs/reports/10R-B-exact-view-picture-text-fixes.md) |
| 10R-C | **Simple student-facing UI across all hubs: readable maths, no stage codes / provider names / guide panels, Tamil & Telugu for the touched screens** | 10R-B | ✅ | see report | [10R-C](docs/reports/10R-C-simple-student-ui.md) |
| 11R | Chunking, embeddings & vector infrastructure (parent/child passages, topic tags, offline multilingual-e5-small chosen by en/ta/te evaluation, search by meaning, shared open corpus) | 10R | ✅ | see report | [11R](docs/reports/11R-chunks-embeddings.md) |
| 12R | Advanced RAG & retrieval evaluation (pgroonga keywords + meaning, RRF fusion, MMR, syllabus scope ladder, calibrated evidence gate, source packing, Materials search inside files; en/ta/te benchmark + live deck citation check) | 11R | ✅ | see report | [12R](docs/reports/12R-hybrid-retrieval.md) |
| 13R | AI Study Assistant (chats with focus, grounded/learning modes, levels, en/ta/te, streamed answers cited to the page, safety + injection screening, citation check, AI preferences) | 12R | ✅ | see report | [13R](docs/reports/13R-study-assistant.md) |
| 13R-K | Topic knowledge with checked citations (inline [M#]/[W#]/[R#], claim check, clickable citations, open sources in the assistant) | 13R | ✅ 2026-11-28 — 49/49 kept citations independently confirmed (bar ≥90%); citations kept depend on the free AI allowance; 2 articles to rebuild | see report | [13R-K](docs/reports/13R-K-claim-checked-knowledge.md) |
| 14R | Notes & knowledge generation studio (my notes, quick notes, AI notes in 7 formats cited to the page, saved answers, versions, export, Markdown tables) | 12R | ✅ 2026-11-28 (parts 1–2 + diagrams, reviewed: search by meaning, My Learning card, sanitised Mermaid, one note per saved answer) — revision cards 16R | see report | [14R](docs/reports/14R-notes-studio.md) |
| 14R-R | **Review 01R–14R: Study Assistant rebuilt like a search chatbot (sources first, Materials + web, Ask next, stop/regenerate/edit, ta/te streaming; first words ≈3 s) and app-wide speed (saved screens, preloading, parallel lookups, request timing)** ; then full re-test (371 + 105), assistant with world knowledge (Wikipedia + web, cited) and the official 2026-27 curriculum with a live official-syllabus lookup | 14R | ✅ 2026-12-06 (parts A–C) | see reports | [14R-R](docs/reports/14R-review-assistant-speed.md) · [14R-R2](docs/reports/14R-review-world-knowledge-curriculum-2026.md) |
| 15R | Practice & assessment engine (9 question kinds from your materials or labelled General, checked against the source + blind solve check + no duplicates; marking with partial credit, tolerance and AI rubric with quoted evidence; timed tests, bank, mistakes; "Right for me" level from a trained IRT model) | 12R | ✅ 2026-12-06 (IRT 1PL AUC 0.761 vs 0.675 baseline; SciQ checker 99.3 % good kept, 93.7 % broken stopped) | `b7621ee` | [15R](docs/reports/15R-practice-assessment.md) |
| 15R-R | **Review: full in-app student test up to 15R (Anna University IT Sem 4, Networking and Communication syllabus uploaded) and topic articles within 10–15 s** — 11 problems found and fixed (Word syllabus order, syllabus-only questions, written-answer marking, AI fallbacks, activity sentence …); articles 7–13 s at every level; part 2 fixed every remaining limitation (streamed Gemini fallback, used-up models skipped, no-materials message, lookup table headings, regulation saved …) | 15R | ✅ 2026-12-06 (417 + 114 tests) | see report | [15R-R](docs/reports/15R-review-in-app-test-article-speed.md) |
| 16R | Revision, flashcards & spaced repetition (FSRS: py-fsrs 6.3.4, previews = saved gaps; AI cards per level from materials / notes / labelled General, quote-checked, duplicates by core term + meaning; own cards; sessions with Again/Hard/Good/Easy; difficult concepts; schedule, history, retention stats; daily in-app reminders via pg_cron) | 14R, 15R | ✅ 2026-12-07 (440 + 123 tests; full in-app click-through on 2 subjects, 7 problems found and fixed) | `21b2c31` · `30d0efe` | [16R](docs/reports/16R-revision-fsrs.md) |
| 16R-C | **Copy cleanup**: every UI string short and plain in en/ta/te, no em or en dashes; rule lines removed; shorter backend messages and reminder text; shared no-dash writing rule for AI text; dash-free catalogue names | 16R | ✅ 2026-12-07 (440 + 123 tests) | `docs/reports/16R-copy-cleanup.md` | |
| 16R-N | **Short notifications + GitHub style calendar**: one-line notifications built from kind + data (en/ta/te, plurals), old rows rewritten; help lines removed from 24 pages; Progress calendar with year picker, click a day to filter the timeline (India days), activity overview by kind, live dot, day lines in the timeline | 16R-C | ✅ 2026-12-07 (442 + 124 tests; checked in the app) | `3479f67` | [16R-N](docs/reports/16R-notifications-calendar.md) |
| **Upgrade pass** | Plan: [docs/plans/upgrade-and-17R-26R-plan.md](docs/plans/upgrade-and-17R-26R-plan.md) (owner approved 2026-12-08; branch `feature/nexora-17r-onward`) | | | | |
| U1 | Safety net: GitHub Actions CI, isolation check over every user table, policy lint, no drive paths, model registry | 16R-N | ✅ 2026-12-10 (CI green; 0 leaks over 45 tables; 50/50 policies wrapped; 452 + 131 tests) | `5949af3` | [U1](docs/reports/U1-safety-net.md) |
| U2 | Hub merge: Subjects + Curriculum + Materials into Subjects, My Learning into Home; 10 hubs | U1 | ✅ 2026-12-10 (10 hubs; old links redirect; ta/te gap 191 to 0; 137 + 452 tests; browser check by owner pending) | `6c58560` | [U2](docs/reports/U2-hub-merge.md) |
| U3 | Search retune: tuned fusion per language, Tamil/Telugu over English files, e5 fine-tune, reranker test, answerability model | U1 | ⬜ | | |
| U4 | Own models retrain: level model (+ Tamil/Telugu), mapping model, IRT refit, practice checker | U1 | ⬜ | | |
| U5 | Answers, revision, free-tier limits: personal FSRS, AI budget per student, shared rate limits, answer reuse | U3 | ⬜ | | |
| 17R | Virtual laboratory & simulation framework (+ features 1 to 3) | U1-U5 | ⬜ | | |
| 18R | Visuals inside the Labs hub (Explore tab, incl. comparison view) | 17R | ⬜ | | |
| 19R | Mind maps & knowledge graph inside the Pathways hub | 12R | ⬜ | | |
| 20R | Multilingual (EN/TA/TE) & accessible learning | 13R–19R | ⬜ | | |
| 21R | Learning analytics & mastery | 15R, 16R, 17R | ⬜ | | |
| 22R | Learning Pathways hub, personalisation & recommendations | 19R, 21R | ⬜ | | |
| 23R | Security, privacy, reliability & performance | all | ⬜ | | |
| 24R | End-to-end integration, validation & release | all | ⬜ | | |
| 25R | Derivation and numerical checker + formula sheet with unit checks (feature 9) | 17R | ⬜ | | |
| 26R | Answer-writing coach: answers by marks for every board (feature 10) | 21R, 22R | ⬜ | | |

Critical dependency chain: 03R → 04R → 07R → 08R → 09R → 10R → 11R → 12R → 13R.
The AI assistant cannot be "complete" before extraction, chunk storage, embeddings and retrieval work.

Hub responsibilities (10 hubs since U2, merged from 15; no duplication): `docs/HUB_SPECIFICATIONS.md`. 06R was revised (`f1c84a4`) so Home, My Learning and Progress are distinct.

Stage details with hub amendments: `docs/MASTER_PLAN_01R-24R.md`. Hub status: `docs/HUB_TRACKER.md`.

AI services (verified live 2026-11-17): Groq, Sarvam, Gemini, Tesseract — see docs/reports/ai-services-integration.md. Every stage from 09R carries an "AI-services & knowledge-base amendment" in docs/MASTER_PLAN_01R-24R.md.

**Core rules (2026-11-17):** (1) four difficulty levels — Easy, Moderate, Difficult, Advanced — in every hub; (2) Nexora's own models are trained (≥ 5 epochs or boosting rounds, validation loss, committed reports): level classifier 09R, mapping scorer 10R, IRT 15R, mastery (XGBoost vs DKT) 21R, ranker 22R. See `docs/MASTER_PLAN_01R-24R.md` › Core rules.
