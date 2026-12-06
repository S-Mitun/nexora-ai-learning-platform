# 15R review — a full in-app test as a student (Networking and Communication) and faster topic articles

_Date: 2026-12-06 · Branch `feature/nexora-development` · Follows the 15R review request (part 1) and "fix the remaining limitations too" (part 2)_

## In plain words
You asked for two things:

1. **Topic articles must be ready in 10–15 s, never more than 30 s**, for every material, old and new.
2. **A full in-app test up to 15R, as a student.** You signed in. I made a new Anna University context
   (B.E./B.Tech IT, Semester 4) and uploaded your 25CYC02 *Networking and Communication* syllabus myself. Then
   I used every hub for that subject in turn.

**Articles are now ready in 7–13 s at every level.** The fuller Difficult and Advanced versions finish in about
20–23 s. Before, a busy free AI model could keep the article waiting a minute or more. Now Nexora moves to the
next free model in seconds.

The student test found **eleven real problems, all fixed and checked again in the app.** The worst ones:

- A Word-file syllabus (header in a table) was read in the wrong order.
- Practice wrote questions about the syllabus document itself, such as "how many lab periods?".
- A correct written answer scored 0 because of how the marker quoted it.

The smaller gaps part 1 found were fixed in **part 2** (section 3).
- Answers when Groq is used up now start in about 3 s.
- Strict mode says when a subject has no materials.
- Forms start with your subject.
- The official-list lookup finds the whole semester.

## 1. Topic articles: ready in 10–15 s

### Why it was slow
- **Groq's free daily limit.** The Groq models used for articles had used up their free daily tokens (200k per
  model). Nexora then waited for the limit to reset instead of moving on.
- **The deep writer waited for the quick one.** For Difficult and Advanced, the deep version started only
  after the quick version had finished.
- **Research papers could hold up the article.** The arXiv paper search (Advanced) had no time limit.
- **Topic words cluttered the paper search.** Words such as *introduction* or *basics* went into the query.
- **The article's first step was slow.** It loaded the subject's materials one by one.

### What changed (pipeline)
1. **Load (1.5–1.8 s):**
   - the context and the subject's materials are read at the same time;
   - pages of a syllabus document are skipped, because a course outline names topics but does not teach them.
2. **Sources:**
   - your materials, Wikipedia, and arXiv for Advanced, as before (kept for 14 days per topic);
   - arXiv now has a **6 s budget** and searches without filler words.
3. **Quick writer:**
   - Groq's three writers get **14 s**;
   - then **Gemini 3.5 Flash-Lite** (free) gets 20 s.
4. **Deep writer (Difficult / Advanced):**
   - now **starts at the same time** as the quick one, on Gemini Flash-Lite (40 s cap);
   - it replaces the quick version when it is ready;
   - if the student leaves, it is stopped.
5. **Translation** (Tamil/Telugu) of the sections runs in parallel.
6. **The browser checks every 1.5 s** while an article is being written (3 s while the deeper version is being
   written). Before, the check was slower.

The same free Gemini fallback now protects the whole app:
- **Assistant and notes:** when Groq is busy, they move to Gemini before the local model.
- **Practice:** has its own fallback chain, which now includes Gemini Flash-Lite.
- **Material linking:** no longer waits for a daily Groq limit to reset (that wait took 68 s in the test). It
  waits once only for a per-minute limit, then asks Gemini.

### Measured (live, nexora-dev, Networking and Communication)
| Level | Article readable | Full version done |
|---|---|---|
| Easy | 6.9 s | — |
| Moderate (OSI model / Subnetting) | 10.4 s / 10.8 s | — |
| Difficult | 12.7 s | 23.1 s |
| Advanced — before | 16.7 s | 39.1 s |
| Advanced — after | **12.4 s** | **20.1 s** (8 arXiv papers) |

The UI wait message now says "about 15 seconds" in English, Tamil and Telugu.

## 2. The student test, hub by hub
| Hub | What I did | Result |
|---|---|---|
| **Academic context** | New context: Anna University · B.E./B.Tech · IT · Semester 4 · R2025, with Probability and Statistics plus Networking and Communication | Made in about 8–10 s; switching keeps the Semester 3 context |
| **Curriculum & Syllabus** | Uploaded `25CYC02 - NETWORKING AND COMMUNICATION.docx` | Read in 5–8 s: 5 units, 32 topics, 5 course outcomes, L-T-P-C 2-0-2-3, 30 theory + 30 lab periods, 10 experiments, books. **Fixed:** header table order, topic splitting, the "A"/"AP" outcome level |
| **Subjects / topic page** | Opened topics at all four levels | See the table above. **Fixed:** code blocks inside list items now render |
| **Materials** | Uploaded the same syllabus as a material | Upload 4.5 s, page view 10 s, read 13 s, accepted for the subject (0.64), 5 passages indexed, 1 topic link suggested |
| **AI Tutor (Assistant)** | Asked how to find the subnet mask, network and broadcast address | Opens with the subject and topic already chosen. Correct worked answer: first words after 15 s, complete at 24 s, with Groq busy and Gemini answering |
| **Notes** | Made AI summary notes for the subject | Ready in 5.6 s with citations. **Fixed:** the notes list preview showed raw `#`, `**` and `[S1]` |
| **Practice** | Moderate Subnetting tests, the retry of mistakes, the question bank | **Fixed (3):** see below. Final test: 5 real subnetting questions in 19.9 s; marking took 5–9 s |
| **My Learning** | Profile and subjects | Anna University · R2025 · Semester 4; both subjects; 1/32 topics done; 1 material; 1 note; Semester 3 under *Academic history* |
| **Progress** | Calendar and timeline | 11 activities, streak 1 day, filters by subject and type. **Fixed:** finished tests showed as "Activity: practice.completed" |
| **Home** | Dashboard | Resume Networking and Communication; unfinished practice; next step "1 of 32 topics completed"; recent activity |

### Practice — the three fixes
1. **Questions about the syllabus document itself:**
   - **Problem:** with only the syllabus uploaded, a Subnetting test asked "which protocol is listed beside RIP?"
     and "how many lab periods?".
   - **Fix, step 1:** a new check (`curriculum/detect.py`) recognises a course outline: course objectives,
     outcomes, L T P C, periods, units, text books, short length. The AI deck in the database is not flagged;
     25CYC02 is. Practice and articles never use such a document as a teaching source.
   - **Fix, step 2:** when your materials only mention a topic, the questions come from the topic's open
     passages (the same Wikipedia/arXiv passages its article uses) and are labelled *General*.
   - **Fix, step 3:** old questions written from a syllabus are no longer reused in new tests.
2. **A correct written answer scored 0 of 2:**
   - **Problem:** the marker praised the answer ("Well done – you correctly named both fields") but gave 0 marks.
     It had quoted two parts of the answer joined by "...". The evidence rule needs the quote to be the
     student's own words, and the whole quote, dots included, never appeared in the answer.
   - **Fix:** each part between the dots is checked separately, as whole words, and must still be in the answer.
   - **Checked in the app:** the same answer, via *Practise my mistakes*, now scores 1/1 with the quote shown.
3. **The AI was busy** (Groq's daily limit):
   - **Problem:** the backup model was given too little text and refused.
   - **Fix:** Practice now falls back to Gemini, and gets the topic's richer open passages.

## Files
**Backend**
- `app/curriculum/extract.py`: Word files are read in document order, including tables.
- `app/curriculum/parser.py`:
  - topic labels and "Introduction to …" items start new topics;
  - `[U]` level tags are read;
  - (Theory)/(Lab) period totals are read;
  - outcome level "A" is read as "Analyse" when "AP" (Apply) is also used.
- `app/curriculum/detect.py` (new): recognises a syllabus document.
- `app/knowledge/service.py`, `articles.py`, `arxiv.py`: parallel load, deep writer started early,
  papers budget, Gemini Flash-Lite fallback, parallel translation.
- `app/providers/registry.py`, `gemini.py`, `core/config.py`, `.env.example`:
  - `GEMINI_FAST_MODEL`;
  - Gemini is added to every AI chain before the local model;
  - `GeminiChat.stream`.
- `app/linking/suggest.py`: no waiting for daily limits; Gemini fallback.
- `app/notes/repo.py`: plain-text list preview.
- `app/practice/generate.py`: syllabus documents skipped, topic open passages, `about_course_document`.
- `app/practice/grade.py`: quotes joined with "..." checked piece by piece.
- `app/api/v1/practice.py`: questions written from a syllabus are not reused.

**Frontend**
- `components/ui/Markdown.tsx`: code blocks inside list items.
- `features/knowledge/hooks.ts`: faster article polling.
- `i18n/syllabusDetails.ts`: "about 15 seconds".
- `i18n/practice.ts`, `features/workspace/activity.tsx`: the "Finished a test: “…” — 4 / 5" sentence in
  en/ta/te.

**Tests**
- New tests:
  - Word header table read in order;
  - label pairs and introductions;
  - a syllabus is recognised as a material;
  - the deep writer starts early;
  - papers never hold up the article;
  - Groq busy → Gemini before Ollama;
  - daily Groq limit not waited for;
  - plain notes preview;
  - open passages and syllabus exclusion in Practice;
  - a quote joined with dots;
  - code block in a list;
  - the activity sentence.
- Updated: the topic-page wait message test now expects "about 15 seconds".

**Part 2**
- Backend:
  - `app/providers/limits.py` (new);
  - `llm.py`, `groq_services.py` (a used-up allowance is remembered);
  - `gemini.py` (streaming);
  - `assistant/service.py` (no-materials message);
  - `services/syllabus_lookup.py` (table headings);
  - `curriculum/parser.py` (Case Study titles);
  - `api/v1/academics.py` (regulation on create);
  - `tests/conftest.py` (fresh limits per test).
- Frontend:
  - `features/assistant/AssistantPage.tsx`, `i18n/assistant.ts` (starters, hint);
  - `features/materials/hooks.ts` (list refresh);
  - `features/workspace/hooks.ts` (`useCurrentSubjectId`);
  - `features/notes/NotesPage.tsx`, `features/practice/NewTest.tsx` (your subject first);
  - `features/academics/OnboardingPage.tsx` (review, regulation).
- Database: `supabase/migrations/20261206190000_15rr_case_study_titles.sql`.

## 3. Part 2 — the limitations from part 1, fixed
After part 1 you asked to fix the gaps it listed. All nine are fixed and checked in the app.

| Limitation | What changed | Checked live |
|---|---|---|
| **Groq's free daily limit made first words slow (about 15 s)** | (1) Gemini now **streams** its answer (`streamGenerateContent`, server-sent events), so the words show as they are written. Before, they arrived all at once at the end. (2) When a Groq model answers "daily limit reached, try again in 21 min", Nexora **remembers it until then** and skips it at once (`providers/limits.py`). Before, every step paid one wasted round trip per model, and the web search waited out its 5 s budget. Short per-minute waits are still waited for. | Gemini alone: first words in 2.5 s, complete in 3.3 s. Assistant with a Groq model used up: first words in **2.6 s** on the server (was about 6 s), complete in 6.3 s |
| **"From my materials only" with no materials answered only "not found"** | When the chat's subject, or a subject named in the question, has no materials at all, the answer now says so: "You have no materials for **Probability and Statistics** yet…", pointing to **Materials** and **Answer from world knowledge** (en/ta/te). The starter questions in this mode now come from a subject that has materials. If no subject has any, a short hint links to *Upload materials*. | Starters now about Networking and Communication; a Probability and Statistics question gets the new message in 3.6 s |
| **The Materials list kept showing "Not linked yet"** | While an upload from the last 15 minutes is still being read or linked, the list asks again every 4 s, then stops by itself. | unit test of when it asks |
| **The AI notes dialog and Practice form didn't preselect your subject** | Both start with the subject you are working in: the subject of your latest activity, the same one Home's *Resume* uses. | both showed *Networking and Communication* |
| **Vague "Case Study" topic titles** | "Case Study: …", "Mini project: …", "Example: …" now keep the whole phrase as the topic title. A small data migration renamed the two topics already saved. | the topic page shows "Case Study: IP address planning and subnetting for an organization" |
| **The live syllabus lookup found 1 subject** | The official Anna University PDF prints its semester table heading as `\| Semester \| – IV \|`, with table bars between the words. The heading search now allows those bars, so it reads the semester's table instead of only the first detailed syllabus. | the same official PDF now gives **6 subjects with codes**: MA25C13 Probability and Statistics, IT25401, CS25C13, CS25C09, CS25C11, Skill Development Course II (was 1) |
| **The onboarding review didn't show the semester** | The review step now shows the semester, year or class, and the stream and regulation when given. | onboarding test |
| **The regulation wasn't saved from onboarding** | The regulation you type is sent and saved with the workspace; your own value comes before the catalog's. | API and onboarding tests |
| **An old unfinished test of syllabus questions** | Deleted with the app's own *Delete test* button, after checking it was the syllabus test from part 1. Its questions stay in the bank and are never reused (part 1 fix). | no unfinished tests left |

Note on the lookup: 25CYC02 *Networking and Communication* is not in the official Anna University B.Tech IT
R2025 Semester IV list, so the lookup does not suggest it. The subject you added stays as it is.

## Database
- Part 1: no changes.
- Part 2: `supabase/migrations/20261206190000_15rr_case_study_titles.sql`.
  - It renames top-level topics called only "Case Study" (or "Mini project", "Example" …) that have exactly one
    subtopic.
  - It changed 2 rows, both yours; nothing was deleted.
  - Advisors: nothing new. Leaked-password protection needs a paid plan, which you declined. The "unused index"
    notes are informational.

Test rows made during the in-app test are real student activity in your account and were kept:
- the Semester 4 context, the syllabus and the material;
- one note;
- the finished practice tests.

The one unfinished syllabus-question test was deleted, as described above.

## Tests and checks
| Check | Part 1 | Part 2 |
|---|---|---|
| Backend `pytest -q` | 411 passed | **417 passed** |
| Backend `ruff check .` | clean | clean |
| Frontend `npm test` | 111 passed | **114 passed** (20 files) |
| Frontend typecheck, lint | clean | clean |
| Frontend build | built (the existing large-chunk warning only) | built |
| In-app (signed in, live nexora-dev) | every hub, timings measured | each fix above |

New tests in part 2:
- Gemini streaming, including skipping a busy model;
- a used-up daily allowance is skipped without asking again;
- the "no materials for this subject" message;
- starters and the hint in strict mode;
- the Materials list refresh rule;
- Practice starts with your subject;
- Case Study titles;
- the table heading in the lookup;
- the regulation saved from onboarding and shown in the review.

## Limitations
- Groq's free daily allowance still runs out on heavy days. Answers then come from Gemini Flash-Lite, which is
  free, streamed, and starts within about 3 s.
- Onboarding screens are in English only, as before; the rest of the app is translated.

## What you can do
- Nothing is required.
- To try it yourself, open a Networking and Communication topic at Advanced. The article should appear in
  about 12 s, and the fuller version about 8 s later.
