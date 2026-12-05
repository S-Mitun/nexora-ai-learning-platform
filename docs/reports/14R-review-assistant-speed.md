# 14R review — Study Assistant rebuilt like a search chatbot, and the whole app made faster

_Date: 2026-12-06 · Branch `feature/nexora-development` · Follows the 01R–14R review request_

## In plain words
The Study Assistant now works like the answer engines students already know (search chatbots):

- **It starts writing in about 3 seconds.** Before, you waited about 8 s in English and 15–20 s in Tamil/Telugu.
- **The sources come first.** Cards above each answer show what was found: your pages, or web pages. Every
  citation opens the exact page.
- **Materials + web.** In this mode the assistant also searches the web (official and educational sites first),
  reads the best two pages and cites them like your own pages. Facts beyond your materials are kept under
  *Beyond your materials*.
- **Ask next.** Three follow-up questions are suggested under the last answer.
- **Stop, Regenerate, Edit.** Stopping keeps what was written so far (marked *Stopped*). Regenerate writes a new
  answer. Edit changes your last question and asks again. The old turn is replaced, not duplicated.
- **Tamil and Telugu answers stream paragraph by paragraph.** Before, they appeared all at once at the end.
- **Starter questions** come from your own subjects when a chat is empty.

The whole app feels instant after the first visit:

- **Screens show the last data at once after a reload.** They no longer show a spinner, and fresh data loads
  quietly in the background. Only the signed-in student's data is kept, in this browser, for one day. It is
  wiped on sign-out.
- **The main screens' code is preloaded once the browser is idle.** The first click on Notes, Assistant and the
  other main screens no longer waits for a download (measured: Notes showed its content 60 ms after the click).
- **The server asks the database fewer times in a row.** Lookups that do not depend on each other now run at
  the same time.
- **Every API request is timed.** The timing shows in the server log and in the browser (`Server-Timing`), so
  slow screens are found by measurement.

## How an answer is made now (pipeline)
1. **Safety check and question understanding run at the same time.** The safety verdict is still awaited
   before anything is shown.
2. **Short follow-ups are rewritten into full questions.** The rewrite has a 1.5 s budget; when it is slower,
   the previous question is used as context.
3. **Search runs in parallel:**
   - your materials (12R hybrid search);
   - in *Materials + web* mode, a Groq `browser_search` (free tier). Its pages are cut into passages and the
     best ones are chosen by the question's words (BM25, at most 2 per page). Results are cached for a day.
4. **Web and open text are screened for hidden instructions.** Then all sources are numbered S1…Sn and sent
   to the browser first.
5. **The answer streams from the moment the first words arrive.**
   - Tamil/Telugu: each finished paragraph is translated (Sarvam, 3 at a time) and shown in order.
   - The browser draws the streamed text once per screen frame, so long answers don't lag.
6. **After the answer:** the citation check (unchanged rules), the Ask-next questions (6 s budget), then the
   save. Timings are logged per answer.

### Measured (live, nexora-dev)
| Case | First words | Finished and saved |
|---|---|---|
| English, from materials | 2.8 s | 4.7 s |
| Tamil, from materials | 3.4 s | 6.4 s |
| Materials + web | 6.2 s (web search ≈ 4.5 s) | — |
| Reload of any visited screen | data shown at first paint (≈ 0.45 s) | background refresh 0.3–0.9 s |

## Files
**Backend**
- `app/assistant/service.py`: rebuilt concurrent pipeline (parallel safety, web, related questions, stop,
  regenerate, paragraph streaming in ta/te, timings).
- `app/assistant/prompts.py`: web sources, *Beyond your materials*, related questions.
- `app/assistant/repo.py` and `app/api/v1/assistant.py`: `related` and `stopped` fields; `replace`
  (regenerate/edit); parallel lookups.
- `app/rag/web.py` (new): web passages; `app/rag/pack.py`: web sources in the prompt.
- `app/providers/groq_services.py`: `browse()` (free web search tool).
- `app/providers/http.py` (new): kept-alive shared connections for every AI provider; used by `llm.py`,
  `gemini.py`, `sarvam.py`, `embeddings.py` and `groq_services.py`.
- `app/core/timing.py` (new): request timing middleware.
- `app/db/supabase.py`: database round trips counted.
- `app/main.py`: warm-up of the search model at start, provider connections closed on shutdown.
- Parallel lookups in `app/api/v1/users.py`, `app/api/v1/subjects.py` and `app/api/v1/materials.py` (list and
  details).
- `tests/test_assistant.py`: 43 assistant tests (11 new).

**Frontend**
- `features/assistant/AssistantPage.tsx`, `hooks.ts` and `i18n/assistant.ts` (en/ta/te): source cards, Ask
  next, Regenerate, Edit, Stopped, starter questions, smart scrolling, no double send, frame-batched streaming.
- `lib/persist.ts` (new) and `App.tsx`: saved screens per student, and screen preloading.
- `features/materials/hooks.ts` and `features/notes/hooks.ts`: one cache entry per real request, which removed
  a duplicate `/materials` request on every visit.
- Tests: `tests/assistant.test.tsx` (4 new) and `tests/persist.test.ts` (new, 3).

## Database
`20261206090000_14rx_assistant_related.sql` adds two fields to `chat_messages`:
- `related text[]` (at most 5) — the *Ask next* questions;
- `stopped boolean` — answers the student stopped.

The migration was applied to nexora-dev. Advisors found nothing new: only the known leaked-password warning
(paid plan only, SEC-12) and unused-index INFO notes on the small dev data.

## Tests and checks
| Check | Result |
|---|---|
| `pytest -q` | 348 passed |
| `ruff check .` | clean |
| `npm test` | 100 passed (18 files) |
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| Live | English/Tamil/web answers, Ask next in Tamil, stop, regenerate; cached reload; preloaded screens |

## Limitations
- **Web search uses Groq's free allowance.** When it is used up, the answer continues with your materials only
  (a second model is tried first).
- **Each database round trip still takes 0.2–0.4 s** (the Supabase region is Singapore). The saved screens hide
  this after the first visit, but a first visit on a new device still waits for it.
- **The first answer after a server start can be about 20 s slower** while the offline search model loads. A
  warm-up at start reduces this.
- **Two duplicate test chats** ("Make a comparison table of the key terms in Data Structures") were created by
  the old double-send bug during live testing. They can be deleted from the chat list.

## What you need to do
Nothing for this part. The 2026 curriculum update (real official syllabi plus a live lookup) is the next part of
this review.
