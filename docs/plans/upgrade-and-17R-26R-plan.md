# Plan: 10 hubs, 10 new features, upgrade 01R-16R, then 17R-26R

## Context
The owner gave three PDFs as the "what to do" guide. The newest,
`D:\Nexora_01R-16R_Done_and_17R-24R_Plan.pdf`, reads the real 01R-16R work and replaces the first two
(`D:\Nexora_Depth_First_Blueprint.pdf`, `D:\Nexora_Features_StressTest_Redesign.pdf`). It gives 119
checkable depth items (ids L, V, G, M, A, P, S, R) for 17R-24R and 14 features; the older PDFs list 16.

Owner's decisions (2026-12-08):
1. Use the PDFs for every stage; all boards, subjects and four levels (Anna University is one board).
2. First retrain, fine-tune and tune what 01R-16R built, then 17R-24R, then new stages.
3. Do not take all the features: pick the **10 most unique and valuable**, combining overlaps.
4. Fewer hubs: merge Subjects + Curriculum + Materials, My Learning into Home, Visual Learning into
   Labs, Mind Maps into Pathways. **15 hubs become 10.**

Rules kept: free only; ask before any download or package; own models 5+ epochs or rounds with
validation loss, shipped only if they beat a baseline; weights in `D:\NexoraData`; light theme only;
en/ta/te plain text, no dashes; no AI-written code run; additive migrations; commit, push, report per
stage; negative results written down.

Withdrawn by PDF 3, not in this plan: Anna-only scope, dark mode, the 22-table schema rewrite, composite
keys on old tables (new tables only), HNSW filter rework, class mode.

## The 10 hubs
| # | Hub | Holds | Built in |
|---|---|---|---|
| 1 | Home | today's tasks + the old My Learning overview (profile, subjects, history) | 06R, merged in U2 |
| 2 | Subjects | subject, unit, topic tree with syllabus, files, topic pages, past papers | 07R, 08R, merged in U2 |
| 3 | AI Assistant | cited answers, Explain it (teach-back, viva) | 13R, 20R |
| 4 | Notes | notes, formula sheet | 14R, 25R |
| 5 | Practice | tests, mock papers, answer coach, lab-made questions | 15R, 17R, 22R, 26R |
| 6 | Revision | flashcards, memory forecast | 16R, 21R |
| 7 | Labs | Experiment (labs) and Explore (visuals) tabs, sandboxes, checker | 17R, 18R, 25R |
| 8 | Pathways | mind map and knowledge graph, study order, countdown planner | 19R, 22R |
| 9 | Progress | activity, mastery, mistakes | 06R, 21R |
| 10 | Settings | account, academics, notifications, data | 04R, 23R |

## The 10 new features (combined from the PDFs)
| # | Feature | Combines | Hub | Stage |
|---|---|---|---|---|
| 1 | Predict, observe, explain labs, numbers computed by our tested engines (science, maths, CS system labs) | PDF3 F4, PDF2 F1 | Labs | 17R |
| 2 | Lab-made questions with exact answers, shown as worked examples that fade step by step | PDF3 F5, PDF2 F5 | Labs to Practice | 17R |
| 3 | SQL lab and Python code tracer in the browser (sql.js, Pyodide: Ask first) | PDF3 F11, PDF2 F2, F3 | Labs | 17R |
| 4 | Explain it: teach-back and viva practice, typed or spoken, claims checked against your pages | PDF3 F7, F8, PDF2 F9, F10 | AI Assistant | 20R |
| 5 | Exam-day memory forecast with a back-test | PDF3 F1 | Revision | 21R |
| 6 | Mistake patterns and misconception repair | PDF3 F9, PDF2 F11 | Progress | 21R |
| 7 | Past-paper intelligence and mock papers in the board's pattern | PDF3 F2, PDF2 F7 | Subjects, Practice | 21R, 22R |
| 8 | Exam countdown planner with prerequisite rescue | PDF3 F3, F6, PDF2 F11 | Pathways | 22R |
| 9 | Derivation and numerical checker plus formula sheet with unit checks | PDF2 F4, PDF3 F10 | Labs, Notes | 25R |
| 10 | Answer-writing coach: answers by marks for every board (Anna University 2/13/15, CBSE 1/2/3/5, others from past papers) | PDF2 F8 | Practice | 26R |

Not taken: offline review deck, read-aloud, study circles, placement track, diagram drill, class mode,
lecture capture. Their depth items are dropped too (M14 offline deck, M9 voice output; voice input stays
for feature 4). The comparison view stays only because the original 18R plan has it.

## Phase 1: upgrade 01R-16R (U1-U5, one commit and report each)
Every model change: tune on dev, one frozen-test run, champion vs challenger table, committed
`ml/registry.json` (component, version, data hash, metrics, status).

**U1 Safety net**: R1 (part) GitHub Actions CI, free (ruff, pytest, frontend test, typecheck, lint,
build, i18n key and dash check, eval smoke with recorded AI answers); S1 isolation check from the catalog
for every user table inside `begin ... rollback`; S3 migration lint for bare `auth.uid()`;
`NEXORA_DATA_DIR` and `PYTHON_EXE` settings replace hard-coded `D:/` paths (`core/config.py`,
`worker/handlers.py:15`, `ml/*`, scripts); `ml/registry.json` with today's champions.

**U2 Hub merge (06R, 07R, 08R)**
- Subjects hub: `SubjectsPage` lists subjects; `SubjectWorkspacePage` gains tabs Syllabus (from
  `features/curriculum/CurriculumPage.tsx`, `SyllabusImport.tsx`, `CurriculumMapping.tsx`), Files (from
  `features/materials/MaterialsPage.tsx`, `CoverageTree.tsx`, `InsideSearch.tsx`, `MaterialPanel.tsx`),
  Topics; an "All files" library view stays inside Subjects for files not tied to one subject.
- Home absorbs `MyLearningPage` sections that are not already on Home.
- Old routes redirect with query kept: `/curriculum`, `/materials?open=&page=` (citation links must keep
  working), `/learning`. Nav in `frontend/src/app/shell/nav.ts` shows 10 hubs; `visual` and `maps` leave
  the nav (Labs and Pathways placeholders mention them).
- Update `docs/HUB_SPECIFICATIONS.md`, `docs/HUB_TRACKER.md`, PROJECT_RULES hub count, en/ta/te keys,
  workspace and nav tests. No database change; no feature lost (checklist of every old section and where
  it went goes in the report).

**U3 Search retune (11R-12R)**: dev and frozen test split per language; tune RRF k, candidates, MMR
lambda, ef_search, context size, evidence thresholds; M5 fusion weights per language (Optuna, Ask first;
fallback our own grid search); M4 Tamil or Telugu question over English files (translate, search both,
fuse; new 100 ta + 100 te set, target top-3 0.85 from 0.5); M16 fine-tune multilingual-e5-small, 5+
epochs, kept only if Tamil MRR beats 0.75, new `embedding_spaces` row flipped after the test; M15
bge-reranker-v2-m3 (1.1 GB, Ask first); M17 own answerability classifier, must beat Tamil balanced
accuracy 0.757 and Telugu flagging 0.69.

**U4 Own models retrain (09R, 09R-B, 15R)**: level model tuning and more Moderate and Difficult labels
(beat macro-F1 0.815); M6 Tamil and Telugu level model (target 0.70); mapping model retrain with tuning
on more real labelled files; A11 IRT refit on Nexora answers with 1PL vs 2PL and priors, drift report
(honest "not enough answers" if so); practice checker thresholds retuned (keep 99.3 / 93.7 or better).

**U5 Answers, revision, free-tier limits (13R-16R)**: A9 personal FSRS settings, kept only if log-loss
beats defaults; S5 per-student AI budget and `provider_usage` (new table, owner-matching keys, owner-only
RLS); S4 rate limits in Postgres (replace `_RECENT` in `services/syllabus_lookup.py`); answer reuse on
the same pages; shorter sources for Easy and Moderate; articles built at night by pg_cron; R5 measure
answers per hour; R6 (part) Gemini and Ollama fallback tests.

## Phase 2: 17R-24R (PDF 3 depth items, minus what Phase 1 did or dropped features need)
- **17R Labs** (5 parts, agreed plan in `docs/plans/17R-virtual-labs-plan.md`): L1-L21 + features 1, 2, 3.
- **18R Visuals inside Labs** (Explore tab): V1-V14 (own small CNN on MNIST, Ask first) + comparison view.
- **19R Mind maps inside Pathways**: G1-G13 (own prerequisite predictor on 400 owner-labelled pairs;
  editor packages Ask first).
- **20R Multilingual**: M1-M3, M7, M8, M10-M13 (FLORES-200 Ask first) + feature 4.
- **21R Mastery**: A1-A8, A10, A12-A15 (BKT vs XGBoost KT vs LSTM, ship the best, calibrated, words with
  "based on N answers") + features 5, 6, and the past-paper weights of feature 7.
- **22R Pathways**: P1-P12 + feature 8 and the mock papers of feature 7.
- **23R Security and speed**: S2, S6-S17 (react-router 7 and scanners Ask first; owner runs TD-07, TD-08 SQL).
- **24R Release**: R1 rest, R2-R4, R6 rest, R7-R10 (Locust Ask first). No production deploy.

## Phase 3: new stages
- **25R** feature 9: derivation checker on our L1-L3 maths language plus SymPy random-point tests (Ask
  first if missing), "could not verify" instead of guessing; formula sheet in Notes with unit checks.
- **26R** feature 10: answer-writing coach in Practice, key points cited from the student's pages,
  length cap, agreement checked on 40 human-graded answers (owner provides).

## Ask first (collected)
Optuna; bge-reranker-v2-m3 (1.1 GB); sql.js; Pyodide; MNIST subset; graph editor and layout packages;
FLORES-200; react-router 7; gitleaks, bandit or semgrep; Locust; SymPy and pint if missing.

## Owner tasks
Check a sample of the new ta/te questions (U3); label some real decks (U4); label 400 prerequisite pairs
(19R); 40 graded long answers (26R); run TD-07 and TD-08 SQL (23R).

## Critical files
`frontend/src/app/shell/nav.ts`, `frontend/src/App.tsx`, `frontend/src/features/{subjects,curriculum,
materials,workspace}/*`, `docs/HUB_SPECIFICATIONS.md`, `docs/HUB_TRACKER.md`, `PROJECT_RULES.md`,
`backend/app/rag/retrieve.py`, `backend/app/vectors/spaces.py`, `backend/app/assistant/service.py`,
`backend/app/knowledge/claims.py`, `backend/app/revision/srs.py`, `backend/app/practice/irt.py`,
`backend/app/services/syllabus_lookup.py`, `backend/app/core/config.py`, `ml/*`,
`MASTER_PROMPT_TRACKER.md` (rows U1-U5, 25R, 26R).

## Verification (every stage)
- backend pytest and ruff; frontend test, typecheck, lint, build; CI green after U1.
- Migrations via `apply_migration`, then `get_advisors`; RLS and isolation tests rolled back, no test rows.
- U2: every old route and citation link opens the right place in the preview; section checklist complete.
- Model stages: dev-only tuning, one frozen-test run, registry updated, negative results kept.
- In-app check on CBSE Class 10, Anna University IT and GATE through the preview tools.
- `git diff --check`, secret scan, named paths, Conventional Commit, push, remote hash confirmed.

## First step after approval
Save this plan as `docs/plans/upgrade-and-17R-26R-plan.md`, add tracker rows, start U1 (no download needed).
