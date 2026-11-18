# 10R — Durable background work, relevance guard and notifications

**In one sentence:** everything Nexora does with your files in the background is now a saved list of steps. A server restart no longer loses work. Each file is checked to see whether it belongs to your subjects. You see every step in a **Processing** tab, and a **notifications inbox** tells you when something needs you.

Before 10R:
- Reading a file and finding its topics ran as fire-and-forget tasks inside the web server.
- A restart in the middle lost that work.
- A failure was only visible as "Could not read".

## What you get
| Where | What |
|---|---|
| **Materials → Processing** (new tab) | Each job in plain words, with a tick per step: *Reading the file* (layout · language and key phrases · difficulty · safety check · save) → *Checking it fits your subjects* → *Finding the topics it teaches* / *Writing a topic article*. It shows waiting / working / done / stopped, "Trying again after a short wait (attempt 2 of 4)", and **Cancel** for jobs that have not started. It refreshes every 3 s while something runs and stays quiet otherwise. |
| **Bell in the top bar** | A real inbox with an unread badge and *Mark all read*. Clicking a notification opens the material. Kinds: *doesn't look related to your subjects* · *Nexora found N topic(s) in …* · *Something could not be finished*. |
| **Material panel** | For a file that does not fit your workspace, a yellow banner shows Nexora's one-sentence reason and three choices: **Keep — it belongs here** · **Move to *(the workspace Nexora suggests)*** · **Move to Trash**. |
| **Curriculum → Prepare every topic** | One button queues every topic's article at all four levels (Easy → Advanced), cheapest level first. The worker writes at most one article a minute, so your own questions stay fast and Groq's per-minute limit is respected. A counter shows how many articles are left. |

All new text is in English, Tamil and Telugu.

## How it works
```
upload / new version / "Read again"                    (API, your sign-in → Row Level Security)
        │  enqueue  read_document   (one row in processing_jobs: kind, target, priority, steps)
        ▼
 ┌──────────── worker (inside the API process; or `python -m app.worker` on its own) ────────────┐
 │ claim_next_job(): FOR UPDATE SKIP LOCKED + a 3-minute lease  →  exactly one worker per job    │
 │ a heartbeat renews the lease every 45 s; a job whose worker died returns to the queue         │
 │ acts ONLY for the job's student (ScopedServiceRest / ScopedServiceStorage, see Security)     │
 │                                                                                              │
 │ read_document ──► check_relevance ──┬─ accepted / kept ─► suggest_links ─► 🔔 links ready     │
 │   (09R reading,     (meaning match  │                       (09R-B pipeline; skipped when     │
 │    step by step)     + LLM verdict) │                        you link files yourself)         │
 │                                     └─ quarantined ─► 🔔 off-topic: Keep / Move / Trash       │
 │ build_article (Prepare every topic; paced ≥ 60 s apart)                                      │
 │ export_link_labels (your Confirm / Not this decisions → training examples)                   │
 │                                                                                              │
 │ failure → retry after 30 s, 2 min, 10 min (4 attempts) → then "stopped" + 🔔                  │
 │ AI service rate limit → wait the time the service asks for, without using up an attempt early │
 └──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### The relevance guard
1. **Meaning match.** MiniLM runs offline. Every page is compared with every subject and syllabus topic of the workspace. The score is the average of the better half of the pages, so cover, agenda and "thank you" slides don't drag it down.
2. **Clear match** (score ≥ **0.45**) → accepted.
3. **Otherwise**, a language model (Groq, temperature 0) reads the first lines of each page against your subjects. It answers *related* or *unrelated*, with a reason written for you.
4. **No language model available:** the file is quarantined only when the score is very low (< 0.20). A borderline guess never quarantines a file.
5. **A quarantined file** stays out of topic links, topic articles and (later) AI answers until you decide:
   - **Keep:** it is never judged again and its topics are looked for.
   - **Move:** it goes to another workspace, its old links are removed, and it is checked again there.
   - **Trash:** the normal 30-day Trash.

Thresholds were calibrated on real files:

| File | Score |
|---|---|
| Your AI deck | 0.53–0.54 |
| Data-structures notes | 0.43 |
| Networks notes | 0.41 |
| Cricket rules | 0.17 |
| A recipe | 0.12 |

The two notes fall between 0.20 and 0.45, so the language model decides them.

## Checked live (your account, Introduction to AI deck)
| Step | Result | Time |
|---|---|---|
| *Read again* → `read_document` claimed by the worker immediately | 39 slides read, every step ticked | ~40 s |
| `check_relevance` queued by itself | **accepted**, score 0.532, *"Its pages match your subjects' syllabus topics closely."* | ~1 s |
| `suggest_links` queued by itself | 1 new suggestion, 4 links given their pages and reasons, 1 withdrawn; your decided links untouched | ~50 s |
| Notification | *"Nexora found 1 topic(s) in 'Introduction to AI'"*, unread in the bell | — |
| Export link labels | 59 labelled page examples saved to `D:/NexoraData/datasets/mapping_labels/` (outside git) | ~2 s |

Each of these views was checked in the browser:
- the Processing tab (three jobs, all steps ticked);
- the inbox with its unread badge;
- the *Prepare every topic* card.

**Fixed during the live check:** the reading safety check (prompt-guard) skipped pages 31–38 because Groq allows 30 requests a minute. It now waits the time Groq asks for (≤ 30 s) and tries again, up to 3 times, instead of skipping. There is a test for this.

## Security
- **Worker key.** The worker needs the Supabase **secret key**, because no student is signed in. The key sits only in `backend/.env` and is sent only as the `apikey` header; Supabase rejects secret keys sent as `Bearer`.
- **The key bypasses Row Level Security,** so every job gets a client **scoped to the job's student**:
  - every read, update and delete on a student table is filtered by `user_id = <student>`;
  - every insert is stamped with that `user_id`, and a row for anyone else is refused;
  - database functions are refused;
  - a table without a rule is refused, not left open;
  - storage paths must start with `<student>/`.
- **`claim_next_job`** can be executed only by the server role.
- **Students' own access to the queue tables:**
  - they can see only their own jobs and notifications;
  - they can create a job only as *queued* with 0 attempts;
  - they can only cancel or re-queue a job.

## Files
| Area | Files |
|---|---|
| Queue and worker | `backend/app/worker/{queue,handlers,runner,__main__,__init__}.py`, `backend/app/db/service_client.py`, `backend/app/main.py` (worker in the API lifespan), `backend/app/core/config.py` (`RUN_WORKER`, `WORKER_BUILD_GAP_SECONDS`) |
| Relevance guard | `backend/app/linking/relevance.py`; quarantined files excluded in `repositories/knowledge.py` and `linking/suggest.py` |
| API | `backend/app/api/v1/jobs.py`: `GET /jobs` (filters: material, kind, active), `POST /jobs/{id}/cancel`, `POST /syllabus/prepare-all`, `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all`, `POST /materials/{id}/relevance` (keep / move), `POST /jobs/export-link-labels`. Uploads, new versions and *Read again* now enqueue jobs (`materials.py`, `documents.py`). |
| Reading | `backend/app/documents/service.py` (step reporting), `backend/app/documents/analyse.py` (rate-limit wait in the safety check) |
| UI | `frontend/src/features/jobs/{hooks.ts,ProcessingView,NotificationsMenu,OffTopicBanner,PrepareAllCard}.tsx`, `app/shell/TopBar.tsx`, `features/materials/{MaterialsPage,MaterialPanel}.tsx`, `features/curriculum/CurriculumPage.tsx`, `i18n/jobs.ts` |
| Tests | `backend/tests/test_jobs.py` (22), `test_documents.py` (+1, read-again now asserts a queued job); `frontend/src/tests/jobs.test.tsx` (4) |

## Database (applied to nexora-dev)
Migration `20261118090000_10r_jobs_notifications_relevance`:

- **`processing_jobs`:**
  - columns: kind, target, priority, status, steps, attempts / max 4, run_after, lease, worker, error, result, timestamps;
  - a unique index on waiting/running jobs with the same key, so the same file is never queued twice.
- **`notifications`:** kind, title, body, link, data, read_at.
- **`materials`:** adds `relevance_score`, `relevance_reason`, `relevance_checked_at`.
- **`claim_next_job()`:**
  - first returns expired leases to the queue;
  - then claims by priority → run_after → age with `SKIP LOCKED`.
- **Advisors:**
  - security: only the known *leaked-password protection* dashboard setting (yours to switch on in Supabase → Auth);
  - performance: INFO "unused index" notes only, which is expected on a young database.

## Checks
- Backend pytest **214 passed**, ruff clean.
- Frontend vitest **55 passed**; typecheck, lint and build pass.
- The live checks above ran in the app.

## Limitations (honest)
- **Retraining on your real labels has not happened yet.** The 59 examples all come from one deck and are all *confirmed* (positive). A fair retrain needs rejections and more files. The export is there, so it can run as soon as there are enough.
- **No live off-topic file was uploaded into your account**, to avoid putting test files in your library. The quarantine → notification → Keep/Move path is covered by tests and calibrated on real off-topic files (see the table above).
- **Prepare every topic was not started for you.** About 44 topics × 4 levels is ~170 articles at one a minute, so ~3 hours of Groq use. It is your choice when to run it.
- **Automatic 30-day Trash purge is not added.** It permanently deletes data automatically, so it waits for the 23R retention rules and your explicit OK.
- **Re-checking existing files when you switch or change a curriculum** is not yet automatic. *Read again* re-runs the whole chain for a file.
- **The worker runs inside the API process by default.** `python -m app.worker` runs it separately; several workers can run safely at once.

## What you can do now
1. **Materials → Processing:** press *Read again* on a file and watch each step tick.
2. **Bell:** open *"Nexora found 1 topic(s) in Introduction to AI"* → confirm or reject the suggestion.
3. **Curriculum → Prepare all articles,** when you're happy for Nexora to write every topic at every level in the background.
4. **Optional:** in Supabase → Authentication → Password security, switch on *leaked password protection* (clears the one security advisor note).
