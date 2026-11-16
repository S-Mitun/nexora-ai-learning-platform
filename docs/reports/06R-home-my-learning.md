# 06R — Personalised Home & Unified Learning Workspace

## What this stage is (plain words)
Nexora now **records what you actually do**, as "learning events", and builds Home and My Learning
only from those records. No sample charts, fake streaks or invented percentages. If nothing has
happened yet, the page says so and shows the next real step.

## Pipeline
```
action (create / switch / archive / restore context …; later: upload, ask, practise, review …)
   └─► learning_events  (append-only, RLS: you can read and append only your own rows)
          ├─► workspace_summary(context)  SQL, SECURITY INVOKER: totals, active days, daily counts (IST),
          │                                 per-subject activity, by type
          ├─► GET /workspace/home         context + summary + 8 recent events + other contexts
          ├─► GET /workspace/activity     paged timeline (cursor `before`), filter by subject / type group
          └─► Supabase Realtime (INSERT, filtered to your user_id)  → Home / My Learning refresh live
```
Every later module (materials 08R, assistant 13R, notes 14R, practice 15R, revision 16R, labs 17R, …)
writes events into this same table. Analytics (21R) and recommendations (22R) read from it.

## Built
| Layer | Items |
|---|---|
| DB | `20261116134242_06r_learning_events`: table + 3 indexes; RLS read and append own, with context/subject ownership checks; no update or delete (append-only); `daily_activity` view (security_invoker); context RPCs now log `context.created` / `context.activated`; your existing context was backfilled with its real creation time; Realtime publication. `20261116134311_06r_workspace_summary`: summary RPC |
| Backend | `repositories/events.py` (log, timeline, summary); `GET /workspace/home`, `GET /workspace/activity`; archive/restore now log `context.archived` / `context.restored` |
| Frontend | **Home**: greeting, real stats (active days in 30, activities this week, subjects), getting-started checklist (done steps from data; future steps marked "Available in 08R/13R/15R"), your subjects with last-studied time, 12-week activity calendar, recent activity, honest recommendations placeholder (22R), quick switch to other contexts. **My Learning**: per-subject activity table, calendar and totals, full timeline with subject/type filters and "Load more". Live refresh through Realtime. Strings in en/ta/te. |

## Verification (actually executed)
| Check | Result |
|---|---|
| backend pytest | **59 passed** (+6): Home scoped to active context, 409 without context, paging cursor and filters sent to PostgREST, unknown group rejected, archive/restore events, auth required |
| ruff | clean |
| frontend vitest | **20 passed** (+3): Home shows only real numbers and an honest checklist, Realtime subscription limited to your user_id, My Learning paging and filtering |
| typecheck / lint / build | pass / pass / OK (Home 5.6 kB, My Learning 4.1 kB lazy chunks) |
| Supabase advisors | security: only the existing leaked-password warning; no new findings |
| Database isolation (rolled-back transaction) | `workspace_summary` for you → your 5 subjects and 1 event; another user calling it with your ids → empty; that user sees 0 events |
| Live Home (your account) | "Welcome back, MITUN", 1 active day, 5 subjects, 2 of 5 steps done, your context-creation event "2 hours ago" |
| Live Realtime | inserting an event made it appear on Home within 3 s, with no reload |

## Honest note — leftover test event
I verified Realtime by inserting a clearly labelled event, *"REALTIME CHECK (temporary test event)"*.
The Supabase connector **declined the cleanup DELETE**, the same block on destructive statements as in 04R,
so it is still in your timeline. To remove it, run in the Supabase SQL editor:
```sql
delete from public.learning_events where id = 2 and payload->>'title' = 'REALTIME CHECK (temporary test event)';
```
From now on, database behaviour is verified only inside transactions that are rolled back.

## Known limitations
- Days are bucketed in India Standard Time.
- "Recommendations" stays an explained empty section until 22R. "Continue learning" uses
  subject activity, which grows as 07R+ modules start logging events.

## Revision — distinct hubs (per the user's hub specification)
You pointed out that Home and My Learning looked alike. Following the 15-hub specification
(`docs/HUB_SPECIFICATIONS.md`):

| Hub | Now contains | Removed / moved |
|---|---|---|
| **Home**: *what should I do today?* | welcome (context · semester · AI language), continue learning, today, quick actions (with honest stage badges), short recent activity, one explained next step, reminders, two-number snapshot | subject list, activity calendar, context switcher list |
| **My Learning**: *academic command centre* | academic profile (institution, programme, department, semester, university, regulation), subject workspaces, curriculum/materials/pathways/saved-knowledge overviews, academic history | activity timeline and calendar (moved to Progress) |
| **Progress**: *how much have I learned?* | totals, 20-week activity calendar, filterable timeline; mastery and analytics marked 21R | — |

The sidebar now follows the 15-hub layout: Overview · Academic (Subjects, **Curriculum & Syllabus**, Materials,
**Learning Pathways**) · AI learning · Interactive learning · Analytics · Account.

Verification: vitest **22 passed**, including new tests that Home shows no subject catalogue or calendar,
My Learning makes no timeline requests, and Progress paging/filters work. Playwright 6/6; typecheck and
lint clean. Live check with your account: Home, My Learning and Progress each show only their own sections.
