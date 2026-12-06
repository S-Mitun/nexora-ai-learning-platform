# 16R — Revision, flashcards & spaced repetition (FSRS)

_Stage 16R · 2026-12-06 · branch `feature/nexora-development`_

## What it is (in plain words)

**Revision** answers "What must I remember?". It keeps flashcards and brings each one back just before you would
forget it.

> Practice checks what you can apply; Revision keeps what you learned from fading.

- **Make cards** for a whole subject, one unit or one topic, at four levels:

  | Level | Kind of card | Example front |
  |---|---|---|
  | Easy | definition | "What is a link-local address?" |
  | Moderate | concept (why / how / compare) | "Why does IPv6 need no NAT?" |
  | Difficult | mechanism (the steps) | "What are the steps of DHCP address assignment?" |
  | Advanced | proof / derivation | "Show why a /26 subnet has 62 usable hosts." |

- **Every card says where it came from.** Each card has one of these labels:
  - "From your material", with the file and page;
  - "From your note", which links to the note;
  - "General (open source)", with a Wikipedia link, used when your files do not cover the topic yet (a warning
    says so);
  - "Your card", for cards you write yourself.
- **Turn a note into cards.** The Notes page has a button for this. The cards stay linked to the note.
- **Write your own cards, then edit, pause or delete any card.**
- **Today's revision.** The session shows cards that are due first, then new cards (20 a day by default).
  1. You see the front, then press **Show answer**.
  2. You choose **Again**, **Hard**, **Good** or **Easy**.
  3. Each button says what it will do before you press it, e.g. "Good → next review in 3 days".
  4. A card you forget comes back later in the same session.
  5. Keys work too: Space shows the answer, and 1–4 choose a button.
- **Read aloud.** The card is read in English, Tamil or Telugu (Sarvam): the front when it appears, the answer when
  you show it.
- **Collections.** Cards are grouped by subject, then topic, with how many are due and new. You can revise just one
  subject or topic.
- **Difficult concepts.** These are cards you forgot more than once (lapses ≥ 2) or that FSRS rates hard
  (difficulty ≥ 7 of 10). You can revise them early.
- **Schedule.** Shows how many cards come back each day for the next 14 days.
- **History.** Lists every review: the button pressed, the next gap and when.
- **How well you remember:**
  - "Remembered" (true retention) against your target;
  - your chance of remembering right now;
  - cards learned for 3+ weeks;
  - reviews per day, your buttons, and retention per subject.
- **Reminders (Settings › Notifications):**
  - Reminders can be on or off, at a time you choose, in your time zone.
  - Once a day, a note appears in the bell inbox when studied cards are due.
  - You can also set new cards per day and how much to remember (80–95 %).
- **Elsewhere in the app:**
  - Home *Today* shows "N cards to revise".
  - My Learning shows your revision cards.
  - Each subject workspace has a **Revision** tab.
  - Your activity records "Made N revision cards" and "Revised N cards".

## How the schedule works (FSRS)

Nexora uses **FSRS** (Free Spaced Repetition Scheduler), via **py-fsrs 6.3.4** (MIT licence, pure Python). The
student approved installing it.

- **Two numbers per card.** FSRS keeps:
  - **stability**: the number of days until your chance of remembering falls to the target (90 % by default);
  - **difficulty**: from 1 to 10.
- **New cards** go through two short steps, 1 minute then 10 minutes. Easy skips them: the card goes straight to
  about 9 days.
- **Each later review** updates stability and difficulty from the button you press. This sets the next date, so
  remembered cards come back weeks and then months later.
- **Lapses.** "Again" on a learned card counts as a lapse. The card comes back in 10 minutes and its stability
  drops.
- **Previews match.** Fuzzing (a small random shift of long gaps) is **off**, so the gap shown on a button is
  exactly the gap that is saved. A test checks this.
- **Changing your target** ("How much to remember") changes all future gaps. A higher target means shorter gaps.
- **Recall chance.** "Chance of remembering now" is FSRS's retrievability for each studied card.

## How a card is made (the pipeline)

1. **Find the passages:** the same search as Practice (15R).
   - Pages nearest the chosen level come first.
   - Syllabus documents are skipped.
   - When your files say too little about the topic, the topic's open references (Wikipedia, CC BY-SA) are used,
     and those cards are labelled "General".
   - From a note, the note's own text is used.
2. **Screen the passages** with the 13R safety screen: instructions hidden inside a document are not obeyed.
3. **Write the cards.** A free Groq model (Gemini or Ollama as fallbacks) writes JSON cards for the level. Each card
   has the quote that proves it and the source it used. The model is asked to spread cards across the main ideas
   and to avoid asking the same thing twice.
4. **Check every card** (`backend/app/revision/cards.py: clean`). A card is dropped, with the reason, when:
   - the quote is not really in the source;
   - the answer's key words are not in the source;
   - the front mentions "the passage";
   - the front already gives the answer;
   - the answer is too long for its level.
5. **Drop duplicates.** A card is a duplicate when any of these match an earlier card in the batch or a card you
   already have:
   - **the same core term:** "Define an IPv6 address." and "What is an IPv6 address?" are one card;
   - **the same meaning:** embedding similarity ≥ 0.90, when embeddings are available;
   - **mostly the same words:** ≥ 80 % shared words.

   Exact repeats are also blocked in the database (a unique fingerprint).
6. **Safety check.** The finished cards pass the 13R moderation check.
7. **Translate** to Tamil or Telugu (Sarvam) when chosen. If translation fails, the English card is kept.

Limit: up to 300 AI cards a day per student, to keep the shared free AI allowance fair.

## Database (`supabase/migrations/20261206200000_16r_revision.sql`, applied to nexora-dev)

**New tables:**
- **`revision_cards`**:
  - where the card belongs: subject, topic, note;
  - origin (AI or mine) and grounding (material, note, general or mine);
  - level and kind; front and back; sources; language; a unique fingerprint per student and course;
  - the FSRS state: state, step, stability, difficulty, due, last review, reps, lapses, paused.
- **`revision_reviews`**:
  - the button pressed, and the state before and after;
  - the chance of remembering before the review;
  - stability and difficulty after the review;
  - the gap set, the time taken, and when.
- **`revision_settings`**: reminders on/off, reminder time, time zone, new cards per day, target retention, last
  reminded on.

**Security:**
- Row-level security lets each student see only their own rows.
- Writes are checked: the course, subject, topic, note and card must all belong to the student.
- Anonymous access is revoked.

**Other changes:**
- `notifications.kind` now also allows `revision_due`.
- **Reminders** come from the **`private.revision_reminders()`** function, run by **pg_cron**:
  - **pg_cron** is free on every Supabase plan and was enabled by this migration;
  - the job is `nexora-revision-reminders`, every 15 minutes;
  - it sends at most one inbox note a day per student, after their reminder time in their own time zone;
  - it only counts cards the student has already studied;
  - the note is written in the student's interface language (en/ta/te);
  - an unknown time zone is skipped, so one bad setting can never break the job;
  - the function runs only as the database (execute is revoked from everyone else).
- **Advisors:**
  - security: only the known leaked-password WARN (SEC-12, needs a paid plan);
  - performance: only "unused index" INFO notes, which include the new tables just created.

## API (`/api/v1/revision`)

| Endpoint | What it does |
|---|---|
| `GET /overview` | counts (due, new today, learning, learned, difficult, well learned, reviewed today), next due, streak, collections, settings |
| `GET /queue?subject_id&topic_id&mode=today\|difficult` | today's cards with the gap each button would give |
| `POST /cards/{id}/review` | Again / Hard / Good / Easy → next due, gap, lapse |
| `POST /sessions/done` | records the session in your activity (reviews, forgotten, minutes) |
| `GET/POST /cards`, `PATCH/DELETE /cards/{id}` | list (subject, topic, note, AI/mine, stage, search), write, edit, pause, delete |
| `POST /cards/generate` | AI cards for a subject / unit / topic at a level |
| `POST /cards/from-note/{note_id}` | AI cards from a note |
| `GET /difficult`, `GET /history`, `GET /stats` | difficult concepts, review history, retention analytics and the 14-day schedule |
| `GET/PUT /settings` | reminders (on/off, time, time zone), new cards per day, target |

## Tests

**Backend:** `pytest`, **440 passed**, of which **21 are new** (`tests/test_revision.py`, 23 cases). Ruff is clean.
The new tests cover:
- **FSRS:**
  - button gaps for a new card (1 min / about 5 min / 10 min / about 9 days);
  - learning → review;
  - the button preview is exactly the saved gap;
  - recall is about 90 % at the due date;
  - a lapse is counted;
  - a higher target gives shorter gaps.
- **Card checks:**
  - a grounded card is kept;
  - nine ways a bad card is dropped, each with its reason (two of them: a card about the course, not the subject);
  - "the course of a river" is not a course of study.
- **Writing cards:**
  - duplicates are dropped by core term, words and meaning (a regression test for the live finding);
  - unsafe cards are blocked;
  - Tamil cards are translated;
  - a note's citation marks are removed.
- **API:**
  - make → queue → review → overview, history, stats, session event;
  - new cards per day and difficult mode;
  - my cards: duplicate, wrong subject, pause, delete;
  - note → cards labelled "From your note";
  - a note that only describes the course is refused before the AI is asked;
  - "no cards" explains why: all duplicates, or nothing to ask about;
  - busy AI and settings validation.

The Practice tests gained one case: when there are no materials and the open references are only short stubs,
there is "not enough to work from".

**Frontend:** `vitest`, **123 passed**, of which **9 are new** (`src/tests/revision.test.tsx`).
- **The hub:** shows the rule text, today's counts and collections.
- **A full session:**
  - each button says when the card comes back;
  - "Again" brings the card back in the same session;
  - Space and 1–4 work;
  - the session is recorded.
- **Other screens:**
  - making AI cards at a level;
  - card sources and links;
  - turning a note into cards;
  - Home due cards;
  - Settings › Notifications;
  - "1 review", not "1 reviews", in English, Tamil and Telugu;
  - no dangling "·" after "N reviewed today".

The shell tests used Revision as their example of an unbuilt hub. They now use Virtual Labs (17R).

**Other checks:** typecheck ✅ · lint ✅ · build ✅

## In-app test (live, nexora-dev)

**Checked live.** Student: Anna Univ. IT Sem 4, subject *Networking and Communication*.
- **Making cards:**
  - 10 Easy cards for Unit 3 › "IPv4 and IPv6 addressing" were ready in **23 s**.
  - The uploaded file for this subject is only the syllabus, which is never used as a teaching source. So all 10
    cards came from open references (Wikipedia: *IPv6 address*, *IPv4*, *Link-local address*) and were correctly
    labelled **General**, with a warning.
- **Two problems found and fixed:**
  1. "Define an IPv6 address." and "What is an IPv6 address?" were both kept. Cards are now compared by their core
     term and by meaning (embeddings). A regression test was added.
  2. Too many cards were about link-local addresses. The writer is now asked to spread cards over the topic's main
     ideas.
- **Starting a session:** showed "Card 1 of 10", with the Easy / New / General badges and the source title.

**The full click-through (2026-12-07, after signing in again):**

| What | Result |
|---|---|
| A session of 10 new cards | Answers shown with Space. Again / Hard / Good / Easy (keys and clicks) gave 1 min / 6 min / 10 min / 8 days, exactly as the buttons said. Cards rated Again, Hard or Good came back later in the same session ("Card 2 of 11 … 13"). The forgotten card returned marked "Learning", and its Easy gap was now only "tomorrow". |
| A key pressed while a rating was still saving | Ignored, so no card was rated twice (checked in the database: 3 reviews saved for 3 cards). |
| Stop → summary | "11 reviews in 1 min." The session appeared in the activity feed as "Revised 11 cards". |
| History | All 11 reviews, newest first, with the button pressed and the next gap. |
| Schedule | Today 3 (cards in short steps) and Tue Dec 15: 7 (the Easy cards, 8 days later, in the student's time zone). |
| How well you remember | "Remembered" shows "—" because no learned card has come back yet. Answers: Again 1 / Hard 1 / Good 2 / Easy 7. Reviews are counted on 7 Dec (IST). |
| The duplicate card | Found with the card search and deleted ("Card deleted"); its review left the history with it. |
| Note → cards | Cards were made in 8.7 s, linked to the note and labelled "From your note", but they had a problem: see fix 1 below. |
| Settings › Notifications | Changed to 15 new cards a day, saved, reloaded: 15. Set back to 20 ("Saved"). |
| The daily reminder | Run inside a transaction that was rolled back, with the reminder time set to 00:00. One note: "3 cards are due today — a few minutes keeps them from fading." with a link to /revision. A second run on the same day sent nothing. Nothing was kept, so the real 18:00 reminder still comes. |
| A second subject (Probability and Statistics) | It has no materials and no syllabus. Making cards now says plainly that there is not enough to work from (fix 3). A card written by hand there was revised from the subject's own Revision tab: the session showed only that subject's card. The test card was then deleted. |
| Home, My Learning | "3 cards to revise"; "Revision cards: 9 cards · 0 well learned". |

**Problems found in this run, all fixed (with tests):**
1. **Cards about the course instead of the subject.** A note that summarises the syllabus produced cards like "Why
   is the course aligned with the Sustainable Development Goals?" and "How are IPv4 and IPv6 addressing schemes
   taught?". Three changes:
   - Every card is now checked: a card about "the course / syllabus / curriculum / lab component", what is
     "taught", what "students learn", course outcomes or the SDGs is dropped. "The course of a river" is not
     caught.
   - A note that mostly describes a course (4+ such phrases, and at least one per 100 words) is refused at once,
     before the AI is asked: "This note describes the course … Make cards for a topic on the Revision page
     instead." This follows the 15R rule that syllabus documents are never a teaching source.
   - The writer is told never to write cards about the course, with an example.

   The 8 course cards made during the test were deleted through the app.
2. **The summary ignored "Again" on new cards.** It only counted lapses of learned cards, so pressing "I forgot"
   on a new card was never mentioned. It now counts every Again ("1 forgotten — it comes back soon.").
3. **A misleading message when there is nothing to work from.** For a whole subject with nothing uploaded, the
   Wikipedia search finds only a 531-character stub and a glossary pointer. The AI rightly wrote no cards, but the
   student was told "No card passed the quality checks… choose another level", which cannot help. Now:
   - **Not enough to work from.** When there are no materials and the open references total under 1,000
     characters, the message says so and suggests uploading a book or slides, or choosing one topic. This is in
     the shared search, so Practice gets the same honest answer instead of questions written from a stub.
   - **No cards written.** When the AI writes none, the message says nothing here could be turned into cards.
   - **All duplicates.** When every card is one the student already has, it says that.
4. **"1 reviews in 1 min."** Singular forms were added in English, Tamil and Telugu (review, card, "Revised 1
   card", "Made 1 revision card", "1 forgotten card").
5. **A dangling "·"** after "10 reviewed today" when cards were ready.
6. **A "Moderate" badge on the student's own cards.** They have no level, so the badge now appears only on AI
   cards.
7. **Speed of the Revision home screen.** It took 1.0–2.5 s with 8 database calls in 4 rounds, about 0.3–0.5 s
   per call from here. The review history and settings now load together with the course, and today's new cards
   come from that history. The result is 3 rounds and 7 calls: **0.9–1.5 s**. The rest is the time each Supabase
   call takes.

These were also checked and are not bugs:
- The level radio buttons and the button that opens a card both have proper labels; the browser pane's tree just
  does not show them.
- Deleting a card asks the browser's own "Are you sure?" box, the same as Notes and Assistant.

## Commit

- `21b2c31` feat(revision): 16R FSRS flashcards and spaced repetition.
- `30d0efe` fix(revision): 16R in-app test, with the 7 fixes above.

Both were pushed to `origin/feature/nexora-development`, and the remote hash was confirmed.

## Limitations

- **Reminders appear only in the in-app inbox (the bell).** No e-mail and no push notification yet: both need
  a mail or push service, planned for 23R.
- **The FSRS parameters are the published defaults.** Fitting them to one student's own reviews (the FSRS
  optimizer) needs hundreds of reviews and the heavy optional torch package, so it is left for 21R (learning
  analytics).
- **Card quality depends on the student's files.** When the files only list a topic (e.g. a syllabus), the cards come
  from Wikipedia and are labelled "General". The checks catch wrong quotes and repeats, but not every subtle
  over-generalisation, so cards can be edited or deleted.
- **The "about the course" check looks for phrases.** A course summary worded in other ways can still slip a
  card through. Such cards can be deleted, and a note that is mostly about the course is refused as a whole.
- **No undo of the last review.**
- **Error messages are in English.** As everywhere in the app so far, the server's error messages are not yet
  translated into Tamil or Telugu.

## User actions

- None required. pg_cron is free on every plan and is already enabled.
- Optionally, set your reminder time in **Settings › Notifications**.
