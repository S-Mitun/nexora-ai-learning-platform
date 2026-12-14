# 22R: Learning Pathways and the exam planner

_Stage 22R · 2026-12-14 · branch `wip/pathways`_

## What it is, in plain words
**Pathways** answers "What next, in what order?". It has six tabs; two of them (Mind maps, What comes first) are stage
19R. The same tabs, for one subject only, are the **Pathways** tab of each subject.

- **What next.** A short list of steps, the best one first. Each says why in one or two sentences with your real numbers,
  for example: "You got 40% right in 5 answers. 1 later topic needs it. The exam is in 12 days." "Why this?" opens the
  points behind it. You can mark a step as done or say "Not this".
- **Study order.** Your syllabus in order: done and open topics, how practice went, and what comes first. "Levels" shows the
  way from Easy to Advanced for one topic. A level is reached with 5 answers and 70% right.
- **Exam plan.** Give the exam date, minutes a day and days off. You get a plan for every day.
- **My pathways.** Your own lists of steps: make, add, move up or down, tick, delete.

Home's **Recommended next step** now comes from the same engine. While there is nothing to go on, the old rule is shown.
Home's My learning tab has a card with the next exam and your own pathways.

## Where suggestions come from
Plain Python (`backend/app/pathways/engine.py`), no AI. No signal means no suggestion.

| Signal | Suggestion |
|---|---|
| Low practice results (3 answers or more, under 60%) | Practise the topic |
| Strong results (5 answers or more, 80% or more) | Try the next level |
| Cards due, difficult cards | Revise them |
| A topic you started | Finish it |
| The next open topic of the syllabus | Study it |
| That topic needs one you do not know yet | Learn that one first |
| A file added in the last 21 days, not linked or not opened | Link it, read it |
| Today's exam plan, missed tasks | Do the plan |

Every suggestion has named points: exam is near, other topics need it, low practice results, early in the syllabus, your
current subject, your learning style and so on. The score is their sum. The sentences are templates in English, Tamil and
Telugu filled with the numbers.

**Not repeated.** A step that was done or turned down is remembered together with the state of its signal. It comes back
only when that changes, for example when you have answered more questions and the topic is still weak.

## Mastery
Stage 21R is building the mastery model. Everything here reads mastery through one function,
`read_mastery(db, context_id)` in `backend/app/pathways/mastery.py`, whose text describes what 21R must return. Until then
it is practice accuracy, always shown with the number of answers. Fewer than 3 answers: "too few to say".

## Exam planner (feature 8), with prerequisite rescue
Fixed rules (`backend/app/pathways/planner.py`); the same input always gives the same plan.
1. Syllabus order, but a topic never comes before what it needs.
2. **Rescue:** a topic outside the chosen units, or one that is finished but weak in practice, is pulled in when a planned
   topic needs it. The plan says why.
3. A finished topic comes back 1, 3, 7 and 14 days later. A late revision moves the ones after it. Revision takes at most
   half of a day while there is something new to study.
4. Up to an hour of the last day is for going over everything.
5. **Not enough time is said.** Topics are left out from the end of the syllabus, never one that another planned topic
   needs. Each is named with its minutes, and the plan says how much more time a day would be needed.
6. After missed days, "Plan again from today" keeps what you ticked and moves the rest.

Minutes for one topic are your own estimate (60 to start with). Nexora does not measure it and says so.
Ticking a study task marks the topic as done in the syllabus.

## Files
- Backend: `app/pathways/{engine,mastery,planner,signals,repo}.py`, `app/api/v1/pathways.py`, the activity group "pathway" in
  `app/api/v1/workspace.py`, `tests/test_pathways_engine.py`, `tests/test_pathways_api.py`
- Frontend: `features/pathways/*`, `i18n/pathways.ts`, `features/workspace/HomePage.tsx`, `LearningOverview.tsx`, the Pathways
  tab in `SubjectWorkspacePage.tsx`, nav `pathways` ready, tests `pathways.test.tsx`
- Two existing tests changed: `shell.test.tsx` (Pathways is no longer "Soon", `/maps` opens the hub) and one line of
  `workspace.test.tsx` (it now waits for the next step, which comes from the server)

## Database
Migration `20261214160000_22r_pathways.sql`, new tables only: `pathway_suggestions`, `learning_paths`,
`learning_path_steps`, `exam_plans`, `exam_plan_tasks`, and the function `replace_exam_plan_tasks`, which puts a new plan in
place in one transaction. Owner-only RLS with ownership checks on every reference. Run it after the 19R migration.

## Tests and checks
| Check | Result |
|---|---|
| `pytest tests/test_pathways_engine.py` | 20 passed (one tries 300 different students and checks every plan) |
| `pytest tests/test_pathways_api.py` | 9 passed |
| `pytest tests/test_workspace.py` | 8 passed |
| `vitest pathways.test.tsx` | 10 passed |
| `vitest shell, workspace, i18n, topic, curriculum, materials, practice, revision` | 7, 7, 7, 11, 5, 9, 6, 9 passed |
| `ruff check .`, frontend typecheck, `eslint src` | passed |

## Limits and what was not checked
- **The migration has not been run on a database**, and nothing was tried in the running app. The full test suites and the
  production build were not run here because of low memory; the coordinator runs them after merging.
- **No trained ranker.** The master plan names a ranking model trained on recorded suggestions. There are no records yet, so
  the order comes from the named points. Opened, done and dismissed suggestions are stored with their points, which is the
  data such a model needs.
- The reasons are templates, as asked for this stage. The older plan had them written by an AI.
- Mock papers (feature 7) need the past papers of 21R and are not part of this.
- The planner does not know how many marks a unit has; that also needs past papers. Order decides what is left out.
- The units chosen for an exam are checked by the API, not by the database (they are a list, not a reference).
- "What next" reads many tables (about 16 short requests). Its speed on the real server is not measured yet.
- The item ids P1 to P12 of the plan come from PDFs that are not on this laptop, so they were not checked one by one.
