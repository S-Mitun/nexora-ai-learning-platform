# Nexora Hub Specifications: 10 hubs, one responsibility each

Source: the owner's plan, reduced from 15 to 10 hubs in U2 (2026-12-10, owner decision of 2026-12-08,
`docs/plans/upgrade-and-17R-26R-plan.md`).
Rule: **no hub duplicates another.** Each hub lists what it owns, what it must *not* contain, and the stage
that delivers it.

| # | Hub | Question it answers | Owns | Must NOT contain | Stage |
|---|---|---|---|---|---|
| 1 | **Home** | What should I do today? Where is my learning? | **Today tab:** welcome (context, semester, language) · continue learning · today's activities · quick actions · recent activity (short) · reminders · one recommended next step · small activity snapshot. **My learning tab** (`/?tab=learning`, the old My Learning hub): academic profile · my subjects · syllabus, files and notes overviews · academic history (other or archived contexts) | full file library, syllabus tree, activity timeline, detailed analytics | 06R, merged in U2 |
| 2 | **Subjects** | What is in each subject? | **My subjects tab:** subject list and each subject's workspace (overview, syllabus, files, and scoped views of Assistant, Notes, Practice, Revision, later Labs and Pathways). **Syllabus tab** (`?tab=syllabus`, the old Curriculum & Syllabus hub): curriculum profile and regulation · syllabus import · unit, topic structure · course outcomes · versions · topic mapping check · compare versions · coverage. **Files tab** (`?tab=files`, the old Materials hub): upload · all files · by subject · by unit and topic · not linked yet · needs your review · processing · trash · search inside files · file view at a page · versions · topic links. Later: past papers (21R) | its own copies of notes or chats; silent low-confidence topic links | 07R, 08R to 11R, merged in U2 |
| 3 | **AI Study Assistant** | Ask my own files | conversations · subject, topic or file focus · source panel · levels · save to notes or practice · language. Later: Explain it, teach-back and viva (20R) | a general chatbot cut off from sources | 13R (+20R) |
| 4 | **Notes** | What knowledge have I created? | AI and personal notes · subject, unit, topic collections · editor · source references · versions · export · search. Later: formula sheet (25R) | original files (those are in Subjects, Files) | 14R (+25R) |
| 5 | **Practice** | How well can I apply it? | tests by topic, unit, subject · question bank · results · mistakes. Later: lab-made questions (17R), mock papers (22R), answer-writing coach (26R) | spaced repetition (that is Revision) | 15R (+17R/22R/26R) |
| 6 | **Revision** | What must I remember? | today's revision · flashcards · difficult concepts · schedule · history · retention. Later: exam-day memory forecast (21R) | tests | 16R (+21R) |
| 7 | **Virtual Labs** | Learn by trying and seeing | **Experiment tab:** labs by discipline, my experiments, results. **Explore tab** (the old Visual Learning hub, 18R): algorithm, maths, data and network visuals, comparison view. Later: derivation checker (25R) | reusing one simulation across unrelated subjects | 17R, 18R (+25R) |
| 8 | **Learning Pathways** | What next, in what order? | syllabus order · topic dependencies · personal routes · mind maps and knowledge graph (the old Mind Maps hub, 19R) · exam countdown planner (22R) | none | 19R, 22R |
| 9 | **Progress** | How much have I actually learned? | activity calendar and timeline · subject progress · syllabus coverage · mastery · mistake patterns (21R) · gaps · trends | Home's snapshot repeated in full | 06R (activity), 21R |
| 10 | **Settings** | Control the experience | account · academic contexts · languages and preferences · AI preferences · notifications. Later: security, sessions, data (23R) | none | 03R to 05R (+13R/16R/23R) |

## Where the merged hubs went (U2)
| Old hub | Now | Old address | Opens |
|---|---|---|---|
| My Learning | Home, My learning tab | `/learning` | `/?tab=learning` |
| Curriculum & Syllabus | Subjects, Syllabus tab | `/curriculum`, `/curriculum#import` | `/subjects?tab=syllabus`, same `#import` |
| Materials | Subjects, Files tab | `/materials?open=ID&page=N&view=read` | `/subjects?tab=files&open=ID&page=N&view=read` (every query value kept) |
| Visual Learning | Labs, Explore tab (18R) | `/visual` | `/labs` |
| Mind Maps | Pathways (19R) | `/maps` | `/pathways` |

Old saved notifications and bookmarks keep working through these redirects. New links are made by
`fileLink()` in `frontend/src/features/materials/links.ts`.

## Sidebar
Since 2026-12-14 the loop comes first. Gap Map is a page of its own, not an eleventh hub: it reads the hubs' data and
sends the student to the right one.
```
Home · Gap Map · Virtual Labs · Practice · AI Study Assistant
MORE            Subjects · Revision · Notes · Learning Pathways · Progress · Settings
```

## Cross-hub rules
No duplicate functionality · one shared academic context (user, context, subject, syllabus version) ·
real backend data only · cross-hub navigation · source traceability · persistence · responsive ·
a unique empty state per hub · each hub loads only its own data · syllabus-aware AI everywhere.

## Syllabus Intelligence (cross-cutting, high priority)
Canonical hierarchy: institution or board, programme and **curriculum version (regulation)**, year or
semester, subject and course code, unit, topic and subtopic, learning outcomes, mapped files.
File to topic mapping is **many-to-many** with page or slide range, method (manual, automatic, corrected),
calibrated confidence, verification status (suggested, verified, rejected, needs review) and curriculum
version. Uncertain or wrong-curriculum matches stay **not linked / needs review**, never silently assigned.
Retrieval (12R, 13R) filters by programme, curriculum version, subject, unit, topic and mapped pages by
default, with explicit widening to the whole subject or personal library.

## Plain-language rule (every stage)
Each hub says what it is for in a few plain words (en, ta, te; no dashes, no filler). Advanced options
live under "More options" with safe defaults; confidence and scores are shown in words (High, Medium,
Low) with the number in a tooltip; technical names (FSRS, embeddings) get everyday names; every AI output
says whether it came from *your files* or *general knowledge*; each hub has its own empty state naming
the next action. Status per hub: `docs/HUB_TRACKER.md`.
