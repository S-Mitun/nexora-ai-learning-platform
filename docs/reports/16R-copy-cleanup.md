# 16R follow-up: short, plain in-app text

## What changed, in plain words
Text in the app was too long in places, and it had em and en dashes, which read like machine writing.
Every screen was checked in English, Tamil and Telugu. Help lines are now a few words, the two "rule"
lines (Notes, Revision) are gone, and no UI string has an em or en dash any more.

Examples:

| Before | After |
|---|---|
| Chosen from your answers so far, so that you get about 7 in 10 right. | Based on your scores |
| Ask anything — about your subjects or the world. Answers use your materials first (with the page), then Wikipedia, the web and the tutor's own knowledge. | Ask anything. Answers cite your materials first. |
| What Nexora is doing with your files in the background. You can close the page — work continues and you get a notification when something needs you. | Work on your files. You can leave this page. |
| Practice checks what you can apply; Revision keeps what you learned from fading. | (removed) |
| 3 cards are due today — a few minutes keeps them from fading. | 3 cards due today. |

## How it was done
1. A script listed every UI string with a dash, over 55 characters, or a guidance-type key: 183 strings.
2. Each was rewritten short in en/ta/te. A second script edited the TypeScript bundles in place; it
   parses the object literal so it changes only the named key, and it writes LF line endings.
3. Component code: page ranges use a hyphen (`slides 11-12`), empty cells show `-`, and separators are
   `·` or `:`. The onboarding and account pages had long hard-coded English; that was shortened too.
4. Backend: error messages and notifications were shortened (daily limits, "not enough material",
   storage timeout, syllabus warnings, the "not in your materials" assistant reply in en/ta/te). New
   AI-note titles use `Topic: Summary`, and live Wikipedia sources are titled `Page (Wikipedia)`.
5. AI writing: one shared rule (`backend/app/core/style.py`, `PLAIN_STYLE`) is added to the prompts that
   write text a student reads: assistant answers, topic articles, AI notes, practice questions, marking
   feedback and revision cards. It asks for short, plain sentences, no em or en dashes and no filler words.
6. Database: migration `20261207090000_16r_copy_cleanup` rewrites the daily reminder text and replaces
   dashes in catalogue names (45 source titles, 30 GATE paper names such as `XL: Life Sciences`,
   3 school class ranges such as `Classes 6-8`).
7. The browser tab title is now "Nexora | Personal learning workspace".

## Files
- `frontend/src/i18n/*.ts` (11 bundles), `frontend/index.html`
- Components: TopBar, Onboarding, Account, Assistant, Curriculum, SyllabusImport, TopicArticle, LinkCard,
  CoverageTree, InsideSearch, Notes, Practice, QuestionView, Revision, TopicPage, syllabus
- Backend: `api/v1/{assistant,curriculum,materials,notes,practice,revision}.py`, `assistant/{prompts,service}.py`,
  `curriculum/{extract,parser}.py`, `db/storage.py`, `knowledge/articles.py`, `notes/generate.py`,
  `practice/{generate,grade}.py`, `revision/cards.py`, `rag/wiki.py`, `worker/handlers.py`, new `core/style.py`
- `supabase/migrations/20261207090000_16r_copy_cleanup.sql`
- Tests updated to the new wording (13 frontend files, 4 backend files). Only the expected text changed,
  not what is tested.

## Database
- `private.revision_reminders()` replaced (same logic, shorter text); execute stays revoked from
  public/anon/authenticated. Checked after applying: the function has no dash.
- Catalogue updates checked after applying: no remaining dash in `catalog_sources`, `departments`, `programmes`.
- Advisors: security shows only the known leaked-password warning (needs a paid plan); performance shows
  only "unused index" notices (expected on a development database with little traffic).

## Tests and checks
| Check | Result |
|---|---|
| Backend `pytest -q` | 440 passed |
| Backend `ruff check .` | passed |
| Frontend `npm test` | 123 passed (21 files) |
| Frontend typecheck, lint, build | passed |
| In-app (English) | Practice, Revision and 8 other pages checked in the running app; the only dashes left are in old saved note titles (see Limitations) |

## Limitations
- AI notes made before this change keep their old titles (for example "Networking and Communication —
  Summary"). They are your saved data, so they were not renamed.
- The no-dash rule is an instruction to the AI. Models follow it most of the time but not always.
  Quotes taken from your own files are shown exactly as written, dashes included.
- Some Curriculum and Materials help texts still have no Tamil or Telugu version and fall back to
  English. That is planned for the 20R localisation pass.

## Your action
None.
