# 08R — Materials Hub: library, private storage, versions and topic mapping

## What this stage is (plain words)
Nexora now has a **personal library**. You upload your textbooks, notes, slides and photos of notes. Each file:
- is stored **privately**, and only you can open it;
- is filed under a **subject**;
- is linked to the **exact syllabus topics** it covers, together with the pages or slides where each topic appears.

One book can cover many topics, and one topic can have many books (a *many-to-many mapping*).
Nothing is guessed. A material that is not linked to a topic sits in **"Not linked yet"** until you link it.
Automatic suggestions arrive in 10R, and they always ask for your confirmation.

Hubs touched (each keeps its single responsibility, per `docs/HUB_SPECIFICATIONS.md`):

| Hub | What it got |
|---|---|
| **Materials** (new) | Upload, library views, preview, versions, topic linking, review queue, Trash |
| **Curriculum & Syllabus** | Mapping verification, coverage analysis, syllabus version compare (control of mapping *quality*) |
| **Subjects** | Materials tab: upload into this subject and see the materials for each unit/topic |
| **My Learning** | Real *Materials overview* card: count and how many are not linked yet |
| **Home** | *Continue learning* reopens the last document **at the page you were on**; "Upload material" quick action is live |

## Pipeline — upload
```
browser (drag & drop / choose files, several at once, progress bar per file)
  └─ POST /materials  (multipart, your JWT)                      ← goes through the backend, never straight to storage
     └─ check the REAL file type from its bytes (magic numbers), not the name
          PDF (page count; password-protected PDFs refused) · DOCX · PPTX (slide count)
          PNG/JPG/WEBP · UTF-8 TXT/MD · old .doc/.ppt → accepted, marked "Needs conversion"
          anything else / renamed executable / > 50 MB → refused with a plain message
     └─ SHA-256 fingerprint → the same file already in your library? → refused: "already in your library as …"
     └─ insert material row (RLS: owner + owned context + subject from the same context)
     └─ upload bytes to private bucket  materials/{your-id}/{context}/{material}/v1/{safe-name}
          (storage policy: the first folder MUST be your own user id)
          storage fails → the material row is removed again (no orphan rows)
     └─ material_versions row (path must start with your id — DB CHECK + RLS)
     └─ learning event "material.uploaded" → Home / Progress timelines
```

## Pipeline — linking a material to the syllabus
```
open material → "Link to a topic"
  subject → unit/topic (grouped list from the CURRENT syllabus version) → pages / slides / whole file, from–to
  └─ checks: topic belongs to the same academic context (DB policy) · page range inside the file's page count
             · not already linked · the syllabus version must still be current
  └─ saved as method = manual, status = Confirmed (you chose it yourself)
  └─ audit history row (created / changed / confirmed / rejected / removed — who, when, before → after)
  └─ event "material.mapped"

new version of a file uploaded  → every confirmed link → "Needs review" (page numbers may have moved)
subject of a material changed    → links to the old subject's topics → "Needs review"
editing an automatic link (10R)  → method becomes "corrected"
```

## Built
| Layer | Items |
|---|---|
| DB `20261116145148_08r_materials` | Private bucket `materials` (50 MB, MIME allow-list) + storage policies on `{uid}/…`. Tables: `materials` (kind, status, relevance status for 10R, current version, soft-delete), `material_versions` (sha256, size, pages, path), `material_topic_mappings` (version ↔ topic, page/slide range, method, confidence, status, syllabus version), `material_mapping_history`. RLS ownership chains on all four. RPCs `materials_overview`, `topic_coverage` (SECURITY INVOKER) |
| Backend | `app/materials/files.py` (byte-level inspection), `app/db/storage.py` (Storage REST with your JWT), `app/repositories/materials.py`, `app/api/v1/materials.py` (library, upload, versions, signed 5-minute preview links, Trash/restore/permanent delete, mappings, review queue), `GET /subjects/{id}/coverage`, `GET /subjects/{id}/syllabus/compare` |
| Frontend | `features/materials/*` (Materials page with 6 views, UploadPanel, MaterialPanel, CoverageTree), `features/curriculum/CurriculumMapping.tsx`, subject Materials tab, My Learning card, Home resume, shared `HelpHint` ("How this works"), strings in en (complete) and ta/te (headings and actions) |

### Materials hub views
**All materials** · **By subject** · **By unit & topic** (each syllabus topic with its materials and pages) ·
**Not linked yet** · **Needs your review** (one-click Confirm / Reject) · **Trash**.
You can search by title and filter by subject.

**Plain-language status:** *Uploaded* → *Reading* → *Ready* (the reading steps arrive in 09R–10R), plus *Needs conversion* and *Could not read*.
Confidence is shown as *High / Medium / Low*, never as a raw number.

### Deleting is two-step
**Move to Trash** is reversible: the file is kept and you can **Restore** it.
**Delete permanently** only works from Trash. It asks for confirmation, and the server also requires `confirm=DELETE`.
It removes every version from storage, then the database rows.

## Verification (actually executed)
| Check | Result |
|---|---|
| backend pytest | **108 passed** (+18): real PDF/DOCX/PPTX/PNG/TXT inspection with page/slide counts, empty / renamed executable / damaged DOCX / legacy Excel / non-UTF-8 text refused, subject from another context refused, duplicate refused, storage failure rolls the row back, version upload flags verified links for review, wrong-kind version refused, mapping outside page range / other context / inactive syllabus version refused, already-mapped refused, automatic→corrected, history rows, Trash → restore → permanent delete (requires `confirm=DELETE`, removes storage objects), opening a file gives a short-lived link and records the page, syllabus version compare (added/removed/renamed), auth required. The coverage RPC was verified live in the rolled-back transaction (no separate API unit test yet) |
| ruff | clean |
| frontend vitest | **31 passed** (+5): library badges in plain words, multi-file upload into chosen subject + duplicate message, link topic with page range (exact payload), review queue Confirm, permanent delete only after confirmation |
| Playwright (Edge, desktop + mobile, axe) / typecheck / lint / build | 6/6 · pass · pass · OK |
| DB (live, inside a **rolled-back** transaction, your identity) | material → version → mapping → coverage worked; another user sees 0 rows; inserting a storage object into another user's folder → **refused (42501)**; a version whose path points to another user's folder → **refused (42501)** |
| Live browser (your account, read-only) | Materials hub loads with your 5 subjects and an honest empty library; By unit & topic says the subject has no syllabus yet; Curriculum shows Mapping verification (0 to review), Compare (needs two versions) and Coverage; subject Materials tab pre-selects the subject; My Learning shows "No materials uploaded yet." |
| Advisors | security: only the existing leaked-password warning · performance: "unused index" INFO on the new (still empty) tables, expected |

Nothing was uploaded into your account during verification.

## Your actions
1. **Upload your first materials** in *Materials* (or in a subject's Materials tab), then open each one and
   link it to the topics it covers. That works best after you import your syllabus (07R action still open).
2. **Optional:** enable *Leaked password protection* (Supabase → Authentication → Password security).

## Known limitations / next
- Files are stored and linked, but their **text is not read yet**. Reading text, OCR, outlines and text previews come in 09R; processing jobs and automatic topic suggestions in 10R; searching inside documents in 12R.
- DOCX/PPTX open in a new tab (signed link). An in-app text view arrives with document reading (09R).
- `.doc`/`.ppt` are accepted and marked *Needs conversion*; conversion needs LibreOffice (optional, 09R).
- The 30-day automatic Trash purge (pg_cron) comes with the 10R background jobs. Until then Trash keeps items until you delete them.
- My Learning's grouped *semester-wise structure* is not part of this stage's amendment; it is carried forward (see HUB_TRACKER).

## Commit & push
`9a882ab` feat(materials): 08R … — pushed to `origin/feature/nexora-development`; remote hash confirmed.

## 08R follow-up fixes (2026-11-17)
**1. Every upload failed ("An unexpected error occurred")**
- **Cause:** `materials` and `material_versions` are linked by two foreign keys. The duplicate check's embed didn't name one, so PostgREST answered **HTTP 300** (PGRST201, ambiguous), and the database client only treated codes ≥400 as errors. The 300 body was read as rows and crashed, so every file type failed.
- **Fix:** each embed now names its constraint (`VERSION_OWNER`, `MAPPING_OWNER`), and the database and storage clients treat any non-2xx answer as an error. Verified live: the old query returns 300, the fixed one 200.

**2. "Data Structures everywhere"**
- One remembered **focus subject** (`features/subjects/focus.ts`, per academic context) now drives Curriculum coverage, Materials "By unit & topic", the upload default and Home's next step.
- Opening a subject or choosing one in a selector makes it the focus. Until then the default is a subject that has a syllabus, never simply the first one.

**3. GitHub-style contribution calendar** (Progress)
- 53 weeks (Sunday→Saturday columns), month labels, pinned Mon/Wed/Fri labels.
- Exact count per day on hover; colours by quartile, with the busiest day always darkest.
- Totals, active days, current/longest streak and busiest day.
- The backend now sends 366 days of activity (was 84).

**4. Topic knowledge page** (`/subjects/:id/topics/:topicId`, opened by clicking any topic)
- **Shows:** subtopics; materials at their exact pages or slides; related course outcomes (with level in words) and lab experiments; tools; books; web links; learning sequence (previous/next); key terms and gaps.
- **Explainable:** every link says why it is shown ("Linked because both mention: BFS, DFS"). When nothing matches the topic, it falls back to the unit and says so.
- **Export:** **Download PDF** (print → Save as PDF; a print stylesheet hides the app shell) and **Download Markdown**.
- **Not yet:** the cited AI explanation from your materials is marked as arriving in 13R; nothing is generated before then.
- **Backend:** `GET /syllabus/topics/{id}/knowledge` (`app/services/knowledge.py`, deterministic and RLS-scoped).

**Tests:**
- Backend: 132 passed (+8): knowledge links, reasons, fallback and subtopics; non-2xx answers are errors; endpoint 404/401.
- Frontend: 36 passed (+4): topic page, progress change, Markdown export, focus subject. A time-zone-dependent Home test was fixed (it used UTC instead of India time).
- Playwright 6/6; typecheck, lint and build pass.
- Live: focus = AI on Materials, Curriculum and Home; topic page renders your real AI syllabus.
