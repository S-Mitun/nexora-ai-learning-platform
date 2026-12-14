# U5: Answers, revision and free-tier limits (upgrade pass, step 5 of 5)

Date: 2026-12-14 · Branch `wip/limits` · Plan: `docs/plans/upgrade-and-17R-26R-plan.md`

## In simple words
Nexora uses free AI services, and each of them has a limit. Before, every feature counted on its own and one limit was
only remembered inside the running server. Now Nexora writes down what the AI was used for, gives each student one
fair daily budget, and does not ask the AI again when the answer already exists. Revision can learn how fast *you*
forget, but only uses that when it really predicts better. A few articles can be written at night, if you want.

## What was built
| Part | What it does | Where |
|---|---|---|
| Usage record | One row per batch of equal AI calls in a request or job: service, model, purpose, tokens (only when the service reports them), outcome. Saved after the answer is sent; a problem there never fails the request | `backend/app/providers/usage.py`, table `provider_usage` |
| Daily budget | One million tokens a day per student over everything (`AI_DAILY_TOKENS`), plus the old limits, which are unchanged: 150 questions, 30 AI notes, 30 new tests, 300 AI cards | `backend/app/services/ai_budget.py` |
| Shared rate limits | A sliding window in Postgres, one atomic step. Every AI route, the syllabus lookup (still 12 an hour), uploads and re-reading. Answers with 429, plain words and `Retry-After`. If the database does not answer, the same limit is counted inside the server | `backend/app/core/rate_limit.py`, `backend/app/api/limits.py` |
| Saved answers | The same question over the same pages, level, language, mode and chat focus shows the checked answer again, with its date and an **Ask again** button. A changed page gives another key, so an old answer is never shown for new pages. With world knowledge it is reused for one day only | `backend/app/assistant/reuse.py` |
| Shorter sources | Easy reads up to 1400 tokens and Moderate up to 2200 instead of 3000. No source is dropped: a wide passage is cut to the parts that matched, weakest match first. Pages and citations stay the same | `pack.shorten` in `backend/app/rag/pack.py` |
| Own revision timing | Fits the 21 FSRS numbers on older reviews, tests them on the newest fifth, keeps them only when the log-loss is lower. Needs 640 spaced reviews; before that it says "Not enough reviews yet: N of 640" | `backend/app/revision/personal.py`, Settings, Notifications |
| Articles at night | Off until you switch it on. At 1 am India time up to 10 topics without an article join the job queue, topics with confirmed pages first. The worker stops night articles at 40% of the day's budget and other bulk articles at 60%; the job then waits for the next day without losing a try | `private.queue_night_articles`, `NightArticles.tsx` |
| Fallback tests | Groq at its limit: Gemini answers; Gemini busy too: Ollama answers; nothing free: a clear "busy" | `backend/tests/test_limits.py` |
| Answers per hour | `python scripts/measure_answers.py --hours 24` (read only, needs the server key) | `backend/scripts/measure_answers.py` |

## Why these numbers
- **640 reviews**: the official py-fsrs optimizer returns the defaults when it has fewer than 512 spaced reviews. 512 to
  learn from plus a fifth to judge with is 640. A review is *spaced* when the card's earlier review was a day or more
  before; repeats on the same day say nothing about forgetting.
- **One million tokens**: a question uses about 5 to 6 thousand, so the 150 questions that were always allowed still
  fit. What the budget really holds back is bulk articles.

## Database
`supabase/migrations/20261214133000_u5_limits.sql` (written, **not applied**: the builder has no database access).
New tables: `provider_usage` (append-only), `rate_limits` (written only by the function), `assistant_saved_answers`
(a pointer, no copy of the answer), `revision_personal` (the student can only switch it on or off), `night_articles`.
All owner-only. New functions: `take_rate_slot`, `ai_usage_since`, `revision_spaced_reviews`. The job kind
`fit_revision` is added to the existing list without replacing it. `authenticated` gets USAGE on schema `private`,
because the public limit function calls a private one; every other function there has EXECUTE revoked.

Until the migration is applied the code still works: usage is not recorded, limits are counted inside the server, and
Revision uses the standard timing.

## Tests
See the result lines at the end of `docs/reports/23R-security-privacy.md` for the last full run of both stages.
The real optimizer was tried once with made-up reviews in a scratch script (not in the product): 1087 spaced reviews,
218 held out, log-loss 0.576 standard and 0.525 personal, 20 seconds on this laptop.

## Limits and what is not verified
- The SQL was checked by reading and by the migration lint only. It needs `apply_migration`, `get_advisors` and the
  isolation check.
- If a later migration replaces `processing_jobs_kind_check` with a fixed list, that list must contain `fit_revision`.
- No AI service was called. Whether Groq reports tokens for streamed answers on this key must be seen live: without
  them those rows have empty token counts and the budget counts too little.
- Answers per hour: the script exists, no measurement was made.
- The item ids in the plan (A9, S4, S5, R5, R6) come from a PDF that is not on this laptop and were not checked.
