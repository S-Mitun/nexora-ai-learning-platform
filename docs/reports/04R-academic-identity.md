# 04R — Academic Identity, Multi-tenancy & Personalised Onboarding

## What this stage is (plain words)
Every learner gets one or more **academic contexts**. Each one is a separate workspace, for example
"B.E. CSE · Semester 5 · Anna University" or "GATE preparation". Each context owns its subjects,
and later its materials, chats, notes and progress. Exactly one context is active at a time.
Switching programme or level creates or activates another context; the old one keeps all its history.

## Data model
```
auth.users ─1:1─ user_profiles (languages, onboarding flag)
     │      ─1:1─ learning_preferences (3 categories, CHECK at least one on)
     └─1:N─ academic_contexts ──1:N── subjects
              level ─► curricula (board/university/exam) ─► programmes ─► departments
              (catalog: read-only, 8 levels · 23 boards/universities/exams · 17 programmes ·
               29 departments · 179 suggested subjects)
```
- **One active context:** a partial unique index `(user_id) where is_active`.
- **Context lifecycle:** create → active → inactive (switched away) → archived (read-only) → restore.
  Nothing is deleted.
- **Atomic database functions:** `create_academic_context` (context + subjects + onboarding flag in one
  transaction) and `activate_academic_context`. Both run with the **user's own permissions**
  (`SECURITY INVOKER`), so RLS still applies inside them.

## Onboarding pipeline
```
Level ─► Board/University (or type your own) ─► Programme ─► Department / Stream / Class|Semester|Year
      ─► Suggested subjects, filtered by department + stream + term (untick, or add your own)
      ─► Interface language + AI answer language (en/ta/te) + learning styles ─► Review ─► Create
```
The server validates every choice against the catalog before writing. These are rejected:
- a programme from another level;
- a department from another programme;
- a term outside the programme's range;
- a subject from another programme;
- a context with no subjects.

## Built
| Layer | Items |
|---|---|
| DB (nexora-dev) | `20261116120135_04r_academics`, `20261116120255_04r_catalog_seed` |
| Backend | `GET /academics/catalog`, `GET /academics/catalog/subjects`, `GET/POST /academics/contexts`, `GET /academics/contexts/active`, `PATCH /academics/contexts/{id}`, `POST …/activate · …/archive · …/restore`, `GET …/subjects`, `GET/PUT /users/me/preferences`; `/users/me` now returns `active_context` |
| Frontend | 6-step onboarding wizard (also used for "New context"), Academic contexts page (switch, archive, restore), learning-preference toggles that lock the last enabled style, `RequireWorkspace` guard that sends users without a context to onboarding |

## Verification (actually executed)
| Check | Result |
|---|---|
| backend pytest | **53 passed** (+12): subject applicability rules, suggestions by dept/term, RPC arguments, 5 impossible-context rejections, ≥1 subject, switch/archive/restore rules, preferences ≥1 enabled, auth required |
| ruff | clean |
| frontend vitest | **11 passed**: users without a context go to onboarding, last preference cannot be turned off |
| typecheck / lint | pass / pass |
| Live (browser, your account) | `/users/me` 200 → redirected to onboarding → real catalog → Anna University → B.E./B.Tech → CSE → Semester 5 → 6 suggested subjects shown |
| Live database functions (transaction rolled back) | created two contexts as you → second active, first kept; 7 subjects (6 catalog + 1 custom); onboarding flag set; switch back works; **another user sees 0 contexts and 0 subjects**; after rollback the tables are empty |
| Supabase advisors | security: 1 warning (leaked-password protection disabled, an Auth setting); performance: "unused index" notes only, expected on new tables |

## Deviations (honest notes)
- **`user_profiles.active_context_id` was not dropped.** The Supabase MCP declined the destructive
  `drop column` statement three times. The column is unused, write access to it is revoked, and it is
  marked DEPRECATED. Logged as TD-07.
- **Catalog subjects are suggestions.** Engineering semester lists follow the Anna University R2021
  pattern. Students can untick them and add their own.

## Your actions
1. **Finish onboarding.** Open http://localhost:5173 — the wizard is waiting. Choose *your* real
   level, programme and subjects.
2. **Optional, for TD-07.** In the Supabase SQL editor, run:
   ```sql
   alter table public.user_profiles drop column active_context_id;
   ```
   Or tell me to try it again.
3. **Optional, flagged for 23R.** Supabase → Authentication → Providers → Email → enable
   *Leaked password protection* (available depending on your plan).
