# Nexora, syllabus first: two sections in every hub, simulations for key topics, three interfaces

Date: 2026-12-15 · Branch `feature/nexora-17r-onward` · Time: 2 to 3 days for a prototype that is complete and correct.
Status: draft for the owner's approval. Calls marked **(builder's call)** were made by Claude, not by the owner.

## 1. Intent

Nexora's core is one thing: **the syllabus of a subject, for any curriculum.** A student uploads it, or at school picks
the official one, and every hub works from it. The student's own notes and teacher material are a second part with one
job: clearing doubts. Nothing on a page is made up, nothing changes on its own, and every claim the project makes can be
shown with real data.

What the owner found on 2026-12-14 and 2026-12-15, and what this design answers:

| Found | Answer here |
|---|---|
| A hub changes and moves to another without a click | §4: each hub keeps its own choices; no automatic jumps |
| Labs exist only for a few topics ("default simulations") | §6: up to 10 key topics per subject, any curriculum |
| Syllabus upload is hidden under "More" | §3: syllabus first in the menu and in every empty page |
| Content differs from visit to visit | §5: Section 1 content is made once and saved |
| Nothing for young children | §7: a kids' interface for classes 1 to 6 with a virtual tutor |

## 2. Goals, non-goals, anti-goals

**Goals**
1. Syllabus in any form: PDF (typed or scanned), Word, PowerPoint, one or more photos (JPG, PNG, WebP), plain text,
   pasted text, or the official syllabus picked from the catalogue. It is step 1 of the menu.
2. Two sections in every hub, mandatory: **Section 1 "From your syllabus"** (primary) and **Section 2 "Doubts from your
   notes"** (teacher notes and the student's files, for doubts only).
3. Hubs that stay put: no subject switch, page change or content change without the student's own click.
4. Simulations for up to 10 important topics of every subject, of any curriculum, each a 1 to 3 minute story that ends
   with its conclusion.
5. Three interfaces: one login page, a simpler version of today's app, and a kids' interface for classes 1 to 6.
6. Classes 1 to 6 of CBSE (NCERT) and the Tamil Nadu State Board loaded from the official documents.
7. Every existing and parked part finished; topic articles built for every topic.
8. A full regression suite, and accuracy measured on real data, with the numbers published even when they are poor.
9. Own models tuned again where new real data exists.

**Non-goals (this round)**
- Teacher or parent accounts, payments, anything not free.
- Hand-built simulations for every topic of every curriculum.
- Boards other than CBSE and Tamil Nadu for classes 1 to 6; languages other than English, Tamil and Telugu.
- NCERT Tamil and Telugu books (3.3 GB, not approved yet).

**Anti-goals (a failure even if it works)**
- Anything shown that no source supports, or AI writing from its own memory.
- Content that is different on the next visit when nothing was changed.
- A hub that switches subject or page because something happened in another hub or tab.
- A child's tutor answering beyond the child's syllabus and books.
- A number on a slide or in a report that was not measured.

## 3. Navigation: syllabus first

One list, in the order a student uses it, with no "More" folder:

```
 1  My syllabus      ✓      upload, photograph or pick the syllabus of each subject
 2  My notes         ✓      teacher notes and own files (Section 2)
 ─── learn from the syllabus ───
 3  Gap Map
 4  Labs
 5  Practice
 6  AI Tutor                (today "AI Study Assistant")
 7  Revision
 8  Articles                (today "Notes": topic articles and own notes)
 9  Pathways
10  Progress
 ───
    Settings
```

- A tick shows a finished step. Until a subject has a syllabus, every hub shows one card: "Upload the syllabus of
  <subject> first" with the upload button, never an empty or sample page.
- Old addresses keep working through the existing redirects (`/curriculum`, `/materials`, `/visual`, `/maps`).
- Every hub page has the same header: title, one line on what it does, its own subject picker, the two section tabs.

## 4. Hubs that stay put

Cause found: `frontend/src/features/subjects/focus.ts` keeps one "focused subject" for all hubs and even all open tabs
(it listens to `storage` events). Choosing a subject in one place switches it everywhere.

A second cause, from the code map: Practice, Revision, Notes and the Answer coach preselect the subject of the latest
activity anywhere, and the subject workspace writes the shared focus by itself.

Rules:
- Each hub keeps its own subject, in its own address (`?subject=`) and in its own memory key. Opening a hub uses the
  subject last chosen **in that hub**; the first time, the first subject that has a syllabus.
- No listening to other tabs. Two tabs are two independent views.
- No page moves the student to another hub by itself. Leaving a hub happens only through a button whose words say where
  it goes ("Open in Practice"). Saving a form stays on the same page and says "Saved".
- Section tabs and filters live in the address, so the back button and a reload give the same view.
- Tested by a regression test per hub: change the subject in hub A, open hub B, B is unchanged; two tabs, change one, the
  other is unchanged.

## 5. Two sections in every hub

**Section 1, "From your syllabus".** Organised by the syllabus units and topics: **every topic, exactly as the syllabus
names and orders it**, in every hub, for every subject and curriculum (owner, 2026-12-15). Nothing is renamed, merged
or left out. Its content comes only from:
1. the syllabus itself;
2. for school boards, the official textbooks hosted by Nexora (NCERT English medium for classes 1 to 6 now; Tamil Nadu
   State Board syllabus documents, which are marked "draft" by the State Council and are labelled so);
3. open, licensed references the app already uses: Wikipedia, Wikibooks, OpenStax, arXiv, each shown with its link and
   licence.

The AI may write only from these, with each claim tied to a source (the topic article checks that already exist: 13R-K).
Everything in Section 1 is **made once per topic, level and language, then saved**: articles, simulations, the question
bank, flashcards. It changes only when the student presses "Make again" or saves a new syllabus version.

**Section 2, "Doubts from your notes".** Teacher notes and the student's files. Used only to clear doubts: the AI tutor
answers from them with the exact page, and practice or a quiz can be made from them. Section 2 never changes the
syllabus, the Gap Map's topics, the simulations or the articles.

What each hub shows (§5.1 is the hub-by-hub table, filled from the code map of 2026-12-15).

### 5.1 What the code does today (map of 2026-12-15)

Every hub that writes content finds its sources with one function, `practice/generate.py gather_sources`: **the
student's files first**, open sources (cached `topic_sources`, then live Wikipedia) only when the files say too little.
That is the opposite of the rule above. The change: `gather_sources(section=1|2)`. Section 1 reads the syllabus, the
hosted official books and the open references, never the student's files. Section 2 reads the student's files only.
Nothing mixes the two.

Other findings that matter here:
- Practice, Revision, Notes and the Answer coach preselect "the subject of the latest activity"
  (`/workspace/current-subject`), so their subject follows what was done elsewhere. Replaced by the per-hub rule of §4.
- The subject workspace writes the shared focus by itself (`SubjectWorkspacePage.tsx:243`). Removed with §4.
- A topic article starts building by itself when a page opens with none (`TopicArticle.tsx:125`); the server restarts
  stalled builds inside a read (`knowledge.py:63-95`). Replaced by building every topic's article once after the syllabus
  is saved (a queued job), shown as "Being written" until it is ready.
- Practice writes new AI questions at temperature 0.4 for each new test once the saved bank is used up. Section 1
  practice now draws from a saved bank built once per topic and level; a new test takes the next questions of that bank
  in a fixed order; the bank grows only when the student asks for more.
- Built-in labs pick a new random seed for each question (`CheckPart.tsx:260`, `SubnetLab.tsx:150`). Replaced by a
  fixed sequence per student and topic: question n is always the same question n.
- AI temperatures for anything saved in Section 1 go to 0.

### 5.2 Hub by hub

| Hub | Section 1: from your syllabus | Section 2: doubts from your notes |
|---|---|---|
| My syllabus | upload in any form, units, topics, key topics, official catalogue | which of your files cover each topic |
| Gap Map | every topic with its one reason, from Section 1 practice and labs | "Ask a doubt" on a topic: the tutor answers from your notes |
| Labs | simulations of the key topics (§6), hand-built where they exist | the tutor explains a simulation step using your notes |
| Practice | tests from the saved Section 1 bank, by topic and level | a quiz from one of your files, marked with its page |
| AI Tutor | answers from the syllabus sources with links | answers from your notes with the exact page ("doubts") |
| Revision | flashcards from the Section 1 articles, made once | flashcards from your notes, on request |
| Articles | one article per topic and level, built once, sources shown | your own notes and teacher notes, by topic |
| Pathways | order of the syllabus topics, mind maps, exam plan | for each step, the pages of your notes to read |
| Progress | mastery per syllabus topic from Section 1 work | doubts asked and which were cleared |
| Home | the next syllabus topic and why | the last doubt you asked |

The Gap Map, Progress and Pathways count Section 1 work only, so a quiz made from someone's notes cannot move the map.
**(builder's call)** Section 2 quizzes are kept and shown in their own list.

## 6. Simulations for key topics (owner chose option B)

**Only the visual labs are limited to key topics** (owner, 2026-12-15: there is not enough AI throughput for a
simulation per topic). The Labs hub still lists every syllabus topic; a topic outside the key ten shows its hand-built
lab when one matches, otherwise "No simulation for this topic" with its article and practice one click away. Articles,
practice, revision, the tutor, the Gap Map, pathways and progress cover every topic.

**Which topics (owner: "analyse the important topics yourself, based on research").** At most 10 per subject, chosen
by a fixed scoring rule, no AI in the choice. The rule combines signals that can be counted, each with its source:
1. **Syllabus weight:** hours of the unit, course outcomes that name the topic and their Bloom level, number of
   subtopics.
2. **Exam weight, where public:** how often the topic appears in public past question papers (for example the Anna
   University question bank at `library.annauniv.edu`) and official unit weightage (CBSE marking schemes and sample
   papers). Missing for most school classes: then the official learning outcomes of the class count instead.
3. **Foundation weight:** how many other topics of the same syllabus build on it, counted from the links between their
   open reference articles (a topic many others link to is a foundation).
4. **Coverage in the official or open textbook:** pages given to it.
Rules on top: a topic a hand-built lab matches is always in; at most 3 per unit, so every unit is represented; ties
go to the earlier topic. The weights are tuned on subjects that have public exam data and **scored once on other
subjects kept aside**: the overlap between the rule's top 10 and the top 10 by exam marks is published with its range.
The student sees the list and the reason for each ("asked in 7 of the last 10 papers", "Unit 3 has the most hours").

**Which simulation.** A topic a hand-built lab matches (21 today) gets that lab. Every other key topic gets a simulation
designed once by the existing AI lab designer (`backend/app/labs/design.py`), now fed with **Section 1 sources only**
(syllabus, official books, open references). It keeps its checks: a strict form, every formula recomputed by our own
engine over the whole slider range, every step quoting a real page, a second failure is an error and never a fake lab.
The result is saved in `topic_labs` (one per topic, level and language) and is the same on every visit.

**What a simulation is.** Two kinds exist and stay: *model* (sliders and formulas, with a plot) and *process* (steps over
a flow, cycle, layers, tree or sequence diagram). New for this round:
- **Story mode**: the simulation plays itself for 1 to 3 minutes in 6 to 12 scenes, each one or two short sentences,
  with pause, back and replay. It can be read aloud.
- **Conclusion ("inference")**: the last scene states what the run showed, built from the computed numbers by a fixed
  template ("When the angle went from 15° to 45°, the range grew from 10.2 m to 20.4 m"), not written freely by AI.
- **Explain like I'm new**: each scene has one everyday comparison, taken from the source pages or left out.
- **Report a mistake**: hides the simulation for that student until it is designed and checked again.

Honest limit: a key topic with no usable source gets "No simulation yet: the sources say too little", never an invented
one. The share of key topics that get a simulation is measured per curriculum (§10).

## 7. The kids' interface (classes 1 to 6)

Chosen automatically when the student's class is 1 to 6, after the same login page. Same functions, different look.

**Owner decisions (2026-12-15):** test accounts only this round (no consent step yet; it is required before any real
child uses it, under India's DPDP Act). Gemini is never used in the kids' interface: Google's Gemini API terms do not
allow apps meant for people under 18, so kids' mode uses Groq and the local embedding model only.

```
 ┌──────────────────────────────────────────────┐
 │   (o_o)  Hi Kavin! Today: "Plants make food" │
 │   /|\    Shall we start?              [▶ Go] │
 ├──────────────────────────────────────────────┤
 │ 🌱 My lessons   🔬 Try it   ⭐ Quiz   📖 My book │
 └──────────────────────────────────────────────┘
```

- **The tutor:** a drawn character (never a photo or a real person). It greets the child, explains each topic in two
  or three short sentences, reads everything aloud in English, Tamil or Telugu with the browser's own voice (free), and
  shows the words at the same time. Where a browser has no voice for the language, the text stays.
- **Answers only from the child's syllabus and books.** Anything else gets "Let's ask your teacher." Prompt checks and
  the existing injection screen apply; no open chat about other things.
- Four big picture buttons instead of eleven menu items: My lessons (syllabus and articles), Try it (simulations),
  Quiz (practice), My book (Section 2 doubts with the tutor). Shapes and objects drawn in SVG by Nexora, no stock art
  of unknown licence.
- No timers, no red crosses, no marks out of 100: a wrong answer gets "Try again, here is a hint". A star for each
  finished quiz.
- The syllabus is already there: the child picks board and class, and the official subjects and topics appear. No
  upload needed (a teacher or parent can still upload).

**School syllabi.** Classes 1 to 5 are added to the catalogue (classes 6 to 8 exist). Loaded from the official files in
`NexoraData/datasets/school_sources`:
- Tamil Nadu: State Council (SCERT) syllabus, Primary (1 to 5) and Upper primary (6 to 8), English and Tamil medium,
  18 PDFs. The primary files are tables with one column per class: read column by column, then checked class by class
  against the document by hand for at least one subject per stage.
- CBSE: NCERT's current English-medium books for classes 1 to 6 (17 books, downloaded and checked). The syllabus of a
  class is the book's table of contents (chapters as topics); the chapters themselves are the Section 1 source.
  NCERT books are copyrighted: Nexora reads them on the server, shows short quotes with the chapter and page, and links
  to ncert.nic.in for the book. It never offers the files for download.
- Tamil Nadu textbooks: **no official free download exists any more.** The old government book site is gone, the
  Textbook Corporation sells print copies, and the copies found online are private Google Drive uploads, which are not
  used. So for Tamil Nadu, Section 1 is the official SCERT syllabus (detailed competencies and learning outcomes per
  class) plus the NCERT chapter or open reference that covers the same outcome, named as such. A school or parent can
  upload the class's own textbook as the official book of that syllabus.

**Shared content (builder's call).** Content for an official syllabus (CBSE, Tamil Nadu, and any syllabus picked from
the catalogue) is built once and shared by every student on it; content for an uploaded syllabus belongs to that
student. Built up front: the student's own level and language; other levels and languages when first asked for, then
saved. "Report a mistake" on shared content hides it for that student and queues a check; "Make again" makes a private
copy.

## 8. Finishing every existing part

| Part | State today | To do |
|---|---|---|
| 18R visual explainers (`wip/visuals`) | parked, untested, 51 files | merge into Labs Section 1, test, check every explainer's facts |
| 20R multilingual (`wip/multilingual`) | parked, untested, 42 files | merge, finish, native-speaker list of strings to check |
| 25R formula and derivation checker (`wip/coach`) | parked, untested, 25 files | merge, test with real worked examples |
| Past papers (`wip/mastery`) | parked, untested | merge; needs past papers from the owner to be measured |
| SQL and Python labs (`wip/labs`) | parked, untested | merge with sql.js and Pyodide (approved 2026-12-14) |
| Topic articles | built on demand | built once for every topic of every syllabus, saved, citations checked |
| 24R release | drafts never tried | build the containers, try backup and restore once |
| react-router 7 | approved | after all merges |
| Old answers after a new syllabus version | hidden on the map | match topics across versions by title |

**Content made before this change (builder's call).** Articles, labs, question banks and practice answers that came
from a student's own files are kept and moved to Section 2. Nothing is deleted. Because the Gap Map, Progress and
Pathways count Section 1 work only, answers to questions made from files stop moving the map; they stay visible in
Section 2. Existing labs and lab answers are Section 1 and keep counting.

## 9. Tutor that clears doubts (owner: "train yourself for doubts, explain in simple words")

A doubt looks like "I have a doubt in this uploaded material: why does computer 63 fail?". The tutor answers from the
student's own pages (Section 2) with the page, in simple words, at two levels: classes 7 and up, and an even simpler
kids' level.

What "training" means here, stated plainly: the hosted AI models (Groq) cannot be fine-tuned on the free plan. What
Nexora controls, and what gets tuned and measured:
- **Real doubts to learn from and test on**, never invented by AI: questions people really asked, with licences that
  allow it. For classes 7 and up, Stack Exchange questions on the subjects in use (CC BY-SA; the data download needs the
  owner's yes) and the in-chapter questions of the NCERT books; for kids, the NCERT books' "let us think" questions.
  Split into a tuning part and a test part scored once.
- **Retrieval and prompt** tuned on the tuning part: find the right page, answer the doubt asked, say "this is not in
  your notes" when it is not.
- **A simplicity check by Nexora's own level model** (v3, test macro-F1 0.872): an answer above the target reading level
  is rewritten once, more simply, and checked again. Targets: up to class 8 for the main app, up to class 3 for kids.
- Measured on the test part: right page cited, doubt answered (hand check of a sample), reading level, refusals when the
  answer is not in the notes.

## 10. Testing and accuracy

**Regression suite.** Every hub flow becomes a browser test (Playwright, already installed) against the real backend
and a test student, in both interfaces: upload syllabus (every file type), the two sections, subject stays put, the
simulation story and conclusion, practice, tutor, revision, articles, pathways, progress, the kids' tutor. Plus the
existing 1012 backend and 565 frontend tests. Test students are made for testing and removed afterwards with the exact
SQL given to the owner.

**Accuracy on real data (each number published with its range):**
| What | Real data | Measure |
|---|---|---|
| Syllabus reading, every file type | CS3591, the TN and NCERT files, the owner's course files; the same syllabus as PDF, Word, photo and text | units and topics found against a hand count |
| Key topic choice | subjects with public exam data (Anna University question bank, CBSE marking schemes), some kept aside | overlap of the rule's top 10 with the top 10 by exam marks, on the kept-aside subjects |
| Simulations | the key topics of 5 subjects | share designed; every formula and conclusion checked by hand for a sample |
| Articles | 30 topics | share of claims with a correct source (existing citation judge plus hand check) |
| Tutor doubts (classes 7 and up) | real questions (Stack Exchange, NCERT in-chapter), test part kept aside | right page cited; doubt answered (hand check); reading level up to class 8; "not in your notes" when it is not |
| Kids' tutor | NCERT "let us think" questions plus questions outside the syllabus | reading level up to class 3; outside questions refused |

## 11. Order and cut line

Owner's order when time is short: **simulations, then the kids' interface, then the parked work.**

Day 1: §4 hubs stay put, §3 menu, §5 sections in the shell and the source split (`gather_sources`), syllabus in every
file type, the school catalogue (classes 1 to 6). Day 2: §6 simulations (key topics, story, conclusion), §5 for the rest
of the hubs, §9 tutor doubts, then §7 kids' interface. Day 3: §7 finished, §8 merges and articles, §10 suite and
accuracy, model tuning where new data exists, reports.

If time runs short, the order of dropping is: model tuning, 24R containers, past papers, SQL and Python labs, then the
other §8 merges. Not the tests, not §4, not §5.

## 12. Approaches considered (simulations)

| Option | Trade-off | Decision |
|---|---|---|
| A. Only hand-built labs | most accurate, but only for topics built by hand; "any curriculum" impossible | dropped |
| B. Designed once per key topic from grounded sources, checked, saved | covers any curriculum; accuracy rests on the checks and sources | **owner's choice** |
| C. Packs built in advance for chosen subjects | most checked, but only those subjects | not now |

## 13. Left to the builder

Exact page layouts within the rules above, file and table names, the fixed text templates for conclusions, the story
timing, test student names. Every database change goes through a migration, the isolation check and the advisors.
