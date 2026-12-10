# U2: Hub merge, 15 hubs to 10 (upgrade pass, step 2 of 5)

Date: 2026-12-10 · Branch `feature/nexora-17r-onward` · Plan: `docs/plans/upgrade-and-17R-26R-plan.md`

## In simple words
Nexora had 15 menu items, and some did almost the same job. Now it has 10. Your syllabus and your files
live inside **Subjects**, as tabs. Your learning overview lives inside **Home**, as a tab. Nothing was
deleted: every old section moved to a new place, and every old link (bookmarks, notifications, citations
in notes and answers) still opens the right page. All screen text in these hubs is now in Tamil and
Telugu too, not only English.

## The 10 hubs
Home · Subjects · Learning Pathways · AI Study Assistant · Notes · Practice · Revision · Virtual Labs ·
Progress · Settings. Pathways and Labs still say "Coming soon" (19R, 22R and 17R, 18R build them).

## Where each old hub went
| Old hub | New place | Old address | Now opens |
|---|---|---|---|
| My Learning | Home, **My learning** tab | `/learning` | `/?tab=learning` |
| Curriculum & Syllabus | Subjects, **Syllabus** tab | `/curriculum`, `/curriculum#import` | `/subjects?tab=syllabus` (and `#import` scrolls to the import card) |
| Materials | Subjects, **Files** tab | `/materials?open=ID&page=N&view=read` | `/subjects?tab=files&open=ID&page=N&view=read` |
| Visual Learning | Labs (Explore tab comes in 18R) | `/visual` | `/labs` |
| Mind Maps | Pathways (comes in 19R) | `/maps` | `/pathways` |

Every value in the address is kept on the way, so a citation like "page 4 of Kurose" still opens page 4.

## Checklist: every old section and where it is now
| Old section | Now |
|---|---|
| My Learning: academic profile, edit link | Home, My learning tab |
| My Learning: my subjects with progress | Home, My learning tab |
| My Learning: curriculum overview | Home, My learning tab (link goes to Subjects, Syllabus) |
| My Learning: materials overview | Home, My learning tab (link goes to Subjects, Files) |
| My Learning: saved knowledge, revision cards | Home, My learning tab |
| My Learning: academic history, switch, restore | Home, My learning tab |
| Curriculum: profile and regulation editor | Subjects, Syllabus tab |
| Curriculum: totals | Subjects, Syllabus tab |
| Curriculum: syllabus import | Subjects, Syllabus tab (`#import` link scrolls to it) |
| Curriculum: prepare every topic | Subjects, Syllabus tab |
| Curriculum: structure table | Subjects, Syllabus tab |
| Curriculum: mapping check, compare versions, coverage | Subjects, Syllabus tab |
| Materials: upload | Subjects, Files tab |
| Materials: all, by subject, by unit and topic, not linked, review, processing, trash | Subjects, Files tab (same 7 inner tabs) |
| Materials: search titles and inside files | Subjects, Files tab |
| Materials: file panel (view, read, topics, versions, history, trash, delete) | Subjects, Files tab; opening or closing a file keeps you on the tab |
| Subject workspace "Materials" tab | Same tab, now called **Files** (`?tab=files` also opens it) |
| Home quick actions "Set up syllabus", "Upload material" | Point to Subjects, Syllabus and Subjects, Files |
| Home "Continue learning" (last file at its page) | Opens the file in Subjects, Files |

## Language
| Item | Before | After |
|---|---|---|
| Tamil texts missing (showed in English) | 191 | **0** |
| Telugu texts missing | 191 | **0** |
| Gap list `frontend/src/tests/i18n-gap.json` | 191 + 191 keys | empty; any new missing key now fails the test |
| Wrong Tamil and Telugu text on "Coming soon" pages | said a stage code and "Go to Settings" | "Coming soon" and "Back to Home" |
| Hub description on "Coming soon" pages | English only | en, ta, te |
| Dialog close button label | English only | en, ta, te |

All new text is short and plain, with no em or en dashes.

## Files changed
- Hubs: `frontend/src/features/subjects/SubjectsPage.tsx` (3 tabs), `frontend/src/features/workspace/HomePage.tsx` (2 tabs).
- Moved and renamed (history kept with `git mv`): `MyLearningPage.tsx` → `workspace/LearningOverview.tsx`,
  `CurriculumPage.tsx` → `curriculum/SyllabusOverview.tsx`, `MaterialsPage.tsx` → `materials/FilesLibrary.tsx`.
- Menu and routes: `frontend/src/app/shell/nav.ts` (10 hubs), `frontend/src/App.tsx` (`MovedTo` redirects).
- File links: new `frontend/src/features/materials/links.ts` (`fileLink`, `FILES_PATH`) used by citations in
  topic pages, notes, topic links, Home and the assistant.
- Backend: `backend/app/worker/handlers.py` writes the new file address into new notifications
  (old notifications still work through the redirect).
- Text: `frontend/src/i18n/{curriculum,materials,resources,workspace,revision,syllabusDetails,documents}.ts`.
- Docs: `docs/HUB_SPECIFICATIONS.md` (10 hubs and a "where it went" table), `docs/HUB_TRACKER.md`,
  `docs/PRODUCT_REQUIREMENTS.md`, `docs/MASTER_PLAN_01R-24R.md`, `MASTER_PROMPT_TRACKER.md`.

No database change. No new package. No download.

## Tests
| Suite | Result |
|---|---|
| Frontend tests | **137 passed** (22 files; 131 before + 6 new) |
| New: old `/materials?open=m1&page=3` opens that file in the Files tab, page kept | passed |
| New: opening and closing a file keeps the Files tab | passed |
| New: Subjects has 3 tabs; Materials, Curriculum, My Learning are gone from the menu | passed |
| New: menu shows exactly the 10 hubs in order | passed |
| New: `/visual` opens Labs; a "Coming soon" hub speaks Tamil | passed |
| New: `/learning` opens Home's My learning tab with links into Subjects tabs | passed |
| Old tests that open `/materials` and `/curriculum` | all pass through the redirects unchanged |
| Language check (en/ta/te keys, no dashes, empty gap list) | passed |
| Frontend typecheck, lint, build | passed |
| Backend pytest | 452 passed |
| Backend ruff (backend + ml) | passed |
| CI on GitHub | passed (run 48531226507, commit `6c58560`) |

## Limitations
- **Not checked in the browser yet.** The preview opened at the sign-in page. There is no test account
  in the project and I do not type your own password, so the screens were checked by the 137 tests
  (they drive the real routes and redirects) but not by eye.
- The Settings, Academic contexts page still has a few English-only words written straight in the code
  (for example "Archived"). The language check only sees translated keys, so it did not catch them.
  They go in the 20R language stage.
- The subject workspace has no separate "Topics" tab: topics open from the syllabus tree and from
  Files, By unit and topic, which already cover it.

## What you need to do
1. In the app, sign in and open: Home (both tabs), Subjects (all three tabs), a subject's Files tab, and a
   citation link in a note. Tell me if anything looks wrong.
2. Nothing else. No download, no SQL, no setting.

## Commit
Code: `6c58560` (pushed, remote hash confirmed). This report and the tracker: the docs commit after it.
