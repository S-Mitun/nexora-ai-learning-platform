# 14R — Notes studio

> **Status: complete and reviewed (parts 1 and 2, plus diagrams).** "Turn into revision cards" arrives with
> Revision (16R).

## What it is (in plain words)
**Notes** in the sidebar holds the knowledge **you created or saved**. *Materials* are your original files; *notes* are what you made from them.

**Kinds of note:**
- **Your own notes**: write in Markdown (headings, lists, **bold**, maths like `$a^2+b^2$`, tables) and switch between **Write** and **Preview**. Save with the button or **Ctrl+S**; unsaved changes are flagged before you leave.
- **Quick note**: one click makes a dated note and opens it.
- **AI notes from your materials**: choose a subject (and a topic, if you like), a **format** and a **language**:
  - formats: Detailed notes, Revision notes, Summary, Glossary, Formula sheet, Comparison table, Worked examples;
  - languages: English, Tamil or Telugu.

  They are written **only from your files**, with a numbered citation after each fact; click one to open your file at that page. If your materials don't cover the topic, Nexora says so and tells you what to upload, instead of inventing notes.
- **Saved answers**: **Save to notes** on any AI Study Assistant answer keeps the answer *with its sources*. The button then becomes **Open note**. Each answer is saved once: saving it again (after a reload, or a double click) says *Already in your notes* and opens the same note.

**Working with notes:**
- **Every edit keeps the previous version.** **Versions** lists the last 30; **Restore** brings one back, and the version it replaces is kept too.
- **Organise.** Set a note's subject and topic, pin it to the top, and filter by *All / AI notes / My notes* or by subject.
- **Search by words *and* by meaning (part 2).** Searching "how do plants make food" finds your note titled
  *Photosynthesis* even though none of those words are in it. Notes found only by meaning carry a small
  **Similar meaning** label, and a line under the search box explains what search does.
- **Diagrams.** **Insert diagram** (in Write) adds a starter flowchart at the cursor; **Preview** draws it. Diagrams
  are written in Mermaid, a small text language: `flowchart`, `sequenceDiagram`, `classDiagram`, `mindmap` and more.
  A diagram with a mistake shows *This diagram could not be drawn* together with its text, so it can be fixed.
- **Export.** **Download .md** gives a Markdown file (diagrams stay as their text); **Print / PDF** uses your browser's "Save as PDF" (diagrams print as pictures).
- **Subject workspace.** The **Notes** tab lists that subject's notes and opens the Notes hub on that subject.
- **My Learning → Saved knowledge (part 2).** A card counts your notes: how many there are, how many AI made or you
  saved from answers, how many you wrote yourself, when you last changed one, and how many each subject has. Each
  subject name opens that subject's Notes tab.
- **Activity.** Writing, generating and saving notes appear in your activity, for Home and My Learning.

The shared Markdown renderer now draws **tables**, so comparison notes, topic articles and assistant answers can use them.

## How AI notes are made
```
subject / topic + format + language
  → 12R search in your materials (topic: confirmed pages first, then the subject)   — no evidence → "upload …"
  → sources packed, screened for hidden instructions, given to the AI as data
  → Groq writes in the chosen format, citing [S#] after each fact
  → citation check (invented ids removed; a note citing nothing is marked "general knowledge only")
  → Tamil / Telugu: translated paragraph by paragraph with citations kept
  → saved as an AI note (format, language, sources)
```
**Limit:** 30 AI notes a day per student, to protect the free AI allowance.

## How search by meaning works (part 2)
```
you type a search
  → notes new or changed since last time are split into passages and turned into "meaning vectors"
    (same offline model as your materials: multilingual-e5-small; free, runs on this computer)
  → a Tamil/Telugu search is also translated to English (Sarvam, free tier; remembered, so once per search text)
  → two searches run side by side:
       words:   every word you typed appears in the title or text (any order)
       meaning: match_notes() in the database finds the notes whose passages are closest in meaning
  → the two rankings are merged (12R's Reciprocal Rank Fusion): matching both comes first
  → a note found only by meaning is shown only when it is clearly related (rule below)
  → your filters (All / AI / Mine, subject) still apply
```
- **Only changed notes are re-embedded.** Each note remembers a fingerprint of what was embedded, so a search re-embeds a note only after you edit it.
- **If meaning search is unavailable** (for example, the model is still loading), search falls back to words and still works.
- **Private.** Passages and vectors are stored per student under row-level security. The search function runs with *your* permissions, so it can never see another student's notes.

**When is a note "clearly related"?** The model gives every note a score of about 0.73–0.86 for any search. Notes on one subject score close together. For "Banker's algorithm", your *Sorting algorithms* note (0.831) outscored *Deadlocks* (0.817). So a fixed cut-off fails. What marks a real match is **how far a note stands above your other notes** for the same search.

The rule: show a note found by meaning when it scores at least **0.03 above the median of your notes' scores**, *and* within **0.03 of the best match**. With fewer than 4 notes there is no useful median, so a typical unrelated score (0.78) is used instead.

**How it was tuned.**
- **First rule (fixed thresholds):** 8 searches on 5 notes from different subjects (photosynthesis, search algorithms, French Revolution, Newton's laws, agents). Every search came out right.
- **Your 5 real computer-science notes**, searched in the app:
  - *Deadlocks*, *Normalization in DBMS*, *TCP and UDP*, *Sorting algorithms*, *Binary search trees*;
  - the first rule wrongly added notes: "removing repeated data from tables" also showed *Binary search trees*; "Banker's algorithm" showed 3 extra notes;
  - it missed Tamil/Telugu searches and "1NF 2NF 3NF".
- **Re-tuned** on all 22 searches (scores measured with the real model). Then the same searches were repeated **in the app**:

| Search (typed in the app) | Shown | Right? |
|---|---|---|
| two programs waiting for each other forever | Deadlocks · *Similar meaning* | ✅ |
| removing repeated data from tables | Normalization in DBMS · *Similar meaning* | ✅ (was + an extra note) |
| reliable delivery of packets | TCP and UDP · *Similar meaning* | ✅ |
| arranging numbers in increasing order | Sorting algorithms · *Similar meaning* | ✅ |
| how does a computer find an item quickly in a sorted structure | Sorting algorithms, Binary search trees | ✅ both related |
| Banker's algorithm | Deadlocks (words) | ✅ (was + 3 extra notes) |
| 1NF 2NF 3NF | Normalization in DBMS (words) | ✅ (was missed) |
| தரவுத்தள அட்டவணை வடிவமைப்பு (Tamil: database table design) | Normalization in DBMS · *Similar meaning* | ✅ (was missed) |
| செயல்முறைகள் ஒன்றுக்கொன்று காத்திருத்தல் (Tamil: processes waiting for each other) | Deadlocks · *Similar meaning* | ✅ |
| వీడియో స్ట్రీమింగ్ ప్రోటోకాల్ (Telugu: video streaming protocol) | TCP and UDP · *Similar meaning* | ✅ |
| cricket match score | nothing | ✅ |
| photosynthesis in plants | nothing | ✅ |

**Known limits.**
- Against the first mixed-subject set, the new rule adds 2 extra notes: "cooking recipes" shows *Photosynthesis*, and "F = ma" shows *Search algorithms* after *Newton's laws*. Extras are always labelled *Similar meaning*, and the right note still comes first.
- The calibration covers 22 searches on 10 notes. It will be re-checked as students build up more notes.
- Notes that match the *words* are always shown.

**Fixed during the live test:**
- **"New note" right after saving.** Clicking it while the save was still finishing created an empty note and stayed on the old one. The editor now remembers what it just saved, and unsaved changes are asked about *before* a new note is made.
- **The "Similar meaning" label** squeezed the title to "Deadlo…". It now sits on the second line, next to the date.
- **Small screens (phone/tablet width).** The notes list ran off the right edge and hid the *AI notes / My notes* tabs. The column is now limited to the screen width; checked in the app at 604 px with no sideways scroll.

## How diagrams are kept safe
~~~
```mermaid … ``` in a note → Preview
  → the browser downloads Mermaid only now (it is not in the main app; ~650 KB, more for rarer diagram types)
  → Mermaid draws it in "strict" mode: no click actions, no links to scripts, labels as plain SVG text
  → the drawn picture is cleaned again by DOMPurify (SVG only; scripts, event handlers, embedded HTML removed)
  → shown as a picture
~~~
- **Text, not code.** Diagram text is a description; nothing in it is ever run as code.
- **Notes only.** Diagrams are drawn only in Notes. In assistant answers and topic articles, a ` ```mermaid ` block stays plain text.
- **Limit.** Diagrams over 5,000 characters are not drawn.
- **Tested live with a hostile diagram:**
  - an `<img onerror=…>` label, a `<b onmouseover=…>` label, a `javascript:` link and a `click … call` callback;
  - every one was shown as plain text or removed;
  - firing mouse-over and click events on every element ran nothing.
- **Download (approved by you, 2026-11-28):** `mermaid` 12.4.0 (exact version) added **194 MB** to `frontend/node_modules`, under your 200 MB limit (measured 305 → 499 MB). `dompurify` 3.5.0 was already installed with it and is now listed directly. Nothing from `node_modules` is committed.

## Review of 14R (parts 1 + 2), 2026-11-28
I read all of the 14R code, then probed the live app and database. Found and fixed:

| Problem | Fix |
|---|---|
| Saving the same assistant answer after a reload made a second copy | Migration `20261128130000_14r_note_from_answer`: each saved answer remembers its answer (`notes.from_message`, unique). Saving again opens the existing note. Tested live: one note, *Already in your notes* |
| A search containing `"` (e.g. `"Banker`) found nothing | Quotes, commas and brackets in a search are treated as spaces (they are PostgREST filter syntax) |
| AI notes for a whole subject searched for "AI — AI" (subject name twice) | A topic search uses "topic — subject"; a subject search uses the subject name once |
| New note while a save was finishing; "Similar meaning" squeezing titles; the notes list running off narrow screens | Fixed earlier today (see the search section) |

Checked and fine:
- RLS on `notes`, `note_versions` and `note_chunks` (your rows only; chunks only for your own notes);
- `match_notes` runs with your permissions;
- subject and topic must belong to your current course;
- versions are kept and pruned at 30;
- the AI notes daily limit (30);
- citations checked;
- nothing user-written is injected as HTML, except the cleaned diagram picture.

Known limits (not fixed):
- Search looks at your 200 most recent notes for each filter.
- Restoring a version replaces unsaved edits in the editor.
- AI-note titles stay in English when the note is in Tamil or Telugu.
- `npm audit` reports 3 moderate issues in `react-router` and `i18next`. They predate 14R; the fix is a major-version upgrade, so it is a separate task.

## Files
- **Backend:**
  - `app/notes/{repo,generate,search}.py`:
    - `search.py` (part 2): embedding notes, Tamil/Telugu → English (`in_english`), `meaning_hits`, `rank`, `related_by_meaning`;
    - `repo.list_notes`: every word must match (any order);
    - `repo.overview` (part 2);
  - `app/api/v1/notes.py`:
    - `/notes` (list, create, read, edit, delete); with `q=` it searches words and meaning (part 2);
    - `/notes/overview` (part 2);
    - `/notes/{id}/versions` and `/restore`;
    - `/notes/generate`;
    - `/notes/from-answer` (one note per answer: `existing: true` when it was saved before).
- **Frontend:**
  - `components/ui/MermaidDiagram.tsx` (new): diagrams drawn lazily in strict mode and cleaned with DOMPurify; `Markdown.tsx` draws ` ```mermaid ` only when `diagrams` is on (Notes);
  - `features/notes/{NotesPage,SubjectNotes,hooks}.tsx`; part 2 adds the "Similar meaning" label, the search hint, `useNotesOverview` and **Insert diagram**;
  - `package.json`: `mermaid` 12.4.0 and `dompurify` 3.5.0 (exact versions);
  - `features/workspace/MyLearningPage.tsx`: the **Saved knowledge** card (part 2);
  - Save to notes on assistant answers; Markdown tables;
  - `i18n/notes.ts` (en/ta/te);
  - route `/notes`; the Notes hub is enabled in the sidebar, Home quick actions and the Subject workspace.
- **Tests:**
  - backend `tests/test_notes.py` (10, of which 4 are new in part 2; the saved-answer test now also checks "saved twice = one note", and the search test checks quotes/brackets):
    - words + meaning fused; only changed notes re-embedded; filters respected; words-only fallback;
    - the clear-relation rule, with the real calibration scores;
    - a Tamil search also searched in English (translated once); all words in any order;
    - Saved knowledge counts;
  - test helper `tests/authkit.py`: the fake database now understands `or=(… ilike …)` and `and=(or(…),…)` word searches;
  - frontend:
    - `src/tests/notes.test.tsx` (7; new: search marks notes found by meaning; New note after saving does not ask, and Cancel makes no note; Insert diagram);
    - `src/tests/diagram.test.tsx` (4, new): a hostile drawing is cleaned (no script, handlers, `javascript:` or embedded HTML); a broken diagram shows its text; over-long diagrams are not drawn; outside Notes a mermaid block stays plain code;
    - `src/tests/workspace.test.tsx` (My Learning shows Saved knowledge);
    - the assistant save-to-notes test and the Markdown table test;
  - hub-readiness tests repointed to Practice (15R), the next unbuilt hub.

## Database (applied to nexora-dev)
| Migration | What |
|---|---|
| `20261128110000_14r_notes` | `notes` (workspace, subject, topic, title, Markdown body, kind, format, language, sources, pinned) and `note_versions`; owner-only RLS with ownership checks; indexes; `updated_at` trigger |
| `20261128120000_14r_note_search` | `notes.embedded` (what was embedded: space + fingerprint); `note_chunks` (note passages + vectors, owner-only RLS, insert only into your own notes); `match_notes(query, space, workspace, k)`, which runs with the caller's permissions and ranks notes by meaning |
| `20261128130000_14r_note_from_answer` | `notes.from_message` (the assistant answer a saved note came from; cleared if the chat is deleted) with a unique index, so each answer is saved once |

Advisors: only the known leaked-password warning (replaced by the free in-app check, SEC-12).

**Live database check.** Run as your account inside a transaction that was then rolled back, so nothing was kept (afterwards: notes 0, note_chunks 0). `match_notes` returned *Photosynthesis* 0.874 and *Newton's laws* 0.795 for "how do plants make food", exactly the scores computed locally.

## Checks
- **Backend:** pytest **337 passed**; ruff clean, `ml/` included.
- **Frontend:**
  - vitest **93 passed**; typecheck, lint and build pass (Mermaid in its own files, loaded only for diagrams);
  - Playwright end-to-end **6 passed** (desktop and mobile).
- **Advisors after the last migration:**
  - security: only the known leaked-password warning;
  - performance: only "unused index" notes, expected on a development database with little data.
- **Live in the app (signed in as you, 2026-11-28):**
  - 5 notes written through the editor (Ctrl+S);
  - 12 searches (table above), including Tamil and Telugu;
  - My Learning → Saved knowledge showed *5 notes · 0 made by AI or saved from answers · 5 written by you · Not in a subject: 5*;
  - a deadlock diagram added to the *Deadlocks* note and drawn in Preview;
  - the hostile-diagram test (nothing ran; not saved);
  - one assistant answer saved twice → one note, *Already in your notes*. That saved answer, "What is the Turing test approach?", stays in your notes.

## What to try
1. Search your notes in your own words, in English, Tamil or Telugu. Notes found by meaning carry **Similar meaning**.
2. Search a word from a note (for example **chlorophyll** or **AVL**). It is found with no label, because the words match.
3. Edit a note, then search for the new wording.
4. Give notes a subject, then open **My Learning**. **Saved knowledge** counts them per subject; a subject name opens its Notes tab.
5. Open *Deadlocks* → **Preview** to see its diagram. In another note, click **Write → Insert diagram**, change the labels, then **Preview**.
6. In the AI Study Assistant, click **Save to notes** on an answer you already saved: it opens the same note.

## Still to come
- **"Turn into revision cards"** with Revision (16R).
- **AI notes with diagrams** (the writer suggesting a diagram) could come with Visual Learning (18R). Today diagrams are written by you.
