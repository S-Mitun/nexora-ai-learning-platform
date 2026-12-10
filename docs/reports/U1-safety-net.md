# U1: Safety net (upgrade pass, step 1 of 5)

Date: 2026-12-10 · Branch `feature/nexora-17r-onward` · Plan: `docs/plans/upgrade-and-17R-26R-plan.md`

## In simple words
Before retraining and retuning anything, Nexora needed checks that catch a mistake on their own. U1 adds them:
every push is now tested on GitHub, search quality has a small fixed exam that runs every time, a database script
proves that one student cannot touch another student's data, and the models in use are written down with their
scores. Nexora also stopped needing the `D:` drive, so it can run on another laptop.

## What was built

| Item (plan id) | What it does |
|---|---|
| CI (R1, part) | `.github/workflows/ci.yml` runs on every push: backend ruff + pytest, frontend typecheck, lint, tests, build. Free GitHub minutes, no secrets, no AI calls, no database |
| Retrieval smoke gate | `ml/retrieval_eval/record_smoke.py` recorded 30 questions (10 en from SciQ, 10 ta and 10 te from IndicQA): the meaning list and keyword list each search returns. `backend/tests/test_eval_smoke.py` replays them through today's `fuse` and `mmr` and fails if recall@10 or MRR drops by more than 0.02 |
| Model registry | `ml/registry.json`: the champion of each part (level model, mapping model, IRT, embeddings, retrieval, evidence gate, practice checker, claim check) with its test numbers; the reranker is listed as a candidate not tried yet. A test keeps it consistent (one champion per part, report file exists, numbers present) |
| Isolation check (S1) | `supabase/tests/isolation_check.sql`: built from the database catalogue. A made-up student and the anon role try to read, change, delete and add rows in every table. All inside one transaction that is always undone |
| Policy lint (S3) | The same script checks every live policy; `backend/tests/test_migration_lint.py` checks every migration file. A bare `auth.uid()` in a policy fails |
| Language check (M10, part) | `frontend/src/tests/i18n.test.ts`: every English key must exist in Tamil and Telugu, no extra keys, no empty strings, no em or en dashes |
| No drive paths (R7, part) | `NEXORA_DATA_DIR` setting (empty = `NexoraData` next to the repo folder, else the old `D:/NexoraData`). Model folders, link labels and all `ml/` scripts follow it. Scripts read `NEXORA_PYTHON` |

## Numbers

| Check | Result |
|---|---|
| Isolation check on nexora-dev | **0 leaks**: 45 tables x 2 roles x 4 actions (90 table runs) |
| Policies using `(select auth.uid())` | **50 of 50** (live) · 0 bare calls in 39 migration files |
| Retrieval smoke, recorded (hybrid + no repeats) | en recall@10 1.0, MRR 1.0 · ta recall@10 0.9, MRR 0.55 · te recall@10 1.0, MRR 0.9 |
| Smoke gate catches a bad change | test run with keyword-only fusion: Tamil recall@10 fell to 0.7, the gate fails as it should |
| Tamil and Telugu keys missing | **191 each** (they show in English today). Listed in `frontend/src/tests/i18n-gap.json` |
| Dashes in UI strings | 0 in en, ta, te |
| Security advisors | only the known leaked-password warning (needs a paid plan, stays) |

The 191 missing keys are almost all in Materials (79), syllabus details (23), import (19), Subjects (24) and
Curriculum (15): the hubs U2 merges into one. The test fails on any new missing key and on any listed key that has
been fixed, so the list can only shrink. U2 translates these as it rebuilds those screens.

## Tests
| Suite | Result |
|---|---|
| Backend pytest | 452 passed (442 before + 10 new), also with an empty data folder and an empty, offline model cache (how CI sees it) |
| Backend ruff (backend + ml) | passed |
| Frontend tests | 131 passed (22 files) |
| Frontend typecheck, lint, build | passed |
| CI on GitHub | passed (run 48527258416) |

## Database changes
None. No migration in U1. The isolation script changes nothing: it runs as a made-up user and the transaction
always ends with an error (through the MCP) or `rollback` (with psql).

## Files
- New: `.github/workflows/ci.yml`, `backend/tests/test_eval_smoke.py`, `backend/tests/test_migration_lint.py`,
  `frontend/src/tests/i18n.test.ts`, `frontend/src/tests/i18n-gap.json`, `ml/registry.json`,
  `ml/retrieval_eval/record_smoke.py`, `ml/retrieval_eval/smoke.json.gz` (114 KB), `supabase/tests/isolation_check.sql`
- Changed: `backend/app/core/config.py` (`NEXORA_DATA_DIR`, `data_dir`), `backend/app/worker/handlers.py`,
  `backend/.env.example`, 11 `ml/` scripts, 3 `scripts/windows/*.ps1`, `CLAUDE.md`, `docs/HANDOVER.md`

## What the smoke file stores
No dataset text. Each passage is kept as a set of word numbers (numbers given in order of first sight inside the
file), plus the real search scores. That is all the no-repeats step needs, and the original text cannot be read back.

## Commits
- `5949af3` build(ci): U1 safety net (pushed, remote hash confirmed)
- CI run 48527258416 on GitHub: **passed** (backend 3 min 54 s, frontend 2 min 47 s). Its Node 20 warning was fixed by moving to checkout v5, setup-node v5, setup-python v6 in the docs commit

## Limitations
- The smoke set is small (30 questions) and English is already perfect on it, so it guards fusion and no-repeats code,
  not small quality changes. U3 adds the dev and frozen test split for real tuning.
- There is no answer-level smoke yet (recorded AI answers); it comes with U5's answer changes.
- The isolation check is not in CI: CI has no database. It runs against nexora-dev by hand after RLS changes
  (24R adds a database to CI).
- Owner-matching keys `(id, user_id)` are for new tables only (S2), as the plan says.
- `.claude/launch.json` still names the Python on this laptop; on another laptop change that one line.

## What you need to do
Nothing for U1. On another laptop, either put `NexoraData` next to the repo folder or set `NEXORA_DATA_DIR`.
