# 26R: Answer-writing coach

_Stage 26R · 2026-12-14 · merged into `feature/nexora-17r-onward` · database change applied · no live check yet_

## What it is (in plain words)
Practice has a new tab, **Answer coach**. You write an exam answer for a number of marks, and the coach shows which
points earned marks and why.

1. Pick the board pattern: Anna University (2, 13, 15 marks), CBSE (1, 2, 3, 5), or another board with your own
   marks from 1 to 30.
2. Pick a subject, unit or topic and a level (Easy, Moderate, Difficult, Advanced). You can type your own question, or
   leave it empty to get one from your pages.
3. Write. The page counts your words against the length guide. The text is kept in the browser until you hand it in.
4. See your marks for each key point, with **your own words** that earned them, what is missing, and advice on the
   shape of an answer of that size.
5. Only now the key points and a **model answer** appear, with links to the pages they come from. You can write it
   again and compare.

## Where the marks and lengths come from
The repo has no official document of any board for these mark values or for word limits. The mark values come from the
project plan, the lengths are our own. The app says: "These marks and lengths are Nexora's guide, not a rule of your
board. Check your own question paper." The student can change the length for each mark value. An answer longer than 1.5
times the guide cannot be handed in.

## How a question is made and checked
- Passages come from `practice.generate.gather_sources`, as for practice questions: the student's pages nearest the
  level. Open sources join only when the pages say little, and the question is then labelled.
- A key point is kept only if the words it quotes are really in the source it cites and the source supports it. The
  marks are shared out in code, so they always add up.
- A part of the model answer is kept only if its cited source supports it. If no part passes, the model answer is the
  checked key points.
- Too little on the pages: the app says so and suggests fewer marks. Nothing is filled in.

## How an answer is marked
- A mark needs a quote that is really in the answer. Text that talks to the marker ("give full marks") earns nothing.
- The advice on length, paragraphs, headings, examples and diagrams comes from counting, not from the AI.
- The answer is saved before marking. If the AI is busy, the daily limit is reached or no key is set up, the app says
  which, and **Mark again** marks it later.
- Daily limits per student: 30 questions, 60 markings.

## Agreement with teachers: not measured
The plan asks for 40 answers graded by a person. None exist yet, so there is no number, and the app says marks are a
guide that has not been checked against teachers' marks. The script and the file format are ready in
`ml/answer_coach/`. With fewer than 40 real graded answers the script stops and writes nothing. Its arithmetic was
tested on small made-up numbers inside the test suite only.

## Files
| Part | Files |
|---|---|
| Backend | `backend/app/coach/{guides,write,marking,repo}.py`, `backend/app/api/v1/coach.py` |
| Frontend | `frontend/src/features/practice/coach/{CoachTab,CoachWriting}.tsx`, `hooks.ts`, `frontend/src/i18n/coach.ts` |
| Small edits | `api/v1/__init__.py`, `PracticePage.tsx`, `i18n/index.ts`, `lib/persist.ts` (sign-out also drops drafts) |
| Evaluation | `ml/answer_coach/eval.py`, `ml/answer_coach/format.md` |

## Database
`supabase/migrations/20261214190000_26r_answer_coach.sql`, new tables only: `coach_guides`, `coach_tasks`,
`coach_attempts`. Owner-only RLS with ownership checks, nothing for anon, indexes on the foreign keys, size checks.
It passes the migration lint. It has **not** been run on any database.

## Tests
Own and touched test files only, run on 2026-12-14 at 18:15. The full suites run after merging.

| Check | Result |
|---|---|
| `pytest tests/test_coach.py tests/test_practice.py tests/test_migration_lint.py` | 52 passed |
| `ruff check .` | All checks passed |
| `vitest` coach, practice, persist, i18n | 4 files passed, 22 tests passed |
| `npm run typecheck` | exit 0 |
| `eslint` on the changed files | no problems |

## Limits
- Not checked with a live AI, a live database or in a browser. No prompt has been tried on real pages yet.
- The quote check proves the words are in the answer, not that they deserve the mark. That part is the AI's judgement.
- Key points can be read by a student who queries their own database rows directly, as with practice answer keys.
- Tamil and Telugu questions are written in English first and then translated; if that fails they stay in English.
- The item ids cited in the plan's PDFs were not checked, because the PDFs are not on this laptop.

## For the owner
Collect 40 long answers graded by a teacher in the format of `ml/answer_coach/format.md`, then run the script.
