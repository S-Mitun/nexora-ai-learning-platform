# 07R — Subjects, Curriculum & Syllabus Intelligence (part 1)

## What this stage is (plain words)
Your syllabus is now **structured data**, not a PDF lying somewhere:
regulation → subject (course code) → syllabus version → units → topics → subtopics, plus course outcomes.
This is the backbone the specification puts at the centre of Nexora. Materials (08R) will be mapped to these
topics, AI answers (12R–13R) will be filtered by them, and Progress (21R) will measure against them.

Two hubs were built:
- **Curriculum & Syllabus** — owns the syllabus: curriculum profile (board, programme, semester, regulation),
  syllabus import, structure of every subject, totals, and the coming mapping/coverage section.
- **Subjects** — one workspace per subject: overview (code, credits, description), syllabus tree with your
  topic progress, course outcomes, versions, and tabs reserved for the subject-scoped views of later hubs.

## Pipeline — syllabus import
```
PDF / DOCX / TXT / pasted text
  └─ verify by bytes (magic numbers), ≤10 MB, PDF text layer required (scans → OCR in 09R)
     └─ extract text (pypdf / python-docx)
        └─ deterministic parser
             • splits a multi-course document at course headers (CS3492 DATABASE MANAGEMENT SYSTEMS  L T P C)
             • units: UNIT I / Unit 2 / MODULE 3, hours ("… 9", "6 hours"), title on the same or next line
             • topics: split on " – ", ";", sentence ends, commas outside parentheses; "Topic: a, b" → subtopics
             • course outcomes (CO1…, multi-line), regulation (R2021 / "Regulations 2021")
             • ignores objectives, textbooks, references, TOTAL: 45 PERIODS …
             • warnings instead of guesses (no units, non-sequential units, no code, empty unit)
        └─ (only if NO unit markers exist) optional AI structuring with the configured LLM, labelled "review carefully"
     └─ course ↔ subject matching
             same course code → matched · name similarity ≥ 0.75 → matched · 0.45–0.75 → needs confirmation
             · < 0.45 → unmatched · different regulation from your workspace → always needs confirmation
  └─ REVIEW screen (nothing saved yet): choose/confirm subject per course, edit units/topics/outcomes,
     duplicates and unconfirmed matches block saving
  └─ save_syllabus_version RPC → new immutable version (old versions kept, any can be made current)
     → learning event "syllabus.imported" → context vocabulary refreshed (relevance guard input)
```

## Built
| Layer | Items |
|---|---|
| DB `20261116142323_07r_curriculum` | `academic_contexts.regulation`; `subjects.description/credits`; `syllabus_versions` (one active per subject, immutable for users), `syllabus_units`, `syllabus_topics` (topic → subtopic), `course_outcomes`, `topic_progress`, `context_profiles` (vocabulary); RLS with ownership chains; RPCs `save_syllabus_version` (atomic, logs event), `activate_syllabus_version`, `curriculum_overview` — all SECURITY INVOKER |
| Backend | `app/curriculum/parser.py`, `extract.py`, `matching.py`; `services/curriculum.py` (tree, vocabulary, AI fallback); `GET/POST/PATCH /subjects`, archive/restore, `GET /subjects/{id}` (+`?version_id=`), `POST /subjects/{id}/syllabus`, `POST /syllabus/versions/{id}/activate`, `PUT /syllabus/topics/{id}/progress`, `GET /curriculum/overview`, `POST /curriculum/parse`; context `regulation` editable; `/workspace/home` now includes curriculum coverage |
| Frontend | Subjects hub, Subject workspace (Overview · Syllabus · 7 scoped tabs with honest stage notes), syllabus tree with click-to-cycle topic status (optimistic), syllabus editor, Curriculum hub with import → review → confirm → save; Home's next step and My Learning's curriculum overview now use real syllabus data; new events (subject/syllabus/topic) in timelines; en complete, ta/te headings & actions |

## Verification (actually executed)
| Check | Result |
|---|---|
| backend pytest | **90 passed** (+31): parser on a two-course Anna-University-format fixture (codes, titles, hours, regulation, subtopics, multi-line COs, next-line unit titles, textbooks excluded), Module-style syllabi, abbreviation safety, warnings; real PDF (built in-test) and DOCX extraction; bad/zip/scanned files rejected; matching (code, name, abbreviations, wrong regulation, no double assignment); API: parse preview saves nothing, DOCX upload, AI fallback only without units, save → version + context vocabulary, empty syllabus rejected, progress only on current version + event, auth required |
| ruff | clean |
| frontend vitest | **26 passed** (+4): Subjects coverage display, workspace tree + optimistic topic status + PUT payload + honest scoped tab, import review requires confirmation for uncertain/wrong-regulation matches then saves each course to its subject, duplicate-subject assignment blocked |
| Playwright (Edge, desktop + mobile) / typecheck / lint / build | 6/6 · pass · pass · OK (Subjects 5 kB, Curriculum 14 kB lazy chunks) |
| DB functions (rolled-back transaction, your identity) | save v1 → save v2 (v2 active, both kept) → re-activate v1; overview: 2 units / 4 topics / 1 CO / 1 completed; course code adopted; 2 events; other user sees 0 versions/topics |
| Live (your account) | parse preview of a pasted DBMS + Algorithms syllabus → DBMS **matched** to your *Database Management Systems* (score 1.0), Algorithms **unmatched** (you have no such subject); Curriculum hub shows Anna University · B.E./B.Tech · IT · Semester 3 · 0/5 with syllabus; Home next step: "Import the syllabus for Data Structures" |
| Advisors | security: only the existing leaked-password warning |

Nothing was saved into your account during verification.

## Your actions
1. **Import your real syllabus.** In Curriculum & Syllabus, upload the Anna University R2021 IT syllabus PDF (or
   paste the semester's section), check each detected course against its subject, and save. Then set the
   regulation (e.g. `R2021`) in the curriculum profile.
2. **Optional — Groq key.** It is only used when a syllabus has no UNIT/MODULE markers, as an AI fallback. Create a key at
   console.groq.com and paste it into `backend/.env` as `GROQ_API_KEY=`.

## Known limitations / next
- Material ↔ topic mapping, coverage by resources and "Unmapped / needs review" arrive with the Materials Hub
  (08R) and mapping jobs (09R–10R). This stage provides the verified topic targets they map to.
- Scanned syllabus PDFs need OCR (09R).
- Topic progress is self-reported for now. Evidence from practice and revision is added in 15R/16R/21R.


## 07R fix (2026-11-16) — whole-syllabus reading
**Problem reported:** "AIA SYLLABUS.pdf" showed "No units were detected" although units, outcomes, labs and resources are visible.
**Cause:** pages 1–3 had no text layer (iLovePDF had turned every letter into drawn shapes), so only page 4 (a different course, 25IT301) was read.
The parser also did not know 2025-style course codes (`25ADC01`), units without the word "UNIT", or lab, book and web-resource sections.
**Fix:**
- Every PDF page is now checked. Pages without text are read with local OCR (pypdfium2 + RapidOCR, installed with your approval) and are always listed: "Page 1: read by OCR — check".
- The parser now handles code-only headers, `SDG NO.` prefixes, `L T P C` / `3/0/2/4` credits, units without "UNIT", unit numbers that repeat or are out of order, run-on topic lists, and signature/stamp noise.
- New data is captured: objectives, AI tools per unit, lab experiments, theory and lab hours, CO levels (shown as *Understand / Apply / Analyse*), textbooks, reference books and web resources.
- **DB** `20261116170512_07r_syllabus_details`:
  - new columns: version credits and hours, `syllabus_units.tools`, `course_outcomes.level`;
  - new table `syllabus_items` (RLS, insert/select only);
  - `save_syllabus_version` RPC updated.
**Verified:**
- Backend: pytest 124 passed (+16), ruff clean.
- Frontend: vitest 32 passed (+1), typecheck, lint and build pass.
- Live RPC test in a rolled-back transaction: owner sees 2 items, other user 0; an unsafe `javascript:` link was dropped.
- Advisors: no new findings.
- Live UI with your PDF: 2 courses found. 25ADC01 has 5 units, 33 topics, 5 COs with levels, 10 labs, 13 books/links, 3 credits; 25IT301 has 5 units, 24 topics, 4 credits. Nothing was saved.
**Check during review (OCR misreads):** "F Regression…" (lab 7), `developers.qoogle.com`, `www.kaqgle.com`, "lan Goodfellow", "SWl-Prolog".
