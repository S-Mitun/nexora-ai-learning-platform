# 10R-B — Exact slide view, text inside pictures, fuller articles, and fixes from 01R–10R

You reported three problems:
- the PowerPoint view did not match the real file;
- articles about a linked topic held little of the material's content;
- earlier stages still had mistakes.

This stage fixes all three. Each fix below says what was wrong, what changed, and how it was checked on your *Introduction to AI* deck.

## 1. The slide viewer now shows the real slides
**What was wrong.** Slides were drawn in the browser by a JavaScript library (pptx-preview). It approximates PowerPoint, and on your deck the differences were clear:

| Slide | In the old viewer |
|---|---|
| 10 | Bullets were centred instead of left-aligned, the table picture was shrunk, and a stray bullet mark appeared. |
| 1 | The aligned "Course / Module / Topic" columns (tab stops) were lost, and the text was smaller. |

**What changed.**
- Every PowerPoint and Word file is now converted **once, on the server, to a PDF** (the "exact view").
- The converter is **PowerPoint/Word itself** when it is installed (it is on this computer), otherwise **LibreOffice**.
- The viewer shows that PDF, so each slide looks exactly as PowerPoint draws it. Slide-by-slide navigation still works.
- While the exact view is being made (about 10–30 s, once per version), the quick preview is shown, labelled *"Quick preview — the exact view is being prepared"*. It is replaced automatically.
- Without a converter, the quick preview stays, labelled as approximate.
- **Old .ppt/.doc files** (marked *Needs conversion* since 08R) can now be shown *and read*: they are read from their PDF, then checked and linked like any other file.

**Slide pictures (follow-up after checking it with you signed in).**
- Shown through the browser's own PDF viewer, the exact view still had a grey gutter and an inner scrollbar, and you could scroll into the next slide while the counter stayed on the old one.
- Each slide of the exact view is now also saved as one picture: 1600×1200 WebP, about 65 KB each, 2.5 MB for your deck.
- The viewer shows one clean slide at a time:
  - Previous/Next buttons, and the ← → arrow keys;
  - the neighbouring slides load ahead, so moving is instant;
  - all links come from one request.
- Exact views made before this change are made again once, automatically.
- Checked live in the material panel:
  - slide 10 matches PowerPoint;
  - the → key moves to slide 11;
  - the picture is sharp at your 125% display scale.
- The job survived a server restart in the middle of it: its lease ran out and the new worker finished it (attempt 2). A step added after a job was queued now still shows in Processing.

**Checked.**
- PowerPoint exported reference images of slides 1, 3, 10 and 22.
- The exact view of slide 10 is identical to PowerPoint's image, and it opens at the asked slide in the browser.
- Your deck's exact view was made by PowerPoint in the background job: 39 pages at 4:3, in 13 s.

**Safety.**
- Office runs in a separate process, read-only, with macros forced off.
- The file gets a fixed temporary name, so nothing from the upload reaches a command line.
- One conversion runs at a time, stopped after 4 minutes.
- If PowerPoint is already open on this computer, it is left running.

## 2. Nexora now reads the text inside pictures
**What was wrong.** Your slides carry much of their content as pictures:
- slide 3's "Intelligence" diagram;
- slide 7's questions;
- slide 10's definitions table;
- slide 12's Turing-test diagram.

09R read only typed text, between 9 and 674 characters per slide. Topic links, articles and (later) AI answers therefore saw little of the deck.

**What changed.**
- Pictures in slides and Word files are read by OCR (Tesseract, offline, about 6 s for your whole deck).
- Nexora skips:
  - logos that repeat on 3 or more slides;
  - tiny icons;
  - text it is unsure of (confidence < 55%);
  - stray symbols, and letters from another script (e.g. Telugu letters "read" in a logo).
- Old decks often store the picture's original file path as its description (e.g. a `D:\…\intelligence.jpg` path on the teacher's computer). That path is no longer shown as content.

**Result on your deck.** 8 slides gained their picture text. For example, slide 12 now has the full Turing-test diagram ("Respondent A · Interrogator · Respondent B · the interrogator must determine which responses are from the computer…").

## 3. Linked material now really feeds the topic article
**How linking helps.** When a material is linked to a topic, that topic's article, its Q&A (and later the AI tutor, notes and practice) read the linked pages **first**. Their content then comes from *your* course material, with "slide N" citations that open the exact slide.

**What was wrong.**
- "Introduction to Artificial Intelligence" is linked to your whole deck, but the Easy and Moderate articles used only **5 slides**, each cut to 800 characters.
- The citation links to slides opened slide 1, not the cited slide.

**What changed.**
- Neighbouring linked slides are joined into one passage, each slide marked (e.g. *"slides 11–14"*). A long section therefore reaches the writer whole.
- When a topic has linked pages, the quick writer gets 6 material passages of up to 1,600 characters, with Wikipedia as background.
- Citations show the range (*"Introduction to AI · slide 11–14"*) and open the material **at that slide**.

| Introduction to AI | Before | After the rebuild |
|---|---|---|
| Moderate | 17.2k characters; 5 single slides | **20.9k**; 6 passages covering **slides 1–29** |
| Easy | 8.9k; 5 single slides | **10.5k**; slides 1–29 |
| Difficult / Advanced | 12 single slides | being rebuilt in the background, a few minutes apart |

## 4. Fixes found in 01R–10R
| Stage | Mistake | Fix |
|---|---|---|
| 08R / 09R | Old .doc/.ppt stayed *Needs conversion* forever | Converted to PDF, shown and read (see 1) |
| 09R | Text inside pictures was ignored | OCR of slide and Word pictures (see 2) |
| 08R-K / 09R-B | Articles used only the first 5 linked slides; slide citations opened slide 1 | All linked slides in grouped passages; links open at the slide (see 3) |
| 10R | A job's last step could stay "working" after the job finished: the lease heartbeat's older copy arrived last | Progress writes go one at a time, and the heartbeat stops before the job is marked finished. A regression test fails without the fix. |
| 10R | Checking whether the exact view was ready counted as "opened the material" in your activity | Checks use `record=false`; only real opening is logged |
| 10R | Changing a syllabus did not re-check your files | Saving or activating a syllabus version queues a relevance check for every file in the workspace, then new topic suggestions. Confirmed links are never moved. |
| Docs | The hub tracker still listed automatic suggestions as "10R, not started" | Updated |

## Database (applied to nexora-dev)
Migrations `20261119090000_exact_view_renditions` and `20261119110000_slide_images` (`rendition_images`: how many slide pictures):
- `material_versions` gains `rendition_path`, `rendition_status` (pending / ready / failed / unavailable), `rendition_engine` and `rendition_error`;
- the job kind `render_original` is allowed;
- deleting a material forever also removes its PDF.

Advisors: only the known leaked-password dashboard setting.

## Files
| Area | Files |
|---|---|
| Exact view | `backend/app/documents/convert.py` (new), `backend/app/worker/{handlers,queue}.py` (`render_original`), `backend/app/api/v1/materials.py` (`POST /materials/{id}/render`, rendition in `GET /file`, `record`), `backend/app/db/storage.py` (upsert), `backend/app/core/config.py` (`OFFICE_CONVERTER`), `frontend/src/features/materials/{OriginalView.tsx,hooks.ts}` |
| Picture text | `backend/app/documents/layout.py` (`read_pictures`, `_clean_ocr`, `_alt_text`) |
| Articles | `backend/app/knowledge/{articles,service}.py`, `frontend/src/features/knowledge/TopicArticle.tsx`, `frontend/src/types/index.ts` |
| Re-check, race fix | `backend/app/api/v1/subjects.py`, `backend/app/worker/{queue,runner}.py` |
| Strings | `frontend/src/i18n/{jobs,materials}.ts` (en/ta/te) |
| Tests | `backend/tests/test_exact_view.py` (new, 10), `test_jobs.py` (+2), `test_topic_knowledge.py` (+1, 1 updated), `frontend/src/tests/viewer.test.tsx` (+3), `topic.test.tsx` (2 updated: slide links now carry the slide) |

## Checks
- Backend pytest **230 passed**, ruff clean.
- Frontend vitest **60 passed**; typecheck, lint and build pass.
- Live (worker on this computer):
  - exact view made by PowerPoint;
  - deck re-read with picture text (39 slides);
  - relevance accepted (0.53);
  - links re-suggested;
  - Introduction to AI articles rebuilt.

## Limitations
- The exact view needs PowerPoint/Word (Windows) or LibreOffice on the server. Without one, the quick preview is shown and labelled approximate.
- The in-app check of the material panel itself waits for your sign-in. The PDF view was verified in the browser directly.
- OCR reads printed text in pictures. It does not describe drawings without text, and handwriting is read poorly.
- After re-reading, *Types of agents → slides 11–21* was withdrawn: those slides define AI and do not teach agent types. *Characteristics of intelligent agents* now points to slide 4 ("An intelligent entity: senses, reasons, acts"). Both are suggestions for you to confirm or reject.
