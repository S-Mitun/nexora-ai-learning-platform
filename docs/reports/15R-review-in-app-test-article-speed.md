# 15R review — a full in-app test as a student (Networking and Communication) and faster topic articles

_Date: 2026-12-06 · Branch `feature/nexora-development` · Follows the 15R review request_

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

Smaller gaps that are not fixed yet are listed under *Limitations*.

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

## Database
No schema changes. Test rows made during the in-app test are real student activity in your account and were kept:
- the Semester 4 context, the syllabus and the material;
- one note;
- the practice tests.

## Tests and checks
| Check | Result |
|---|---|
| Backend `pytest -q` | **411 passed** |
| Backend `ruff check .` | clean |
| Frontend `npm test` | **111 passed** (20 files) |
| Frontend typecheck, lint | clean |
| Frontend build | built (the existing large-chunk warning only) |
| In-app (signed in, live nexora-dev) | every hub above, timings measured on the server and in the database |

## Limitations (found, not fixed in this review)
- **Groq's free daily limit** still runs out on heavy days. Nexora now moves to Gemini Flash-Lite at once, and
  answers stay correct, but the first words come later (about 15 s instead of about 3 s).
- **"From my materials only" with no teaching materials** answers "Not found". This is the strict mode you
  chose; the *Answer from world knowledge* button is the way out.
- **The Materials list showed "Not linked yet"** after the link was made, until the page was reloaded.
- **Small gaps:**
  - the AI notes dialog and the Practice form do not preselect the subject you are working in;
  - "Case Study" topic titles from the syllabus are vague;
  - the live syllabus lookup found only 1 subject for this semester;
  - the onboarding review does not show the semester;
  - the regulation is not saved from onboarding (it was set from the syllabus).
- **The old test** with syllabus questions is still in your *Unfinished tests*. You can delete it, or leave it;
  it will not be reused.

## What you can do
- Nothing is required.
- To try it yourself, open a Networking and Communication topic at Advanced. The article should appear in
  about 12 s, and the fuller version about 8 s later.
