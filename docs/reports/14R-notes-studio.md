# 14R — Notes studio (part 1 of 2)

> **Status: in progress.** Part 1 is built, tested and pushed. Part 2, listed at the end, is still to come.

## What it is (in plain words)
**Notes** in the sidebar holds the knowledge **you created or saved**. *Materials* are your original files; *notes* are what you made from them.

**Kinds of note:**
- **Your own notes**: write in Markdown (headings, lists, **bold**, maths like `$a^2+b^2$`, tables) and switch between **Write** and **Preview**. Save with the button or **Ctrl+S**; unsaved changes are flagged before you leave.
- **Quick note**: one click makes a dated note and opens it.
- **AI notes from your materials**: choose a subject (and a topic, if you like), a **format** and a **language**:
  - formats: Detailed notes, Revision notes, Summary, Glossary, Formula sheet, Comparison table, Worked examples;
  - languages: English, Tamil or Telugu.

  They are written **only from your files**, with a numbered citation after each fact; click one to open your file at that page. If your materials don't cover the topic, Nexora says so and tells you what to upload, instead of inventing notes.
- **Saved answers**: **Save to notes** on any AI Study Assistant answer keeps the answer *with its sources*. The button then becomes **Open note**.

**Working with notes:**
- **Every edit keeps the previous version.** **Versions** lists the last 30; **Restore** brings one back, and the version it replaces is kept too.
- **Organise.** Set a note's subject and topic, pin it to the top, filter by *All / AI notes / My notes* or by subject, and search titles and text.
- **Export.** **Download .md** gives a Markdown file; **Print / PDF** uses your browser's "Save as PDF".
- **Subject workspace.** The **Notes** tab lists that subject's notes and opens the Notes hub on that subject.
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

## Files
- **Backend:**
  - `app/notes/{repo,generate}.py`;
  - `app/api/v1/notes.py`:
    - `/notes` (list, create, read, edit, delete);
    - `/notes/{id}/versions` and `/restore`;
    - `/notes/generate`;
    - `/notes/from-answer`.
- **Frontend:**
  - `features/notes/{NotesPage,SubjectNotes,hooks}.tsx`;
  - Save to notes on assistant answers;
  - Markdown tables;
  - `i18n/notes.ts` (en/ta/te);
  - route `/notes`; the Notes hub is now enabled in the sidebar, Home quick actions and the Subject workspace.
- **Tests:**
  - backend `tests/test_notes.py` (6);
  - frontend `src/tests/notes.test.tsx` (4), the assistant save-to-notes test and the Markdown table test;
  - hub-readiness tests repointed to Practice (15R), the next unbuilt hub.

## Database (applied to nexora-dev)
| Migration | What |
|---|---|
| `20261128110000_14r_notes` | `notes` (workspace, subject, topic, title, Markdown body, kind, format, language, sources, pinned) and `note_versions`; owner-only RLS with ownership checks; indexes; `updated_at` trigger |

Advisors: only the known leaked-password warning (replaced by the free in-app check, SEC-12).

## Checks
- Backend: pytest **333 passed**; ruff clean.
- Frontend: vitest **86 passed**; typecheck, lint and build pass.
- **Not checked live in the browser yet.** The app's backend on port 8000 was started from the original session before these changes; it needs a restart to serve `/notes`.

## Part 2 (still to come)
- **Search by meaning across notes.** Notes are embedded like materials (11R), so "how do agents decide" finds a note titled "Rational agents". Today's search matches words in the title and text.
- **Diagrams in notes.** Sanitised Mermaid, rendered and never executed.
- **My Learning → "Saved knowledge"**: notes per subject.
- **"Turn into revision cards"** arrives with Revision (16R).
