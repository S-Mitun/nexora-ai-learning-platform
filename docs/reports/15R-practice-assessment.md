# 15R — Practice & assessment engine

_Stage 15R · 2026-12-06 · branch `feature/nexora-development`_

## What it is (in plain words)

**Practice** makes tests from your own study materials, marks them, explains every answer with the page it came from,
and shows the mistakes worth another look.

- **Make a test** for a whole subject, one unit or one topic. Choose the level (Easy, Moderate, Difficult, Advanced —
  or **Right for me**, chosen from your earlier answers so you get about 7 in 10 right), how many questions (5–15),
  which kinds, an optional time limit and the language (English, தமிழ், తెలుగు).
- **Nine kinds of question:** one correct answer, more than one correct answer, true or false, fill in the blank,
  match the pairs, put in order, calculation (with an allowed margin), short answer, long answer.
- **Every question says where it came from:** "From your material" (with the file and page — click to open it there)
  or "General" (written from Wikipedia because your materials do not cover the topic yet; the test warns you).
- **Taking a test:** answers save as you go, you can move between questions, a timed test counts down and hands in
  what you wrote when time is up.
- **Results:** your score, the right answer, why, and the source for every question. Written answers are marked by
  the AI against a marking scheme, and each mark shows the words in *your* answer that earned it. If the AI is busy,
  those answers wait as "not marked yet" with a **Mark again** button — nothing is guessed.
- **Your topics:** after a test, Practice may *suggest* "mark this topic completed" (≥ 80 % right on ≥ 3 questions)
  or "mark it in progress to revise" (< 50 % on a topic you had marked completed). It never changes your own mark —
  you press **Yes, update**.
- **Question bank:** every question you were given, filterable by subject, level, kind, source and result. Pick
  some and **Practise selected**.
- **Mistakes:** topics, kinds and levels where you lose marks, questions missed more than once, and **Practise my
  mistakes** (a new test from the questions you got wrong).
- **Elsewhere:** the subject workspace has a **Practice** tab; each topic page has **Practise this topic**; Home's
  *Today* card lists unfinished practice.

## How a question is made (the pipeline)

1. **Find the material.** The passages from your files that best match the subject / unit / topic are retrieved
   (12R search). Pages whose level (09R classifier) matches the chosen level are preferred; if none exist, the
   nearest level is used and the test says so.
2. **Screen the sources** (13R safety screen) — instructions hidden inside a document are not obeyed.
3. **Write** — a free Groq model (gpt-oss-120b, then 20b, then Qwen; Gemini Flash when Groq's free daily limit is
   used up; local Ollama last) writes the questions as strict JSON, each with the source it used, a word-for-word
   quote as evidence, the answer, an explanation, a level and a Bloom skill (shown only in a tooltip as
   "Skill: applying" etc.).
4. **Check every question (`backend/app/practice/questions.py: clean`)** — rejected with a reason when:
   the quote is not really in the source · the right option / blank answer is not supported by the source ·
   the quote points to a different option (new — see the SciQ test below) · options repeat, or say "all/none of the
   above" · the right option is a give-away (much longer than the others) · the question talks about "the passage" ·
   a calculation has no numbers in its evidence · a short/long model answer does not come from the source ·
   wrong shapes (one key for single choice, one blank, pairs, order of ≥ 3).
5. **Solve check** — a second model answers each objective question blind, from the source only. If it disagrees
   with the key, the question is dropped.
6. **No duplicates** — questions meaning the same as one already in your bank (meaning similarity ≥ 0.90, or ≥ 75 %
   shared words if embeddings are unavailable) are dropped.
7. **Safety check** of the finished question (13R moderation).
8. **Translate** to Tamil / Telugu (Sarvam) when that language is chosen.
9. If too few survive, a second round is asked for, told which questions already exist.

Questions you have not answered yet are reused from your bank before new ones are written, so tests get quicker
over time. Up to 30 tests a day are made per student (a fair-use limit for the free AI services).

## Marking

| Kind | How it is marked |
|---|---|
| One answer, true/false, fill in the blank | exact (blanks ignore case, spacing and punctuation; several accepted answers allowed) |
| More than one answer | (right picks − wrong picks) ÷ right answers, never below 0 |
| Match / order | share of pairs / positions right |
| Calculation | right if within the allowed margin (at least 1 % of the value) |
| Short / long | AI marks each point of the marking scheme; a mark only counts if the quoted words are really in your answer |

An answer counts as right at ≥ 60 % of its marks. Unanswered questions score 0.

## The trained model — "Right for me" (IRT, `ml/irt/`)

The level suggestion uses **item response theory**: P(right) = σ(a·(θ − b)), where θ is your ability in the subject,
b the question's difficulty and a how sharply it separates stronger from weaker students.

- **Training data:** ASSISTments 2009-10 (real school-maths answers; first try at each original question; 223 905
  answers, 2 880 students, 8 476 questions). Git-ignored; the item parameters are saved to
  `D:\NexoraData\models\irt` (outside git).
- **Training:** maximum a posteriori by **gradient descent** (Adam, mini-batches of 4 096), validation log-loss after
  each epoch, early stopping (patience 4, ≥ 5 epochs, best epoch restored). 1PL: 22 epochs (best 18).
  2PL: 13 epochs (best 9).
- **Held-out test** (10 % of answers never used in training):

| Model | AUC ↑ | log-loss ↓ | Brier ↓ | calibration error ↓ |
|---|---|---|---|---|
| Everyone gets the average (baseline) | 0.500 | 0.644 | 0.226 | 0.001 |
| Each question's average (baseline) | 0.675 | 0.602 | 0.207 | 0.026 |
| **IRT 1PL (Rasch)** — chosen on validation | **0.761** | **0.539** | **0.181** | 0.011 |
| IRT 2PL | 0.763 | 0.538 | 0.180 | 0.014 |

  Both IRT models beat both baselines clearly. The 1PL had the lower *validation* loss, so it was chosen (the test
  set was not used to choose); 2PL is 0.001 better on test — no real difference.
- **New students, using the exact code Nexora runs** (`irt.ability`, 15 % of students never seen in fitting):
  after their first 5 / 10 / 20 answers, their later answers are predicted with log-loss 0.596 / 0.584 / 0.576,
  against 0.639 without personalisation and 0.604 / 0.604 / 0.601 for each question's average. So 5 answers is
  where the personal level starts to help — Nexora waits for 5 graded answers before giving one.
- **What Nexora uses** (`backend/app/practice/irt_params.json`, five numbers): each level's starting difficulty is
  the middle of its quarter of the trained difficulties — Easy −1.34, Moderate −0.60, Difficult −0.05,
  Advanced 0.69 — and discrimination 1.0. An average student (θ = 0) is offered Moderate (≈ 65 % right).
- Report: `ml/irt/report.json` · script: `ml/irt/train.py`.

## Testing the question checker on SciQ (`ml/practice_quality/`)

SciQ (13 679 science questions written by people, each with its supporting passage; CC BY-NC 3.0, used only for
this non-commercial measurement — nothing from it is committed except counts). For the 1 697 validation + test items
whose passage contains the answer, five versions were run through the checker:

| Version | Should be | Rate |
|---|---|---|
| Genuine question, real quote | kept | **99.3 %** |
| Wrong answer key | stopped | 74.8 % |
| Made-up quote (from another passage) | stopped | 100 % |
| Cites the wrong passage | stopped | 100 % |
| Right option padded into a give-away | stopped | 100 % |

Overall 93.7 % of broken questions are stopped by the word checks alone. The new rule "the quote points to a
different option" was added because of this test (72.0 % → 74.8 % wrong keys stopped, good questions unchanged).
The wrong keys that remain are cases where the quoted sentence names both options — those are what the blind solve
check by a second model is for (not measured here: it needs a live model).

## Live generation (free models, Wikipedia path, 2026-12-06)

| Level / topic | Model | Kept | Time |
|---|---|---|---|
| Easy — stacks | Groq gpt-oss | 6 / 6 | 21.8 s |
| Difficult — photosynthesis | Groq | 6 | 24.5 s |
| Moderate | Gemini Flash (Groq daily limit used up) | 5 | 65.8 s |
| Advanced — Dijkstra | Gemini Flash | 5 | 51.7 s |

Live runs found two weak patterns ("According to the sources…", a calculation with an invented number); both are now
rejected by rules 4 above and told to the model.

## Files

**Backend**
- `backend/app/practice/questions.py` — question shapes, the checker, fingerprints, what the student may see.
- `backend/app/practice/generate.py` — sources (by level), writing, solve check, duplicates, safety, translation.
- `backend/app/practice/grade.py` — objective marking and AI marking with quoted evidence.
- `backend/app/practice/irt.py` + `irt_params.json` — ability, suggested level (trained numbers).
- `backend/app/practice/repo.py` — database access.
- `backend/app/api/v1/practice.py` — 12 endpoints under `/api/v1/practice` (overview, sets, mistakes, bank, start,
  answers, submit, regrade, questions).
- `backend/app/providers/gemini.py` (`GeminiChat`), `registry.py` (`get_practice_llm`: Groq → Gemini → Ollama).
- `backend/tests/test_practice.py` (26 tests), `backend/tests/authkit.py` (fake database: ordering, upsert).

**Frontend**
- `frontend/src/features/practice/` — `PracticePage` (Practise / Question bank / Mistakes), `NewTest`, `TestPage`
  (taking + results), `QuestionView` (all 9 kinds), `SubjectPractice`, `UnfinishedPractice`, `hooks`.
- `frontend/src/i18n/practice.ts` (en / ta / te), `types/index.ts`, `App.tsx` (routes), `app/shell/nav.ts`
  (Practice is live), subject workspace Practice tab, topic page link, Home *Today*.
- `frontend/src/tests/practice.test.tsx` (5 tests); `shell` and `curriculum` tests now use Revision / Virtual Labs
  as the "not built yet" examples, since Practice is built.

**Models / evaluation**
- `ml/irt/train.py`, `ml/irt/report.json` · `ml/practice_quality/eval.py`, `ml/practice_quality/report.json`.

## Database (applied to nexora-dev)

`supabase/migrations/20261206130000_15r_practice.sql` (applied as `15r_practice`):
- `practice_questions` — the question (stem, what is shown, the key kept back, explanation, sources, "material" or
  "general", how it was checked, language, difficulty, discrimination, fingerprint — unique per student and context).
- `practice_sets` — a test (scope, level, 1–40 questions, optional time limit 1 min–3 h, ready/submitted, score).
- `practice_answers` — one answer per question per test (response, score, right or not, marked by auto/AI/pending,
  feedback, seconds).
- Row-level security: a student sees and changes only their own rows, and only for their own context, subjects,
  units and topics. No access for anonymous users.
- Advisors: security — only the known leaked-password warning (SEC-12, needs a paid plan); performance — unused-index
  notes only (new tables, dev data).

## Checks

| Check | Result |
|---|---|
| Backend tests `pytest -q` | **397 passed** |
| Backend lint `ruff check .` (+ `ml/irt`, `ml/practice_quality`) | passed |
| Frontend tests `npm test` | **110 passed** (20 files) |
| Typecheck · lint · production build | passed · passed · built |
| IRT training | 1PL/2PL beat both baselines on held-out answers and on new students |
| SciQ checker test | 99.3 % good kept · 93.7 % broken stopped |
| Live backend after restart | 12 practice routes; 401 without sign-in; health 200 |

## Limitations (honest)

- I could not sign in to the app, so the screens were checked by the automated tests and the build, not by hand.
- Groq's free daily limit can run out; tests then use Gemini Flash and take about a minute instead of ~20 s.
- Level numbers come from school maths answers (ASSISTments). They will be refitted on Nexora's own answers once
  there are enough; a question's own difficulty is not yet re-estimated from your answers.
- Wrong answer keys where the quote mentions both options rely on the solve check by a second model.
- Diagrams/images inside questions are not generated yet (text only).

## What to try

1. Sign in → **Practice** → choose a subject that has materials → **Right for me** → **Make the test** (up to a minute).
2. Answer a few, leave one blank, press **Submit**: check the score, the right answers, *Why*, and click a source to
   open the page.
3. Make a **5-minute** test and let the time run out — it hands itself in.
4. Try **Short answer** / **Long answer** and look at the marks with your quoted words.
5. Open **Mistakes** → **Practise my mistakes**; open **Question bank**, tick a few, **Practise selected**.
6. Open a topic page → **Practise this topic**; open a subject → **Practice** tab; check Home → *Today*.
7. Switch the language to தமிழ் or తెలుగు and make a test in that language.

## Commit

`feat(practice): 15R adaptive assessment engine` — commit `b7621ee`, pushed to
`origin/feature/nexora-development` (remote hash confirmed identical).
