# Plan 1 of 6: Foundation (hubs stay put, syllabus-first menu, two sections, any syllabus file, school catalogue)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every hub keeps its own subject and page, the menu starts with the syllabus, every hub has Section 1 "From your
syllabus" and Section 2 "Doubts from your notes" fed from separate sources, a syllabus can be uploaded in any common file
type, and classes 1 to 6 of CBSE and Tamil Nadu come with their official syllabus.

**Architecture:** Frontend: one hook per hub for the subject (`useHubSubject`), one frame for every hub (`HubFrame`:
header, own subject picker, two section tabs, "upload the syllabus first"). Backend: the shared source finder gets a
`section` switch; the existing `grounding` label on saved content becomes the section marker (`material` = Section 2,
`general` and new `official` = Section 1). School syllabi live in a shared read-only table and are copied into a
student's syllabus when the class is picked.

**Tech Stack:** React 18 + TS + react-query + Vitest/Testing Library + Playwright (Edge); FastAPI + Pydantic + pytest;
Supabase Postgres (migrations, RLS); python-pptx, Pillow, pypdfium2 and the existing OCR chain (all installed).

**Spec:** `docs/superpowers/specs/2026-12-15-syllabus-first-design.md` (approved 2026-12-15). This plan covers spec
§3, §4, §5 (structure and sources), §7 "School syllabi" and the source rules of §7 "Shared content". Plans 2 to 6 follow:
2 simulations (§6), 3 tutor doubts (§9), 4 kids' interface and content shared by everyone on an official syllabus (§7),
5 finishing parked work and keeping old answers across syllabus versions (§8), 6 suite and accuracy (§10).

## Global Constraints

- Plain short text in en, ta and te; no em or en dashes in any UI string, backend message, SQL text or report (CLAUDE.md).
- Free services only; no new package without asking (python-pptx, Pillow, pypdfium2, Playwright, rapidocr are installed).
- Every database change: `supabase/migrations/<timestamp>_<name>.sql`, applied to nexora-dev, then advisors and
  `supabase/tests/isolation_check.sql` with 0 leaks. Destructive SQL only as exact SQL given to the owner.
- Nothing is deleted from student data; old content is relabelled, not removed.
- Section 1 never reads the student's files; Section 2 never reads open or official sources.
- No hub navigates or changes subject without the student's click; no `storage` event listeners for hub state.
- Frontend tests: `npx vitest run --minWorkers=1 --maxWorkers=2` (more workers overload this laptop).
- Commit per task, named paths only, footer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, push after each
  task and compare the remote hash.

## Review Focus

1. A student with two tabs open on different hubs: changing the subject in one must not change the other on reload or
   focus (Task 1 test `other tabs never change this page`).
2. A subject with no syllabus opened in any Section 1 view: one clear card with the upload button, never an empty list
   or an error (Task 3 test `section 1 without a syllabus asks for it`).
3. A syllabus photo that is sideways, blurred or of the wrong document: an honest message, no half-read syllabus saved
   silently (Task 6 test `an unreadable photo is refused with the reason`).
4. Old practice answers made from a student's files: still listed, no longer moving the Gap Map, never deleted (Task 5
   test `section 2 answers do not move the map`).
5. A school student whose class has no official syllabus loaded (for example a subject NCERT has no book for): the
   student is told and can upload one; no empty subject is created silently (Task 7 test `class without an official
   syllabus says so`).

---

### Task 1: Each hub keeps its own subject

**Files:**
- Create: `frontend/src/features/subjects/hubSubject.ts`
- Delete: `frontend/src/features/subjects/focus.ts`
- Modify (every user of `useFocusSubject` or `useCurrentSubjectId`): `features/gaps/GapMapPage.tsx`,
  `features/workspace/HomePage.tsx`, `features/pathways/{NextSteps,ExamPlanner,OrderTab}.tsx`,
  `features/maps/{MapsTab,TopicLinksTab}.tsx`, `features/subjects/SubjectWorkspacePage.tsx` (remove the effect at
  lines 241-245), `features/curriculum/{CurriculumMapping,SyllabusImport}.tsx`, `features/materials/FilesLibrary.tsx`,
  `features/practice/NewTest.tsx`, `features/practice/coach/CoachTab.tsx`, `features/revision/RevisionParts.tsx`,
  `features/notes/NotesPage.tsx`; remove `useCurrentSubjectId` from `features/workspace/hooks.ts`.
- Test: `frontend/src/tests/hubSubject.test.tsx`

**Interfaces:**
- Produces: `export type HubKey = 'home' | 'syllabus' | 'files' | 'gaps' | 'labs' | 'practice' | 'tutor' | 'revision' |
  'articles' | 'pathways' | 'progress' | 'coach' | 'maps';`
  `export function useHubSubject(hub: HubKey): [subjectId: string, choose: (id: string) => void]`
  Order of choice: `?subject=` in the address, then `localStorage['nexora.hub.<contextId>.<hub>']` if that subject still
  exists, then the first subject with a syllabus, then the first subject, else `''`. `choose` writes the address
  (`replace: true`) and that hub's key only. No `storage` listener.

- [ ] **Step 1: Write the failing tests** in `hubSubject.test.tsx` (render two hub pages with a fake `/subjects` reply of
  subjects `s1` (syllabus) and `s2` (syllabus)):
  - `a subject chosen in Labs does not change Practice`: choose `s2` with `useHubSubject('labs')`; a fresh
    `useHubSubject('practice')` returns `s1`.
  - `other tabs never change this page`: write `nexora.hub.ctx.labs = s2` to localStorage and dispatch
    `new StorageEvent('storage', { key: 'nexora.hub.ctx.labs' })`; the mounted Labs hook still returns `s1`.
  - `the address wins`: mounted at `/labs?subject=s2` with `s1` remembered returns `s2`.
  - `opening a subject workspace changes no hub`: render `SubjectWorkspacePage` for `s2`, then
    `useHubSubject('gaps')` returns `s1` and localStorage has no key ending in `.gaps`.
  - `first visit takes the first subject with a syllabus`: subjects `[s0 no syllabus, s1 syllabus]` returns `s1`.
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/tests/hubSubject.test.tsx`; expected FAIL
  (module not found).
- [ ] **Step 3: Implement** `hubSubject.ts` with `useSearchParams` and `useSubjects()`; replace every listed user. Pages
  that showed the "latest activity" subject now call `useHubSubject(<their hub>)`.
- [ ] **Step 4: Run** the new tests and the existing suites of the touched hubs (`gaps`, `pathways`, `maps`, `practice`,
  `revision`, `notes`, `coach`, `subjects`, `curriculum`, `materials`, `home`): all PASS. Then
  `rg -n "useFocusSubject|useCurrentSubjectId|focusSubject" frontend/src` prints nothing.
- [ ] **Step 5: Commit** `fix(hubs): each hub keeps its own subject; no page follows another hub or tab`.

### Task 2: Menu in the order a student works

**Files:**
- Modify: `frontend/src/app/shell/nav.ts`, `frontend/src/app/shell/Sidebar.tsx`, `frontend/src/App.tsx` (route `/files`
  renders the Files library page; `/materials` redirects to `/files`), `frontend/src/i18n/resources.ts` (nav labels en,
  ta, te)
- Create: `frontend/src/app/shell/setup.ts`
- Test: `frontend/src/tests/nav.test.tsx` (replace the existing nav expectations)

**Interfaces:**
- Produces: `NAV` as three groups: `group_start` = `syllabus` (`/subjects`), `files` (`/files`); `group_learn` (label
  "Learn from the syllabus") = `gaps`, `labs`, `practice`, `tutor` (`/assistant`), `revision`, `articles` (`/notes`),
  `pathways`, `progress`; `group_end` = `settings`. The `more` flag and the fold button are removed.
- Produces: `export function useSetupSteps(): { syllabus: boolean; files: boolean }` (syllabus: at least one subject of
  the active context has an active syllabus version; files: at least one material).
- Labels (en): My syllabus, My notes, Gap Map, Labs, Practice, AI Tutor, Revision, Articles, Pathways, Progress,
  Settings. Tamil and Telugu: translate these words, keep "Gap Map" and "AI" as they are.

- [ ] **Step 1: Failing tests:** `menu lists the steps in order` (link names in DOM order equal the list above);
  `there is no More button`; `a tick shows a finished step` (with one subject having a syllabus, "My syllabus" has an
  element with the accessible name "Done"; "My notes" has none when there are no files).
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/tests/nav.test.tsx`; FAIL.
- [ ] **Step 3: Implement** the new `NAV`, the sidebar without the fold, the tick (`Check` icon, `aria-label` "Done"),
  `setup.ts`, the `/files` route and the labels in three languages.
- [ ] **Step 4: Run** the nav tests, `src/tests/i18n*.test.ts` (key and dash check), `npm run typecheck`, `npm run lint`:
  all PASS.
- [ ] **Step 5: Commit** `feat(nav): syllabus first, then notes, then the hubs; no More folder`.

### Task 3: One frame for every hub, with the two sections

**Files:**
- Create: `frontend/src/app/shell/HubFrame.tsx`, `frontend/src/i18n/sections.ts` (en, ta, te)
- Test: `frontend/src/tests/hubFrame.test.tsx`

**Interfaces:**
- Consumes: `useHubSubject` (Task 1), `useSetupSteps` (Task 2).
- Produces:
  ```ts
  export type Section = 1 | 2;
  export function HubFrame(props: {
    hub: HubKey; title: string; line: string;
    section1: (subjectId: string) => ReactNode;
    section2: (subjectId: string) => ReactNode;
    needsSyllabus?: boolean; // default true: Section 1 shows NeedsSyllabus when the subject has none
  }): JSX.Element;
  ```
  The section comes from `?section=1|2` (default 1, written with `replace: true`). Tab names (en): "From your syllabus",
  "Doubts from your notes". `NeedsSyllabus`: "Upload the syllabus of <subject> first" and a button to
  `/subjects?subject=<id>&tab=syllabus`. Section 2 with no files: "Add teacher notes or your own files to ask doubts here"
  and a button to `/files`.

- [ ] **Step 1: Failing tests:** `section 1 without a syllabus asks for it` (no section-1 content rendered, button
  present); `section tab lives in the address` (click tab 2 → URL has `section=2`; reload keeps it);
  `section 2 without files says how to add them`; `the subject picker changes only this hub` (uses Task 1 keys).
- [ ] **Step 2: Run** `npx vitest run --minWorkers=1 --maxWorkers=2 src/tests/hubFrame.test.tsx`; FAIL.
- [ ] **Step 3: Implement** `HubFrame.tsx` and the strings.
- [ ] **Step 4: Run** the tests; PASS.
- [ ] **Step 5: Commit** `feat(shell): one hub frame with its own subject and the two sections`.

### Task 4: Separate sources for the two sections (backend)

**Files:**
- Create: `supabase/migrations/20261215120000_sections.sql`
- Modify: `backend/app/practice/generate.py` (`gather_sources`), `backend/app/knowledge/service.py` (`gather_sources`:
  Section 1, so the material passages are no longer read), `backend/app/api/v1/labs.py:303`, `backend/app/maps/service.py:56,117`,
  `backend/app/api/v1/maps.py:218`, `backend/app/coach/write.py:159`, `backend/app/revision/cards.py:243`,
  `backend/app/vectors/open_corpus.py` (`SOURCES` gains `ncert`, `tn_scert`; `store` accepts `book`)
- Test: `backend/tests/test_sections_sources.py`

**Interfaces:**
- Produces: `async def gather_sources(db, *, about: str, level: str, topic_id: str | None, subject_id: str | None,
  groq: Any, section: Literal[1, 2]) -> dict[str, Any]` returning `{sources, hits, grounding, level_match}` where
  `grounding` is `material` (section 2), `official` (section 1 with at least one `ncert`/`tn_scert` passage) or
  `general` (section 1, open references only). Section 1 order: official book passages of the topic (Task 8 mapping),
  then `topic_open_passages`, then `wiki.wiki_sources`. Section 2: the student's chunks only; `NotEnoughMaterial` when
  there are none. `section` is keyword-only and required, so a missed caller fails at once.
- Migration `20261215120000_sections.sql`: add `official` to the grounding checks of `practice_questions`, `topic_labs`,
  `revision_cards` (16R table), `concept_maps`, `coach_tasks`; `open_chunks.source` gains `ncert`, `tn_scert`; new
  nullable `open_chunks.book jsonb` (`{board, class, subject, chapter, page}`); `syllabus_versions.source` gains
  `official`. Additive only.

- [ ] **Step 1: Failing tests** (fake `retrieve`, `wiki`, `knowledge_repo` with call recorders):
  `section 1 never reads the student's files` (the material retriever is not called; grounding is `general`);
  `section 1 prefers the official book` (with one `ncert` passage the grounding is `official` and it is first);
  `section 2 never reads open sources` (wiki not called; grounding `material`);
  `section 2 with no files raises NotEnoughMaterial`;
  `every caller passes a section` (import each caller module and call through with fakes: no `TypeError`).
- [ ] **Step 2: Run** `cd backend && .venv/Scripts/python.exe -m pytest -q tests/test_sections_sources.py`; FAIL.
- [ ] **Step 3: Implement** the switch and update every caller: labs design, maps, articles = section 1; practice,
  revision, coach = the section of the request (Task 5); notes generation stays section 2.
- [ ] **Step 4: Run** the new tests and `pytest -q` (whole backend) and `ruff check . ../ml`: all PASS. Apply the
  migration to nexora-dev, run advisors and the isolation check (0 leaks).
- [ ] **Step 5: Commit** `feat(sources): section 1 from syllabus, official books and open references; section 2 from the
  student's files only`.

### Task 5: The section travels with the work, and the map counts Section 1

**Files:**
- Create: `supabase/migrations/20261215121000_section_columns.sql`
- Modify: `backend/app/api/v1/practice.py` (sets and overview take `section`), `backend/app/api/v1/revision.py`,
  `backend/app/api/v1/coach.py`, `backend/app/assistant/service.py` and `backend/app/api/v1/assistant.py` (modes),
  `backend/app/mastery/evidence.py` (Section 1 only; it already feeds mastery, Progress, Pathways and the Gap Map)
- Test: `backend/tests/test_sections_work.py`

**Interfaces:**
- Migration: `practice_sets.section smallint not null default 1 check (section in (1, 2))`, backfilled to 2 where any
  question of the set has grounding `material`; same column on `revision_cards` (backfill from grounding `material` or
  `note`) and `coach_tasks` (backfill from `material`/`mixed`); `chat_sessions.mode` gains `syllabus` and `notes`
  (existing `grounded` rows are read as `notes`, `learning` as `syllabus`; no rows rewritten).
- API: `POST /practice/sets` body `section: 1 | 2` (required); `GET /practice/overview?section=`; revision generate and
  coach task bodies take `section`; tutor sessions take `mode: 'syllabus' | 'notes'`. Section 1 tutor answers come from
  official and open sources with links; Section 2 answers from the student's files with the page, "not in your notes"
  otherwise.
- `evidence.py`: answers to questions with grounding `material` are left out of mastery, the Gap Map, Progress and
  Pathways; lab answers count as before.

- [ ] **Step 1: Failing tests:** `section 2 answers do not move the map` (a wrong answer on a `material` question leaves
  the Gap Map reason unchanged; the same on a `general` question changes it); `a set keeps its section`;
  `old sets are marked by what they were made from` (migration backfill rule as a pure function test);
  `tutor syllabus mode never searches the files`; `tutor notes mode never searches open sources`.
- [ ] **Step 2: Run** `pytest -q tests/test_sections_work.py`; FAIL.
- [ ] **Step 3: Implement** the columns, the API fields and the evidence filter.
- [ ] **Step 4: Run** the new tests, the whole backend suite, ruff; apply the migration, advisors, isolation check.
  Then read the live Gap Map of the vkarjhun test account: Subnetting still shows its lab answers.
- [ ] **Step 5: Commit** `feat(sections): practice, revision, coach and tutor know their section; the map counts section 1`.

### Task 6: Every hub shows both sections

**Files:** for each hub, wrap the page in `HubFrame` (Task 3) and place today's parts:
- `features/gaps/GapMapPage.tsx`: Section 1 = today's map; Section 2 = topics with the files that cover them and an
  "Ask a doubt" button (opens the tutor in `notes` mode on that topic).
- `features/labs/LabsPage.tsx`: Section 1 = labs of the subject's topics (today's list); Section 2 = "Ask the tutor about
  a lab, using your notes".
- `features/practice/PracticePage.tsx`, `NewTest.tsx`: the new-test form sends `section`; Section 2 lists file-based
  tests and makes a quiz from one chosen file.
- `features/assistant/AssistantPage.tsx`: the two sections are the two modes.
- `features/revision/*`: cards by section.
- `features/notes/NotesPage.tsx` (Articles): Section 1 = topic articles; Section 2 = the student's own notes.
- `features/pathways/*`, `features/progress/ProgressPage.tsx`, `features/workspace/HomePage.tsx`: Section 1 as today;
  Section 2 as in spec §5.2.
- Test: one test per hub in its existing test file: `shows both sections and starts on section 1`, plus the specific
  check named in spec §5.2 for Section 2.

- [ ] **Step 1: Failing tests** for all hubs above (they fail on the missing section tabs).
- [ ] **Step 2: Run** the touched test files; FAIL.
- [ ] **Step 3: Implement** hub by hub; one commit per two or three hubs.
- [ ] **Step 4: Run** the whole frontend suite (2 workers), typecheck, lint, build: PASS.
- [ ] **Step 5: Commit and push.**

### Task 7: School catalogue for classes 1 to 6 (CBSE and Tamil Nadu)

**Files:**
- Create: `ml/school_catalog/ncert_toc.py` (book zip to chapters), `ml/school_catalog/tn_scert.py` (syllabus tables to
  units and topics per class), `ml/school_catalog/build.py` (writes `NexoraData/datasets/school_sources/official_syllabi.json`
  and a load SQL), `supabase/migrations/20261215122000_school_catalog.sql`, `backend/app/academics/official.py`
- Modify: onboarding context creation (`backend/app/api/v1/academics.py`: copy the official syllabus into each picked
  subject), `frontend/src/features/academics/OnboardingPage.tsx` (classes 1 to 5 selectable; "official syllabus included"
  note per subject)
- Test: `ml/school_catalog/test_school_catalog.py` (skips when the data folder is missing), `backend/tests/test_official.py`

**Interfaces:**
- Migration: programme `SCHOOL_PRIMARY` "Classes 1-5" (class, 1 to 5); catalog sources `ncert_2026` and `tn_scert_2025`
  (note: "draft, Tamil Nadu State Education Policy 2025"); catalog subjects per class and board; new table
  `official_syllabi (catalog_subject_id uuid, class smallint, payload jsonb, source_id text)`: read for authenticated,
  written only with the server key.
- `ncert_toc.read_book(zip_path) -> list[Chapter(number: int, title: str, pdf_name: str, pages: int)]`: chapter titles
  from the first page of each chapter PDF; the book's prelims PDF lists the same titles, and a mismatch fails the build.
- `tn_scert.read(pdf_path) -> dict[int, list[Unit]]`: per class, the competency codes (`C-1.9` style) as units with their
  bullet points as topics, read column by column from page coordinates.
- `official.copy_into(db, subject_id, catalog_subject_id, class_no) -> str | None` saves a syllabus version with
  `source='official'` and returns its id (`None` when the class has no official syllabus). Each copied topic gets
  `syllabus_topics.official_key text` (for example `ncert:aejm1:3`, `tn:maths:1:C-1.9`), added by the same migration, so
  Plan 4 can share content between students on the same official topic.

- [ ] **Step 1: Failing tests:**
  `ncert class 1 maths has the chapters of its contents page` (Joyful Mathematics class 1: the chapter count read from
  its prelims equals the chapters found, and both equal the count the NCERT page lists for `aejm1`);
  `every one of the 17 books reads without a mismatch`;
  `tn primary maths class 1 has competencies C-1.1 to the last C-1 code in the document`, with the expected list written
  by hand from the PDF before the reader is run (recorded in the test with page numbers);
  `class without an official syllabus says so` (copy_into returns `None` and onboarding reports it).
- [ ] **Step 2: Run** `.venv/Scripts/python.exe -m pytest -q ml/school_catalog backend/tests/test_official.py`; FAIL.
- [ ] **Step 3: Implement** the readers, the build script, the migration and `copy_into`; load the payloads with the
  server key; onboarding copies the syllabus.
- [ ] **Step 4: Run** the tests, the whole backend suite, the onboarding tests; apply the migration, advisors, isolation
  check. Hand check: open one class 3 subject of each board in the app and compare with its document.
- [ ] **Step 5: Commit** `feat(catalog): classes 1 to 6 for CBSE and Tamil Nadu with their official syllabus`.

### Task 8: Official books as Section 1 sources

**Files:**
- Create: `ml/school_catalog/load_books.py`
- Modify: `backend/app/practice/generate.py` (official passages step of Task 4 reads them by chapter),
  `backend/app/academics/official.py` (topic to chapter map)
- Test: `ml/school_catalog/test_load_books.py`, `backend/tests/test_sections_sources.py` (extend)

**Interfaces:**
- `load_books.py`: for each of the 17 NCERT books, chapter PDFs to passages of about 1,200 characters with
  `book={board:'cbse', class, subject, chapter, page}`, stored through `open_corpus.store(passages, language='en')`
  (source `ncert`, licence "NCERT, all rights reserved; quoted for study", url
  `https://ncert.nic.in/textbook.php?<code>=0-<n>`). Pages without a text layer are skipped and counted.
- Topic to chapter: an official NCERT topic is its chapter, so its passages are exact; a Tamil Nadu topic is matched to
  NCERT chapters of the same class band by embedding similarity above a threshold tuned on 20 hand-matched pairs, else to
  open references only.

- [ ] **Step 1: Failing tests:** `every chapter of Curiosity class 6 is stored with its page`; `the same book loaded
  twice adds nothing`; `a class 3 NCERT topic gets only its own chapter's passages`.
- [ ] **Step 2: Run**; FAIL.
- [ ] **Step 3: Implement** and load all 17 books into nexora-dev (server key).
- [ ] **Step 4: Run** the tests and the whole backend suite; report how many pages had no text layer.
- [ ] **Step 5: Commit** `feat(sources): NCERT books for classes 1 to 6 as section 1 sources, quoted with page`.

### Task 9: A syllabus from any common file

**Files:**
- Modify: `backend/app/curriculum/extract.py` (`sniff`, new `_pptx`, `_image`), `backend/app/api/v1/curriculum.py`
  (`parse` takes `files: list[UploadFile]`, up to 10, read in order and joined), `frontend/src/features/curriculum/SyllabusImport.tsx`
  (`accept` gains `.pptx,.png,.jpg,.jpeg,.webp`, `multiple`; photos are listed with their order before reading)
- Create: `backend/tests/fixtures/make_syllabus_files.py` (writes the CS3591 syllabus text as DOCX, PPTX, PDF and a
  rendered PNG, deterministic)
- Test: `backend/tests/test_syllabus_any_file.py`

**Interfaces:**
- `sniff(data) -> Literal['pdf','docx','pptx','image','txt']`; `_pptx(data) -> ExtractedText` (slide text and table
  cells in slide order); `_image(data) -> ExtractedText` (Pillow, EXIF rotation applied, saved as one PDF page, then the
  existing OCR chain; `PageReport` with the OCR engine and confidence).
- Refusal: an image whose OCR confidence is below the chain's existing threshold, or whose text has no unit structure
  and fails `detect.is_syllabus_document`, is refused with the reason; nothing is saved.

- [ ] **Step 1: Failing tests:** `the same syllabus reads the same from text, Word, PowerPoint and PDF` (5 units, the
  same topic titles as the text version); `a photo of the syllabus reads its units` (the rendered PNG: 5 units, at least
  90 % of topic titles equal); `an unreadable photo is refused with the reason` (a blank PNG and a photo of a non-syllabus
  page); `ten photos read in the order given`.
- [ ] **Step 2: Run** `pytest -q tests/test_syllabus_any_file.py`; FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** the tests, the whole backend suite, the frontend import tests; then upload a real phone photo
  of a printed syllabus page in the app (the owner's or a printed CS3591 page) and record the result in the report.
- [ ] **Step 5: Commit** `feat(syllabus): read a syllabus from PowerPoint and photos as well`.

### Task 10: Section 1 content is made once and kept

**Files:**
- Modify: `backend/app/practice/generate.py` (writing temperature 0.4 to 0 for Section 1), `backend/app/knowledge/articles.py`
  and `groq_services.py` default (0.3 to 0 for articles), `backend/app/revision/cards.py` (0.3 to 0), `backend/app/labs/design.py`
  (0.2 to 0), `backend/app/api/v1/practice.py` (Section 1 new test: next unanswered questions of the saved bank in creation
  order; the bank grows only on "More questions"), `frontend/src/features/labs/engine/rng.ts` and its users
  `labs/SubnetLab.tsx`, `ui/CheckPart.tsx`, `labs/GridLabs.tsx` (question n of a lab and topic uses seed
  `seedFor(labId, topicId, n)`), `frontend/src/features/knowledge/TopicArticle.tsx:125-129` (no build on page open),
  `backend/app/api/v1/knowledge.py:63-95` (a read never starts or restarts a build), `backend/app/api/v1/subjects.py`
  (`save_syllabus` queues one `build_article` job per topic at the student's level and language)
- Test: `backend/tests/test_made_once.py`, `frontend/src/tests/labs-seed.test.ts`

**Interfaces:**
- `export function seedFor(labId: string, topicId: string, n: number): number` (a fixed hash, 1 to 9999).
- `POST /practice/sets` with `section: 1` uses saved bank questions first, in `created_at` order, skipping answered ones;
  it writes new questions only when `more: true` is sent ("More questions" button).

- [ ] **Step 1: Failing tests:** `the same section 1 test settings give the same questions twice`; `opening an article
  page with no article starts nothing`; `saving a syllabus queues one article job per topic`; `lab question 3 is the same
  question on every visit`; `every saved section 1 writer asks the model at temperature 0` (fake LLM records the
  temperature).
- [ ] **Step 2: Run** the two test files; FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** the whole backend and frontend suites; PASS.
- [ ] **Step 5: Commit** `feat(stable): section 1 content is made once, in a fixed order, and only rebuilt on request`.

### Task 11: Plan 1 checked end to end

**Files:**
- Create: `frontend/e2e/foundation.spec.ts` (every server call answered locally with recorded real replies, so it is
  repeatable), `docs/reports/PLAN1-foundation.md`
- Modify: `PROJECT_STATE.md`, `MASTER_PROMPT_TRACKER.md`, `docs/HUB_SPECIFICATIONS.md`, `docs/HUB_TRACKER.md`,
  `docs/DATABASE_MIGRATION_HISTORY.md`

- [ ] **Step 1: Write the browser tests:** menu order; hubs stay put across two pages and two tabs; both sections in
  every hub; "upload the syllabus first"; school onboarding for class 3 of both boards; no horizontal scroll at 360 px;
  no serious accessibility violation (axe) on every hub.
- [ ] **Step 2: Run** `npx playwright test e2e/foundation.spec.ts`; fix what fails.
- [ ] **Step 3: Run** the whole backend suite, the whole frontend suite (2 workers), lint, typecheck, build; click
  through the same flows signed in with the owner's test account; record every result.
- [ ] **Step 4: Write** the report (what was built, numbers, tests, limits) and update the trackers.
- [ ] **Step 5: Commit and push**; compare the remote hash.
